import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { authOf, buildOpenApi, collectRoutes, rolesOf } from '../../src/docs/openapi.js';
import { buildPostman } from '../../src/docs/postman.js';

const spec: any = buildOpenApi(); // eslint-disable-line @typescript-eslint/no-explicit-any
const op = (m: string, p: string) => spec.paths[p]?.[m];

/** Routes that are intentionally reachable without a bearer token. Anything else must be authenticated. */
const PUBLIC = new Set([
  'get /api/v1/health/live', 'get /api/v1/health/ready',
  'post /api/v1/auth/register', 'post /api/v1/auth/login', 'post /api/v1/auth/google', 'post /api/v1/auth/refresh', 'post /api/v1/auth/logout',
  'post /api/v1/auth/verify-email', 'post /api/v1/auth/resend-verification', 'post /api/v1/auth/forgot-password', 'post /api/v1/auth/reset-password',
]);

describe('route security inventory', () => {
  const routes = collectRoutes();

  it('every route is authenticated or on the explicit public allowlist', () => {
    const open = routes.filter((r) => !authOf(r)).map((r) => `${r.method} ${r.path}`);
    expect(open.filter((r) => !PUBLIC.has(r))).toEqual([]);
    // and the allowlist has no stale entries
    expect([...PUBLIC].filter((p) => !open.includes(p))).toEqual([]);
  });

  it('every /admin route requires the admin role', () => {
    const admin = routes.filter((r) => r.path.startsWith('/api/v1/admin'));
    expect(admin.length).toBeGreaterThan(10);
    for (const r of admin) expect(rolesOf(r), `${r.method} ${r.path}`).toEqual(['admin']);
  });

  it('uploads and artist-dashboard require elevated roles', () => {
    expect(rolesOf(routes.find((r) => r.method === 'post' && r.path === '/api/v1/songs')!)).toEqual(['artist', 'admin']);
    expect(rolesOf(routes.find((r) => r.path === '/api/v1/artist-dashboard/analytics')!)).toEqual(['artist']);
  });

  it('streaming accepts bearer or signed URL', () => {
    expect(authOf(routes.find((r) => r.path === '/api/v1/songs/:id/stream')!)).toBe('bearer-or-signed');
  });
});

describe('generated OpenAPI document', () => {
  it('covers every spec-mandated endpoint', () => {
    const required = [
      'post /api/v1/auth/register', 'post /api/v1/auth/login', 'post /api/v1/auth/refresh', 'post /api/v1/auth/logout', 'post /api/v1/auth/verify-email',
      'post /api/v1/auth/resend-verification', 'post /api/v1/auth/forgot-password', 'post /api/v1/auth/reset-password', 'post /api/v1/auth/google', 'get /api/v1/auth/sessions', 'delete /api/v1/auth/sessions/{id}',
      'get /api/v1/songs', 'get /api/v1/songs/{id}', 'post /api/v1/songs', 'patch /api/v1/songs/{id}', 'delete /api/v1/songs/{id}', 'get /api/v1/songs/{id}/stream',
      'get /api/v1/albums', 'get /api/v1/albums/{id}', 'get /api/v1/artists', 'get /api/v1/artists/{id}', 'post /api/v1/artists/{id}/follow',
      'get /api/v1/playlists', 'post /api/v1/playlists', 'get /api/v1/playlists/{id}', 'patch /api/v1/playlists/{id}', 'delete /api/v1/playlists/{id}', 'post /api/v1/playlists/{id}/songs', 'delete /api/v1/playlists/{id}/songs/{songId}', 'post /api/v1/playlists/{id}/collaborators',
      'get /api/v1/search', 'get /api/v1/search/suggestions', 'get /api/v1/search/trending',
      'get /api/v1/recommendations', 'get /api/v1/recommendations/daily-mix', 'post /api/v1/recommendations/feedback',
      'get /api/v1/library', 'get /api/v1/library/liked-songs', 'get /api/v1/library/albums', 'get /api/v1/library/artists',
      'get /api/v1/history', 'post /api/v1/history', 'delete /api/v1/history',
      'get /api/v1/downloads', 'post /api/v1/downloads', 'delete /api/v1/downloads/{id}',
      'get /api/v1/notifications', 'patch /api/v1/notifications/{id}/read', 'patch /api/v1/notifications/preferences',
      'post /api/v1/users/{id}/follow', 'delete /api/v1/users/{id}/follow', 'get /api/v1/users/{id}/activity',
      'get /api/v1/admin/analytics', 'get /api/v1/admin/users', 'get /api/v1/admin/songs', 'post /api/v1/admin/songs', 'patch /api/v1/admin/songs/{id}', 'delete /api/v1/admin/songs/{id}',
    ];
    const have = new Set(Object.entries<any>(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m} ${p}`))); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(required.filter((r) => !have.has(r))).toEqual([]);
  });

  it('derives request schemas from the real validators', () => {
    const reg = op('post', '/api/v1/auth/register').requestBody.content['application/json'].schema;
    expect(reg.required).toEqual(expect.arrayContaining(['email', 'password', 'displayName']));
    expect(reg.properties.password.minLength).toBe(8);
    const songs = op('get', '/api/v1/songs').parameters.map((p: any) => p.name); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(songs).toEqual(expect.arrayContaining(['limit', 'cursor', 'sort', 'genreId']));
    expect(op('get', '/api/v1/search').parameters.find((p: any) => p.name === 'q').required).toBe(true); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(op('get', '/api/v1/songs/{id}').parameters.find((p: any) => p.name === 'id').in).toBe('path'); // eslint-disable-line @typescript-eslint/no-explicit-any
  });

  it('documents uploads as multipart with a binary audio field', () => {
    const body = op('post', '/api/v1/songs').requestBody.content['multipart/form-data'].schema;
    expect(body.properties.audio).toMatchObject({ type: 'string', format: 'binary' });
    expect(body.required).toContain('audio');
  });

  it('marks security schemes and roles', () => {
    expect(op('get', '/api/v1/songs').security).toEqual([{ bearerAuth: [] }]);
    expect(op('post', '/api/v1/auth/login').security).toBeUndefined();
    expect(op('get', '/api/v1/admin/users').description).toMatch(/Requires role: admin/);
    expect(op('get', '/api/v1/songs/{id}/stream').security).toHaveLength(2);
    expect(op('post', '/api/v1/webhooks/payments').security).toEqual([{ webhookSignature: [] }]);
  });

  it('has no dangling $refs and unique operationIds', () => {
    const refs = [...JSON.stringify(spec).matchAll(/"\$ref":"#\/components\/schemas\/(\w+)"/g)].map((m) => m[1]!);
    for (const r of refs) expect(spec.components.schemas[r], r).toBeDefined();
    const ids = Object.values<any>(spec.paths).flatMap((p) => Object.values<any>(p).map((o) => o.operationId)); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('serves interactive docs outside production', async () => {
    const app = createApp();
    expect((await request(app).get('/api/openapi.json')).body.openapi).toBe('3.1.0');
    expect((await request(app).get('/api/docs/').redirects(1)).status).toBe(200);
  });
});

describe('postman collection', () => {
  it('maps every operation with auth, bodies and a token-capture script', () => {
    const col: any = buildPostman(spec); // eslint-disable-line @typescript-eslint/no-explicit-any
    const items = col.item.flatMap((f: any) => f.item); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(items.length).toBe(Object.values<any>(spec.paths).reduce((n, p) => n + Object.keys(p).length, 0)); // eslint-disable-line @typescript-eslint/no-explicit-any
    const login = items.find((i: any) => i.name === 'POST /auth/login'); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(login.event[0].script.exec.join()).toMatch(/accessToken/);
    expect(JSON.parse(login.request.body.raw)).toHaveProperty('idToken');
    expect(items.find((i: any) => i.name === 'GET /songs').request.auth.type).toBe('bearer'); // eslint-disable-line @typescript-eslint/no-explicit-any
  });
});
