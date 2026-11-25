import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'staging', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  API_BASE_URL: z.string().url().default('http://localhost:4000'),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  // Reverse proxies in front of the API (nginx = 1; nginx behind a TLS load balancer = 2). Wrong values make every client look like
  // the proxy's IP (breaking per-IP rate limits) or let clients forge X-Forwarded-For.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
  // Per-IP request budget for /api/v1 per minute, per API instance. The default suits a public deployment; load tests raise it.
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  MONGODB_URI: z.string().min(1),
  REDIS_URL: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  COOKIE_DOMAIN: z.string().optional(),
  FIREBASE_SERVICE_ACCOUNT_BASE64: z.string().optional(),
  GOOGLE_APPLICATION_CREDENTIALS: z.string().optional(),
  FIREBASE_WEB_API_KEY: z.string().optional(),
  APP_WEB_URL: z.string().url().default('http://localhost:5173'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default('SoundWave <no-reply@soundwave.local>'),
  // DEMO inbox: instead of sending, keep outgoing email in memory and show it at /__demo/mail, so verification and password-reset links
  // can be clicked with no SMTP account. Development only: the server refuses to start with this on in production.
  MAIL_DEMO: z.enum(['true', 'false']).default('false'),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  STREAM_URL_SECRET: z.string().min(32, 'STREAM_URL_SECRET must be at least 32 characters'),
  // Which provider sells subscriptions. Unset = Razorpay if its keys are set, else Stripe if its key is set, else payments are off.
  PAYMENT_PROVIDER: z.enum(['razorpay', 'stripe']).optional(),
  // DEMO payments: a built-in imitation of Razorpay's hosted page and API so the whole purchase flow can be tried with no account.
  // Simulated money only; never contacts Razorpay; the server refuses to start with this on in production.
  PAYMENT_DEMO: z.enum(['true', 'false']).default('false'),
  // Razorpay (India: INR, UPI/cards/netbanking). Webhook secret is the one you set on the webhook in the Razorpay dashboard.
  RAZORPAY_KEY_ID: z.string().min(8).optional(),
  RAZORPAY_KEY_SECRET: z.string().min(8).optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().min(16).optional(),
  RAZORPAY_PLAN_PREMIUM: z.string().optional(), // Razorpay plan ids (plan_...), one per plan
  RAZORPAY_PLAN_FAMILY: z.string().optional(),
  RAZORPAY_PLAN_STUDENT: z.string().optional(),
  PAYMENT_WEBHOOK_SECRET: z.string().min(16).optional(),
  // Checkout (Stripe). All optional: without STRIPE_SECRET_KEY the checkout endpoints answer 503 PAYMENTS_NOT_CONFIGURED.
  STRIPE_SECRET_KEY: z.string().min(8).optional(),
  STRIPE_PRICE_PREMIUM: z.string().optional(),
  STRIPE_PRICE_FAMILY: z.string().optional(),
  STRIPE_PRICE_STUDENT: z.string().optional(),
  // Where Stripe sends the browser afterwards. Fixed server-side; never taken from a request (open-redirect protection).
  CHECKOUT_SUCCESS_URL: z.string().url().optional(),
  CHECKOUT_CANCEL_URL: z.string().url().optional(),
  BILLING_RETURN_URL: z.string().url().optional(),
  // Where uploaded audio lives. `local` = a directory (single API node or a shared volume); `s3` = any S3-compatible bucket
  // (AWS S3, Cloudflare R2, MinIO, Backblaze B2, DigitalOcean Spaces). Credentials may be left blank to use the SDK's default chain (IAM role).
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_DIR: z.string().default('./storage'),
  S3_BUCKET: z.string().min(3).optional(),
  S3_REGION: z.string().min(1).optional(),
  S3_ENDPOINT: z.string().url().optional(), // set for non-AWS providers
  S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('false'), // MinIO and some providers need path-style addressing
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  UPLOAD_MAX_MB: z.coerce.number().int().positive().default(30),
  STREAM_URL_TTL_SECONDS: z.coerce.number().int().positive().default(300),
});

export type Env = z.infer<typeof schema>;

/**
 * A blank value means "not set". `.env.example` and docker-compose both leave optional settings empty (`KEY=`), and without this a
 * blank `PAYMENT_WEBHOOK_SECRET=` or `CHECKOUT_SUCCESS_URL=` would fail validation and stop the server from starting.
 */
const withoutBlanks = (source: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v.trim() !== ''));

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(withoutBlanks(source));
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = parsed.data;
  if (env.MAIL_DEMO === 'true' && env.NODE_ENV === 'production') throw new Error('Refusing to start: MAIL_DEMO=true shows every outgoing email (including password-reset links) on a web page and must never run in production');
  if (env.PAYMENT_DEMO === 'true') {
    if (env.NODE_ENV === 'production') throw new Error('Refusing to start: PAYMENT_DEMO=true simulates payments and must never run in production');
    // Zero-setup demo: fixed, obviously fake credentials and plan ids, used only against the built-in imitation.
    env.PAYMENT_PROVIDER = 'razorpay';
    env.RAZORPAY_KEY_ID = 'rzp_test_DEMODEMODEMO01';
    env.RAZORPAY_KEY_SECRET = 'demo-key-secret-not-real-0001';
    env.RAZORPAY_WEBHOOK_SECRET = 'demo-webhook-secret-not-real-0001';
    env.RAZORPAY_PLAN_PREMIUM = 'plan_DemoPremium';
    env.RAZORPAY_PLAN_FAMILY = 'plan_DemoFamily';
    env.RAZORPAY_PLAN_STUDENT = 'plan_DemoStudent';
  }
  if (env.NODE_ENV === 'production' && env.CORS_ORIGINS.includes('*')) {
    throw new Error('CORS_ORIGINS must not contain a wildcard in production');
  }
  if (!!env.RAZORPAY_KEY_ID !== !!env.RAZORPAY_KEY_SECRET) throw new Error('Set both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET, or neither');
  if (env.PAYMENT_PROVIDER === 'razorpay' && !env.RAZORPAY_KEY_ID) throw new Error('PAYMENT_PROVIDER=razorpay needs RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET');
  if (env.PAYMENT_PROVIDER === 'stripe' && !env.STRIPE_SECRET_KEY) throw new Error('PAYMENT_PROVIDER=stripe needs STRIPE_SECRET_KEY');
  if (env.STORAGE_DRIVER === 's3') {
    const missing = (['S3_BUCKET', 'S3_REGION'] as const).filter((k) => !env[k]);
    if (missing.length) throw new Error(`STORAGE_DRIVER=s3 needs: ${missing.join(', ')}`);
    if (!!env.S3_ACCESS_KEY_ID !== !!env.S3_SECRET_ACCESS_KEY) throw new Error('Set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or neither (to use the default credential chain)');
  }
  // The placeholder secrets in .env.example are public. They are long enough to pass validation, so refuse them outright in production.
  if (env.NODE_ENV === 'production') {
    const placeholders = (['JWT_ACCESS_SECRET', 'STREAM_URL_SECRET'] as const).filter((k) => /change-?me/i.test(env[k]));
    if (placeholders.length) throw new Error(`Refusing to start in production with placeholder secrets: ${placeholders.join(', ')}. Generate real ones (openssl rand -base64 48).`);
  }
  return env;
}

export const env: Env = loadEnv();
export const corsOrigins = env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
export const isProd = env.NODE_ENV === 'production';
