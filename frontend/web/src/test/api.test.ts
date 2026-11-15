import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, refreshAccessToken, toApiError } from '@/lib/api';
import { useAuth } from '@/auth/store';

const user = { id: 'u1', email: 'a@b.c', emailVerified: true, displayName: 'A', username: null, avatarUrl: null, bio: null, role: 'user', plan: 'free', privacy: { hideListeningActivity: false, privateProfile: false }, notificationPrefs: { push: true, email: true, newRelease: true, follower: true, collaboration: true, recommendation: true } } as const;

beforeEach(() => useAuth.getState().clear());
afterEach(() => vi.restoreAllMocks());

describe('toApiError', () => {
  it('maps the backend error envelope', () => {
    const e = Object.assign(new Error('x'), { isAxiosError: true, response: { status: 409, data: { success: false, error: { code: 'VERSION_CONFLICT', message: 'stale', details: { currentVersion: 4 } } } } });
    vi.spyOn(axios, 'isAxiosError').mockReturnValue(true);
    expect(toApiError(e)).toMatchObject({ status: 409, code: 'VERSION_CONFLICT', message: 'stale', details: { currentVersion: 4 } });
  });
  it('reports network failures in plain language', () => {
    vi.spyOn(axios, 'isAxiosError').mockReturnValue(true);
    const e = toApiError(Object.assign(new Error('x'), { isAxiosError: true }));
    expect(e.code).toBe('NETWORK');
    expect(e.message).toMatch(/Cannot reach the server/);
  });
  it('passes ApiError through and wraps unknowns', () => {
    const a = new ApiError(400, 'X', 'm');
    expect(toApiError(a)).toBe(a);
    expect(toApiError('boom').code).toBe('UNKNOWN');
  });
});

describe('refreshAccessToken', () => {
  it('is single-flight: concurrent callers share one request (so rotation never trips reuse detection)', async () => {
    const post = vi.spyOn(axios, 'post').mockImplementation(() => new Promise((r) => setTimeout(() => r({ data: { data: { accessToken: 'tok2', user } } }), 20)));
    const [a, b, c] = await Promise.all([refreshAccessToken(), refreshAccessToken(), refreshAccessToken()]);
    expect([a, b, c]).toEqual(['tok2', 'tok2', 'tok2']);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]![0]).toBe('/api/v1/auth/refresh');
    expect((post.mock.calls[0]![2] as { headers: Record<string, string> }).headers['X-Requested-With']).toBe('soundwave'); // CSRF header
    expect(useAuth.getState()).toMatchObject({ accessToken: 'tok2' });
  });
  it('clears the session when refresh fails, then can try again', async () => {
    useAuth.getState().setSession('old', user as never);
    const post = vi.spyOn(axios, 'post').mockRejectedValueOnce(new Error('401'));
    expect(await refreshAccessToken()).toBeNull();
    expect(useAuth.getState().accessToken).toBeNull();
    post.mockResolvedValueOnce({ data: { data: { accessToken: 'fresh', user } } });
    expect(await refreshAccessToken()).toBe('fresh');
  });
});
