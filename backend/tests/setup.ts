// Runs before any test file imports app code, so config/env.ts validates this environment.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://placeholder/overridden-by-memory-server';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-test-access-secret-123';
process.env.STREAM_URL_SECRET = 'test-stream-secret-test-stream-secret-123';
delete process.env.REDIS_URL;
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'sw-storage-'));
process.env.PAYMENT_WEBHOOK_SECRET = 'whsec_test_secret_0123456789abcdef';
