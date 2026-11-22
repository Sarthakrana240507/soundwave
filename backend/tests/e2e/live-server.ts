/**
 * LIVE harness: the real API on an in-memory MongoDB with the REAL Firebase identity provider (credentials from backend/.env).
 * Only the mailer is faked (so nothing is ever emailed). A test-only helper can verify/delete throwaway users, and ONLY users whose
 * address matches sw-live-*@example.com, so it can never touch a real account. Run: npx tsx tests/e2e/live-server.ts
 */
process.env.NODE_ENV = 'test';
process.env.PORT ??= '4000';
process.env.API_BASE_URL ??= `http://localhost:${process.env.PORT}`;
process.env.CORS_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174';
process.env.MONGODB_URI = 'mongodb://placeholder/live';
delete process.env.REDIS_URL;
const { mkdtempSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'sw-live-'));

const { default: express } = await import('express');
const { createServer } = await import('node:http');
const mongoose = (await import('mongoose')).default;
const { MongoMemoryServer } = await import('mongodb-memory-server');
const { getAuth } = await import('firebase-admin/auth');
const { createApp } = await import('../../src/app.js');
const { attachSocket } = await import('../../src/socket/index.js');
const { identity } = await import('../../src/services/identity.service.js');
const { setMailer } = await import('../../src/services/mailer.service.js');
const { seedCatalog } = await import('../../src/scripts/seedData.js');
const { startWorker } = await import('../../src/jobs/queue.js');
await import('../../src/services/notification.service.js');
const { OutboxMailer } = await import('../helpers/fakes.js');

const mongod = await MongoMemoryServer.create();
await mongoose.connect(mongod.getUri(), { dbName: 'soundwave_live' });
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
setMailer(new OutboxMailer());
await seedCatalog();
startWorker(500);
await identity().verifyIdToken('warm-up').catch(() => undefined); // initialise the Firebase admin SDK now

const SAFE = /^sw-live-[a-z0-9.-]+@example\.com$/;
const root = express();
root.use(express.json());
root.post('/__live/verify', async (req, res) => {
  const email = String(req.body.email ?? '');
  if (!SAFE.test(email)) return res.status(403).json({ error: 'only sw-live-*@example.com throwaway users' });
  const u = await getAuth().getUserByEmail(email);
  await getAuth().updateUser(u.uid, { emailVerified: true });
  res.json({ ok: true });
});
root.post('/__live/cleanup', async (req, res) => {
  const email = String(req.body.email ?? '');
  if (!SAFE.test(email)) return res.status(403).json({ error: 'only sw-live-*@example.com throwaway users' });
  try { await getAuth().deleteUser((await getAuth().getUserByEmail(email)).uid); } catch { /* already gone */ }
  res.json({ ok: true });
});
root.use(createApp());
const server = createServer(root);
await attachSocket(server);
server.listen(Number(process.env.PORT), () => console.log(`LIVE backend ready on :${process.env.PORT}`));
const stop = async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
