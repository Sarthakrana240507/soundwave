/** Usage: npm run docs:gen  — writes docs/api/openapi.json and postman/SoundWave.postman_collection.json */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildOpenApi } from '../docs/openapi.js';
import { buildPostman } from '../docs/postman.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const spec = buildOpenApi();
const write = (rel: string, data: unknown) => {
  const p = resolve(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(data, null, 2) + '\n');
  console.log(`wrote ${rel}`);
};
write('docs/api/openapi.json', spec);
write('postman/SoundWave.postman_collection.json', buildPostman(spec));
console.log(`${Object.values(spec.paths).reduce((n, p) => n + Object.keys(p as object).length, 0)} operations`);
