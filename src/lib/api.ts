const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB strict cap
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'CedarHeightsWeb',
    ...((options.headers as Record<string, string>) || {}),
  };

  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    ...options,
    credentials: 'include', // Send & store 30-day browser session cookie
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Unable to complete request (${res.status}).`);
  }
  return data as T;
}

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return 'Please select a JPEG, PNG, or WebP photo.';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(2);
    return `Photo is too large (${mb} MB). Maximum allowed size is 2 MB.`;
  }
  return null;
}

export async function uploadProfilePhoto(file: File, idToken: string): Promise<string> {
  const validationError = validateImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const base64Data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result);
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });

  const res = await apiRequest<{ url: string }>('/api/uploads/photo', {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.type,
      dataUrl: base64Data,
    }),
  });
  return res.url;
}

export function formatNaira(amount: number): string {
  return `₦${Math.round(amount || 0).toLocaleString('en-NG')}`;
}

export function formatNigerianDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function isTermAutoLocked(term?: { status?: string; closingDate?: string } | null): boolean {
  if (!term) return false;
  if (term.status === 'locked' || term.status === 'closed') return true;
  if (!term.closingDate) return false;
  const end = new Date(`${term.closingDate}T23:59:59`);
  return !Number.isNaN(end.getTime()) && Date.now() > end.getTime();
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function calculateGrade(
  total: number,
  maxPossible: number,
  scale: Array<{ min: number; max: number; grade: string; remark: string }>,
): { grade: string; remark: string } {
  const pct = maxPossible > 0 ? (total / maxPossible) * 100 : 0;
  const match = scale.find((rule) => pct >= rule.min && pct <= rule.max);
  if (match) return { grade: match.grade, remark: match.remark };
  if (pct >= 75) return { grade: 'A', remark: 'Excellent' };
  if (pct >= 65) return { grade: 'B', remark: 'Very Good' };
  if (pct >= 50) return { grade: 'C', remark: 'Good' };
  if (pct >= 40) return { grade: 'D', remark: 'Fair' };
  return { grade: 'F', remark: 'Needs Support' };
}
