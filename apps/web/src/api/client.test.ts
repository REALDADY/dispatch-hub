import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, setAccessToken, setSessionExpiredHandler } from './client';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const session = (token: string) => ({
  accessToken: token,
  expiresIn: 900,
  user: { id: 'u1', email: 'a@b.c', name: 'A', role: 'dispatcher' },
});

afterEach(() => {
  vi.unstubAllGlobals();
  setAccessToken(null);
  setSessionExpiredHandler(null);
});

describe('api client', () => {
  it('sends the bearer token and includes cookies', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken('abc');
    await api('/api/orders');
    const [, init] = fetchMock.mock.calls[0]!;
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer abc');
    expect(init.credentials).toBe('include');
  });

  it('refreshes an expired access token once and retries the request', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(401, { error: { code: 'UNAUTHORIZED', message: 'x' } }))
      .mockResolvedValueOnce(json(200, session('new-token')))
      .mockResolvedValueOnce(json(200, { data: [1] }));
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken('old-token');

    await expect(api('/api/orders')).resolves.toEqual({ data: [1] });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/orders',
      '/api/auth/refresh',
      '/api/orders',
    ]);
    expect(new Headers(fetchMock.mock.calls[2]![1].headers).get('authorization')).toBe(
      'Bearer new-token',
    );
  });

  it('shares one refresh between concurrent requests', async () => {
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (url === '/api/auth/refresh') return json(200, session('fresh'));
      const auth = new Headers(init.headers).get('authorization');
      return auth === 'Bearer fresh' ? json(200, { url }) : json(401, { error: {} });
    });
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken('stale');

    await Promise.all([api('/api/orders'), api('/api/dashboard')]);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/auth/refresh')).toHaveLength(1);
  });

  it('reports an expired session when refresh fails', async () => {
    const onExpired = vi.fn();
    setSessionExpiredHandler(onExpired);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(json(401, { error: { code: 'UNAUTHORIZED', message: 'Nope' } })),
    );
    await expect(api('/api/orders')).rejects.toBeInstanceOf(ApiError);
    expect(onExpired).toHaveBeenCalledOnce();
  });

  it('turns the error envelope into an ApiError with details', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        json(400, {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Request validation failed',
            details: [{ path: 'body/quantity', message: 'Too small' }],
          },
        }),
      ),
    );
    const error = await api('/api/orders', { method: 'POST', body: {} }).catch((e) => e);
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      details: [{ path: 'body/quantity', message: 'Too small' }],
    });
  });
});
