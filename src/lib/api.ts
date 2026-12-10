const rawBase = (import.meta.env.VITE_API_URL as string | undefined)?.trim() || '';
export const API_BASE_URL = rawBase.replace(/\/+$/, '');

// Session Bearer token kept strictly in JS memory (never stored in localStorage/sessionStorage)
let inMemoryAuthToken: string | null = null;
let inMemoryMediaToken: string | null = null;
let inMemoryAiModel: string | null = null;
let inMemoryAiMode: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token && token.trim() ? token.trim() : null;
}

export function setMediaToken(token: string | null): void {
  inMemoryMediaToken = token && token.trim() ? token.trim() : null;
}

export function setSelectedAiModelHeader(model: string | null): void {
  inMemoryAiModel = model && model.trim() ? model.trim() : null;
}

export function setSelectedAiModeHeader(mode: string | null): void {
  inMemoryAiMode = mode && mode.trim() ? mode.trim() : null;
}

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }
  if (inMemoryAiModel && inMemoryAiModel !== 'auto') {
    headers['X-AI-Model'] = inMemoryAiModel;
  }
  if (inMemoryAiMode) {
    headers['X-AI-Mode'] = inMemoryAiMode;
  }
  return headers;
}

export function apiUrl(path: string): string {
  if (!path) return API_BASE_URL || '';
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalized}` : normalized;
}

export function mediaUrl(path: string): string {
  const base = apiUrl(path);
  if (!base || !inMemoryMediaToken) return base;
  if (/[?&]mt=/.test(base)) return base;
  return `${base}${base.includes('?') ? '&' : '?'}mt=${encodeURIComponent(inMemoryMediaToken)}`;
}

export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const mergedHeaders = new Headers(init.headers);
  const authHdrs = getAuthHeaders();
  for (const [k, v] of Object.entries(authHdrs)) {
    if (!mergedHeaders.has(k)) {
      mergedHeaders.set(k, v);
    }
  }
  return fetch(apiUrl(path), {
    ...init,
    credentials: 'include',
    headers: mergedHeaders,
  });
}
