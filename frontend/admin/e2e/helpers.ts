import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const PASSWORD = 'Passw0rdXyz';
let n = 0;
export const uniqueEmail = (tag: string) => `${tag}.${Date.now()}.${++n}@example.com`;

export async function createUser(request: APIRequestContext, opts: { tag?: string; name?: string; role?: 'admin' | 'artist'; artistName?: string } = {}) {
  const email = uniqueEmail(opts.tag ?? 'user');
  expect((await request.post('/api/v1/auth/register', { data: { email, password: PASSWORD, displayName: opts.name ?? 'Test User' } })).status()).toBe(201);
  await request.post('/__e2e/verify', { data: { email } });
  if (opts.role) await request.post('/__e2e/promote', { data: { email, role: opts.role, artistName: opts.artistName } });
  return email;
}

/** Sign in over the API (own cookie jar) and return a token — used to act as a listener without a browser. */
export async function apiLogin(request: APIRequestContext, email: string) {
  const { idToken } = await (await request.post('/__e2e/signin', { data: { email, password: PASSWORD } })).json();
  const res = await request.post('/api/v1/auth/login', { data: { idToken, client: 'web', deviceId: `dev-${Date.now()}-abcd` } });
  expect(res.status()).toBe(200);
  return (await res.json()).data.accessToken as string;
}
export const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

export async function loginViaUi(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** A tiny valid mono 16-bit PCM WAV (sine tone), so the browser can read its real duration. */
export function makeWav(seconds = 2, hz = 440, rate = 8000): Buffer {
  const samples = seconds * rate;
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 8000), 44 + i * 2);
  return b;
}
