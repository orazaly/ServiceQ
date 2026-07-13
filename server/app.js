import express from 'express';
import session from 'express-session';
import sqliteStoreFactory from 'better-sqlite3-session-store';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authRoutes } from './auth.js';
import { intakeRoutes } from './routes/intake.js';
import { adminOrderRoutes } from './routes/admin-orders.js';
import { adminCustomerRoutes } from './routes/admin-customers.js';
import { adminServiceRoutes } from './routes/admin-services.js';
import { adminSettingsRoutes } from './routes/admin-settings.js';

const SqliteStore = sqliteStoreFactory(session);
// better-sqlite3-session-store's `expired.clear` option cannot actually be
// disabled (`|| true` in its constructor), so opt out by overriding the
// interval starter — otherwise every createApp() leaks a 15-minute timer.
class QuietSqliteStore extends SqliteStore {
  startInterval() {}
}
const ROOT = path.dirname(fileURLToPath(import.meta.url));

export function createApp(db, {
  sessionSecret = 'yst-local-secret',
  logger = { error() {} },
  serveClient = false,
  sessionClear = false,
  uploadsDir,
} = {}) {
  const resolvedUploads = uploadsDir || fs.mkdtempSync(path.join(os.tmpdir(), 'yst-uploads-'));
  const app = express();
  app.use(express.json());
  const StoreClass = sessionClear ? SqliteStore : QuietSqliteStore;
  app.use(session({
    store: new StoreClass({ client: db, expired: { clear: true, intervalMs: 900000 } }),
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 8 * 60 * 60 * 1000 },
  }));

  app.use('/api', intakeRoutes(db, { uploadsDir: resolvedUploads }));
  app.use('/api/admin', authRoutes(db));
  app.use('/api/admin/orders', adminOrderRoutes(db, { uploadsDir: resolvedUploads }));
  app.use('/api/admin/customers', adminCustomerRoutes(db));
  app.use('/api/admin/services', adminServiceRoutes(db));
  app.use('/api/admin/settings', adminSettingsRoutes(db));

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
