import express from 'express';
import cors from 'cors';
import { getHostRegistry } from './mockServer';
import { getDb, closeDb, runMigrations } from './db';
import { getEmitterManager } from './emitter';
import { registerRoutes } from './routes';

const app = express();
app.use(cors());
app.use(express.json({ limit: '4mb' }));

app.get('/healthz', (_req, res) => {
  res.json({ ok: true });
});

const db = getDb();
const migrationResult = runMigrations(db);
console.log(`db ready: ${migrationResult.applied} migrations applied`);

registerRoutes(app, db);

const port = Number(process.env.PORT) || 5180;
const server = app.listen(port, () => {
  console.log(`listening on http://localhost:${port}`);
});

const registry = getHostRegistry();
const emitterMgr = getEmitterManager();

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[shutdown] ${signal} received, stopping ${emitterMgr.list().length} emitters and ${registry.list().length} mock hosts`);
  try {
    await emitterMgr.stopAll();
  } catch (err) {
    console.error('[shutdown] error stopping emitters', err);
  }
  try {
    await registry.stopAll();
  } catch (err) {
    console.error('[shutdown] error stopping mock hosts', err);
  }
  try {
    closeDb();
  } catch (err) {
    console.error('[shutdown] error closing db', err);
  }
  server.close(() => {
    process.exit(0);
  });
  // hard exit if close stalls
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
