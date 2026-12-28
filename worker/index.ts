/**
 * Cloudflare Worker entrypoint for Cedar Heights Academy.
 * Handles all /api/* routes (POST, OPTIONS, GET, DELETE) before static assets
 * are served so Cloudflare Workers Static Assets never returns 405 on POST.
 *
 * Uses pure Web Standards (Web Crypto RS256 for Firebase ID tokens, HMAC-SHA256
 * signed HttpOnly cookies, constant-time secret checks) with zero Node.js deps.
 */

interface FetcherBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

interface KVNamespaceBinding {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

interface R2ObjectBodyLike {
  body: ReadableStream | null;
  httpMetadata?: { contentType?: string };
}

interface R2BucketBinding {
  get(key: string): Promise<R2ObjectBodyLike | null>;
  put(
    key: string,
    value: ArrayBuffer | Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
}

interface Env {
  ASSETS: FetcherBinding;
  SESSION_SECRET?: string;
  SESSION_SIGNING_SECRET?: string;
  ADMIN_PASSCODE?: string;
  PRIMARY_ADMIN_EMAIL?: string;
  SECURITY_KV?: KVNamespaceBinding;
  UPLOADS_R2?: R2BucketBinding;
}

interface JwkKey {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n: string;
  e: string;
}

interface SessionPayload {
  uid: string;
  email: string;
  role: 'admin' | 'teacher' | 'student' | 'parent';
  adminUnlocked: boolean;
  iat: number;
  exp: number;
  pv: number;
}

interface TrustedDevicePayload {
  id: string;
  uid: string;
  email: string;
  deviceLabel: string;
  iat: number;
  exp: number;
  pv: number;
}

interface BackupAdminRecord {
  email: string;
  label: string;
  role: 'backup_admin' | 'moderator';
  addedAt: string;
  addedBy: string;
}

interface TrustedDeviceMeta {
  id: string;
  uid: string;
  email: string;
  deviceLabel: string;
  passcodeVersion: number;
  createdAt: number;
  lastUsedAt: number;
  expiresAt: number;
}

interface KvSecurityState {
  passcodeHash?: string;
  passcodeSalt?: string;
  passcodeVersion: number;
  recoveryEmail: string;
  backupAdmins: BackupAdminRecord[];
  trustedDevices: Record<string, TrustedDeviceMeta>;
  failedPasscodes: Record<string, { count: number; lockedUntil: number }>;
}

const FIREBASE_PROJECT_ID = 'gen-lang-client-0084121680';
const FIREBASE_JWK_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const SESSION_COOKIE_NAME = 'cha_session';
const TRUSTED_DEVICE_COOKIE_NAME = 'cha_admin_trusted';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TRUSTED_DEVICE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_JSON_BODY_BYTES = 64 * 1024; // 64 KB cap for regular API routes
const MAX_UPLOAD_BODY_BYTES = 3.5 * 1024 * 1024; // 3.5 MB cap for base64 2MB photo upload
const MAX_PASSCODE_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const KV_STATE_KEY = 'cha:security:state';

const WORKER_CSP = [
  "default-src 'self'",
  "script-src 'self' https://apis.google.com https://www.gstatic.com https://*.firebaseapp.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://*.googleapis.com wss://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://*.google.com https://*.gstatic.com",
  "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://apis.google.com https://*.google.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function logSecurityEvent(event: string, actorEmail: string, detail?: string) {
  console.log(
    JSON.stringify({
      type: 'security_audit',
      event: sanitizeText(event, 80),
      actorEmail: sanitizeText(actorEmail, 160).toLowerCase(),
      ...(detail ? { detail: sanitizeText(detail, 180) } : {}),
      at: new Date().toISOString(),
    }),
  );
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

let cachedJwks: { keys: JwkKey[]; expiresAt: number } | null = null;

function getPrimaryAdminEmail(env: Env): string {
  return (env.PRIMARY_ADMIN_EMAIL || 'templesylvester4all@gmail.com').trim().toLowerCase();
}

function getSigningSecret(env: Env): string | null {
  const s = (env.SESSION_SECRET || env.SESSION_SIGNING_SECRET || '').trim();
  return s.length > 0 ? s : null;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str: string): Uint8Array {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

async function signPayload(payload: object, secret: string): Promise<string> {
  const body = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
  return `${body}.${base64UrlEncode(new Uint8Array(sig))}`;
}

async function verifySignedPayload<T>(token: string | undefined, secret: string): Promise<T | null> {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 10 || dot >= token.length - 10) return null;
  const body = token.slice(0, dot);
  const sigPart = token.slice(dot + 1);
  try {
    const key = await importHmacKey(secret);
    const expectedSig = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, encoder.encode(body)),
    );
    const actualSig = base64UrlDecode(sigPart);
    if (!timingSafeEqualBytes(expectedSig, actualSig)) return null;
    const parsed = JSON.parse(decoder.decode(base64UrlDecode(body))) as T;
    return parsed;
  } catch {
    return null;
  }
}

async function hashPasscodePbkdf2(passcode: string, existingSaltHex?: string): Promise<{
  hash: string;
  salt: string;
}> {
  let saltBytes: Uint8Array;
  if (existingSaltHex) {
    saltBytes = new Uint8Array(
      existingSaltHex.match(/.{1,2}/g)?.map((byte) => parseInt(byte, 16)) || [],
    );
  } else {
    saltBytes = crypto.getRandomValues(new Uint8Array(16));
  }
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes as BufferSource, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256,
  );
  const hashHex = Array.from(new Uint8Array(derived))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const saltHex = Array.from(saltBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { hash: hashHex, salt: saltHex };
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F<>]/g, '').trim().slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return email.length >= 5 && email.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function summarizeDevice(userAgent: string | null): string {
  const ua = (userAgent || '').trim();
  if (!ua) return 'Trusted Browser';
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = 'Device';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux';
  return `${browser} on ${os}`;
}

function buildCookieHeader(name: string, value: string, maxAgeSec: number): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSec}`;
}

function appendSecurityHeaders(headers: Headers, request: Request) {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Content-Security-Policy', WORKER_CSP);
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set('Cache-Control', 'no-store');

  const origin = request.headers.get('Origin');
  const host = request.headers.get('X-Forwarded-Host') || request.headers.get('Host');
  if (origin && host) {
    try {
      if (new URL(origin).host === host) {
        headers.set('Access-Control-Allow-Origin', origin);
        headers.set('Access-Control-Allow-Credentials', 'true');
        headers.set('Vary', 'Origin');
      }
    } catch {
      // ignore invalid origin
    }
  }
}

function jsonResponse(
  request: Request,
  body: unknown,
  status = 200,
  cookies: string[] = [],
): Response {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8' });
  appendSecurityHeaders(headers, request);
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(JSON.stringify(body), { status, headers });
}

function passesCsrfCheck(request: Request): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;
  if (request.headers.get('X-Requested-With') === 'CedarHeightsWeb') return true;
  const origin = request.headers.get('Origin');
  const host = request.headers.get('X-Forwarded-Host') || request.headers.get('Host');
  if (origin && host) {
    try {
      if (new URL(origin).host === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

async function fetchFirebaseJwks(): Promise<JwkKey[]> {
  const now = Date.now();
  if (cachedJwks && cachedJwks.expiresAt > now) return cachedJwks.keys;
  const res = await fetch(FIREBASE_JWK_URL);
  if (!res.ok) throw new Error('Unable to fetch Firebase public keys.');
  const cc = res.headers.get('Cache-Control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  const data = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  cachedJwks = { keys, expiresAt: now + Math.max(60_000, ttlMs) };
  return keys;
}

async function verifyFirebaseBearer(
  request: Request,
): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(decoder.decode(base64UrlDecode(parts[0]))) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const payload = JSON.parse(decoder.decode(base64UrlDecode(parts[1]))) as {
      iss?: string;
      aud?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.aud !== FIREBASE_PROJECT_ID ||
      payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
      !payload.sub ||
      !payload.email ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      typeof payload.iat !== 'number' ||
      payload.iat > nowSec + 300
    ) {
      return null;
    }

    const keys = await fetchFirebaseJwks();
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const sigBytes = base64UrlDecode(parts[2]);
    const signedBytes = encoder.encode(`${parts[0]}.${parts[1]}`);
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      sigBytes as BufferSource,
      signedBytes,
    );
    if (!valid) return null;

    return {
      uid: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

async function loadSecurityState(env: Env): Promise<KvSecurityState> {
  const defaultState: KvSecurityState = {
    passcodeVersion: 1,
    recoveryEmail: getPrimaryAdminEmail(env),
    backupAdmins: [],
    trustedDevices: {},
    failedPasscodes: {},
  };
  if (!env.SECURITY_KV) return defaultState;
  try {
    const raw = await env.SECURITY_KV.get(KV_STATE_KEY);
    if (!raw) return defaultState;
    const parsed = JSON.parse(raw) as Partial<KvSecurityState>;
    const state: KvSecurityState = {
      passcodeHash: parsed.passcodeHash,
      passcodeSalt: parsed.passcodeSalt,
      passcodeVersion:
        typeof parsed.passcodeVersion === 'number' && Number.isFinite(parsed.passcodeVersion)
          ? parsed.passcodeVersion
          : 1,
      recoveryEmail: parsed.recoveryEmail || defaultState.recoveryEmail,
      backupAdmins: Array.isArray(parsed.backupAdmins) ? parsed.backupAdmins : [],
      trustedDevices:
        parsed.trustedDevices && typeof parsed.trustedDevices === 'object'
          ? parsed.trustedDevices
          : {},
      failedPasscodes:
        parsed.failedPasscodes && typeof parsed.failedPasscodes === 'object'
          ? parsed.failedPasscodes
          : {},
    };
    const now = Date.now();
    for (const [id, d] of Object.entries(state.trustedDevices)) {
      if (!d || d.expiresAt <= now || d.passcodeVersion !== state.passcodeVersion) {
        delete state.trustedDevices[id];
      }
    }
    return state;
  } catch {
    return defaultState;
  }
}

async function saveSecurityState(env: Env, state: KvSecurityState): Promise<void> {
  if (!env.SECURITY_KV) return;
  await env.SECURITY_KV.put(KV_STATE_KEY, JSON.stringify(state));
}

function isAuthorizedAdminEmail(email: string, env: Env, state: KvSecurityState): boolean {
  const lower = email.trim().toLowerCase();
  if (lower === getPrimaryAdminEmail(env)) return true;
  return state.backupAdmins.some((b) => b.email.toLowerCase() === lower);
}

async function verifyAdminPasscode(
  candidate: string,
  env: Env,
  state: KvSecurityState,
): Promise<{ ok: boolean; unconfigured?: boolean }> {
  const envPass = env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    const a = encoder.encode(candidate);
    const b = encoder.encode(envPass);
    return { ok: timingSafeEqualBytes(a, b) };
  }
  if (state.passcodeHash && state.passcodeSalt) {
    const derived = await hashPasscodePbkdf2(candidate, state.passcodeSalt);
    return {
      ok: timingSafeEqualBytes(encoder.encode(derived.hash), encoder.encode(state.passcodeHash)),
    };
  }
  return { ok: false, unconfigured: true };
}

async function readJsonBody(
  request: Request,
  maxBytes = MAX_JSON_BODY_BYTES,
): Promise<{ data: Record<string, unknown>; tooLarge?: boolean }> {
  const lenHeader = Number(request.headers.get('Content-Length') || '0');
  if (Number.isFinite(lenHeader) && lenHeader > maxBytes) {
    return { data: {}, tooLarge: true };
  }
  try {
    const rawText = await request.text();
    if (encoder.encode(rawText).byteLength > maxBytes) {
      return { data: {}, tooLarge: true };
    }
    const parsed = JSON.parse(rawText);
    return {
      data: parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {},
    };
  } catch {
    return { data: {} };
  }
}

function verifyImageMagicBytes(buf: Uint8Array, mimeType: string): 'jpg' | 'png' | 'webp' | null {
  if (mimeType === 'image/jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff ? 'jpg' : null;
  }
  if (mimeType === 'image/png') {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (buf.length < 8) return null;
    for (let i = 0; i < 8; i += 1) {
      if (buf[i] !== sig[i]) return null;
    }
    return 'png';
  }
  if (mimeType === 'image/webp') {
    if (buf.length < 12) return null;
    const riff = decoder.decode(buf.subarray(0, 4));
    const webp = decoder.decode(buf.subarray(8, 12));
    return riff === 'RIFF' && webp === 'WEBP' ? 'webp' : null;
  }
  return null;
}

async function handleApiRequest(request: Request, env: Env, url: URL): Promise<Response> {
  const pathname = url.pathname;
  const method = request.method.toUpperCase();

  // CORS preflight support for /api/*
  if (method === 'OPTIONS') {
    const headers = new Headers();
    appendSecurityHeaders(headers, request);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    headers.set(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With',
    );
    return new Response(null, { status: 204, headers });
  }

  if (!passesCsrfCheck(request)) {
    return jsonResponse(
      request,
      { error: 'Request blocked for security reasons. Please refresh the page.' },
      403,
    );
  }

  if (pathname === '/api/health' && method === 'GET') {
    return jsonResponse(request, { ok: true, runtime: 'cloudflare-worker' });
  }

  const signingSecret = getSigningSecret(env);
  const cookies = parseCookies(request.headers.get('Cookie'));
  const state = await loadSecurityState(env);

  const readSession = async (): Promise<SessionPayload | null> => {
    if (!signingSecret) return null;
    const sess = await verifySignedPayload<SessionPayload>(cookies[SESSION_COOKIE_NAME], signingSecret);
    if (!sess || sess.exp <= Date.now()) return null;
    // Invalidate older unlocked Admin sessions immediately when passcodeVersion changes
    if (sess.role === 'admin' && sess.adminUnlocked && sess.pv !== state.passcodeVersion) {
      return null;
    }
    return sess;
  };

  const readTrusted = async (): Promise<TrustedDevicePayload | null> => {
    if (!signingSecret) return null;
    const dev = await verifySignedPayload<TrustedDevicePayload>(
      cookies[TRUSTED_DEVICE_COOKIE_NAME],
      signingSecret,
    );
    if (!dev || dev.exp <= Date.now()) return null;
    if (dev.pv !== state.passcodeVersion) return null;
    if (env.SECURITY_KV && !state.trustedDevices[dev.id]) return null;
    return dev;
  };

  const requireUnlockedAdmin = async (): Promise<SessionPayload | null> => {
    const sess = await readSession();
    const verified = await verifyFirebaseBearer(request);
    if (verified && sess && (verified.uid !== sess.uid || verified.email !== sess.email)) {
      return null;
    }
    const email = verified?.email || sess?.email;
    if (
      !sess ||
      sess.role !== 'admin' ||
      !sess.adminUnlocked ||
      !email ||
      !isAuthorizedAdminEmail(email, env, state)
    ) {
      return null;
    }
    return sess;
  };

  // GET /api/session/check
  if (pathname === '/api/session/check' && method === 'GET') {
    const sess = await readSession();
    if (!sess) {
      return jsonResponse(request, { active: false }, 200, [
        buildCookieHeader(SESSION_COOKIE_NAME, '', 0),
      ]);
    }
    return jsonResponse(request, {
      active: true,
      uid: sess.uid,
      email: sess.email,
      role: sess.role,
      adminUnlocked: sess.adminUnlocked,
      expiresAt: new Date(sess.exp).toISOString(),
    });
  }

  // POST /api/session/establish
  if (pathname === '/api/session/establish' && method === 'POST') {
    if (!signingSecret) {
      return jsonResponse(
        request,
        {
          error:
            'Session signing secret is not configured on Cloudflare yet. Run: wrangler secret put SESSION_SECRET',
        },
        503,
      );
    }
    const verified = await verifyFirebaseBearer(request);
    if (!verified || !verified.emailVerified) {
      return jsonResponse(request, { error: 'Sign-in could not be completed. Please try again.' }, 401);
    }

    const parsedBody = await readJsonBody(request);
    if (parsedBody.tooLarge) {
      return jsonResponse(request, { error: 'Request payload is too large.' }, 413);
    }
    const body = parsedBody.data;
    const requestedRole = sanitizeText(body.role, 20) as SessionPayload['role'];
    if (!['admin', 'teacher', 'student', 'parent'].includes(requestedRole)) {
      return jsonResponse(request, { error: 'Invalid portal selection.' }, 400);
    }

    if (requestedRole === 'admin' && !isAuthorizedAdminEmail(verified.email, env, state)) {
      return jsonResponse(
        request,
        { error: 'Unable to sign in. Please contact the school administrator.' },
        403,
      );
    }

    const now = Date.now();
    const outCookies: string[] = [];
    let adminUnlocked = false;
    let trustedDeviceUsed = false;

    if (requestedRole === 'admin') {
      const trusted = await readTrusted();
      if (
        trusted &&
        trusted.uid === verified.uid &&
        trusted.email.toLowerCase() === verified.email.toLowerCase() &&
        isAuthorizedAdminEmail(trusted.email, env, state)
      ) {
        adminUnlocked = true;
        trustedDeviceUsed = true;
        if (env.SECURITY_KV && state.trustedDevices[trusted.id]) {
          state.trustedDevices[trusted.id].lastUsedAt = now;
          await saveSecurityState(env, state);
        }
      } else if (cookies[TRUSTED_DEVICE_COOKIE_NAME]) {
        outCookies.push(buildCookieHeader(TRUSTED_DEVICE_COOKIE_NAME, '', 0));
      }
    }

    const sessionPayload: SessionPayload = {
      uid: verified.uid,
      email: verified.email,
      role: requestedRole,
      adminUnlocked,
      iat: now,
      exp: now + SESSION_TTL_MS,
      pv: state.passcodeVersion,
    };
    const signedSession = await signPayload(sessionPayload, signingSecret);
    outCookies.push(
      buildCookieHeader(SESSION_COOKIE_NAME, signedSession, Math.floor(SESSION_TTL_MS / 1000)),
    );

    if (requestedRole === 'admin') {
      logSecurityEvent(
        trustedDeviceUsed ? 'admin_signin_trusted_device' : 'admin_signin_google',
        verified.email,
      );
    }

    return jsonResponse(
      request,
      {
        ok: true,
        role: requestedRole,
        adminUnlocked,
        trustedDeviceUsed,
        expiresAt: new Date(sessionPayload.exp).toISOString(),
      },
      200,
      outCookies,
    );
  }

  // POST /api/session/logout
  if (pathname === '/api/session/logout' && method === 'POST') {
    const trusted = await readTrusted();
    if (trusted && env.SECURITY_KV && state.trustedDevices[trusted.id]) {
      delete state.trustedDevices[trusted.id];
      await saveSecurityState(env, state);
    }
    return jsonResponse(request, { ok: true }, 200, [
      buildCookieHeader(SESSION_COOKIE_NAME, '', 0),
      buildCookieHeader(TRUSTED_DEVICE_COOKIE_NAME, '', 0),
    ]);
  }

  // POST /api/admin-security/verify-passcode
  if (pathname === '/api/admin-security/verify-passcode' && method === 'POST') {
    if (!signingSecret) {
      return jsonResponse(
        request,
        {
          error:
            'Session signing secret is not configured on Cloudflare yet. Run: wrangler secret put SESSION_SECRET',
        },
        503,
      );
    }
    const verified = await verifyFirebaseBearer(request);
    const sess = await readSession();
    if (verified && sess && (verified.uid !== sess.uid || verified.email !== sess.email)) {
      return jsonResponse(request, { error: 'Session mismatch. Please sign in again.' }, 403);
    }
    const email = verified?.email || sess?.email;
    const uid = verified?.uid || sess?.uid;
    if (!email || !uid || !isAuthorizedAdminEmail(email, env, state)) {
      return jsonResponse(request, { error: 'Unable to continue.' }, 403);
    }

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const attemptKey = await sha256Hex(`${email}:${ip}`);
    const now = Date.now();
    const attempt = state.failedPasscodes[attemptKey] || { count: 0, lockedUntil: 0 };
    if (attempt.lockedUntil > now) {
      const minutesLeft = Math.ceil((attempt.lockedUntil - now) / 60000);
      return jsonResponse(
        request,
        {
          error: `Too many attempts. Please wait ${minutesLeft} minute(s) and try again.`,
          lockedUntil: attempt.lockedUntil,
        },
        429,
      );
    }

    const parsedBody = await readJsonBody(request);
    if (parsedBody.tooLarge) {
      return jsonResponse(request, { error: 'Request payload is too large.' }, 413);
    }
    const body = parsedBody.data;
    const candidate = typeof body.passcode === 'string' ? body.passcode.trim() : '';
    const check = await verifyAdminPasscode(candidate, env, state);
    if (check.unconfigured) {
      return jsonResponse(
        request,
        {
          error:
            'Admin passcode is not configured on Cloudflare yet. Run: wrangler secret put ADMIN_PASSCODE',
        },
        503,
      );
    }
    if (!candidate || !check.ok) {
      attempt.count += 1;
      if (attempt.count >= MAX_PASSCODE_ATTEMPTS) {
        attempt.lockedUntil = now + LOCKOUT_DURATION_MS;
        attempt.count = 0;
        state.failedPasscodes[attemptKey] = attempt;
        logSecurityEvent('admin_passcode_lockout', email);
        await saveSecurityState(env, state);
        return jsonResponse(
          request,
          { error: 'Too many attempts. Please try again later.', lockedUntil: attempt.lockedUntil },
          429,
        );
      }
      state.failedPasscodes[attemptKey] = attempt;
      logSecurityEvent('admin_passcode_failed', email, `attempt=${attempt.count}`);
      await saveSecurityState(env, state);
      return jsonResponse(request, { error: 'Incorrect details. Please try again.' }, 401);
    }

    delete state.failedPasscodes[attemptKey];
    const rememberDevice = body.rememberDevice === true;
    const outCookies: string[] = [];

    const existingTrusted = await readTrusted();
    if (existingTrusted && env.SECURITY_KV && state.trustedDevices[existingTrusted.id]) {
      delete state.trustedDevices[existingTrusted.id];
    }

    if (rememberDevice) {
      const deviceId = crypto.randomUUID();
      const deviceLabel = summarizeDevice(request.headers.get('User-Agent'));
      const trustedPayload: TrustedDevicePayload = {
        id: deviceId,
        uid,
        email,
        deviceLabel,
        iat: now,
        exp: now + TRUSTED_DEVICE_TTL_MS,
        pv: state.passcodeVersion,
      };
      if (env.SECURITY_KV) {
        state.trustedDevices[deviceId] = {
          id: deviceId,
          uid,
          email,
          deviceLabel,
          passcodeVersion: state.passcodeVersion,
          createdAt: now,
          lastUsedAt: now,
          expiresAt: trustedPayload.exp,
        };
      }
      const signedTrusted = await signPayload(trustedPayload, signingSecret);
      outCookies.push(
        buildCookieHeader(
          TRUSTED_DEVICE_COOKIE_NAME,
          signedTrusted,
          Math.floor(TRUSTED_DEVICE_TTL_MS / 1000),
        ),
      );
    } else {
      outCookies.push(buildCookieHeader(TRUSTED_DEVICE_COOKIE_NAME, '', 0));
    }

    await saveSecurityState(env, state);

    const sessionPayload: SessionPayload = {
      uid,
      email,
      role: 'admin',
      adminUnlocked: true,
      iat: now,
      exp: now + SESSION_TTL_MS,
      pv: state.passcodeVersion,
    };
    const signedSession = await signPayload(sessionPayload, signingSecret);
    outCookies.push(
      buildCookieHeader(SESSION_COOKIE_NAME, signedSession, Math.floor(SESSION_TTL_MS / 1000)),
    );

    logSecurityEvent(
      'admin_unlocked',
      email,
      rememberDevice ? 'remember_device=true' : 'remember_device=false',
    );

    return jsonResponse(
      request,
      {
        ok: true,
        adminUnlocked: true,
        rememberDevice,
        expiresAt: new Date(sessionPayload.exp).toISOString(),
      },
      200,
      outCookies,
    );
  }

  // GET /api/security/settings
  if (pathname === '/api/security/settings' && method === 'GET') {
    const sess = await requireUnlockedAdmin();
    if (!sess) return jsonResponse(request, { error: 'Administrator verification required.' }, 403);
    const currentTrusted = await readTrusted();
    const now = Date.now();
    const trustedDevices = env.SECURITY_KV
      ? Object.values(state.trustedDevices)
          .filter((d) => d && d.expiresAt > now && d.passcodeVersion === state.passcodeVersion)
          .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
          .map((d) => ({
            id: d.id,
            deviceLabel: d.deviceLabel,
            email: d.email,
            createdAt: new Date(d.createdAt).toISOString(),
            lastUsedAt: new Date(d.lastUsedAt).toISOString(),
            expiresAt: new Date(d.expiresAt).toISOString(),
            isCurrent: Boolean(currentTrusted && d.id === currentTrusted.id),
          }))
      : currentTrusted
        ? [
            {
              id: currentTrusted.id,
              deviceLabel: currentTrusted.deviceLabel,
              email: currentTrusted.email,
              createdAt: new Date(currentTrusted.iat).toISOString(),
              lastUsedAt: new Date(currentTrusted.iat).toISOString(),
              expiresAt: new Date(currentTrusted.exp).toISOString(),
              isCurrent: true,
            },
          ]
        : [];

    return jsonResponse(request, {
      primaryAdminEmail: getPrimaryAdminEmail(env),
      recoveryEmail: state.recoveryEmail,
      passcodeEnvOverride: Boolean(env.ADMIN_PASSCODE?.trim()),
      backupAdmins: state.backupAdmins.map((b) => ({
        email: b.email,
        label: b.label,
        role: b.role,
        addedAt: b.addedAt,
      })),
      trustedDevices,
      sessionExpiresAt: new Date(sess.exp).toISOString(),
    });
  }

  // POST /api/security/passcode/change
  if (pathname === '/api/security/passcode/change' && method === 'POST') {
    const sess = await requireUnlockedAdmin();
    if (!sess) return jsonResponse(request, { error: 'Administrator verification required.' }, 403);
    if (env.ADMIN_PASSCODE?.trim()) {
      return jsonResponse(
        request,
        { error: 'Your passcode is currently locked by server settings (ADMIN_PASSCODE).' },
        400,
      );
    }
    if (!env.SECURITY_KV) {
      return jsonResponse(
        request,
        { error: 'Passcode updates require ADMIN_PASSCODE secret or a SECURITY_KV binding.' },
        503,
      );
    }
    const parsedBody = await readJsonBody(request);
    if (parsedBody.tooLarge) {
      return jsonResponse(request, { error: 'Request payload is too large.' }, 413);
    }
    const body = parsedBody.data;
    const current = typeof body.currentPasscode === 'string' ? body.currentPasscode.trim() : '';
    const nextPass = typeof body.newPasscode === 'string' ? body.newPasscode.trim() : '';
    const check = await verifyAdminPasscode(current, env, state);
    if (!check.ok) return jsonResponse(request, { error: 'Current passcode is incorrect.' }, 401);
    if (nextPass.length < 8 || nextPass.length > 64) {
      return jsonResponse(request, { error: 'New passcode must be between 8 and 64 characters.' }, 400);
    }
    const hashed = await hashPasscodePbkdf2(nextPass);
    state.passcodeHash = hashed.hash;
    state.passcodeSalt = hashed.salt;
    state.passcodeVersion += 1;
    state.trustedDevices = {};
    await saveSecurityState(env, state);
    logSecurityEvent('admin_passcode_changed', sess.email);
    // Rotate caller session with new passcodeVersion so all other Admin sessions are invalidated immediately
    const outCookies = [buildCookieHeader(TRUSTED_DEVICE_COOKIE_NAME, '', 0)];
    if (signingSecret) {
      const now = Date.now();
      const rotatedPayload: SessionPayload = {
        uid: sess.uid,
        email: sess.email,
        role: 'admin',
        adminUnlocked: true,
        iat: now,
        exp: now + SESSION_TTL_MS,
        pv: state.passcodeVersion,
      };
      const rotatedToken = await signPayload(rotatedPayload, signingSecret);
      outCookies.push(
        buildCookieHeader(SESSION_COOKIE_NAME, rotatedToken, Math.floor(SESSION_TTL_MS / 1000)),
      );
    }
    return jsonResponse(
      request,
      {
        ok: true,
        message: 'Admin passcode updated. All other sessions and remembered devices have been revoked.',
      },
      200,
      outCookies,
    );
  }

  // POST /api/security/trusted-devices/revoke-all
  if (pathname === '/api/security/trusted-devices/revoke-all' && method === 'POST') {
    const sess = await requireUnlockedAdmin();
    if (!sess) return jsonResponse(request, { error: 'Administrator verification required.' }, 403);
    state.trustedDevices = {};
    state.passcodeVersion += 1;
    await saveSecurityState(env, state);
    logSecurityEvent('trusted_devices_revoked_all', sess.email);
    const outCookies = [buildCookieHeader(TRUSTED_DEVICE_COOKIE_NAME, '', 0)];
    if (signingSecret) {
      const now = Date.now();
      const rotatedPayload: SessionPayload = {
        uid: sess.uid,
        email: sess.email,
        role: 'admin',
        adminUnlocked: true,
        iat: now,
        exp: now + SESSION_TTL_MS,
        pv: state.passcodeVersion,
      };
      const rotatedToken = await signPayload(rotatedPayload, signingSecret);
      outCookies.push(
        buildCookieHeader(SESSION_COOKIE_NAME, rotatedToken, Math.floor(SESSION_TTL_MS / 1000)),
      );
    }
    return jsonResponse(
      request,
      { ok: true, message: 'All remembered admin devices have been revoked.' },
      200,
      outCookies,
    );
  }

  // DELETE /api/security/trusted-devices/:id
  if (pathname.startsWith('/api/security/trusted-devices/') && method === 'DELETE') {
    const sess = await requireUnlockedAdmin();
    if (!sess) return jsonResponse(request, { error: 'Administrator verification required.' }, 403);
    const targetId = sanitizeText(decodeURIComponent(pathname.split('/').pop() || ''), 80);
    const currentTrusted = await readTrusted();
    const isCurrent = Boolean(currentTrusted && currentTrusted.id === targetId);
    if (env.SECURITY_KV && state.trustedDevices[targetId]) {
      delete state.trustedDevices[targetId];
      await saveSecurityState(env, state);
    }
    const outCookies = isCurrent ? [buildCookieHeader(TRUSTED_DEVICE_COOKIE_NAME, '', 0)] : [];
    return jsonResponse(request, { ok: true, revokedCurrent: isCurrent }, 200, outCookies);
  }

  // POST /api/security/recovery-email
  if (pathname === '/api/security/recovery-email' && method === 'POST') {
    const sess = await requireUnlockedAdmin();
    if (!sess) return jsonResponse(request, { error: 'Administrator verification required.' }, 403);
    if (!env.SECURITY_KV) {
      return jsonResponse(
        request,
        { error: 'Saving a custom recovery email on Cloudflare requires a SECURITY_KV binding.' },
        503,
      );
    }
    const parsedBody = await readJsonBody(request);
    if (parsedBody.tooLarge) return jsonResponse(request, { error: 'Request payload is too large.' }, 413);
    const body = parsedBody.data;
    const email = sanitizeText(body.email, 160).toLowerCase();
    if (!isValidEmail(email)) {
      return jsonResponse(request, { error: 'Please enter a valid recovery email address.' }, 400);
    }
    state.recoveryEmail = email;
    await saveSecurityState(env, state);
    logSecurityEvent('recovery_email_updated', sess.email, email);
    return jsonResponse(request, { ok: true, recoveryEmail: email });
  }

  // POST /api/security/backup-admins
  if (pathname === '/api/security/backup-admins' && method === 'POST') {
    const sess = await requireUnlockedAdmin();
    if (!sess) return jsonResponse(request, { error: 'Administrator verification required.' }, 403);
    if (!env.SECURITY_KV) {
      return jsonResponse(
        request,
        { error: 'Managing backup admins on Cloudflare requires a SECURITY_KV binding.' },
        503,
      );
    }
    const parsedBody = await readJsonBody(request);
    if (parsedBody.tooLarge) return jsonResponse(request, { error: 'Request payload is too large.' }, 413);
    const body = parsedBody.data;
    const email = sanitizeText(body.email, 160).toLowerCase();
    const label = sanitizeText(body.label, 120) || 'Backup Admin';
    const role = body.role === 'moderator' ? 'moderator' : 'backup_admin';
    if (!isValidEmail(email)) {
      return jsonResponse(request, { error: 'Please enter a valid Google email address.' }, 400);
    }
    if (email === getPrimaryAdminEmail(env)) {
      return jsonResponse(request, { error: 'This is already the primary Administrator account.' }, 400);
    }
    state.backupAdmins = state.backupAdmins.filter((b) => b.email !== email);
    state.backupAdmins.push({
      email,
      label,
      role,
      addedAt: new Date().toISOString(),
      addedBy: sess.email,
    });
    await saveSecurityState(env, state);
    logSecurityEvent('backup_admin_added', sess.email, `${email} (${role})`);
    return jsonResponse(request, { ok: true, backupAdmins: state.backupAdmins });
  }

  // DELETE /api/security/backup-admins/:email
  if (pathname.startsWith('/api/security/backup-admins/') && method === 'DELETE') {
    const sess = await requireUnlockedAdmin();
    if (!sess) return jsonResponse(request, { error: 'Administrator verification required.' }, 403);
    const targetEmail = decodeURIComponent(pathname.split('/').pop() || '').trim().toLowerCase();
    state.backupAdmins = state.backupAdmins.filter((b) => b.email !== targetEmail);
    for (const [id, dev] of Object.entries(state.trustedDevices)) {
      if (dev.email.toLowerCase() === targetEmail) delete state.trustedDevices[id];
    }
    await saveSecurityState(env, state);
    logSecurityEvent('backup_admin_removed', sess.email, targetEmail);
    return jsonResponse(request, { ok: true, backupAdmins: state.backupAdmins });
  }

  // POST /api/security/passcode/request-reset
  if (pathname === '/api/security/passcode/request-reset' && method === 'POST') {
    const parsedBody = await readJsonBody(request);
    if (parsedBody.tooLarge) return jsonResponse(request, { error: 'Request payload is too large.' }, 413);
    const body = parsedBody.data;
    const email = sanitizeText(body.email, 160).toLowerCase();
    if (!isValidEmail(email)) {
      return jsonResponse(request, { error: 'Please enter a valid recovery email address.' }, 400);
    }
    return jsonResponse(request, {
      ok: true,
      message:
        'If that email matches your saved recovery email, please update ADMIN_PASSCODE in Cloudflare Worker Secrets for immediate recovery.',
    });
  }

  // POST /api/public/admissions-guard
  if (pathname === '/api/public/admissions-guard' && method === 'POST') {
    const parsedBody = await readJsonBody(request);
    if (parsedBody.tooLarge) return jsonResponse(request, { error: 'Request payload is too large.' }, 413);
    const body = parsedBody.data;
    const honeypot = typeof body.website === 'string' ? body.website.trim() : '';
    if (honeypot.length > 0) {
      return jsonResponse(request, { error: 'Submission rejected.' }, 400);
    }
    return jsonResponse(request, { ok: true });
  }

  // POST /api/uploads/photo
  if (pathname === '/api/uploads/photo' && method === 'POST') {
    const verified = await verifyFirebaseBearer(request);
    const sess = await readSession();
    if (verified && sess && verified.uid !== sess.uid) {
      return jsonResponse(request, { error: 'Session mismatch. Please sign in again.' }, 403);
    }
    if (!verified && !sess) {
      return jsonResponse(request, { error: 'Please sign in before uploading a photo.' }, 401);
    }
    if (!env.UPLOADS_R2) {
      return jsonResponse(
        request,
        { error: 'Photo storage is not configured on Cloudflare yet. Bind an R2 bucket as UPLOADS_R2.' },
        503,
      );
    }

    const parsedBody = await readJsonBody(request, MAX_UPLOAD_BODY_BYTES);
    if (parsedBody.tooLarge) {
      return jsonResponse(request, { error: 'Photo exceeds the 2 MB maximum size limit.' }, 413);
    }
    const body = parsedBody.data;
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
    const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
      return jsonResponse(request, { error: 'Only JPEG, PNG, and WebP photos are allowed.' }, 400);
    }
    const prefix = `data:${mimeType};base64,`;
    if (!dataUrl.startsWith(prefix)) {
      return jsonResponse(request, { error: 'Invalid image format.' }, 400);
    }
    let rawBytes: Uint8Array;
    try {
      rawBytes = Uint8Array.from(atob(dataUrl.slice(prefix.length)), (c) => c.charCodeAt(0));
    } catch {
      return jsonResponse(request, { error: 'Invalid image encoding.' }, 400);
    }
    if (rawBytes.length === 0) {
      return jsonResponse(request, { error: 'Uploaded image is empty.' }, 400);
    }
    if (rawBytes.length > MAX_IMAGE_BYTES) {
      return jsonResponse(request, { error: 'Photo exceeds the 2 MB maximum size limit.' }, 413);
    }
    const ext = verifyImageMagicBytes(rawBytes, mimeType);
    if (!ext) {
      return jsonResponse(request, { error: 'The selected file is not a valid photo.' }, 400);
    }
    const filename = `${crypto.randomUUID()}.${ext}`;
    await env.UPLOADS_R2.put(filename, rawBytes, { httpMetadata: { contentType: mimeType } });
    return jsonResponse(request, { url: `/api/uploads/${filename}`, sizeBytes: rawBytes.length });
  }

  // GET /api/uploads/:filename
  if (pathname.startsWith('/api/uploads/') && method === 'GET') {
    const filename = pathname.slice('/api/uploads/'.length);
    if (!/^[a-f0-9\-]{36}\.(jpg|png|webp)$/.test(filename) || !env.UPLOADS_R2) {
      return new Response('Not found', { status: 404 });
    }
    const obj = await env.UPLOADS_R2.get(filename);
    if (!obj || !obj.body) return new Response('Not found', { status: 404 });
    return new Response(obj.body, {
      status: 200,
      headers: {
        'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  }

  return jsonResponse(request, { error: 'API route not found.' }, 404);
}

function applyAssetSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', WORKER_CSP);
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env, url);
    }
    const assetResponse = await env.ASSETS.fetch(request);
    return applyAssetSecurityHeaders(assetResponse);
  },
};
