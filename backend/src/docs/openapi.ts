import { z, type ZodType } from 'zod';
import { env } from '../config/env.js';
import { mounts } from '../routes/index.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface RouteInfo {
  method: string;
  path: string; // express style, e.g. /songs/:id
  handlers: any[];
}

/** Walks the real Express router tree in registration order, carrying router-level middleware (authenticate, requireRole) into each route. */
export function collectRoutes(): RouteInfo[] {
  const out: RouteInfo[] = [];
  const walk = (router: any, prefix: string, inherited: any[]) => {
    const local = [...inherited];
    for (const layer of router.stack) {
      if (layer.route) {
        for (const method of Object.keys(layer.route.methods)) {
          out.push({ method, path: prefix + (layer.route.path === '/' ? '' : layer.route.path), handlers: [...local, ...layer.route.stack.map((l: any) => l.handle)] });
        }
      } else if (layer.handle?.stack) walk(layer.handle, prefix, local);
      else local.push(layer.handle);
    }
  };
  for (const [prefix, router] of mounts) walk(router, `/api/v1${prefix}`, []);
  // routes mounted directly on the app (outside apiRouter) are listed explicitly
  out.push({ method: 'post', path: '/api/v1/webhooks/payments', handlers: [{ __auth: 'webhook-signature' }] });
  out.push({ method: 'post', path: '/api/v1/webhooks/razorpay', handlers: [{ __auth: 'webhook-signature' }] });
  return out;
}

export const authOf = (r: RouteInfo): 'bearer' | 'bearer-or-signed' | 'webhook-signature' | null =>
  (r.handlers.map((h) => h.__auth).find(Boolean) as any) ?? null;
export const rolesOf = (r: RouteInfo): string[] => r.handlers.flatMap((h) => h.__roles ?? []);
const schemasOf = (r: RouteInfo): { body?: ZodType; query?: ZodType; params?: ZodType } => Object.assign({}, ...r.handlers.map((h) => h.__schemas ?? {}));
const multipartOf = (r: RouteInfo) => r.handlers.find((h) => h.__multipart)?.__multipart as string | undefined;

const toSchema = (s: ZodType): any => {
  const j: any = z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' });
  delete j.$schema;
  return j;
};

const ERRORS: Record<string, string> = { 400: 'Validation failed or malformed request', 401: 'Missing, invalid or expired credentials', 403: 'Authenticated but not allowed', 404: 'Resource not found (also used to hide private resources)', 409: 'Conflict (duplicate, stale version, already handled)', 429: 'Rate limited' };

export function buildOpenApi() {
  const paths: Record<string, any> = {};
  const tags = new Set<string>();

  for (const r of collectRoutes()) {
    const oasPath = r.path.replace(/:([A-Za-z]+)/g, '{$1}');
    const tag = r.path.split('/')[3] ?? 'misc';
    tags.add(tag);
    const sch = schemasOf(r);
    const auth = authOf(r);
    const roles = rolesOf(r);

    const parameters: any[] = [];
    const pathParams = [...r.path.matchAll(/:([A-Za-z]+)/g)].map((m) => m[1]!);
    const paramProps = sch.params ? toSchema(sch.params).properties ?? {} : {};
    for (const name of pathParams) parameters.push({ name, in: 'path', required: true, schema: paramProps[name] ?? { type: 'string' } });
    if (sch.query) {
      const q = toSchema(sch.query);
      for (const [name, schema] of Object.entries<any>(q.properties ?? {})) parameters.push({ name, in: 'query', required: (q.required ?? []).includes(name), schema });
    }

    const op: any = {
      tags: [tag],
      summary: `${r.method.toUpperCase()} ${oasPath.replace('/api/v1', '')}`,
      operationId: `${r.method}_${oasPath.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')}`,
      parameters,
      responses: {
        '2XX': { description: 'Success', content: { 'application/json': { schema: { $ref: '#/components/schemas/SuccessEnvelope' } } } },
        ...Object.fromEntries(Object.entries(ERRORS).map(([c, d]) => [c, { description: d, content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } } }])),
      },
    };
    if (auth === 'bearer') op.security = [{ bearerAuth: [] }];
    else if (auth === 'bearer-or-signed') { op.security = [{ bearerAuth: [] }, { signedUrl: [] }]; op.description = 'Supports HTTP Range. Authorise with a Bearer token or a short-lived signed URL from GET /songs/{id}/stream-url.'; }
    else if (auth === 'webhook-signature' && oasPath.endsWith('/razorpay')) { op.security = [{ razorpaySignature: [] }]; op.description = 'Raw-body Razorpay webhook; hex HMAC-SHA256 of the body in the `x-razorpay-signature` header (no timestamp, so replays are neutralised by the `x-razorpay-event-id` idempotency check and event ordering). Handles `subscription.*` events.'; }
    else if (auth === 'webhook-signature') { op.security = [{ webhookSignature: [] }]; op.description = 'Raw-body webhook; HMAC-SHA256 over `${t}.${body}` in the `stripe-signature` header (5 min tolerance; several v1 signatures accepted during secret rotation). Idempotent by event id.'; }
    if (roles.length) op.description = `${op.description ? op.description + ' ' : ''}Requires role: ${[...new Set(roles)].join(' or ')}.`;

    if (sch.body || multipartOf(r)) {
      const body = sch.body ? toSchema(sch.body) : { type: 'object', properties: {} };
      if (multipartOf(r)) {
        body.properties = { ...(body.properties ?? {}), [multipartOf(r)!]: { type: 'string', format: 'binary', description: 'mp3, wav, ogg, flac or m4a; type is verified from file contents' } };
        body.required = [...(body.required ?? []), multipartOf(r)];
        op.requestBody = { required: true, content: { 'multipart/form-data': { schema: body } } };
      } else op.requestBody = { required: true, content: { 'application/json': { schema: body } } };
    }

    (paths[oasPath] ??= {})[r.method] = op;
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'SoundWave API',
      version: '0.1.0',
      description:
        'Generated from the live Express routes and Zod validators. All responses use an envelope: `{ success, data, meta? }` or `{ success:false, error:{ code, message, details? }, requestId }`. ' +
        'Lists use cursor pagination (`meta.nextCursor`). Real-time features use Socket.IO (see docs/api/socket-events.md).',
    },
    servers: [{ url: env.API_BASE_URL }],
    tags: [...tags].sort().map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Short-lived access token from /auth/login or /auth/refresh' },
        signedUrl: { type: 'apiKey', in: 'query', name: 'sig', description: 'Signed stream URL parameters (uid, exp, sig)' },
        webhookSignature: { type: 'apiKey', in: 'header', name: 'stripe-signature' },
        razorpaySignature: { type: 'apiKey', in: 'header', name: 'x-razorpay-signature' },
      },
      schemas: {
        SuccessEnvelope: { type: 'object', required: ['success', 'data'], properties: { success: { const: true }, data: {}, meta: { type: 'object', properties: { nextCursor: { type: ['string', 'null'] }, limit: { type: 'integer' } } } } },
        ErrorEnvelope: { type: 'object', required: ['success', 'error'], properties: { success: { const: false }, error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} } }, requestId: { type: 'string' } } },
      },
    },
  };
}
