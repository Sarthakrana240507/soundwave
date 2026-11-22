/**
 * E2E harness: the REAL app (Express + Socket.IO + Mongoose) on an in-memory MongoDB, with the Firebase verifier and
 * mailer replaced by in-memory fakes. Never used in production. Run with: npx tsx tests/e2e/server.ts
 */
process.env.NODE_ENV = 'test';
process.env.PORT ??= '4000';
process.env.JWT_ACCESS_SECRET ??= 'e2e-access-secret-e2e-access-secret-123';
process.env.STREAM_URL_SECRET ??= 'e2e-stream-secret-e2e-stream-secret-123';
process.env.API_BASE_URL ??= `http://localhost:${process.env.PORT}`; // override to the web origin to mimic production, where the proxy makes API and web one origin
process.env.CORS_ORIGINS = 'http://localhost:5173,http://localhost:4173,http://localhost:4174,http://127.0.0.1:5173,http://localhost:5174,http://localhost:5180,http://127.0.0.1:5180'; // web, admin, flutter-web dev
process.env.MONGODB_URI = 'mongodb://placeholder/e2e';
delete process.env.REDIS_URL;

const { mkdtempSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'sw-e2e-'));

const { default: express } = await import('express');
const { createServer } = await import('node:http');
const mongoose = (await import('mongoose')).default;
const { MongoMemoryServer } = await import('mongodb-memory-server');
const { createApp } = await import('../../src/app.js');
const { attachSocket } = await import('../../src/socket/index.js');
const { setIdentityProvider } = await import('../../src/services/identity.service.js');
const { setMailer } = await import('../../src/services/mailer.service.js');
const { seedCatalog } = await import('../../src/scripts/seedData.js');
const { User, Artist } = await import('../../src/models/index.js');
const { drain, startWorker } = await import('../../src/jobs/queue.js');
await import('../../src/services/notification.service.js');
const { FakeIdentity, OutboxMailer } = await import('../helpers/fakes.js');

const mongod = await MongoMemoryServer.create();
await mongoose.connect(mongod.getUri(), { dbName: 'soundwave_e2e' });
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
const idp = new FakeIdentity();
const mail = new OutboxMailer();
setIdentityProvider(idp);
setMailer(mail);
await seedCatalog();
startWorker(500);

const { default: cors } = await import('cors');
const root = express();
// The /__e2e helpers sit outside the app's own CORS middleware; cross-origin test clients (Flutter web) need it too.
root.use(cors({ origin: process.env.CORS_ORIGINS!.split(','), credentials: true }));
root.use(express.json());
// test-only helpers (this file is never imported by the production entrypoint)
root.post('/__e2e/signin', (req, res) => {
  try { res.json({ idToken: idp.signIn(req.body.email, req.body.password) }); } catch { res.status(401).json({ error: 'bad credentials' }); }
});
root.post('/__e2e/google', (req, res) => res.json({ idToken: idp.googleSignIn(req.body.email, req.body.name) }));
root.post('/__e2e/verify', (req, res) => { idp.markVerified(req.body.email); res.json({ ok: true }); });
root.post('/__e2e/plan', async (req, res) => { await User.updateOne({ email: req.body.email }, { plan: req.body.plan }); res.json({ ok: true }); });
root.post('/__e2e/promote', async (req, res) => {
  // role: 'admin' | 'artist'. Artists get a fresh artist profile linked to the account.
  const { email, role, artistName } = req.body as { email: string; role: 'admin' | 'artist'; artistName?: string };
  const patch: Record<string, unknown> = { role };
  if (role === 'artist') {
    const name = artistName ?? `Artist ${Date.now()}`;
    const a = await Artist.create({ name, slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`, ownerUserId: (await User.findOne({ email }))?._id });
    patch.artistId = a._id;
  }
  await User.updateOne({ email }, patch);
  res.json({ ok: true });
});
root.post('/__e2e/drain', async (_req, res) => res.json({ ran: await drain() }));
root.get('/__e2e/mail', (_req, res) => res.json(mail.sent));
root.use(createApp());

const server = createServer(root);
await attachSocket(server);
server.listen(Number(process.env.PORT), () => {
  console.log(`E2E backend ready on :${process.env.PORT}`);
  if (process.env.DEMO === '1') void seedDemoAccounts();
});

/** `npm run demo`: ready-made, already-verified accounts so the apps can be tried with no Firebase and no MongoDB install. */
async function seedDemoAccounts() {
  const PASSWORD = 'Demo-pass-123!';
  const base = `http://127.0.0.1:${process.env.PORT}/api/v1`;
  const accounts: { email: string; name: string; plan?: string; role?: 'admin' | 'artist' }[] = [
    { email: 'listener@demo.test', name: 'Demo Listener' },
    { email: 'premium@demo.test', name: 'Demo Premium', plan: 'premium' },
    { email: 'artist@demo.test', name: 'Demo Artist', role: 'artist' },
    { email: 'admin@demo.test', name: 'Demo Admin', plan: 'premium', role: 'admin' },
  ];
  for (const a of accounts) {
    const r = await fetch(`${base}/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: a.email, password: PASSWORD, displayName: a.name }) });
    if (r.status !== 201) { console.error(`demo: could not create ${a.email} (HTTP ${r.status})`); continue; }
    idp.markVerified(a.email);
    if (a.plan) await User.updateOne({ email: a.email }, { plan: a.plan });
    if (a.role === 'admin') await User.updateOne({ email: a.email }, { role: 'admin' });
    if (a.role === 'artist') {
      const artist = await Artist.create({ name: a.name, slug: 'demo-artist', ownerUserId: (await User.findOne({ email: a.email }))?._id, status: 'approved' });
      await User.updateOne({ email: a.email }, { role: 'artist', artistId: artist._id });
    }
  }
  console.log(`
  ┌─ SoundWave DEMO ─ in-memory data, fake sign-in; everything resets when you stop this process ─────────────┐
  │  Accounts (password for all: ${PASSWORD})
  │    listener@demo.test   free listener          premium@demo.test  premium listener (downloads, rooms)
  │    artist@demo.test     artist studio           admin@demo.test    admin studio
  │  Web app    cd frontend/web   && VITE_E2E=true npm run dev      → http://localhost:5173
  │  Admin app  cd frontend/admin && VITE_E2E=true npm run dev      → http://localhost:5174
  │  Mobile     flutter run --dart-define=SW_E2E=true --dart-define=API_BASE_URL=http://<this-machine>:${process.env.PORT}
  └────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
`);
}
const stop = async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
