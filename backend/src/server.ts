import { createServer } from 'node:http';
import { createApp } from './app.js';
import { connectMongo, disconnectMongo } from './config/db.js';
import { closeRedis, getRedis } from './config/redis.js';
import { env } from './config/env.js';
import { attachSocket } from './socket/index.js';
import { startMaintenance } from './jobs/maintenance.js';
import { startWorker } from './jobs/queue.js';
import './services/notification.service.js'; // registers background job handlers
import { logger } from './utils/logger.js';

async function main() {
  await connectMongo();
  getRedis();
  const stopWorker = startWorker();
  const stopMaintenance = startMaintenance();
  const server = createServer(createApp());
  await attachSocket(server);
  server.listen(env.PORT, () => logger.info({ port: env.PORT, env: env.NODE_ENV }, 'SoundWave API listening'));

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    stopWorker();
    stopMaintenance();
    server.close();
    await Promise.allSettled([disconnectMongo(), closeRedis()]);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
