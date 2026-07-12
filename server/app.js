import express from 'express';
import session from 'express-session';
import sqliteStoreFactory from 'better-sqlite3-session-store';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authRoutes } from './auth.js';

const SqliteStore = sqliteStoreFactory(session);
const ROOT = path.dirname(fileURLToPath(import.meta.url));

export function createApp(db, {
  sessionSecret = 'yst-local-secret',
  logger = { error() {} },
  serveClient = false,
  sessionClear = false,
} = {}) {
  const app = express();
  app.use(express.json());
  app.use(session({
    store: new SqliteStore({ client: db, expired: { clear: sessionClear, intervalMs: 900000 } }),
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 8 * 60 * 60 * 1000 },
  }));

  app.use('/api/admin', authRoutes(db));

  // NOTE: this /api 404 must stay AFTER every API route mount.
  // Tasks 3-6 insert their app.use(...) mounts ABOVE this line.
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  if (serveClient) {
    const dist = path.join(ROOT, '..', 'client', 'dist');
    app.use(express.static(dist));
    app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    logger.error(`${req.method} ${req.originalUrl}`, err);
    res.status(500).json({ error: 'Server error' });
  });

  return app;
}
