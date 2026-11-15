import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer | undefined;

export async function startTestDb() {
  // Many test files boot their own mongod in parallel; a rare startup race is retried rather than failing the suite.
  for (let attempt = 1; ; attempt++) {
    try {
      mongod = await MongoMemoryServer.create();
      break;
    } catch (err) {
      if (attempt >= 3) throw err;
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
  await mongoose.connect(mongod.getUri(), { dbName: 'soundwave_test' });
  await Promise.all(Object.values(mongoose.models).map((m) => m.init())); // build indexes (unique constraints)
}

export async function clearTestDb() {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
}

export async function stopTestDb() {
  await mongoose.disconnect();
  await mongod?.stop();
}
