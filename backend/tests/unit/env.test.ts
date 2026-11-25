import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';

const base = { MONGODB_URI: 'mongodb://x/y', JWT_ACCESS_SECRET: 'a'.repeat(32), STREAM_URL_SECRET: 'b'.repeat(32) };

/** Parse a dotenv-style file the way dotenv does for our purposes: KEY=value, optional trailing "# comment", optional quotes. */
function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!m) continue;
    out[m[1]!] = m[2]!.replace(/\s+#.*$/, '').replace(/^"(.*)"$/, '$1');
  }
  return out;
}

describe('environment loading', () => {
  it('treats blank values as unset, so optional settings left empty do not break start-up', () => {
    const env = loadEnv({ ...base, PAYMENT_WEBHOOK_SECRET: '', STRIPE_SECRET_KEY: '  ', CHECKOUT_SUCCESS_URL: '', REDIS_URL: '', SMTP_HOST: '' });
    expect(env.PAYMENT_WEBHOOK_SECRET).toBeUndefined();
    expect(env.STRIPE_SECRET_KEY).toBeUndefined();
    expect(env.CHECKOUT_SUCCESS_URL).toBeUndefined();
    expect(env.REDIS_URL).toBeUndefined();
  });

  it('blank does not rescue a REQUIRED value, and defaults still apply to blanks', () => {
    expect(() => loadEnv({ ...base, JWT_ACCESS_SECRET: '' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(loadEnv({ ...base, PORT: '' }).PORT).toBe(4000);
  });

  it('still rejects genuinely bad values (a blank is fine, a short secret is not)', () => {
    expect(() => loadEnv({ ...base, PAYMENT_WEBHOOK_SECRET: 'short' })).toThrow(/PAYMENT_WEBHOOK_SECRET/);
    expect(() => loadEnv({ ...base, CHECKOUT_SUCCESS_URL: 'not a url' })).toThrow(/CHECKOUT_SUCCESS_URL/);
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', CORS_ORIGINS: '*' })).toThrow(/wildcard/);
  });

  it('refuses the public placeholder secrets from .env.example in production, but allows them in development', () => {
    const example = parseDotenv(readFileSync(join(import.meta.dirname, '../../.env.example'), 'utf8'));
    expect(() => loadEnv({ ...example, NODE_ENV: 'production', CORS_ORIGINS: 'https://app.example.com' })).toThrow(/placeholder secrets: JWT_ACCESS_SECRET, STREAM_URL_SECRET/);
    expect(() => loadEnv({ ...example, NODE_ENV: 'development' })).not.toThrow();
    expect(() => loadEnv({ ...example, NODE_ENV: 'production', CORS_ORIGINS: 'https://app.example.com', JWT_ACCESS_SECRET: 'r'.repeat(40), STREAM_URL_SECRET: 's'.repeat(40) })).not.toThrow();
  });

  it('storage defaults to local; the s3 driver needs a bucket and region and either both keys or neither', () => {
    expect(loadEnv({ ...base }).STORAGE_DRIVER).toBe('local');
    expect(() => loadEnv({ ...base, STORAGE_DRIVER: 's3' })).toThrow(/S3_BUCKET, S3_REGION/);
    expect(() => loadEnv({ ...base, STORAGE_DRIVER: 's3', S3_BUCKET: 'my-bucket', S3_REGION: 'eu-west-1', S3_ACCESS_KEY_ID: 'AKIA' })).toThrow(/both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY/);
    expect(loadEnv({ ...base, STORAGE_DRIVER: 's3', S3_BUCKET: 'my-bucket', S3_REGION: 'eu-west-1', S3_ENDPOINT: '', S3_ACCESS_KEY_ID: '' }).S3_BUCKET).toBe('my-bucket'); // blanks are "unset"
    expect(() => loadEnv({ ...base, STORAGE_DRIVER: 'ftp' })).toThrow();
  });

  it('Razorpay keys come as a pair, and PAYMENT_PROVIDER cannot name a provider that has no credentials', () => {
    expect(loadEnv({ ...base }).RAZORPAY_KEY_ID).toBeUndefined();
    expect(() => loadEnv({ ...base, RAZORPAY_KEY_ID: 'rzp_test_abcdefgh' })).toThrow(/both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET/);
    expect(loadEnv({ ...base, RAZORPAY_KEY_ID: 'rzp_test_abcdefgh', RAZORPAY_KEY_SECRET: 'secretsecret' }).RAZORPAY_KEY_ID).toBe('rzp_test_abcdefgh');
    expect(() => loadEnv({ ...base, PAYMENT_PROVIDER: 'razorpay' })).toThrow(/PAYMENT_PROVIDER=razorpay needs/);
    expect(() => loadEnv({ ...base, PAYMENT_PROVIDER: 'stripe' })).toThrow(/PAYMENT_PROVIDER=stripe needs/);
    expect(() => loadEnv({ ...base, RAZORPAY_KEY_ID: 'rzp_test_abcdefgh', RAZORPAY_KEY_SECRET: 'secretsecret', RAZORPAY_WEBHOOK_SECRET: 'short' })).toThrow(/RAZORPAY_WEBHOOK_SECRET/);
    expect(loadEnv({ ...base, PAYMENT_PROVIDER: '', RAZORPAY_KEY_ID: '', RAZORPAY_PLAN_PREMIUM: '' }).PAYMENT_PROVIDER).toBeUndefined(); // blanks are unset
  });

  it('TRUST_PROXY defaults to one proxy (nginx) and rejects nonsense', () => {
    expect(loadEnv(base).TRUST_PROXY).toBe(1);
    expect(loadEnv({ ...base, TRUST_PROXY: '2' }).TRUST_PROXY).toBe(2);
    expect(loadEnv({ ...base, TRUST_PROXY: '0' }).TRUST_PROXY).toBe(0);
    expect(() => loadEnv({ ...base, TRUST_PROXY: '-1' })).toThrow(/TRUST_PROXY/);
    expect(() => loadEnv({ ...base, TRUST_PROXY: 'true' })).toThrow(/TRUST_PROXY/);
  });

  it('the shipped .env.example is a configuration the server accepts as-is (copy, edit the secrets, run)', () => {
    const example = parseDotenv(readFileSync(join(import.meta.dirname, '../../.env.example'), 'utf8'));
    expect(Object.keys(example).length).toBeGreaterThan(20);
    expect(() => loadEnv(example)).not.toThrow();
  });

  it('the shipped .env.example does not ship usable secrets: the placeholder secrets are obviously placeholders', () => {
    const example = parseDotenv(readFileSync(join(import.meta.dirname, '../../.env.example'), 'utf8'));
    expect(example.JWT_ACCESS_SECRET).toMatch(/change-me/);
    expect(example.STREAM_URL_SECRET).toMatch(/change-me/);
    for (const k of ['STRIPE_SECRET_KEY', 'PAYMENT_WEBHOOK_SECRET', 'SMTP_PASS', 'CLOUDINARY_API_SECRET', 'FIREBASE_SERVICE_ACCOUNT_BASE64']) expect(example[k], k).toBe('');
  });
});
