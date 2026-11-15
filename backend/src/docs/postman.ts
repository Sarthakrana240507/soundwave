/* eslint-disable @typescript-eslint/no-explicit-any */
/** Minimal JSON-schema -> example value, enough to give every request a sensible starter body. */
function example(s: any): unknown {
  if (!s) return null;
  if (s.example !== undefined) return s.example;
  if (s.const !== undefined) return s.const;
  if (s.enum) return s.enum[0];
  if (s.default !== undefined) return s.default;
  const t = Array.isArray(s.type) ? s.type[0] : s.type;
  if (s.anyOf || s.oneOf) return example((s.anyOf ?? s.oneOf)[0]);
  switch (t) {
    case 'string': return s.format === 'email' ? 'user@example.com' : s.format === 'uri' ? 'https://example.com' : s.pattern?.includes('a-f') ? '64b7f0f0f0f0f0f0f0f0f0f0' : 'string';
    case 'integer': case 'number': return s.minimum ?? 1;
    case 'boolean': return false;
    case 'array': return [example(s.items)];
    case 'object': return Object.fromEntries(Object.entries<any>(s.properties ?? {}).filter(([k]) => (s.required ?? []).includes(k)).map(([k, v]) => [k, example(v)]));
    default: return null;
  }
}

export function buildPostman(spec: any) {
  const folders = new Map<string, any[]>();
  for (const [path, ops] of Object.entries<any>(spec.paths)) {
    for (const [method, op] of Object.entries<any>(ops)) {
      const raw = path.replace(/\{(\w+)\}/g, ':$1');
      const query = (op.parameters ?? []).filter((p: any) => p.in === 'query');
      const json = op.requestBody?.content?.['application/json']?.schema;
      const multi = op.requestBody?.content?.['multipart/form-data']?.schema;
      const item: any = {
        name: op.summary,
        request: {
          method: method.toUpperCase(),
          header: [...(json ? [{ key: 'Content-Type', value: 'application/json' }] : []), ...(path.endsWith('/refresh') || path.endsWith('/logout') ? [{ key: 'X-Requested-With', value: 'soundwave' }] : [])],
          url: {
            raw: `{{baseUrl}}${raw}`,
            host: ['{{baseUrl}}'],
            path: raw.split('/').filter(Boolean),
            query: query.map((q: any) => ({ key: q.name, value: String(example(q.schema) ?? ''), disabled: !q.required })),
            variable: (op.parameters ?? []).filter((p: any) => p.in === 'path').map((p: any) => ({ key: p.name, value: `{{${p.name}}}` })),
          },
          description: op.description,
          ...(op.security?.some((s: any) => s.bearerAuth) ? { auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{accessToken}}', type: 'string' }] } } : { auth: { type: 'noauth' } }),
          ...(json ? { body: { mode: 'raw', raw: JSON.stringify(example(json), null, 2), options: { raw: { language: 'json' } } } } : {}),
          ...(multi ? { body: { mode: 'formdata', formdata: Object.entries<any>(multi.properties).map(([k, v]) => (v.format === 'binary' ? { key: k, type: 'file', src: [] } : { key: k, type: 'text', value: String(example(v)) })) } } : {}),
        },
      };
      if (path.endsWith('/auth/login') || path.endsWith('/auth/refresh') || path.endsWith('/auth/google')) {
        item.event = [{ listen: 'test', script: { type: 'text/javascript', exec: ["const r = pm.response.json();", "if (r.data && r.data.accessToken) pm.collectionVariables.set('accessToken', r.data.accessToken);", "if (r.data && r.data.refreshToken) pm.collectionVariables.set('refreshToken', r.data.refreshToken);"] } }];
      }
      const tag = op.tags?.[0] ?? 'misc';
      (folders.get(tag) ?? folders.set(tag, []).get(tag)!).push(item);
    }
  }
  return {
    info: { name: 'SoundWave API', description: 'Generated from openapi.json (npm run docs:gen). Log in via /auth/login with a Firebase ID token; the test script stores accessToken automatically.', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    variable: [{ key: 'baseUrl', value: 'http://localhost:4000' }, { key: 'accessToken', value: '' }, { key: 'refreshToken', value: '' }],
    item: [...folders.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, item]) => ({ name, item })),
  };
}
