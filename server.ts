import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';

// Load Firebase project ID strictly for IAM-free ID token verification
const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as {
  projectId: string;
};

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAdminAuth(adminApp);

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const SECURITY_STORE_PATH = path.resolve(DATA_DIR, 'security_store.json');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIE_NAME = 'cha_session';
const TRUSTED_DEVICE_COOKIE_NAME = 'cha_admin_trusted';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const TRUSTED_DEVICE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const COOKIE_SIGNING_KEY =
  process.env.SESSION_SECRET?.trim() ||
  process.env.SESSION_SIGNING_SECRET?.trim() ||
  crypto.randomBytes(32).toString('hex');
const IS_PROD = process.env.NODE_ENV === 'production';
const COOKIE_SAMESITE_ATTR = IS_PROD ? 'SameSite=Strict' : 'SameSite=None; Partitioned';
const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB strict cap
const MAX_PASSCODE_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const PRIMARY_ADMIN_EMAIL = (process.env.PRIMARY_ADMIN_EMAIL || 'templesylvester4all@gmail.com').trim().toLowerCase();
const MAX_AUDIT_ENTRIES = 200;

interface SecurityAuditEntry {
  at: string;
  action: string;
  actorEmail: string;
  detail?: string;
}

interface BackupAdminRecord {
  email: string;
  label: string;
  role: 'backup_admin' | 'moderator';
  addedAt: string;
  addedBy: string;
}

interface SessionRecord {
  tokenHash: string;
  uid: string;
  email: string;
  role: 'admin' | 'teacher' | 'student' | 'parent';
  adminUnlocked: boolean;
  createdAt: number;
  expiresAt: number;
}

interface TrustedDeviceRecord {
  id: string;
  tokenHash: string;
  uid: string;
  email: string;
  deviceLabel: string;
  passcodeVersion: number;
  createdAt: number;
  lastUsedAt: number;
  expiresAt: number;
}

interface SecurityStore {
  passcodeHash: string;
  passcodeSalt: string;
  passcodeVersion: number;
  recoveryEmail: string;
  backupAdmins: BackupAdminRecord[];
  sessions: Record<string, SessionRecord>;
  trustedDevices: Record<string, TrustedDeviceRecord>;
  failedPasscodes: Record<string, { count: number; lockedUntil: number }>;
  resetTokenHash?: string;
  resetTokenSalt?: string;
  resetTokenExpiresAt?: number;
  auditLog?: SecurityAuditEntry[];
}

function hashSecret(value: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(value, salt, 64).toString('hex');
  return { hash, salt };
}

function verifySecret(value: string, storedHash: string, storedSalt: string): boolean {
  const candidate = crypto.scryptSync(value, storedSalt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function loadSecurityStore(): SecurityStore {
  if (fs.existsSync(SECURITY_STORE_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(SECURITY_STORE_PATH, 'utf-8')) as SecurityStore;
      // Backward-compatible defaults for newly added security fields
      if (typeof parsed.passcodeVersion !== 'number' || !Number.isFinite(parsed.passcodeVersion)) {
        parsed.passcodeVersion = 1;
      }
      if (!parsed.trustedDevices || typeof parsed.trustedDevices !== 'object') {
        parsed.trustedDevices = {};
      }
      if (!parsed.sessions || typeof parsed.sessions !== 'object') {
        parsed.sessions = {};
      }
      // Purge expired sessions & trusted devices
      const now = Date.now();
      for (const [k, s] of Object.entries(parsed.sessions)) {
        if (!s || s.expiresAt <= now) delete parsed.sessions[k];
      }
      for (const [k, d] of Object.entries(parsed.trustedDevices)) {
        if (!d || d.expiresAt <= now || d.passcodeVersion !== parsed.passcodeVersion) {
          delete parsed.trustedDevices[k];
        }
      }
      return parsed;
    } catch {
      // fall through to recreate clean store
    }
  }
  const store: SecurityStore = {
    passcodeHash: '',
    passcodeSalt: '',
    passcodeVersion: 1,
    recoveryEmail: PRIMARY_ADMIN_EMAIL,
    backupAdmins: [],
    sessions: {},
    trustedDevices: {},
    failedPasscodes: {},
    auditLog: [],
  };
  saveSecurityStore(store);
  return store;
}

function saveSecurityStore(store: SecurityStore) {
  const tmpPath = `${SECURITY_STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmpPath, SECURITY_STORE_PATH);
}

const securityStore = loadSecurityStore();

function recordSecurityAudit(action: string, actorEmail: string, detail?: string) {
  if (!Array.isArray(securityStore.auditLog)) {
    securityStore.auditLog = [];
  }
  securityStore.auditLog.unshift({
    at: new Date().toISOString(),
    action: sanitizeText(action, 80),
    actorEmail: sanitizeText(actorEmail, 160).toLowerCase(),
    ...(detail ? { detail: sanitizeText(detail, 240) } : {}),
  });
  if (securityStore.auditLog.length > MAX_AUDIT_ENTRIES) {
    securityStore.auditLog.length = MAX_AUDIT_ENTRIES;
  }
}

function needsPasscodeSetup(): boolean {
  if (process.env.ADMIN_PASSCODE?.trim()) return false;
  return !securityStore.passcodeHash || !securityStore.passcodeSalt;
}

function isAuthorizedAdminEmail(email: string): boolean {
  const lower = email.trim().toLowerCase();
  if (lower === PRIMARY_ADMIN_EMAIL) return true;
  return securityStore.backupAdmins.some((b) => b.email.toLowerCase() === lower);
}

function verifyAdminPasscodeValue(candidate: string): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    const a = Buffer.from(candidate);
    const b = Buffer.from(envPass);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
  if (!securityStore.passcodeHash || !securityStore.passcodeSalt) return false;
  return verifySecret(candidate, securityStore.passcodeHash, securityStore.passcodeSalt);
}

function summarizeDevice(userAgent: string | undefined): string {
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

function signCookieValue(rawToken: string): string {
  const sig = crypto.createHmac('sha256', COOKIE_SIGNING_KEY).update(rawToken).digest('base64url');
  return `${rawToken}.${sig}`;
}

function verifySignedCookieValue(cookieVal: unknown): string | null {
  if (typeof cookieVal !== 'string') return null;
  const dotIdx = cookieVal.indexOf('.');
  if (dotIdx <= 10 || dotIdx >= cookieVal.length - 10) return null;
  const rawToken = cookieVal.slice(0, dotIdx);
  const receivedSig = cookieVal.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', COOKIE_SIGNING_KEY)
    .update(rawToken)
    .digest('base64url');
  const a = Buffer.from(receivedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return rawToken;
}

function emitSessionCookie(res: Response, rawToken: string) {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; Secure; ${COOKIE_SAMESITE_ATTR}; Max-Age=${maxAgeSec}`,
  );
}

function clearSessionCookie(res: Response) {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; ${COOKIE_SAMESITE_ATTR}; Max-Age=0`,
  );
}

function emitTrustedDeviceCookie(res: Response, rawToken: string) {
  const maxAgeSec = Math.floor(TRUSTED_DEVICE_TTL_MS / 1000);
  const signedVal = signCookieValue(rawToken);
  res.append(
    'Set-Cookie',
    `${TRUSTED_DEVICE_COOKIE_NAME}=${encodeURIComponent(signedVal)}; Path=/; HttpOnly; Secure; ${COOKIE_SAMESITE_ATTR}; Max-Age=${maxAgeSec}`,
  );
}

function clearTrustedDeviceCookie(res: Response) {
  res.append(
    'Set-Cookie',
    `${TRUSTED_DEVICE_COOKIE_NAME}=; Path=/; HttpOnly; Secure; ${COOKIE_SAMESITE_ATTR}; Max-Age=0`,
  );
}

function getTrustedTokenHashFromReq(req: Request): string | null {
  const rawToken = verifySignedCookieValue(req.cookies?.[TRUSTED_DEVICE_COOKIE_NAME]);
  if (!rawToken) return null;
  return sha256(rawToken);
}

function getValidTrustedDevice(
  req: Request,
  uid: string,
  email: string,
): TrustedDeviceRecord | null {
  const tokenHash = getTrustedTokenHashFromReq(req);
  if (!tokenHash) return null;
  const rec = securityStore.trustedDevices[tokenHash];
  if (!rec) return null;
  const now = Date.now();
  if (
    rec.expiresAt <= now ||
    rec.passcodeVersion !== securityStore.passcodeVersion ||
    rec.uid !== uid ||
    rec.email.toLowerCase() !== email.toLowerCase() ||
    !isAuthorizedAdminEmail(rec.email)
  ) {
    delete securityStore.trustedDevices[tokenHash];
    saveSecurityStore(securityStore);
    return null;
  }
  return rec;
}

function getSessionFromReq(req: Request): SessionRecord | null {
  const raw = req.cookies?.[SESSION_COOKIE_NAME];
  if (!raw || typeof raw !== 'string') return null;
  const hash = sha256(raw);
  const sess = securityStore.sessions[hash];
  if (!sess) return null;
  if (Date.now() > sess.expiresAt) {
    delete securityStore.sessions[hash];
    saveSecurityStore(securityStore);
    return null;
  }
  return sess;
}

// In-memory rate limiter for DDoS & bot protection
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimit(keyPrefix: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || 'local';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    let bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    next();
  };
}

// Periodic cleanup of expired rate buckets, sessions, and trusted devices
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of rateBuckets.entries()) {
    if (now > b.resetAt) rateBuckets.delete(k);
  }
  let changed = false;
  for (const [k, s] of Object.entries(securityStore.sessions)) {
    if (!s || s.expiresAt <= now) {
      delete securityStore.sessions[k];
      changed = true;
    }
  }
  for (const [k, d] of Object.entries(securityStore.trustedDevices)) {
    if (!d || d.expiresAt <= now || d.passcodeVersion !== securityStore.passcodeVersion) {
      delete securityStore.trustedDevices[k];
      changed = true;
    }
  }
  if (changed) saveSecurityStore(securityStore);
}, 5 * 60 * 1000).unref();

// CSRF guard for mutating requests
function csrfCheck(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }
  const xrw = req.headers['x-requested-with'];
  if (xrw === 'CedarHeightsWeb') {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // fall through to reject
    }
  }
  res.status(403).json({ error: 'Request blocked for security reasons. Please refresh the page.' });
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F<>]/g, '').trim().slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return email.length >= 5 && email.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Verify Firebase Google ID token (NO IAM required!)
async function verifyFirebaseBearer(req: Request): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  if (!token) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email) return null;
    return {
      uid: decoded.uid,
      email: decoded.email.toLowerCase(),
      emailVerified: Boolean(decoded.email_verified),
    };
  } catch {
    return null;
  }
}

function verifyImageMagicBytes(buf: Buffer, mimeType: string): 'jpg' | 'png' | 'webp' | null {
  if (mimeType === 'image/jpeg') {
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
    return null;
  }
  if (mimeType === 'image/png') {
    if (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return 'png';
    }
    return null;
  }
  if (mimeType === 'image/webp') {
    if (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'webp';
    }
    return null;
  }
  return null;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Hardened security headers (CSP + clickjacking guard; allows AI Studio iframe only in dev)
  const frameAncestors = IS_PROD
    ? "frame-ancestors 'none'"
    : "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.run.app";
  const cspDirectives = [
    "default-src 'self'",
    `script-src 'self' ${IS_PROD ? '' : "'unsafe-inline' 'unsafe-eval' "}https://apis.google.com https://www.gstatic.com https://*.firebaseapp.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    `connect-src 'self' ${IS_PROD ? '' : 'ws: wss: '}https://*.googleapis.com wss://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://*.google.com https://*.gstatic.com`,
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://apis.google.com https://*.google.com",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    frameAncestors,
  ].join('; ');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Content-Security-Policy', cspDirectives);
    if (IS_PROD) {
      res.setHeader('X-Frame-Options', 'DENY');
    }
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(cookieParser());
  // Dedicated larger body limit strictly for base64-encoded 2MB photo uploads
  app.use('/api/uploads/photo', express.json({ limit: '3.2mb' }));
  // Tight 64 KB limit for all other API JSON endpoints
  app.use(express.json({ limit: '64kb' }));
  app.use('/api', rateLimit('api', 180, 60 * 1000));
  app.use('/api', csrfCheck);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Check active 30-day session cookie
  app.get('/api/session/check', (req, res) => {
    const sess = getSessionFromReq(req);
    if (!sess) {
      clearSessionCookie(res);
      res.json({ active: false });
      return;
    }
    res.json({
      active: true,
      uid: sess.uid,
      email: sess.email,
      role: sess.role,
      adminUnlocked: sess.adminUnlocked,
      passcodeSetupRequired: sess.role === 'admin' ? needsPasscodeSetup() : false,
      expiresAt: new Date(sess.expiresAt).toISOString(),
    });
  });

  // Establish 30-day persistent cookie after verified Google Sign-In
  app.post('/api/session/establish', rateLimit('auth', 25, 60 * 1000), async (req, res) => {
    const verified = await verifyFirebaseBearer(req);
    if (!verified || !verified.emailVerified) {
      res.status(401).json({ error: 'Sign-in could not be completed. Please try again.' });
      return;
    }

    const requestedRole = sanitizeText(req.body?.role, 20) as 'admin' | 'teacher' | 'student' | 'parent';
    if (!['admin', 'teacher', 'student', 'parent'].includes(requestedRole)) {
      res.status(400).json({ error: 'Invalid portal selection.' });
      return;
    }

    if (requestedRole === 'admin' && !isAuthorizedAdminEmail(verified.email)) {
      res.status(403).json({
        error: 'Unable to sign in. Please contact the school administrator.',
      });
      return;
    }

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256(rawToken);
    const now = Date.now();
    let adminUnlocked = false;
    let trustedDeviceUsed = false;

    // Strictly Admin-only: honor valid 30-day trusted device cookie after Google Sign-In
    if (requestedRole === 'admin') {
      const trusted = getValidTrustedDevice(req, verified.uid, verified.email);
      if (trusted) {
        trusted.lastUsedAt = now;
        securityStore.trustedDevices[trusted.tokenHash] = trusted;
        adminUnlocked = true;
        trustedDeviceUsed = true;
      } else if (req.cookies?.[TRUSTED_DEVICE_COOKIE_NAME]) {
        // Invalid, expired, revoked, or passcode-changed cookie — clear immediately
        clearTrustedDeviceCookie(res);
      }
    }

    const record: SessionRecord = {
      tokenHash,
      uid: verified.uid,
      email: verified.email,
      role: requestedRole,
      adminUnlocked,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    };
    securityStore.sessions[tokenHash] = record;
    if (requestedRole === 'admin') {
      recordSecurityAudit(
        trustedDeviceUsed ? 'admin_signin_trusted_device' : 'admin_signin_google',
        verified.email,
      );
    }
    saveSecurityStore(securityStore);
    emitSessionCookie(res, rawToken);

    res.json({
      ok: true,
      role: record.role,
      adminUnlocked: record.adminUnlocked,
      trustedDeviceUsed,
      passcodeSetupRequired: requestedRole === 'admin' ? needsPasscodeSetup() : false,
      expiresAt: new Date(record.expiresAt).toISOString(),
    });
  });

  // Sign out and clear session cookie (and revoke current Admin trusted device cookie!)
  app.post('/api/session/logout', (req, res) => {
    let changed = false;
    const raw = req.cookies?.[SESSION_COOKIE_NAME];
    if (raw && typeof raw === 'string') {
      delete securityStore.sessions[sha256(raw)];
      changed = true;
    }
    const trustedHash = getTrustedTokenHashFromReq(req);
    if (trustedHash && securityStore.trustedDevices[trustedHash]) {
      delete securityStore.trustedDevices[trustedHash];
      changed = true;
    }
    if (changed) saveSecurityStore(securityStore);
    clearSessionCookie(res);
    clearTrustedDeviceCookie(res);
    res.json({ ok: true });
  });

  // First-run Admin Passcode Setup (only when no passcode or ADMIN_PASSCODE env override exists)
  app.post('/api/admin-security/setup-passcode', rateLimit('passcode-setup', 10, 60 * 1000), async (req, res) => {
    const verified = await verifyFirebaseBearer(req);
    if (!verified || !verified.emailVerified || !isAuthorizedAdminEmail(verified.email)) {
      res.status(403).json({ error: 'Authorized administrator sign-in required.' });
      return;
    }
    if (!needsPasscodeSetup()) {
      res.status(409).json({ error: 'Admin passcode is already configured.' });
      return;
    }
    const newPass = typeof req.body?.newPasscode === 'string' ? req.body.newPasscode.trim() : '';
    if (newPass.length < 8 || newPass.length > 64) {
      res.status(400).json({ error: 'Passcode must be between 8 and 64 characters.' });
      return;
    }

    const hashed = hashSecret(newPass);
    const now = Date.now();
    securityStore.passcodeHash = hashed.hash;
    securityStore.passcodeSalt = hashed.salt;
    securityStore.passcodeVersion = (securityStore.passcodeVersion || 1) + 1;
    securityStore.trustedDevices = {};

    // Rotate caller session token upon elevation
    const existingSess = getSessionFromReq(req);
    if (existingSess) delete securityStore.sessions[existingSess.tokenHash];
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256(rawToken);
    const targetSess: SessionRecord = {
      tokenHash,
      uid: verified.uid,
      email: verified.email,
      role: 'admin',
      adminUnlocked: true,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    };
    securityStore.sessions[tokenHash] = targetSess;
    emitSessionCookie(res, rawToken);

    const rememberDevice = req.body?.rememberDevice === true;
    if (rememberDevice) {
      const rawTrusted = crypto.randomBytes(32).toString('base64url');
      const trustedHash = sha256(rawTrusted);
      securityStore.trustedDevices[trustedHash] = {
        id: crypto.randomUUID(),
        tokenHash: trustedHash,
        uid: verified.uid,
        email: verified.email,
        deviceLabel: summarizeDevice(req.headers['user-agent']),
        passcodeVersion: securityStore.passcodeVersion,
        createdAt: now,
        lastUsedAt: now,
        expiresAt: now + TRUSTED_DEVICE_TTL_MS,
      };
      emitTrustedDeviceCookie(res, rawTrusted);
    }

    recordSecurityAudit('admin_passcode_initialized', verified.email);
    saveSecurityStore(securityStore);
    res.json({
      ok: true,
      adminUnlocked: true,
      expiresAt: new Date(targetSess.expiresAt).toISOString(),
    });
  });

  // Layer 2 Admin Passcode Verification with Brute-Force Protection
  app.post('/api/admin-security/verify-passcode', rateLimit('passcode', 15, 60 * 1000), async (req, res) => {
    const verified = await verifyFirebaseBearer(req);
    const sess = getSessionFromReq(req);
    if (verified && sess && (verified.uid !== sess.uid || verified.email !== sess.email)) {
      res.status(403).json({ error: 'Session mismatch. Please sign in again.' });
      return;
    }
    const email = verified?.email || sess?.email;
    const uid = verified?.uid || sess?.uid;

    if (!email || !uid || !isAuthorizedAdminEmail(email)) {
      res.status(403).json({ error: 'Unable to continue.' });
      return;
    }

    if (needsPasscodeSetup()) {
      res.status(409).json({
        error: 'Initial admin passcode setup is required.',
        passcodeSetupRequired: true,
      });
      return;
    }

    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || 'local';
    const attemptKey = `${email}:${ip}`;
    const now = Date.now();
    const attempt = securityStore.failedPasscodes[attemptKey] || { count: 0, lockedUntil: 0 };

    if (attempt.lockedUntil > now) {
      const minutesLeft = Math.ceil((attempt.lockedUntil - now) / 60000);
      res.status(429).json({
        error: `Too many attempts. Please wait ${minutesLeft} minute(s) and try again.`,
        lockedUntil: attempt.lockedUntil,
      });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode || !verifyAdminPasscodeValue(passcode)) {
      attempt.count += 1;
      if (attempt.count >= MAX_PASSCODE_ATTEMPTS) {
        attempt.lockedUntil = now + LOCKOUT_DURATION_MS;
        attempt.count = 0;
        securityStore.failedPasscodes[attemptKey] = attempt;
        recordSecurityAudit('admin_passcode_lockout', email);
        saveSecurityStore(securityStore);
        res.status(429).json({
          error: 'Too many attempts. Please try again later.',
          lockedUntil: attempt.lockedUntil,
        });
        return;
      }
      securityStore.failedPasscodes[attemptKey] = attempt;
      recordSecurityAudit('admin_passcode_failed', email, `attempt=${attempt.count}`);
      saveSecurityStore(securityStore);
      res.status(401).json({
        error: 'Incorrect details. Please try again.',
      });
      return;
    }

    // Success — reset failed attempts and ALWAYS rotate session token on privilege elevation
    delete securityStore.failedPasscodes[attemptKey];
    if (sess) {
      delete securityStore.sessions[sess.tokenHash];
    }
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256(rawToken);
    const targetSess: SessionRecord = {
      tokenHash,
      uid,
      email,
      role: 'admin',
      adminUnlocked: true,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    };
    securityStore.sessions[tokenHash] = targetSess;
    emitSessionCookie(res, rawToken);

    // Handle optional 30-day Admin-only "Remember this device" trusted cookie
    const rememberDevice = req.body?.rememberDevice === true;
    const existingTrustedHash = getTrustedTokenHashFromReq(req);
    if (existingTrustedHash && securityStore.trustedDevices[existingTrustedHash]) {
      delete securityStore.trustedDevices[existingTrustedHash];
    }

    if (rememberDevice) {
      const rawTrusted = crypto.randomBytes(32).toString('base64url');
      const trustedHash = sha256(rawTrusted);
      securityStore.trustedDevices[trustedHash] = {
        id: crypto.randomUUID(),
        tokenHash: trustedHash,
        uid,
        email,
        deviceLabel: summarizeDevice(req.headers['user-agent']),
        passcodeVersion: securityStore.passcodeVersion,
        createdAt: now,
        lastUsedAt: now,
        expiresAt: now + TRUSTED_DEVICE_TTL_MS,
      };
      emitTrustedDeviceCookie(res, rawTrusted);
    } else {
      clearTrustedDeviceCookie(res);
    }

    recordSecurityAudit(
      'admin_unlocked',
      email,
      rememberDevice ? 'remember_device=true' : 'remember_device=false',
    );
    saveSecurityStore(securityStore);

    res.json({
      ok: true,
      adminUnlocked: true,
      rememberDevice,
      expiresAt: new Date(targetSess.expiresAt).toISOString(),
    });
  });

  // Require unlocked Admin session helper (prevents credential mixing between cookie & bearer token)
  async function requireUnlockedAdmin(req: Request, res: Response): Promise<SessionRecord | null> {
    const sess = getSessionFromReq(req);
    const verified = await verifyFirebaseBearer(req);
    if (verified && sess && (verified.uid !== sess.uid || verified.email !== sess.email)) {
      res.status(403).json({ error: 'Session mismatch. Please sign in again.' });
      return null;
    }
    const email = verified?.email || sess?.email;
    if (!sess || sess.role !== 'admin' || !sess.adminUnlocked || !email || !isAuthorizedAdminEmail(email)) {
      res.status(403).json({ error: 'Administrator verification required.' });
      return null;
    }
    return sess;
  }

  // Get Admin security settings (never exposes raw device tokens or hashes)
  app.get('/api/security/settings', async (req, res) => {
    const sess = await requireUnlockedAdmin(req, res);
    if (!sess) return;
    const currentTrustedHash = getTrustedTokenHashFromReq(req);
    const now = Date.now();
    const trustedDevices = Object.values(securityStore.trustedDevices)
      .filter((d) => d && d.expiresAt > now && d.passcodeVersion === securityStore.passcodeVersion)
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
      .map((d) => ({
        id: d.id,
        deviceLabel: d.deviceLabel,
        email: d.email,
        createdAt: new Date(d.createdAt).toISOString(),
        lastUsedAt: new Date(d.lastUsedAt).toISOString(),
        expiresAt: new Date(d.expiresAt).toISOString(),
        isCurrent: Boolean(currentTrustedHash && d.tokenHash === currentTrustedHash),
      }));

    res.json({
      primaryAdminEmail: PRIMARY_ADMIN_EMAIL,
      recoveryEmail: securityStore.recoveryEmail,
      passcodeEnvOverride: Boolean(process.env.ADMIN_PASSCODE?.trim()),
      backupAdmins: securityStore.backupAdmins.map((b) => ({
        email: b.email,
        label: b.label,
        role: b.role,
        addedAt: b.addedAt,
      })),
      trustedDevices,
      auditLog: (securityStore.auditLog || []).slice(0, 50),
      sessionExpiresAt: new Date(sess.expiresAt).toISOString(),
    });
  });

  // Change Admin passcode (automatically revokes ALL other Admin sessions and ALL remembered devices!)
  app.post('/api/security/passcode/change', async (req, res) => {
    const sess = await requireUnlockedAdmin(req, res);
    if (!sess) return;
    if (process.env.ADMIN_PASSCODE?.trim()) {
      res.status(400).json({ error: 'Your passcode is currently locked by server settings.' });
      return;
    }
    const current = typeof req.body?.currentPasscode === 'string' ? req.body.currentPasscode.trim() : '';
    const nextPass = typeof req.body?.newPasscode === 'string' ? req.body.newPasscode.trim() : '';
    if (!verifyAdminPasscodeValue(current)) {
      res.status(401).json({ error: 'Current passcode is incorrect.' });
      return;
    }
    if (nextPass.length < 8 || nextPass.length > 64) {
      res.status(400).json({ error: 'New passcode must be between 8 and 64 characters.' });
      return;
    }
    const hashed = hashSecret(nextPass);
    const now = Date.now();
    securityStore.passcodeHash = hashed.hash;
    securityStore.passcodeSalt = hashed.salt;
    securityStore.passcodeVersion = (securityStore.passcodeVersion || 1) + 1;
    securityStore.trustedDevices = {};
    // Revoke all other active Admin sessions and rotate caller session
    for (const [hash, rec] of Object.entries(securityStore.sessions)) {
      if (rec.role === 'admin') delete securityStore.sessions[hash];
    }
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const newHash = sha256(rawToken);
    securityStore.sessions[newHash] = {
      tokenHash: newHash,
      uid: sess.uid,
      email: sess.email,
      role: 'admin',
      adminUnlocked: true,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    };
    recordSecurityAudit('admin_passcode_changed', sess.email);
    saveSecurityStore(securityStore);
    emitSessionCookie(res, rawToken);
    clearTrustedDeviceCookie(res);
    res.json({
      ok: true,
      message: 'Admin passcode updated. All other sessions and remembered devices have been revoked.',
    });
  });

  // Revoke a single remembered Admin device
  app.delete('/api/security/trusted-devices/:id', async (req, res) => {
    const sess = await requireUnlockedAdmin(req, res);
    if (!sess) return;
    const targetId = sanitizeText(req.params.id, 80);
    const currentTrustedHash = getTrustedTokenHashFromReq(req);
    let removedCurrent = false;
    let found = false;
    for (const [hash, rec] of Object.entries(securityStore.trustedDevices)) {
      if (rec.id === targetId) {
        if (currentTrustedHash && hash === currentTrustedHash) removedCurrent = true;
        delete securityStore.trustedDevices[hash];
        found = true;
        break;
      }
    }
    if (!found) {
      res.status(404).json({ error: 'Trusted device not found.' });
      return;
    }
    recordSecurityAudit('trusted_device_revoked', sess.email, targetId);
    saveSecurityStore(securityStore);
    if (removedCurrent) clearTrustedDeviceCookie(res);
    res.json({ ok: true, revokedCurrent: removedCurrent });
  });

  // Revoke ALL remembered Admin devices
  app.post('/api/security/trusted-devices/revoke-all', async (req, res) => {
    const sess = await requireUnlockedAdmin(req, res);
    if (!sess) return;
    securityStore.trustedDevices = {};
    recordSecurityAudit('trusted_devices_revoked_all', sess.email);
    saveSecurityStore(securityStore);
    clearTrustedDeviceCookie(res);
    res.json({ ok: true, message: 'All remembered admin devices have been revoked.' });
  });

  // Update recovery email
  app.post('/api/security/recovery-email', async (req, res) => {
    const sess = await requireUnlockedAdmin(req, res);
    if (!sess) return;
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid recovery email address.' });
      return;
    }
    securityStore.recoveryEmail = email;
    recordSecurityAudit('recovery_email_updated', sess.email, email);
    saveSecurityStore(securityStore);
    res.json({ ok: true, recoveryEmail: email });
  });

  // Add backup admin / moderator
  app.post('/api/security/backup-admins', async (req, res) => {
    const sess = await requireUnlockedAdmin(req, res);
    if (!sess) return;
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    const label = sanitizeText(req.body?.label, 120) || 'Backup Admin';
    const role = req.body?.role === 'moderator' ? 'moderator' : 'backup_admin';
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid Google email address.' });
      return;
    }
    if (email === PRIMARY_ADMIN_EMAIL) {
      res.status(400).json({ error: 'This is already the primary Administrator account.' });
      return;
    }
    securityStore.backupAdmins = securityStore.backupAdmins.filter((b) => b.email !== email);
    securityStore.backupAdmins.push({
      email,
      label,
      role,
      addedAt: new Date().toISOString(),
      addedBy: sess.email,
    });
    recordSecurityAudit('backup_admin_added', sess.email, `${email} (${role})`);
    saveSecurityStore(securityStore);
    res.json({ ok: true, backupAdmins: securityStore.backupAdmins });
  });

  // Remove backup admin / moderator (also revokes their active sessions & trusted devices)
  app.delete('/api/security/backup-admins/:email', async (req, res) => {
    const sess = await requireUnlockedAdmin(req, res);
    if (!sess) return;
    const targetEmail = decodeURIComponent(req.params.email || '').trim().toLowerCase();
    securityStore.backupAdmins = securityStore.backupAdmins.filter((b) => b.email !== targetEmail);
    for (const [k, s] of Object.entries(securityStore.sessions)) {
      if (s.email.toLowerCase() === targetEmail) delete securityStore.sessions[k];
    }
    for (const [k, d] of Object.entries(securityStore.trustedDevices)) {
      if (d.email.toLowerCase() === targetEmail) delete securityStore.trustedDevices[k];
    }
    recordSecurityAudit('backup_admin_removed', sess.email, targetEmail);
    saveSecurityStore(securityStore);
    res.json({ ok: true, backupAdmins: securityStore.backupAdmins });
  });

  // Request passcode recovery code (rate-limited, never exposes code to untrusted callers)
  app.post('/api/security/passcode/request-reset', rateLimit('reset', 5, 15 * 60 * 1000), (req, res) => {
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid recovery email address.' });
      return;
    }
    if (email === securityStore.recoveryEmail.toLowerCase()) {
      const code = crypto.randomInt(100000, 999999).toString();
      const hashed = hashSecret(code);
      securityStore.resetTokenHash = hashed.hash;
      securityStore.resetTokenSalt = hashed.salt;
      securityStore.resetTokenExpiresAt = Date.now() + 15 * 60 * 1000;
      saveSecurityStore(securityStore);
    }
    res.json({
      ok: true,
      message:
        'If that email matches your saved recovery email, a reset verification request has been logged. For immediate recovery, update ADMIN_PASSCODE in your hosting settings.',
    });
  });

  // Public Admissions Bot-Protection Guard (honeypot + rate limit)
  app.post('/api/public/admissions-guard', rateLimit('admissions', 10, 60 * 1000), (req, res) => {
    const honeypot = typeof req.body?.website === 'string' ? req.body.website.trim() : '';
    if (honeypot.length > 0) {
      res.status(400).json({ error: 'Submission rejected.' });
      return;
    }
    res.json({ ok: true });
  });

  // Hardened Image Upload (STRICT 2 MB max, MIME + magic-byte check, safe filename)
  app.post('/api/uploads/photo', rateLimit('upload', 15, 60 * 1000), async (req, res) => {
    const verified = await verifyFirebaseBearer(req);
    const sess = getSessionFromReq(req);
    if (verified && sess && verified.uid !== sess.uid) {
      res.status(403).json({ error: 'Session mismatch. Please sign in again.' });
      return;
    }
    if (!verified && !sess) {
      res.status(401).json({ error: 'Please sign in before uploading a photo.' });
      return;
    }

    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
      res.status(400).json({ error: 'Only JPEG, PNG, and WebP photos are allowed.' });
      return;
    }

    const prefix = `data:${mimeType};base64,`;
    if (!dataUrl.startsWith(prefix)) {
      res.status(400).json({ error: 'Invalid image format.' });
      return;
    }

    const base64Body = dataUrl.slice(prefix.length);
    const buffer = Buffer.from(base64Body, 'base64');

    if (buffer.length === 0) {
      res.status(400).json({ error: 'Uploaded image is empty.' });
      return;
    }
    if (buffer.length > MAX_IMAGE_BYTES) {
      res.status(413).json({ error: 'Photo exceeds the 2 MB maximum size limit.' });
      return;
    }

    const verifiedExt = verifyImageMagicBytes(buffer, mimeType);
    if (!verifiedExt) {
      res.status(400).json({ error: 'The selected file is not a valid photo.' });
      return;
    }

    const safeFilename = `${crypto.randomUUID()}.${verifiedExt}`;
    const targetPath = path.resolve(UPLOADS_DIR, safeFilename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload destination.' });
      return;
    }

    fs.writeFileSync(targetPath, buffer);
    res.json({ url: `/api/uploads/${safeFilename}`, sizeBytes: buffer.length });
  });

  // Safe uploaded image serving with strict confinement
  app.get('/api/uploads/:filename', (req, res) => {
    const name = req.params.filename || '';
    if (!/^[a-f0-9\-]{36}\.(jpg|png|webp)$/.test(name)) {
      res.status(404).end();
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, name);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).end();
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved);
  });

  // Vite middleware in dev / static dist in prod
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cedar Heights Academy running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
