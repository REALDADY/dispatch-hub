import type { Session } from './types';

const BASE_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: { path: string; message: string }[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let accessToken: string | null = null;
let refreshing: Promise<Session | null> | null = null;
let onSessionExpired: (() => void) | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function setSessionExpiredHandler(handler: (() => void) | null) {
  onSessionExpired = handler;
}

async function parse(res: Response) {
  if (res.status === 204) return null;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const error = body?.error;
    throw new ApiError(
      res.status,
      error?.code ?? 'HTTP_ERROR',
      error?.message ?? `Request failed (${res.status})`,
      error?.details,
    );
  }
  return body;
}

function send(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (init.body !== undefined) headers.set('content-type', 'application/json');
  if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);
  return fetch(`${BASE_URL}${path}`, { ...init, headers, credentials: 'include' });
}

/**
 * Exchange the httpOnly refresh cookie for a new access token. Concurrent
 * callers share one request, because each refresh token can be used only once.
 */
export function refreshSession(): Promise<Session | null> {
  refreshing ??= send('/api/auth/refresh', { method: 'POST' })
    .then(async (res) => {
      if (!res.ok) return null;
      const session = (await res.json()) as Session;
      accessToken = session.accessToken;
      return session;
    })
    .catch(() => null)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const init: RequestInit = {
    method: options.method ?? 'GET',
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  };
  let res = await send(path, init);
  if (res.status === 401 && !path.startsWith('/api/auth/')) {
    const session = await refreshSession();
    if (!session) {
      accessToken = null;
      onSessionExpired?.();
    } else {
      res = await send(path, init);
    }
  }
  return parse(res) as Promise<T>;
}

export async function loginRequest(email: string, password: string): Promise<Session> {
  const session = await api<Session>('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  accessToken = session.accessToken;
  return session;
}

export async function logoutRequest() {
  try {
    await api<null>('/api/auth/logout', { method: 'POST' });
  } finally {
    accessToken = null;
  }
}

export function toQuery(params: Record<string, string | number | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}
