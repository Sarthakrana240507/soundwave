import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A minimal in-memory S3 imitation for tests: path-style `/bucket/key` with PUT, HEAD, GET (with Range) and DELETE, answering in S3's
 * XML error format. It is a *fake of the contract as I understand it*, not Amazon's service: it proves our driver sends well-formed,
 * signed requests and handles the documented responses, not that a real provider accepts them.
 */
export interface FakeS3 {
  endpoint: string;
  objects: Map<string, Buffer>;
  requests: { method: string; path: string; authorization?: string; range?: string }[];
  /** Make every request fail with this status (simulates an outage or a permissions error). */
  failWith(status: number | null): void;
  close(): Promise<void>;
}

const body = (req: IncomingMessage) => new Promise<Buffer>((ok, fail) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => ok(Buffer.concat(chunks)));
  req.on('error', fail);
});
const xmlError = (code: string, msg: string) => `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${msg}</Message></Error>`;

export async function startFakeS3(bucket: string): Promise<FakeS3> {
  const objects = new Map<string, Buffer>();
  const requests: FakeS3['requests'] = [];
  let forced: number | null = null;
  const prefix = `/${bucket}/`;

  const server: Server = createServer(async (req, res) => {
    const path = decodeURIComponent((req.url ?? '').split('?')[0]!);
    requests.push({ method: req.method!, path, authorization: req.headers.authorization, range: req.headers.range });
    const send = (status: number, headers: Record<string, string | number> = {}, payload?: Buffer | string) => { res.writeHead(status, headers); res.end(payload); };
    if (forced) return send(forced, { 'content-type': 'application/xml' }, xmlError('InternalError', 'forced failure'));
    if (!path.startsWith(prefix)) return send(404, { 'content-type': 'application/xml' }, xmlError('NoSuchBucket', 'no such bucket'));
    const key = path.slice(prefix.length);

    if (req.method === 'PUT') {
      const data = await body(req);
      if (Number(req.headers['content-length'] ?? -1) !== data.length) return send(400, {}, xmlError('IncompleteBody', 'length mismatch'));
      objects.set(key, data);
      return send(200, { etag: '"fake"' });
    }
    if (req.method === 'DELETE') { objects.delete(key); return send(204); }
    if (req.method === 'HEAD' || req.method === 'GET') {
      const obj = objects.get(key);
      if (!obj) return req.method === 'HEAD' ? send(404) : send(404, { 'content-type': 'application/xml' }, xmlError('NoSuchKey', 'The specified key does not exist.'));
      const m = /^bytes=(\d+)-(\d+)?$/.exec(String(req.headers.range ?? ''));
      if (m && req.method === 'GET') {
        const start = Number(m[1]); const end = Math.min(m[2] ? Number(m[2]) : obj.length - 1, obj.length - 1);
        if (start >= obj.length) return send(416, { 'content-type': 'application/xml' }, xmlError('InvalidRange', 'bad range'));
        const part = obj.subarray(start, end + 1);
        return send(206, { 'content-length': part.length, 'content-range': `bytes ${start}-${end}/${obj.length}`, 'accept-ranges': 'bytes', etag: '"fake"' }, part);
      }
      return send(200, { 'content-length': obj.length, 'accept-ranges': 'bytes', etag: '"fake"' }, req.method === 'GET' ? obj : undefined);
    }
    return send(405);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    objects,
    requests,
    failWith: (s) => { forced = s; },
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}
