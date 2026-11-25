import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { buildOpenApi } from './docs/openapi.js';
import { corsOrigins, env, isProd } from './config/env.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { noSqlSanitize } from './middlewares/sanitize.js';
import { makeLimiter } from './middlewares/rateLimit.js';
import { requestId } from './middlewares/requestId.js';
import { apiRouter } from './routes/index.js';
import { paymentWebhook, razorpayWebhook } from './routes/ops.routes.js';
import { razorpayDemoRouter } from './demo/razorpayDemo.js';
import { mailDemoRouter } from './demo/mailDemo.js';
import { logger } from './utils/logger.js';

/** `rateLimitPerMinute` overrides the configured limit (tests use a small one to exercise the limiter). */
export function createApp(opts: { rateLimitPerMinute?: number } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => (req as express.Request).id, autoLogging: { ignore: (r) => r.url?.startsWith('/api/v1/health') ?? false } }));
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || corsOrigins.includes(origin)),
      credentials: true,
    }),
  );
  app.use(compression());
  // Webhook needs the raw bytes for signature verification, so it is mounted before the JSON parser.
  app.post('/api/v1/webhooks/payments', ...paymentWebhook);
  app.post('/api/v1/webhooks/razorpay', ...razorpayWebhook);
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(noSqlSanitize);
  // DEMO payments (PAYMENT_DEMO=true; the config refuses it in production): an imitation of Razorpay's API and hosted page.
  if (env.PAYMENT_DEMO === 'true' && !isProd) {
    logger.warn('PAYMENT_DEMO is ON: purchases are simulated. No real payment provider is contacted.');
    app.use('/__demo/razorpay', razorpayDemoRouter());
  }
  if (env.MAIL_DEMO === 'true' && !isProd) {
    logger.warn('MAIL_DEMO is ON: email is not sent; messages are shown at /__demo/mail');
    app.use('/__demo/mail', mailDemoRouter());
  }
  app.use('/api/v1', makeLimiter({ name: 'global', windowMs: 60_000, limit: opts.rateLimitPerMinute ?? (env.NODE_ENV === 'test' ? 10_000 : env.RATE_LIMIT_PER_MINUTE), message: 'Too many requests' }));


  if (!isProd) {
    // Interactive docs generated from the live routes. Disabled in production (spec ships as docs/api/openapi.json).
    app.get('/api/openapi.json', (_req, res) => res.json(buildOpenApi()));
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(buildOpenApi(), { customSiteTitle: 'SoundWave API' }));
  }
  app.use('/api/v1', apiRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
