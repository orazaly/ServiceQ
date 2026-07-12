# YST Detailing Intake + CRM Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A locally-run bilingual web app where car-wash customers self-order services on a kiosk-style form, creating work-order tickets managed in an admin CRM (queue, customers, services, settings).

**Architecture:** Single Node.js/Express process serving a JSON API (`/api/*`) plus a pre-built React (Vite) SPA. One SQLite file via better-sqlite3. Kiosk at `/`, admin at `/admin` behind session login. Admin queue polls every 5s.

**Tech Stack:** Node.js 20+, Express 4, better-sqlite3, express-session + better-sqlite3-session-store, bcryptjs, qrcode-terminal; React 18, Vite 5, react-router-dom 6; Vitest + supertest for API tests.

**Spec:** `docs/superpowers/specs/2026-07-12-yst-intake-crm-design.md` (approved).

## Global Constraints

- Repo root is the `yst-detailing/` folder; all paths below are relative to it.
- Node.js >= 20. Server code is ESM (`"type": "module"`).
- Express **4** (`npm install express@4`) — do not use Express 5 (wildcard route syntax differs).
- DB columns snake_case; API JSON camelCase.
- All timestamps stored via SQLite `datetime('now','localtime')` (single shop PC — local time everywhere).
- Vehicle sizes exactly: `'sedan' | 'suv' | 'truck_van'`.
- Order statuses exactly: `'waiting' | 'in_progress' | 'done' | 'cancelled'`.
- Service categories exactly: `'package' | 'addon'`.
- Default admin: username `admin`, password `admin123`; `password_changed` setting (`'0'`/`'1'`) drives the admin warning banner.
- Totals are computed server-side only; client totals are never trusted.
- Order items snapshot service names + price at write time; editing the menu never rewrites history.
- Every user-visible UI string goes through i18n `t()` with entries in BOTH `en.json` and `zh.json` (dictionaries fully written in Task 7 — later tasks only reference existing keys).
- Tests use `createDb(':memory:')`; never touch `data/`.
- Commit after every task (messages given per task).

---

### Task 1: Project scaffold + database module (schema, seed, settings)

**Files:**
- Create: `package.json`, `.gitignore`
- Create: `server/seed-data.js`
- Create: `server/db.js`
- Test: `tests/db.test.js`

**Interfaces:**
- Consumes: nothing (first task)
- Produces:
  - `createDb(dbPath: string) => Database` — opens/creates DB, applies schema, seeds services + settings; `':memory:'` supported.
  - `getSetting(db, key: string) => string | null`
  - `setSetting(db, key: string, value: string) => void`
  - `SEED_SERVICES` — array of 12 service objects (6 packages, 6 add-ons).
  - Tables: `customers`, `vehicles`, `services`, `orders`, `order_items`, `settings` (columns below are relied on by every later task).

- [ ] **Step 1: Verify Node version**

Run: `node -v`
Expected: `v20.x` or higher. If Node is missing, install the LTS from https://nodejs.org before continuing.

- [ ] **Step 2: Create package.json and .gitignore**

`package.json`:

```json
{
  "name": "yst-detailing",
  "private": true,
  "type": "module",
  "engines": { "node": ">=20" },
  "scripts": {
    "start": "node server/index.js",
    "dev": "node server/index.js --demo",
    "test": "vitest run",
    "setup": "npm install && npm --prefix client install && npm --prefix client run build"
  }
}
```

`.gitignore`:

```
node_modules/
client/node_modules/
client/dist/
data/
*.log
```

- [ ] **Step 3: Install server dependencies**

Run (in repo root):

```bash
npm install express@4 better-sqlite3 express-session better-sqlite3-session-store bcryptjs qrcode-terminal
npm install -D vitest supertest
```

Expected: installs succeed (better-sqlite3 ships Windows prebuilds for Node 20/22).

- [ ] **Step 4: Write the failing test**

`tests/db.test.js`:

```js
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDb, getSetting, setSetting } from '../server/db.js';

describe('createDb', () => {
  it('creates schema and seeds the service menu', () => {
    const db = createDb(':memory:');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
    for (const t of ['customers', 'vehicles', 'services', 'orders', 'order_items', 'settings']) {
      expect(tables).toContain(t);
    }
    const services = db.prepare('SELECT * FROM services').all();
    expect(services.filter((s) => s.category === 'package')).toHaveLength(6);
    expect(services.filter((s) => s.category === 'addon')).toHaveLength(6);
    expect(services.every((s) => s.name_en && s.name_zh)).toBe(true);
  });

  it('seeds default settings including a hashed admin password', () => {
    const db = createDb(':memory:');
    expect(getSetting(db, 'shop_name')).toBe('YST Detailing');
    expect(getSetting(db, 'default_language')).toBe('en');
    expect(getSetting(db, 'password_changed')).toBe('0');
    expect(getSetting(db, 'admin_password_hash')).toMatch(/^\$2[aby]\$/);
    expect(getSetting(db, 'admin_password_hash')).not.toContain('admin123');
  });

  it('does not re-seed an existing database file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yst-test-'));
    const file = path.join(dir, 'test.db');
    createDb(file).close();
    setSetting(createDb(file), 'shop_name', 'Renamed');
    const db = createDb(file);
    expect(db.prepare('SELECT COUNT(*) AS n FROM services').get().n).toBe(12);
    expect(getSetting(db, 'shop_name')).toBe('Renamed');
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('setSetting upserts values', () => {
    const db = createDb(':memory:');
    setSetting(db, 'shop_name', 'X');
    expect(getSetting(db, 'shop_name')).toBe('X');
  });
});
```

- [ ] **Step 5: Run test to verify it fails**

Run: `npx vitest run tests/db.test.js`
Expected: FAIL — cannot find module `../server/db.js`.

- [ ] **Step 6: Write seed data**

`server/seed-data.js`:

```js
export const SEED_SERVICES = [
  { category: 'package', nameEn: 'Exterior Wash', nameZh: '外部清洗', descriptionEn: 'Hand wash, wheels, and dry', descriptionZh: '人工洗车、轮毂清洁、擦干', priceSedan: 40, priceSuv: 50, priceTruckVan: 60, sortOrder: 1 },
  { category: 'package', nameEn: 'Interior Cleaning', nameZh: '内饰清洁', descriptionEn: 'Vacuum, wipe-down, windows', descriptionZh: '吸尘、擦拭、车窗清洁', priceSedan: 60, priceSuv: 70, priceTruckVan: 80, sortOrder: 2 },
  { category: 'package', nameEn: 'Interior + Exterior Wash', nameZh: '内外清洗', descriptionEn: 'Full inside and outside clean (IO)', descriptionZh: '车内外全面清洁 (IO)', priceSedan: 100, priceSuv: 120, priceTruckVan: 140, sortOrder: 3 },
  { category: 'package', nameEn: 'Full Detail', nameZh: '全车精洗', descriptionEn: 'Deep interior + exterior detail (IOS)', descriptionZh: '深度内外精洗 (IOS)', priceSedan: 180, priceSuv: 200, priceTruckVan: 220, sortOrder: 4 },
  { category: 'package', nameEn: 'Interior Steam Clean', nameZh: '内饰蒸汽清洁', descriptionEn: 'Steam sanitize seats, carpets, surfaces', descriptionZh: '蒸汽深度清洁座椅、地毯及内饰', priceSedan: 140, priceSuv: 160, priceTruckVan: 180, sortOrder: 5 },
  { category: 'package', nameEn: 'Polish', nameZh: '抛光', descriptionEn: 'Machine polish for paint shine', descriptionZh: '机器抛光，恢复漆面光泽', priceSedan: 150, priceSuv: 180, priceTruckVan: 210, sortOrder: 6 },
  { category: 'addon', nameEn: 'Wax', nameZh: '打蜡', descriptionEn: 'Protective hand wax', descriptionZh: '手工上蜡保护漆面', priceSedan: 30, priceSuv: 35, priceTruckVan: 40, sortOrder: 1 },
  { category: 'addon', nameEn: 'Leather Care', nameZh: '皮革护理', descriptionEn: 'Clean and condition leather', descriptionZh: '皮革清洁与养护', priceSedan: 50, priceSuv: 60, priceTruckVan: 70, sortOrder: 2 },
  { category: 'addon', nameEn: 'Seat Shampoo', nameZh: '座椅清洗', descriptionEn: 'Shampoo fabric seats', descriptionZh: '织物座椅深度清洗', priceSedan: 40, priceSuv: 50, priceTruckVan: 60, sortOrder: 3 },
  { category: 'addon', nameEn: 'Quick Interior Steam', nameZh: '快速蒸汽', descriptionEn: 'Quick steam refresh', descriptionZh: '快速蒸汽清新处理', priceSedan: 25, priceSuv: 30, priceTruckVan: 35, sortOrder: 4 },
  { category: 'addon', nameEn: 'Pet Hair Removal', nameZh: '宠物毛发清理', descriptionEn: 'Remove pet hair from interior', descriptionZh: '清除车内宠物毛发', priceSedan: 40, priceSuv: 50, priceTruckVan: 60, sortOrder: 5 },
  { category: 'addon', nameEn: 'Engine Bay Cleaning', nameZh: '发动机舱清洁', descriptionEn: 'Degrease and dress engine bay', descriptionZh: '发动机舱除油清洁', priceSedan: 40, priceSuv: 40, priceTruckVan: 40, sortOrder: 6 },
];
```

- [ ] **Step 7: Write the database module**

`server/db.js`:

```js
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { SEED_SERVICES } from './seed-data.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  email TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  make_model TEXT NOT NULL,
  size TEXT NOT NULL CHECK (size IN ('sedan','suv','truck_van')),
  color TEXT,
  plate TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL CHECK (category IN ('package','addon')),
  name_en TEXT NOT NULL,
  name_zh TEXT NOT NULL,
  description_en TEXT,
  description_zh TEXT,
  price_sedan REAL NOT NULL,
  price_suv REAL NOT NULL,
  price_truck_van REAL NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','in_progress','done','cancelled')),
  total REAL NOT NULL,
  customer_notes TEXT,
  staff_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  completed_at TEXT
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  service_id INTEGER REFERENCES services(id),
  name_en TEXT NOT NULL,
  name_zh TEXT NOT NULL,
  price REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

export function createDb(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  seedServices(db);
  seedSettings(db);
  return db;
}

export function getSetting(db, key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
}

function seedServices(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM services').get().n > 0) return;
  const insert = db.prepare(`
    INSERT INTO services (category, name_en, name_zh, description_en, description_zh,
                          price_sedan, price_suv, price_truck_van, sort_order)
    VALUES (@category, @nameEn, @nameZh, @descriptionEn, @descriptionZh,
            @priceSedan, @priceSuv, @priceTruckVan, @sortOrder)`);
  db.transaction((rows) => rows.forEach((r) => insert.run(r)))(SEED_SERVICES);
}

function seedSettings(db) {
  if (getSetting(db, 'admin_password_hash') === null) {
    setSetting(db, 'admin_password_hash', bcrypt.hashSync('admin123', 10));
  }
  for (const [key, value] of [['password_changed', '0'], ['shop_name', 'YST Detailing'], ['default_language', 'en']]) {
    if (getSetting(db, key) === null) setSetting(db, key, value);
  }
}
```

- [ ] **Step 8: Run test to verify it passes**

Run: `npx vitest run tests/db.test.js`
Expected: 4 tests PASS.

- [ ] **Step 9: Commit**

```bash
git add package.json package-lock.json .gitignore server/ tests/
git commit -m "feat: project scaffold, sqlite schema, service menu seed"
```

---

### Task 2: App factory, sessions, admin auth, logging + error handling

**Files:**
- Create: `server/logger.js`
- Create: `server/auth.js`
- Create: `server/app.js`
- Test: `tests/auth.test.js`

**Interfaces:**
- Consumes: `createDb`, `getSetting` from `server/db.js`.
- Produces:
  - `createApp(db, { sessionSecret?, logger?, serveClient?, sessionClear? }) => express.Application`
  - `requireAdmin(req, res, next)` — 401 JSON `{ error: 'Not logged in' }` unless `req.session.isAdmin`.
  - `authRoutes(db) => Router` with `POST /login`, `POST /logout`, `GET /me` (mounted at `/api/admin`).
  - `createLogger(logDir) => { error(message, err) }` — appends to `server-YYYY-MM-DD.log`.

- [ ] **Step 1: Write the failing test**

`tests/auth.test.js`:

```js
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';

let app;
beforeEach(() => { app = createApp(createDb(':memory:')); });

describe('admin auth', () => {
  it('rejects a wrong password', async () => {
    const res = await request(app).post('/api/admin/login').send({ username: 'admin', password: 'nope' });
    expect(res.status).toBe(401);
  });

  it('rejects a wrong username', async () => {
    const res = await request(app).post('/api/admin/login').send({ username: 'root', password: 'admin123' });
    expect(res.status).toBe(401);
  });

  it('logs in with default credentials and reports passwordChanged=false', async () => {
    const agent = request.agent(app);
    const login = await agent.post('/api/admin/login').send({ username: 'admin', password: 'admin123' });
    expect(login.status).toBe(200);
    const me = await agent.get('/api/admin/me');
    expect(me.body).toEqual({ loggedIn: true, passwordChanged: false });
  });

  it('reports loggedIn=false without a session', async () => {
    const res = await request(app).get('/api/admin/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ loggedIn: false });
  });

  it('logout ends the session', async () => {
    const agent = request.agent(app);
    await agent.post('/api/admin/login').send({ username: 'admin', password: 'admin123' });
    await agent.post('/api/admin/logout');
    const me = await agent.get('/api/admin/me');
    expect(me.body.loggedIn).toBe(false);
  });

  it('returns JSON 404 for unknown API paths', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Not found' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/auth.test.js`
Expected: FAIL — cannot find module `../server/app.js`.

- [ ] **Step 3: Write logger, auth, and app factory**

`server/logger.js`:

```js
import fs from 'node:fs';
import path from 'node:path';

export function createLogger(logDir) {
  fs.mkdirSync(logDir, { recursive: true });
  return {
    error(message, err) {
      const stamp = new Date().toISOString();
      const line = `${stamp} ERROR ${message}${err ? ' ' + (err.stack || err) : ''}\n`;
      fs.appendFileSync(path.join(logDir, `server-${stamp.slice(0, 10)}.log`), line);
    },
  };
}
```

`server/auth.js`:

```js
import express from 'express';
import bcrypt from 'bcryptjs';
import { getSetting } from './db.js';

export function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin) return next();
  res.status(401).json({ error: 'Not logged in' });
}

export function authRoutes(db) {
  const router = express.Router();

  router.post('/login', (req, res) => {
    const { username, password } = req.body || {};
    const hash = getSetting(db, 'admin_password_hash');
    if (username === 'admin' && bcrypt.compareSync(String(password || ''), hash)) {
      req.session.isAdmin = true;
      return res.json({ ok: true });
    }
    res.status(401).json({ error: 'Invalid username or password' });
  });

  router.post('/logout', (req, res) => {
    req.session.destroy(() => res.json({ ok: true }));
  });

  router.get('/me', (req, res) => {
    if (!req.session || !req.session.isAdmin) return res.json({ loggedIn: false });
    res.json({ loggedIn: true, passwordChanged: getSetting(db, 'password_changed') === '1' });
  });

  return router;
}
```

`server/app.js`:

```js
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/auth.test.js`
Expected: 6 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add server/ tests/
git commit -m "feat: app factory with sqlite sessions, admin auth, error logging"
```

---

### Task 3: Public intake API (config, services, order submission)

**Files:**
- Create: `server/serialize.js`
- Create: `server/routes/intake.js`
- Modify: `server/app.js` (mount intake routes)
- Test: `tests/intake.test.js`

**Interfaces:**
- Consumes: `createApp`, `getSetting`, tables from Tasks 1–2.
- Produces:
  - `serviceJson(row) => { id, category, nameEn, nameZh, descriptionEn, descriptionZh, prices: { sedan, suv, truckVan }, sortOrder, active }`
  - `orderJson(db, id) => { id, status, total, customerNotes, staffNotes, createdAt, completedAt, customer: { id, name, phone }, vehicle: { id, makeModel, size }, items: [{ id, serviceId, nameEn, nameZh, price }] } | null`
  - `normalizePhone(raw) => string(10-11 digits) | null`
  - `intakeRoutes(db) => Router` with `GET /config`, `GET /services`, `POST /orders` (mounted at `/api`).

- [ ] **Step 1: Write the failing test**

`tests/intake.test.js`:

```js
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';

let db, app;
beforeEach(() => { db = createDb(':memory:'); app = createApp(db); });

const pkgId = () => db.prepare("SELECT id FROM services WHERE category = 'package' ORDER BY sort_order LIMIT 1").get().id;
const addonId = () => db.prepare("SELECT id FROM services WHERE category = 'addon' ORDER BY sort_order LIMIT 1").get().id;

const validBody = () => ({
  customer: { name: 'Ronny Chen', phone: '(437) 973-1413' },
  vehicle: { makeModel: 'Tesla Model 3', size: 'sedan' },
  serviceIds: [pkgId(), addonId()],
  customerNotes: 'scratch on rear bumper',
});

describe('GET /api/config', () => {
  it('returns shop name and default language', async () => {
    const res = await request(app).get('/api/config');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ shopName: 'YST Detailing', defaultLanguage: 'en' });
  });
});

describe('GET /api/services', () => {
  it('returns active services with packages first', async () => {
    const res = await request(app).get('/api/services');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(12);
    expect(res.body[0].category).toBe('package');
    expect(res.body[0].prices).toHaveProperty('sedan');
    expect(res.body.at(-1).category).toBe('addon');
  });

  it('hides inactive services', async () => {
    db.prepare('UPDATE services SET active = 0 WHERE id = ?').run(pkgId());
    const res = await request(app).get('/api/services');
    expect(res.body).toHaveLength(11);
  });
});

describe('POST /api/orders', () => {
  it('creates customer, vehicle, order, and snapshot items', async () => {
    const res = await request(app).post('/api/orders').send(validBody());
    expect(res.status).toBe(201);
    expect(res.body.orderId).toBeGreaterThan(0);
    const pkg = db.prepare('SELECT * FROM services WHERE id = ?').get(pkgId());
    const addon = db.prepare('SELECT * FROM services WHERE id = ?').get(addonId());
    expect(res.body.total).toBe(pkg.price_sedan + addon.price_sedan);
    const cust = db.prepare('SELECT * FROM customers WHERE phone = ?').get('4379731413');
    expect(cust.name).toBe('Ronny Chen');
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(res.body.orderId);
    expect(order.status).toBe('waiting');
    expect(order.customer_notes).toBe('scratch on rear bumper');
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
    expect(items).toHaveLength(2);
    expect(items[0].price).toBe(pkg.price_sedan);
  });

  it('reuses an existing customer matched by normalized phone (name not overwritten)', async () => {
    await request(app).post('/api/orders').send(validBody());
    const again = validBody();
    again.customer = { name: 'Different Name', phone: '437-973-1413' };
    await request(app).post('/api/orders').send(again);
    const customers = db.prepare('SELECT * FROM customers').all();
    expect(customers).toHaveLength(1);
    expect(customers[0].name).toBe('Ronny Chen');
    expect(db.prepare('SELECT COUNT(*) AS n FROM vehicles').get().n).toBe(1);
    expect(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n).toBe(2);
  });

  it('rejects add-on-only orders', async () => {
    const body = validBody();
    body.serviceIds = [addonId()];
    expect((await request(app).post('/api/orders').send(body)).status).toBe(400);
  });

  it('rejects an invalid phone', async () => {
    const body = validBody();
    body.customer.phone = '12345';
    expect((await request(app).post('/api/orders').send(body)).status).toBe(400);
  });

  it('rejects unknown or inactive services', async () => {
    const bad = validBody();
    bad.serviceIds = [9999];
    expect((await request(app).post('/api/orders').send(bad)).status).toBe(400);
    db.prepare('UPDATE services SET active = 0 WHERE id = ?').run(pkgId());
    expect((await request(app).post('/api/orders').send(validBody())).status).toBe(400);
  });

  it('computes the total server-side, ignoring any client value', async () => {
    const res = await request(app).post('/api/orders').send({ ...validBody(), total: 1 });
    const pkg = db.prepare('SELECT * FROM services WHERE id = ?').get(pkgId());
    const addon = db.prepare('SELECT * FROM services WHERE id = ?').get(addonId());
    expect(res.body.total).toBe(pkg.price_sedan + addon.price_sedan);
  });

  it('rejects a bad vehicle size or blank make/model', async () => {
    const badSize = validBody();
    badSize.vehicle = { makeModel: 'Civic', size: 'boat' };
    expect((await request(app).post('/api/orders').send(badSize)).status).toBe(400);
    const noMm = validBody();
    noMm.vehicle = { makeModel: '  ', size: 'sedan' };
    expect((await request(app).post('/api/orders').send(noMm)).status).toBe(400);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/intake.test.js`
Expected: FAIL — routes return 404 (not yet mounted).

- [ ] **Step 3: Write serializers and intake routes**

`server/serialize.js`:

```js
export function serviceJson(row) {
  return {
    id: row.id,
    category: row.category,
    nameEn: row.name_en,
    nameZh: row.name_zh,
    descriptionEn: row.description_en,
    descriptionZh: row.description_zh,
    prices: { sedan: row.price_sedan, suv: row.price_suv, truckVan: row.price_truck_van },
    sortOrder: row.sort_order,
    active: !!row.active,
  };
}

export function orderJson(db, id) {
  const o = db.prepare(`
    SELECT o.*, c.name AS c_name, c.phone AS c_phone, v.make_model, v.size
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
    JOIN vehicles v ON v.id = o.vehicle_id
    WHERE o.id = ?`).get(id);
  if (!o) return null;
  const items = db.prepare('SELECT id, service_id, name_en, name_zh, price FROM order_items WHERE order_id = ? ORDER BY id')
    .all(id)
    .map((i) => ({ id: i.id, serviceId: i.service_id, nameEn: i.name_en, nameZh: i.name_zh, price: i.price }));
  return {
    id: o.id,
    status: o.status,
    total: o.total,
    customerNotes: o.customer_notes,
    staffNotes: o.staff_notes,
    createdAt: o.created_at,
    completedAt: o.completed_at,
    customer: { id: o.customer_id, name: o.c_name, phone: o.c_phone },
    vehicle: { id: o.vehicle_id, makeModel: o.make_model, size: o.size },
    items,
  };
}
```

`server/routes/intake.js`:

```js
import express from 'express';
import { getSetting } from '../db.js';
import { serviceJson } from '../serialize.js';

const PRICE_COLUMN = { sedan: 'price_sedan', suv: 'price_suv', truck_van: 'price_truck_van' };

export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 11 ? digits : null;
}

export function intakeRoutes(db) {
  const router = express.Router();

  const runCreateOrder = db.transaction(({ name, phone, email, makeModel, size, rows, sizeCol, customerNotes }) => {
    let cust = db.prepare('SELECT * FROM customers WHERE phone = ?').get(phone);
    if (!cust) {
      const info = db.prepare('INSERT INTO customers (name, phone, email) VALUES (?,?,?)').run(name, phone, email);
      cust = { id: Number(info.lastInsertRowid) };
    }
    let veh = db.prepare('SELECT * FROM vehicles WHERE customer_id = ? AND lower(make_model) = lower(?) AND size = ?')
      .get(cust.id, makeModel, size);
    if (!veh) {
      const info = db.prepare('INSERT INTO vehicles (customer_id, make_model, size) VALUES (?,?,?)').run(cust.id, makeModel, size);
      veh = { id: Number(info.lastInsertRowid) };
    }
    const total = rows.reduce((sum, s) => sum + s[sizeCol], 0);
    const orderInfo = db.prepare('INSERT INTO orders (customer_id, vehicle_id, status, total, customer_notes) VALUES (?,?,?,?,?)')
      .run(cust.id, veh.id, 'waiting', total, customerNotes);
    const insertItem = db.prepare('INSERT INTO order_items (order_id, service_id, name_en, name_zh, price) VALUES (?,?,?,?,?)');
    for (const s of rows) insertItem.run(orderInfo.lastInsertRowid, s.id, s.name_en, s.name_zh, s[sizeCol]);
    return { orderId: Number(orderInfo.lastInsertRowid), total };
  });

  router.get('/config', (req, res) => {
    res.json({ shopName: getSetting(db, 'shop_name'), defaultLanguage: getSetting(db, 'default_language') });
  });

  router.get('/services', (req, res) => {
    const rows = db.prepare(`
      SELECT * FROM services WHERE active = 1
      ORDER BY CASE category WHEN 'package' THEN 0 ELSE 1 END, sort_order, id`).all();
    res.json(rows.map(serviceJson));
  });

  router.post('/orders', (req, res) => {
    const body = req.body || {};
    const name = String(body.customer?.name || '').trim();
    const phone = normalizePhone(body.customer?.phone);
    const email = String(body.customer?.email || '').trim() || null;
    const makeModel = String(body.vehicle?.makeModel || '').trim();
    const size = body.vehicle?.size;
    const serviceIds = Array.isArray(body.serviceIds) ? [...new Set(body.serviceIds)] : [];

    if (!name) return res.status(400).json({ error: 'Name is required' });
    if (!phone) return res.status(400).json({ error: 'Valid phone is required' });
    if (!makeModel) return res.status(400).json({ error: 'Vehicle make and model is required' });
    if (!PRICE_COLUMN[size]) return res.status(400).json({ error: 'Invalid vehicle size' });
    if (serviceIds.length === 0) return res.status(400).json({ error: 'At least one service is required' });

    const placeholders = serviceIds.map(() => '?').join(',');
    const rows = db.prepare(`SELECT * FROM services WHERE active = 1 AND id IN (${placeholders})`).all(...serviceIds);
    if (rows.length !== serviceIds.length) return res.status(400).json({ error: 'Unknown or inactive service selected' });
    if (!rows.some((r) => r.category === 'package')) return res.status(400).json({ error: 'At least one wash package is required' });

    const result = runCreateOrder({
      name, phone, email, makeModel, size,
      rows, sizeCol: PRICE_COLUMN[size],
      customerNotes: String(body.customerNotes || '').trim() || null,
    });
    res.status(201).json(result);
  });

  return router;
}
```

- [ ] **Step 4: Mount intake routes in the app factory**

In `server/app.js`, add the import:

```js
import { intakeRoutes } from './routes/intake.js';
```

and add this line immediately BEFORE `app.use('/api/admin', authRoutes(db));`:

```js
  app.use('/api', intakeRoutes(db));
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/intake.test.js tests/auth.test.js`
Expected: all tests PASS (auth still green).

- [ ] **Step 6: Commit**

```bash
git add server/ tests/
git commit -m "feat: public intake API - config, service menu, order submission"
```

---

### Task 4: Admin orders API (queue, status, item editing)

**Files:**
- Create: `server/routes/admin-orders.js`
- Modify: `server/app.js` (mount)
- Create: `tests/helpers.js`
- Test: `tests/admin-orders.test.js`

**Interfaces:**
- Consumes: `requireAdmin`, `orderJson`, intake POST (used by tests to create orders).
- Produces:
  - `adminOrderRoutes(db) => Router` mounted at `/api/admin/orders`:
    - `GET /` — today's orders (all statuses), newest first, full `orderJson` shape.
    - `GET /:id` — one order or 404.
    - `PATCH /:id` — body `{ status?, staffNotes? }`; `status: 'done'` stamps `completedAt`, any other status clears it; returns updated `orderJson`.
    - `PUT /:id/items` — body `{ items: [{ serviceId?, nameEn, nameZh, price }] }`; replaces all items, recomputes total; returns updated `orderJson`.
  - Test helpers: `loginAgent(app) => supertest agent (logged in)`, `submitOrder(app, db, overrides?) => supertest response`.

- [ ] **Step 1: Write test helpers**

`tests/helpers.js`:

```js
import request from 'supertest';

export async function loginAgent(app) {
  const agent = request.agent(app);
  await agent.post('/api/admin/login').send({ username: 'admin', password: 'admin123' });
  return agent;
}

export async function submitOrder(app, db, overrides = {}) {
  const pkg = db.prepare("SELECT id FROM services WHERE category = 'package' ORDER BY sort_order LIMIT 1").get().id;
  return request(app).post('/api/orders').send({
    customer: { name: 'Test Person', phone: '6475551234' },
    vehicle: { makeModel: 'Civic', size: 'sedan' },
    serviceIds: [pkg],
    ...overrides,
  });
}
```

- [ ] **Step 2: Write the failing test**

`tests/admin-orders.test.js`:

```js
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loginAgent, submitOrder } from './helpers.js';

let db, app;
beforeEach(() => { db = createDb(':memory:'); app = createApp(db); });

describe('admin orders API', () => {
  it('requires login', async () => {
    expect((await request(app).get('/api/admin/orders')).status).toBe(401);
  });

  it("lists today's orders with customer, vehicle, and items", async () => {
    await submitOrder(app, db);
    const agent = await loginAgent(app);
    const res = await agent.get('/api/admin/orders');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].customer.name).toBe('Test Person');
    expect(res.body[0].vehicle.makeModel).toBe('Civic');
    expect(res.body[0].items).toHaveLength(1);
    expect(res.body[0].status).toBe('waiting');
  });

  it('fetches a single order and 404s for unknown ids', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    expect((await agent.get(`/api/admin/orders/${body.orderId}`)).body.id).toBe(body.orderId);
    expect((await agent.get('/api/admin/orders/9999')).status).toBe(404);
  });

  it('updates status, stamping completed_at only while done', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    let res = await agent.patch(`/api/admin/orders/${body.orderId}`).send({ status: 'in_progress' });
    expect(res.body.status).toBe('in_progress');
    expect(res.body.completedAt).toBeNull();
    res = await agent.patch(`/api/admin/orders/${body.orderId}`).send({ status: 'done' });
    expect(res.body.completedAt).toBeTruthy();
    res = await agent.patch(`/api/admin/orders/${body.orderId}`).send({ status: 'in_progress' });
    expect(res.body.completedAt).toBeNull();
  });

  it('rejects an invalid status', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    expect((await agent.patch(`/api/admin/orders/${body.orderId}`).send({ status: 'nope' })).status).toBe(400);
  });

  it('saves staff notes', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    const res = await agent.patch(`/api/admin/orders/${body.orderId}`).send({ staffNotes: 'customer waiting inside' });
    expect(res.body.staffNotes).toBe('customer waiting inside');
  });

  it('replaces items and recomputes the total', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    const res = await agent.put(`/api/admin/orders/${body.orderId}/items`).send({
      items: [
        { serviceId: null, nameEn: 'Custom Job', nameZh: '自定义项目', price: 75 },
        { serviceId: null, nameEn: 'Extra', nameZh: '额外项目', price: 25.5 },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(100.5);
    expect(res.body.items).toHaveLength(2);
  });

  it('rejects an empty items list and bad prices', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    expect((await agent.put(`/api/admin/orders/${body.orderId}/items`).send({ items: [] })).status).toBe(400);
    expect((await agent.put(`/api/admin/orders/${body.orderId}/items`).send({
      items: [{ nameEn: 'X', nameZh: 'X', price: -5 }],
    })).status).toBe(400);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run tests/admin-orders.test.js`
Expected: FAIL — 404 on `/api/admin/orders` (only the login test passes).

- [ ] **Step 4: Write admin order routes**

`server/routes/admin-orders.js`:

```js
import express from 'express';
import { requireAdmin } from '../auth.js';
import { orderJson } from '../serialize.js';

const STATUSES = ['waiting', 'in_progress', 'done', 'cancelled'];

export function adminOrderRoutes(db) {
  const router = express.Router();
  router.use(requireAdmin);

  router.get('/', (req, res) => {
    const ids = db.prepare(`
      SELECT id FROM orders
      WHERE date(created_at) = date('now','localtime')
      ORDER BY created_at DESC, id DESC`).all();
    res.json(ids.map((r) => orderJson(db, r.id)));
  });

  router.get('/:id', (req, res) => {
    const order = orderJson(db, Number(req.params.id));
    if (!order) return res.status(404).json({ error: 'Order not found' });
    res.json(order);
  });

  router.patch('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT id FROM orders WHERE id = ?').get(id)) {
      return res.status(404).json({ error: 'Order not found' });
    }
    const { status, staffNotes } = req.body || {};
    if (status !== undefined) {
      if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
      db.prepare(`
        UPDATE orders
        SET status = ?, completed_at = CASE WHEN ? = 'done' THEN datetime('now','localtime') ELSE NULL END
        WHERE id = ?`).run(status, status, id);
    }
    if (staffNotes !== undefined) {
      db.prepare('UPDATE orders SET staff_notes = ? WHERE id = ?').run(String(staffNotes).trim() || null, id);
    }
    res.json(orderJson(db, id));
  });

  router.put('/:id/items', (req, res) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT id FROM orders WHERE id = ?').get(id)) {
      return res.status(404).json({ error: 'Order not found' });
    }
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) return res.status(400).json({ error: 'Order needs at least one item' });
    for (const it of items) {
      if (!String(it.nameEn || '').trim() || !String(it.nameZh || '').trim()) {
        return res.status(400).json({ error: 'Item names are required in both languages' });
      }
      if (typeof it.price !== 'number' || Number.isNaN(it.price) || it.price < 0) {
        return res.status(400).json({ error: 'Item price must be a non-negative number' });
      }
    }
    db.transaction(() => {
      db.prepare('DELETE FROM order_items WHERE order_id = ?').run(id);
      const insert = db.prepare('INSERT INTO order_items (order_id, service_id, name_en, name_zh, price) VALUES (?,?,?,?,?)');
      let total = 0;
      for (const it of items) {
        insert.run(id, it.serviceId ?? null, String(it.nameEn).trim(), String(it.nameZh).trim(), it.price);
        total += it.price;
      }
      db.prepare('UPDATE orders SET total = ? WHERE id = ?').run(total, id);
    })();
    res.json(orderJson(db, id));
  });

  return router;
}
```

- [ ] **Step 5: Mount in app factory**

In `server/app.js`, add the import:

```js
import { adminOrderRoutes } from './routes/admin-orders.js';
```

and add this line immediately AFTER `app.use('/api/admin', authRoutes(db));`:

```js
  app.use('/api/admin/orders', adminOrderRoutes(db));
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx vitest run`
Expected: all test files PASS.

- [ ] **Step 7: Commit**

```bash
git add server/ tests/
git commit -m "feat: admin orders API - queue, status transitions, item editing"
```

---

### Task 5: Admin customers API (search, detail with history, create, update)

**Files:**
- Create: `server/routes/admin-customers.js`
- Modify: `server/app.js` (mount)
- Test: `tests/admin-customers.test.js`

**Interfaces:**
- Consumes: `requireAdmin`, `normalizePhone` (from `server/routes/intake.js`), `orderJson`.
- Produces: `adminCustomerRoutes(db) => Router` mounted at `/api/admin/customers`:
  - `GET /?search=` — up to 50 customers `{ id, name, phone, email, notes, createdAt, vehicles: [{ id, makeModel, size }] }`; empty search returns 50 newest.
  - `GET /:id` — customer + `orders: orderJson[]` (newest first) + `lifetimeTotal` (excludes cancelled).
  - `POST /` — `{ name, phone, email?, notes? }`; 409 on duplicate phone.
  - `PATCH /:id` — partial update; 409 on phone clash with another customer.

- [ ] **Step 1: Write the failing test**

`tests/admin-customers.test.js`:

```js
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loginAgent, submitOrder } from './helpers.js';

let db, app;
beforeEach(() => { db = createDb(':memory:'); app = createApp(db); });

describe('admin customers API', () => {
  it('requires login', async () => {
    expect((await request(app).get('/api/admin/customers')).status).toBe(401);
  });

  it('searches by partial name and by phone digits', async () => {
    await submitOrder(app, db);
    const agent = await loginAgent(app);
    expect((await agent.get('/api/admin/customers?search=test')).body).toHaveLength(1);
    expect((await agent.get('/api/admin/customers?search=647555')).body).toHaveLength(1);
    expect((await agent.get('/api/admin/customers?search=zzz')).body).toHaveLength(0);
    const all = await agent.get('/api/admin/customers');
    expect(all.body).toHaveLength(1);
    expect(all.body[0].vehicles).toHaveLength(1);
  });

  it('returns detail with order history and lifetime total excluding cancelled', async () => {
    const first = await submitOrder(app, db);
    await submitOrder(app, db);
    const agent = await loginAgent(app);
    await agent.patch(`/api/admin/orders/${first.body.orderId}`).send({ status: 'cancelled' });
    const custId = db.prepare('SELECT id FROM customers LIMIT 1').get().id;
    const res = await agent.get(`/api/admin/customers/${custId}`);
    expect(res.body.orders).toHaveLength(2);
    expect(res.body.lifetimeTotal).toBe(first.body.total);
    expect((await agent.get('/api/admin/customers/9999')).status).toBe(404);
  });

  it('creates a customer and rejects duplicate phones with 409', async () => {
    const agent = await loginAgent(app);
    const res = await agent.post('/api/admin/customers').send({ name: 'Zoe Li', phone: '(647) 927-0135' });
    expect(res.status).toBe(201);
    expect(res.body.phone).toBe('6479270135');
    const dup = await agent.post('/api/admin/customers').send({ name: 'Other', phone: '647-927-0135' });
    expect(dup.status).toBe(409);
  });

  it('updates a customer, validating phone uniqueness', async () => {
    const agent = await loginAgent(app);
    const a = (await agent.post('/api/admin/customers').send({ name: 'A', phone: '6470000001' })).body;
    const b = (await agent.post('/api/admin/customers').send({ name: 'B', phone: '6470000002' })).body;
    const ok = await agent.patch(`/api/admin/customers/${a.id}`).send({ name: 'A2', email: 'a@x.com' });
    expect(ok.body.name).toBe('A2');
    expect(ok.body.email).toBe('a@x.com');
    const clash = await agent.patch(`/api/admin/customers/${b.id}`).send({ phone: '647 000 0001' });
    expect(clash.status).toBe(409);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/admin-customers.test.js`
Expected: FAIL — 404 on `/api/admin/customers`.

- [ ] **Step 3: Write admin customer routes**

`server/routes/admin-customers.js`:

```js
import express from 'express';
import { requireAdmin } from '../auth.js';
import { normalizePhone } from './intake.js';
import { orderJson } from '../serialize.js';

function vehiclesFor(db, customerId) {
  return db.prepare('SELECT * FROM vehicles WHERE customer_id = ? ORDER BY id').all(customerId)
    .map((v) => ({ id: v.id, makeModel: v.make_model, size: v.size }));
}

function customerJson(db, row) {
  return {
    id: row.id, name: row.name, phone: row.phone, email: row.email,
    notes: row.notes, createdAt: row.created_at, vehicles: vehiclesFor(db, row.id),
  };
}

export function adminCustomerRoutes(db) {
  const router = express.Router();
  router.use(requireAdmin);

  router.get('/', (req, res) => {
    const q = String(req.query.search || '').trim();
    const rows = q
      ? db.prepare(`
          SELECT * FROM customers
          WHERE name LIKE '%' || ? || '%' OR phone LIKE '%' || ? || '%'
          ORDER BY name LIMIT 50`).all(q, q.replace(/\D/g, '') || q)
      : db.prepare('SELECT * FROM customers ORDER BY created_at DESC, id DESC LIMIT 50').all();
    res.json(rows.map((r) => customerJson(db, r)));
  });

  router.get('/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Customer not found' });
    const orders = db.prepare('SELECT id FROM orders WHERE customer_id = ? ORDER BY created_at DESC, id DESC')
      .all(row.id)
      .map((o) => orderJson(db, o.id));
    const lifetimeTotal = orders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.total, 0);
    res.json({ ...customerJson(db, row), orders, lifetimeTotal });
  });

  router.post('/', (req, res) => {
    const name = String(req.body?.name || '').trim();
    const phone = normalizePhone(req.body?.phone);
    if (!name) return res.status(400).json({ error: 'Name is required' });
    if (!phone) return res.status(400).json({ error: 'Valid phone is required' });
    if (db.prepare('SELECT id FROM customers WHERE phone = ?').get(phone)) {
      return res.status(409).json({ error: 'A customer with this phone already exists' });
    }
    const info = db.prepare('INSERT INTO customers (name, phone, email, notes) VALUES (?,?,?,?)').run(
      name, phone,
      String(req.body?.email || '').trim() || null,
      String(req.body?.notes || '').trim() || null,
    );
    res.status(201).json(customerJson(db, db.prepare('SELECT * FROM customers WHERE id = ?').get(info.lastInsertRowid)));
  });

  router.patch('/:id', (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!row) return res.status(404).json({ error: 'Customer not found' });
    const name = req.body?.name !== undefined ? String(req.body.name).trim() : row.name;
    if (!name) return res.status(400).json({ error: 'Name is required' });
    let phone = row.phone;
    if (req.body?.phone !== undefined) {
      phone = normalizePhone(req.body.phone);
      if (!phone) return res.status(400).json({ error: 'Valid phone is required' });
      if (db.prepare('SELECT id FROM customers WHERE phone = ? AND id != ?').get(phone, id)) {
        return res.status(409).json({ error: 'A customer with this phone already exists' });
      }
    }
    const email = req.body?.email !== undefined ? String(req.body.email).trim() || null : row.email;
    const notes = req.body?.notes !== undefined ? String(req.body.notes).trim() || null : row.notes;
    db.prepare('UPDATE customers SET name = ?, phone = ?, email = ?, notes = ? WHERE id = ?')
      .run(name, phone, email, notes, id);
    res.json(customerJson(db, db.prepare('SELECT * FROM customers WHERE id = ?').get(id)));
  });

  return router;
}
```

- [ ] **Step 4: Mount in app factory**

In `server/app.js`, add the import:

```js
import { adminCustomerRoutes } from './routes/admin-customers.js';
```

and add after the admin-orders mount:

```js
  app.use('/api/admin/customers', adminCustomerRoutes(db));
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run`
Expected: all test files PASS.

- [ ] **Step 6: Commit**

```bash
git add server/ tests/
git commit -m "feat: admin customers API - search, history, create, update"
```

---

### Task 6: Admin services + settings API (menu CRUD, shop settings, change password)

**Files:**
- Create: `server/routes/admin-services.js`
- Create: `server/routes/admin-settings.js`
- Modify: `server/app.js` (mount both)
- Test: `tests/admin-services.test.js`

**Interfaces:**
- Consumes: `requireAdmin`, `serviceJson`, `getSetting`/`setSetting`.
- Produces:
  - `adminServiceRoutes(db) => Router` at `/api/admin/services`: `GET /` (all incl. inactive), `POST /` (create), `PATCH /:id` (partial update incl. `active`).
  - `adminSettingsRoutes(db) => Router` at `/api/admin/settings`:
    - `GET /` → `{ shopName, defaultLanguage, passwordChanged }`
    - `PATCH /` — `{ shopName?, defaultLanguage? ('en'|'zh') }`
    - `PUT /password` — `{ currentPassword, newPassword (min 8) }`; sets `password_changed='1'`.

- [ ] **Step 1: Write the failing test**

`tests/admin-services.test.js`:

```js
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loginAgent } from './helpers.js';

let db, app;
beforeEach(() => { db = createDb(':memory:'); app = createApp(db); });

describe('admin services API', () => {
  it('requires login', async () => {
    expect((await request(app).get('/api/admin/services')).status).toBe(401);
  });

  it('lists all services including inactive ones', async () => {
    db.prepare('UPDATE services SET active = 0 WHERE id = 1').run();
    const agent = await loginAgent(app);
    const res = await agent.get('/api/admin/services');
    expect(res.body).toHaveLength(12);
    expect(res.body.some((s) => s.active === false)).toBe(true);
  });

  it('creates a service', async () => {
    const agent = await loginAgent(app);
    const res = await agent.post('/api/admin/services').send({
      category: 'addon', nameEn: 'Headlight Restore', nameZh: '大灯翻新',
      priceSedan: 80, priceSuv: 80, priceTruckVan: 80, sortOrder: 7,
    });
    expect(res.status).toBe(201);
    expect(res.body.nameZh).toBe('大灯翻新');
    expect(res.body.active).toBe(true);
  });

  it('rejects bad payloads', async () => {
    const agent = await loginAgent(app);
    expect((await agent.post('/api/admin/services').send({ category: 'nope', nameEn: 'X', nameZh: 'X', priceSedan: 1, priceSuv: 1, priceTruckVan: 1 })).status).toBe(400);
    expect((await agent.post('/api/admin/services').send({ category: 'addon', nameEn: '', nameZh: 'X', priceSedan: 1, priceSuv: 1, priceTruckVan: 1 })).status).toBe(400);
    expect((await agent.post('/api/admin/services').send({ category: 'addon', nameEn: 'X', nameZh: 'X', priceSedan: -1, priceSuv: 1, priceTruckVan: 1 })).status).toBe(400);
  });

  it('updates prices and deactivation hides a service from the public menu', async () => {
    const agent = await loginAgent(app);
    const res = await agent.patch('/api/admin/services/1').send({ priceSedan: 45, active: false });
    expect(res.body.prices.sedan).toBe(45);
    expect(res.body.active).toBe(false);
    const publicMenu = await request(app).get('/api/services');
    expect(publicMenu.body).toHaveLength(11);
  });
});

describe('admin settings API', () => {
  it('reads and updates settings', async () => {
    const agent = await loginAgent(app);
    const before = await agent.get('/api/admin/settings');
    expect(before.body).toEqual({ shopName: 'YST Detailing', defaultLanguage: 'en', passwordChanged: false });
    const after = await agent.patch('/api/admin/settings').send({ shopName: 'YST Detailing 2', defaultLanguage: 'zh' });
    expect(after.body.shopName).toBe('YST Detailing 2');
    expect(after.body.defaultLanguage).toBe('zh');
    expect((await agent.patch('/api/admin/settings').send({ defaultLanguage: 'fr' })).status).toBe(400);
  });

  it('changes the password with validation and flips the banner flag', async () => {
    const agent = await loginAgent(app);
    expect((await agent.put('/api/admin/settings/password').send({ currentPassword: 'wrong', newPassword: 'longenough' })).status).toBe(400);
    expect((await agent.put('/api/admin/settings/password').send({ currentPassword: 'admin123', newPassword: 'short' })).status).toBe(400);
    const ok = await agent.put('/api/admin/settings/password').send({ currentPassword: 'admin123', newPassword: 'newpass-123' });
    expect(ok.status).toBe(200);
    expect((await agent.get('/api/admin/me')).body.passwordChanged).toBe(true);
    const fresh = request.agent(app);
    expect((await fresh.post('/api/admin/login').send({ username: 'admin', password: 'newpass-123' })).status).toBe(200);
    expect((await fresh.post('/api/admin/login').send({ username: 'admin', password: 'admin123' })).status).toBe(401);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/admin-services.test.js`
Expected: FAIL — 404s.

- [ ] **Step 3: Write service and settings routes**

`server/routes/admin-services.js`:

```js
import express from 'express';
import { requireAdmin } from '../auth.js';
import { serviceJson } from '../serialize.js';

const CATEGORIES = ['package', 'addon'];
const validPrice = (v) => typeof v === 'number' && !Number.isNaN(v) && v >= 0;

export function adminServiceRoutes(db) {
  const router = express.Router();
  router.use(requireAdmin);

  router.get('/', (req, res) => {
    const rows = db.prepare(`
      SELECT * FROM services
      ORDER BY CASE category WHEN 'package' THEN 0 ELSE 1 END, sort_order, id`).all();
    res.json(rows.map(serviceJson));
  });

  router.post('/', (req, res) => {
    const b = req.body || {};
    if (!CATEGORIES.includes(b.category)) return res.status(400).json({ error: 'Invalid category' });
    if (!String(b.nameEn || '').trim() || !String(b.nameZh || '').trim()) {
      return res.status(400).json({ error: 'Names in both languages are required' });
    }
    if (![b.priceSedan, b.priceSuv, b.priceTruckVan].every(validPrice)) {
      return res.status(400).json({ error: 'Prices must be non-negative numbers' });
    }
    const info = db.prepare(`
      INSERT INTO services (category, name_en, name_zh, description_en, description_zh,
                            price_sedan, price_suv, price_truck_van, sort_order, active)
      VALUES (?,?,?,?,?,?,?,?,?,1)`).run(
      b.category, b.nameEn.trim(), b.nameZh.trim(),
      String(b.descriptionEn || '').trim() || null, String(b.descriptionZh || '').trim() || null,
      b.priceSedan, b.priceSuv, b.priceTruckVan,
      Number.isInteger(b.sortOrder) ? b.sortOrder : 0,
    );
    res.status(201).json(serviceJson(db.prepare('SELECT * FROM services WHERE id = ?').get(info.lastInsertRowid)));
  });

  router.patch('/:id', (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM services WHERE id = ?').get(id);
    if (!row) return res.status(404).json({ error: 'Service not found' });
    const b = req.body || {};
    if (b.category !== undefined && !CATEGORIES.includes(b.category)) {
      return res.status(400).json({ error: 'Invalid category' });
    }
    for (const k of ['priceSedan', 'priceSuv', 'priceTruckVan']) {
      if (b[k] !== undefined && !validPrice(b[k])) return res.status(400).json({ error: 'Prices must be non-negative numbers' });
    }
    for (const k of ['nameEn', 'nameZh']) {
      if (b[k] !== undefined && !String(b[k]).trim()) return res.status(400).json({ error: 'Names cannot be empty' });
    }
    const updated = {
      id,
      category: b.category ?? row.category,
      name_en: b.nameEn !== undefined ? b.nameEn.trim() : row.name_en,
      name_zh: b.nameZh !== undefined ? b.nameZh.trim() : row.name_zh,
      description_en: b.descriptionEn !== undefined ? String(b.descriptionEn).trim() || null : row.description_en,
      description_zh: b.descriptionZh !== undefined ? String(b.descriptionZh).trim() || null : row.description_zh,
      price_sedan: b.priceSedan ?? row.price_sedan,
      price_suv: b.priceSuv ?? row.price_suv,
      price_truck_van: b.priceTruckVan ?? row.price_truck_van,
      sort_order: Number.isInteger(b.sortOrder) ? b.sortOrder : row.sort_order,
      active: b.active !== undefined ? (b.active ? 1 : 0) : row.active,
    };
    db.prepare(`
      UPDATE services SET category=@category, name_en=@name_en, name_zh=@name_zh,
        description_en=@description_en, description_zh=@description_zh,
        price_sedan=@price_sedan, price_suv=@price_suv, price_truck_van=@price_truck_van,
        sort_order=@sort_order, active=@active
      WHERE id=@id`).run(updated);
    res.json(serviceJson(db.prepare('SELECT * FROM services WHERE id = ?').get(id)));
  });

  return router;
}
```

`server/routes/admin-settings.js`:

```js
import express from 'express';
import bcrypt from 'bcryptjs';
import { requireAdmin } from '../auth.js';
import { getSetting, setSetting } from '../db.js';

const settingsJson = (db) => ({
  shopName: getSetting(db, 'shop_name'),
  defaultLanguage: getSetting(db, 'default_language'),
  passwordChanged: getSetting(db, 'password_changed') === '1',
});

export function adminSettingsRoutes(db) {
  const router = express.Router();
  router.use(requireAdmin);

  router.get('/', (req, res) => res.json(settingsJson(db)));

  router.patch('/', (req, res) => {
    const b = req.body || {};
    if (b.shopName !== undefined) {
      const v = String(b.shopName).trim();
      if (!v) return res.status(400).json({ error: 'Shop name cannot be empty' });
      setSetting(db, 'shop_name', v);
    }
    if (b.defaultLanguage !== undefined) {
      if (!['en', 'zh'].includes(b.defaultLanguage)) return res.status(400).json({ error: 'Invalid language' });
      setSetting(db, 'default_language', b.defaultLanguage);
    }
    res.json(settingsJson(db));
  });

  router.put('/password', (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!bcrypt.compareSync(String(currentPassword || ''), getSetting(db, 'admin_password_hash'))) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters' });
    }
    setSetting(db, 'admin_password_hash', bcrypt.hashSync(newPassword, 10));
    setSetting(db, 'password_changed', '1');
    res.json({ ok: true });
  });

  return router;
}
```

- [ ] **Step 4: Mount in app factory**

In `server/app.js`, add imports:

```js
import { adminServiceRoutes } from './routes/admin-services.js';
import { adminSettingsRoutes } from './routes/admin-settings.js';
```

and add after the admin-customers mount:

```js
  app.use('/api/admin/services', adminServiceRoutes(db));
  app.use('/api/admin/settings', adminSettingsRoutes(db));
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run`
Expected: all test files PASS. The complete API surface is now done.

- [ ] **Step 6: Commit**

```bash
git add server/ tests/
git commit -m "feat: admin services and settings API - menu CRUD, shop settings, change password"
```

---

### Task 7: Client scaffold — Vite + React, routing, i18n dictionaries, static serving

**Files:**
- Create: `client/package.json`, `client/vite.config.js`, `client/index.html`
- Create: `client/src/main.jsx`, `client/src/App.jsx`, `client/src/api.js`, `client/src/format.js`, `client/src/i18n.jsx`
- Create: `client/src/locales/en.json`, `client/src/locales/zh.json`
- Create: `client/src/styles.css`
- Create: `server/index.js` (basic version — upgraded in Task 11)

**Interfaces:**
- Consumes: `createDb`, `createApp` (with `serveClient: true`).
- Produces (relied on by Tasks 8–10):
  - `api(path, { method?, body? }) => Promise<json>` — throws `Error` with `.status` and server `error` message on non-2xx.
  - `fmtPrice(n) => '$100' | '$100.50'`; `fmtPhone(raw) => '(647) 991-8068'` (returns input unchanged unless 10–11 digits).
  - `I18nProvider`, `useI18n() => { lang: 'en'|'zh', setLang(l), t(key) }` — dot-path keys, falls back to the key itself.
  - Complete `en.json`/`zh.json` dictionaries (ALL keys used by Tasks 8–10 exist after this task).
  - Base CSS classes: `.btn .btn-primary .btn-danger .btn-xl .card .error .field .success .lang-toggle .x`.

- [ ] **Step 1: Scaffold the client package**

`client/package.json`:

```json
{
  "name": "yst-detailing-client",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  }
}
```

Run (in `client/`):

```bash
npm install react react-dom react-router-dom@6
npm install -D vite@5 @vitejs/plugin-react
```

`client/vite.config.js`:

```js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:3000' } },
});
```

`client/index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>YST Detailing</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

- [ ] **Step 2: Write api, format, and i18n modules**

`client/src/api.js`:

```js
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}
```

`client/src/format.js`:

```js
export const fmtPrice = (n) => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;

export const fmtPhone = (raw) => {
  const d = String(raw).replace(/\D/g, '');
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 11) return `+${d[0]} (${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  return String(raw);
};
```

`client/src/i18n.jsx`:

```jsx
import { createContext, useContext, useEffect, useState } from 'react';
import en from './locales/en.json';
import zh from './locales/zh.json';

const dicts = { en, zh };
const I18nContext = createContext(null);

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(() => localStorage.getItem('yst-lang') || 'en');

  useEffect(() => {
    if (localStorage.getItem('yst-lang')) return;
    fetch('/api/config')
      .then((r) => r.json())
      .then((c) => { if (dicts[c.defaultLanguage]) setLangState(c.defaultLanguage); })
      .catch(() => {});
  }, []);

  const setLang = (l) => { localStorage.setItem('yst-lang', l); setLangState(l); };
  const t = (key) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), dicts[lang]) ?? key;

  return <I18nContext.Provider value={{ lang, setLang, t }}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
```

- [ ] **Step 3: Write the FULL translation dictionaries**

`client/src/locales/en.json`:

```json
{
  "common": {
    "loading": "Loading…",
    "error": "Something went wrong",
    "save": "Save",
    "cancel": "Cancel",
    "back": "Back",
    "next": "Next"
  },
  "kiosk": {
    "touchToStart": "Touch to start",
    "chooseVehicle": "What are you driving?",
    "makeModel": "Make & model",
    "makeModelPlaceholder": "e.g. Mercedes C300",
    "sizeSedan": "Sedan / Coupe",
    "sizeSuv": "SUV",
    "sizeTruckVan": "Truck / Van",
    "packages": "Wash Packages",
    "addons": "Add-ons",
    "needPackageHint": "Choose at least one wash package",
    "items": "items",
    "viewOrder": "View Order",
    "yourOrder": "Your Order",
    "total": "Total",
    "yourInfo": "Your Info",
    "name": "Name",
    "phone": "Phone",
    "email": "Email (optional)",
    "notes": "Notes (optional)",
    "notesPlaceholder": "e.g. scratch on rear bumper",
    "priceDisclaimer": "Final price will be confirmed by our staff.",
    "checkIn": "Check In",
    "submitting": "Submitting…",
    "errName": "Please enter your name.",
    "errPhone": "Please enter a valid phone number.",
    "errSubmit": "Couldn't reach the server — please try again.",
    "checkedIn": "You're checked in!",
    "ticket": "Your ticket number",
    "pleaseWait": "Please have a seat — we'll take it from here.",
    "newOrder": "New Order"
  },
  "admin": {
    "login": "Admin Login",
    "username": "Username",
    "password": "Password",
    "signIn": "Sign In",
    "loginFailed": "Invalid username or password",
    "queue": "Today's Queue",
    "waiting": "Waiting",
    "inProgress": "In Progress",
    "done": "Done",
    "cancelled": "Cancelled",
    "customers": "Customers",
    "services": "Services",
    "settings": "Settings",
    "logout": "Log Out",
    "passwordWarning": "Default password in use — change it in Settings.",
    "ticket": "Ticket",
    "customer": "Customer",
    "vehicle": "Vehicle",
    "startJob": "Start Job",
    "markDone": "Mark Done",
    "cancelOrder": "Cancel Order",
    "reopen": "Reopen",
    "customerNotes": "Customer notes",
    "staffNotes": "Staff notes",
    "saveNotes": "Save Notes",
    "items": "Items",
    "addItem": "Add",
    "saveItems": "Save Items",
    "search": "Search name or phone…",
    "newCustomer": "New Customer",
    "name": "Name",
    "phone": "Phone",
    "email": "Email",
    "notes": "Notes",
    "vehicles": "Vehicles",
    "history": "Service History",
    "lifetimeTotal": "Lifetime total",
    "noOrders": "No orders yet",
    "addService": "Add Service",
    "edit": "Edit",
    "category": "Category",
    "package": "Package",
    "addon": "Add-on",
    "nameEn": "Name (EN)",
    "nameZh": "Name (中文)",
    "descEn": "Description (EN)",
    "descZh": "Description (中文)",
    "priceSedan": "Sedan",
    "priceSuv": "SUV",
    "priceTruckVan": "Truck/Van",
    "sortOrder": "Sort",
    "active": "Active",
    "shopName": "Shop name",
    "defaultLanguage": "Default language",
    "changePassword": "Change Password",
    "currentPassword": "Current password",
    "newPassword": "New password (min 8 characters)",
    "passwordChanged": "Password updated.",
    "saved": "Saved."
  }
}
```

`client/src/locales/zh.json`:

```json
{
  "common": {
    "loading": "加载中…",
    "error": "出错了",
    "save": "保存",
    "cancel": "取消",
    "back": "返回",
    "next": "下一步"
  },
  "kiosk": {
    "touchToStart": "轻触开始",
    "chooseVehicle": "请选择您的车型",
    "makeModel": "品牌和型号",
    "makeModelPlaceholder": "例如 Mercedes C300",
    "sizeSedan": "轿车 / 双门",
    "sizeSuv": "SUV",
    "sizeTruckVan": "皮卡 / 厢式车",
    "packages": "洗车套餐",
    "addons": "附加服务",
    "needPackageHint": "请至少选择一个洗车套餐",
    "items": "项",
    "viewOrder": "查看订单",
    "yourOrder": "您的订单",
    "total": "总计",
    "yourInfo": "您的信息",
    "name": "姓名",
    "phone": "电话",
    "email": "邮箱（选填）",
    "notes": "备注（选填）",
    "notesPlaceholder": "例如：后保险杠有划痕",
    "priceDisclaimer": "最终价格以店员确认为准。",
    "checkIn": "提交订单",
    "submitting": "提交中…",
    "errName": "请输入姓名。",
    "errPhone": "请输入有效的电话号码。",
    "errSubmit": "无法连接服务器，请重试。",
    "checkedIn": "您已成功登记！",
    "ticket": "您的取车号",
    "pleaseWait": "请稍作休息，我们马上为您服务。",
    "newOrder": "新订单"
  },
  "admin": {
    "login": "管理员登录",
    "username": "用户名",
    "password": "密码",
    "signIn": "登录",
    "loginFailed": "用户名或密码错误",
    "queue": "今日订单",
    "waiting": "等待中",
    "inProgress": "进行中",
    "done": "已完成",
    "cancelled": "已取消",
    "customers": "客户",
    "services": "服务菜单",
    "settings": "设置",
    "logout": "退出",
    "passwordWarning": "正在使用默认密码——请在设置中修改。",
    "ticket": "单号",
    "customer": "客户",
    "vehicle": "车辆",
    "startJob": "开始作业",
    "markDone": "标记完成",
    "cancelOrder": "取消订单",
    "reopen": "重新打开",
    "customerNotes": "客户备注",
    "staffNotes": "员工备注",
    "saveNotes": "保存备注",
    "items": "服务项目",
    "addItem": "添加",
    "saveItems": "保存项目",
    "search": "搜索姓名或电话…",
    "newCustomer": "新建客户",
    "name": "姓名",
    "phone": "电话",
    "email": "邮箱",
    "notes": "备注",
    "vehicles": "车辆",
    "history": "服务记录",
    "lifetimeTotal": "累计消费",
    "noOrders": "暂无订单",
    "addService": "添加服务",
    "edit": "编辑",
    "category": "类别",
    "package": "套餐",
    "addon": "附加",
    "nameEn": "名称（英文）",
    "nameZh": "名称（中文）",
    "descEn": "描述（英文）",
    "descZh": "描述（中文）",
    "priceSedan": "轿车",
    "priceSuv": "SUV",
    "priceTruckVan": "皮卡/厢式车",
    "sortOrder": "排序",
    "active": "启用",
    "shopName": "店铺名称",
    "defaultLanguage": "默认语言",
    "changePassword": "修改密码",
    "currentPassword": "当前密码",
    "newPassword": "新密码（至少8位）",
    "passwordChanged": "密码已修改。",
    "saved": "已保存。"
  }
}
```

- [ ] **Step 4: Write base styles, entry point, and placeholder App**

`client/src/styles.css`:

```css
:root {
  --brand: #0f6fde;
  --brand-dark: #0a4fa0;
  --bg: #eef2f7;
  --card: #ffffff;
  --text: #16232e;
  --muted: #5c6c7a;
  --ok: #189a55;
  --warn: #d97706;
  --danger: #d64545;
  --radius: 16px;
  --shadow: 0 2px 10px rgba(20, 40, 60, 0.08);
}
* { box-sizing: border-box; }
body { margin: 0; font-family: "Segoe UI", "Microsoft YaHei", system-ui, sans-serif; background: var(--bg); color: var(--text); }
button { font: inherit; cursor: pointer; }
input, textarea, select { font: inherit; padding: 10px 12px; border: 1px solid #c8d2dc; border-radius: 10px; width: 100%; }
.btn { border: none; border-radius: 12px; padding: 12px 20px; background: #dde5ee; color: var(--text); font-weight: 600; text-align: center; }
.btn:disabled { opacity: 0.45; cursor: default; }
.btn-primary { background: var(--brand); color: #fff; }
.btn-danger { background: var(--danger); color: #fff; }
.btn-xl { font-size: 1.4rem; padding: 20px 44px; border-radius: 16px; }
.card { background: var(--card); border-radius: var(--radius); box-shadow: var(--shadow); border: none; }
.error { color: var(--danger); font-weight: 600; }
.success { color: var(--ok); font-weight: 700; }
.field { display: block; margin-bottom: 14px; font-weight: 600; }
.field input, .field textarea, .field select { margin-top: 6px; font-weight: 400; }
.lang-toggle { border: 1px solid #c8d2dc; background: #fff; border-radius: 10px; padding: 8px 14px; font-weight: 700; }
.x { background: none; border: none; color: var(--danger); font-size: 1.3rem; }
```

`client/src/main.jsx`:

```jsx
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { I18nProvider } from './i18n.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <I18nProvider>
        <App />
      </I18nProvider>
    </BrowserRouter>
  </React.StrictMode>
);
```

`client/src/App.jsx` (placeholders — replaced in Tasks 8 and 9):

```jsx
import { Routes, Route } from 'react-router-dom';
import { useI18n } from './i18n.jsx';

function Placeholder({ label }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div style={{ padding: 40 }}>
      <h1>{label}</h1>
      <p>{t('common.loading')}</p>
      <button className="lang-toggle" onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}>
        {lang === 'en' ? '中文' : 'EN'}
      </button>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Placeholder label="Kiosk" />} />
      <Route path="/admin/*" element={<Placeholder label="Admin" />} />
    </Routes>
  );
}
```

- [ ] **Step 5: Write the basic server entry point**

`server/index.js` (upgraded in Task 11 with QR code, LAN IP, demo mode, logging):

```js
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from './db.js';
import { createApp } from './app.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const db = createDb(path.join(root, '..', 'data', 'yst.db'));
const app = createApp(db, { serveClient: true });
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`YST Detailing running at http://localhost:${port}/`));
```

- [ ] **Step 6: Build and verify**

Run:

```bash
npm --prefix client run build
node server/index.js
```

Expected: build succeeds; visiting `http://localhost:3000/` shows the "Kiosk" placeholder, `http://localhost:3000/admin` shows "Admin", the language toggle flips the loading text between "Loading…" and "加载中…", and `http://localhost:3000/api/services` returns JSON. Stop the server afterwards.

- [ ] **Step 7: Commit**

```bash
git add client/ server/index.js
git commit -m "feat: React client scaffold with i18n dictionaries, base styles, static serving"
```

---

### Task 8: Kiosk UI — attract, vehicle, menu, review, done

**Files:**
- Create: `client/src/kiosk/price.js`
- Create: `client/src/kiosk/KioskHeader.jsx`
- Create: `client/src/kiosk/AttractScreen.jsx`
- Create: `client/src/kiosk/VehicleStep.jsx`
- Create: `client/src/kiosk/MenuStep.jsx`
- Create: `client/src/kiosk/ReviewStep.jsx`
- Create: `client/src/kiosk/DoneScreen.jsx`
- Create: `client/src/kiosk/KioskApp.jsx`
- Modify: `client/src/App.jsx` (replace kiosk placeholder)
- Modify: `client/src/styles.css` (append kiosk styles)

**Interfaces:**
- Consumes: `api`, `useI18n`, `fmtPrice`, `fmtPhone`, `GET /api/config`, `GET /api/services`, `POST /api/orders`.
- Produces:
  - `priceFor(svc, size) => number` — maps `'truck_van'` to the `truckVan` price key (used again by admin OrderDetail in Task 9).
  - `<KioskApp />` default export, self-contained kiosk state machine.

- [ ] **Step 1: Write the price helper and kiosk components**

`client/src/kiosk/price.js`:

```js
const SIZE_PRICE_KEY = { sedan: 'sedan', suv: 'suv', truck_van: 'truckVan' };
export const priceFor = (svc, size) => svc.prices[SIZE_PRICE_KEY[size]];
```

`client/src/kiosk/KioskHeader.jsx`:

```jsx
import { useI18n } from '../i18n.jsx';

export default function KioskHeader({ title, onBack }) {
  const { t, lang, setLang } = useI18n();
  return (
    <header className="kiosk-header">
      <button className="btn" onClick={onBack}>← {t('common.back')}</button>
      <h2>{title}</h2>
      <button className="lang-toggle" onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}>
        {lang === 'en' ? '中文' : 'EN'}
      </button>
    </header>
  );
}
```

`client/src/kiosk/AttractScreen.jsx`:

```jsx
import { useI18n } from '../i18n.jsx';

export default function AttractScreen({ shopName, onStart }) {
  const { setLang, t } = useI18n();
  const pick = (lang) => { setLang(lang); onStart(); };
  return (
    <div className="attract">
      <div className="attract-logo">🚗✨</div>
      <h1>{shopName}</h1>
      <p className="attract-sub">{t('kiosk.touchToStart')}</p>
      <div className="attract-langs">
        <button className="btn btn-xl" onClick={() => pick('en')}>English</button>
        <button className="btn btn-xl" onClick={() => pick('zh')}>中文</button>
      </div>
    </div>
  );
}
```

`client/src/kiosk/VehicleStep.jsx`:

```jsx
import { useI18n } from '../i18n.jsx';
import KioskHeader from './KioskHeader.jsx';

const SIZES = [
  { key: 'sedan', icon: '🚗', labelKey: 'kiosk.sizeSedan' },
  { key: 'suv', icon: '🚙', labelKey: 'kiosk.sizeSuv' },
  { key: 'truck_van', icon: '🛻', labelKey: 'kiosk.sizeTruckVan' },
];

export default function VehicleStep({ vehicle, setVehicle, onBack, onNext }) {
  const { t } = useI18n();
  const ready = vehicle.size && vehicle.makeModel.trim();
  return (
    <div className="kiosk">
      <KioskHeader title={t('kiosk.chooseVehicle')} onBack={onBack} />
      <div className="size-grid">
        {SIZES.map((s) => (
          <button
            key={s.key}
            className={`card size-card ${vehicle.size === s.key ? 'selected' : ''}`}
            onClick={() => setVehicle({ ...vehicle, size: s.key })}
          >
            <span className="icon">{s.icon}</span>{t(s.labelKey)}
          </button>
        ))}
      </div>
      <label className="field">{t('kiosk.makeModel')}
        <input
          value={vehicle.makeModel}
          placeholder={t('kiosk.makeModelPlaceholder')}
          onChange={(e) => setVehicle({ ...vehicle, makeModel: e.target.value })}
        />
      </label>
      <div className="order-bar">
        <button className="btn btn-primary btn-xl" disabled={!ready} onClick={onNext}>{t('common.next')}</button>
      </div>
    </div>
  );
}
```

`client/src/kiosk/MenuStep.jsx`:

```jsx
import { useState } from 'react';
import { useI18n } from '../i18n.jsx';
import { fmtPrice } from '../format.js';
import { priceFor } from './price.js';
import KioskHeader from './KioskHeader.jsx';

const ICONS = {
  package: ['🚿', '🧽', '🚗', '✨', '♨️', '🪞'],
  addon: ['🫧', '🛋️', '🪣', '💨', '🐾', '🔧'],
};

export default function MenuStep({ services, vehicle, cart, setCart, onBack, onNext }) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState('package');

  const toggle = (id) => setCart(cart.includes(id) ? cart.filter((x) => x !== id) : [...cart, id]);
  const selected = services.filter((s) => cart.includes(s.id));
  const total = selected.reduce((sum, s) => sum + priceFor(s, vehicle.size), 0);
  const hasPackage = selected.some((s) => s.category === 'package');
  const shown = services.filter((s) => s.category === tab);

  return (
    <div className="kiosk">
      <KioskHeader title={vehicle.makeModel} onBack={onBack} />
      <div className="menu-layout">
        <nav className="cat-rail">
          <button className={tab === 'package' ? 'active' : ''} onClick={() => setTab('package')}>{t('kiosk.packages')}</button>
          <button className={tab === 'addon' ? 'active' : ''} onClick={() => setTab('addon')}>{t('kiosk.addons')}</button>
        </nav>
        <div className="svc-grid">
          {shown.map((s, i) => (
            <button
              key={s.id}
              className={`card svc-card ${cart.includes(s.id) ? 'selected' : ''}`}
              onClick={() => toggle(s.id)}
            >
              {cart.includes(s.id) && <span className="check">✓</span>}
              <span className="icon">{ICONS[s.category][i % ICONS[s.category].length]}</span>
              <h3>{lang === 'zh' ? s.nameZh : s.nameEn}</h3>
              <p>{(lang === 'zh' ? s.descriptionZh : s.descriptionEn) || ''}</p>
              <span className="price">{fmtPrice(priceFor(s, vehicle.size))}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="order-bar">
        <span className="summary">{cart.length} {t('kiosk.items')} · {fmtPrice(total)}</span>
        {!hasPackage && <span className="hint">{t('kiosk.needPackageHint')}</span>}
        <button className="btn btn-primary btn-xl" disabled={!hasPackage} onClick={onNext}>{t('kiosk.viewOrder')}</button>
      </div>
    </div>
  );
}
```

`client/src/kiosk/ReviewStep.jsx`:

```jsx
import { useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPrice, fmtPhone } from '../format.js';
import { priceFor } from './price.js';
import KioskHeader from './KioskHeader.jsx';

export default function ReviewStep({ services, vehicle, cart, setCart, onBack, onDone }) {
  const { t, lang } = useI18n();
  const [info, setInfo] = useState({ name: '', phone: '', email: '', notes: '' });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selected = services.filter((s) => cart.includes(s.id));
  const total = selected.reduce((sum, s) => sum + priceFor(s, vehicle.size), 0);
  const hasPackage = selected.some((s) => s.category === 'package');
  const phoneDigits = info.phone.replace(/\D/g, '');

  const submit = async () => {
    if (!info.name.trim()) return setError(t('kiosk.errName'));
    if (phoneDigits.length < 10 || phoneDigits.length > 11) return setError(t('kiosk.errPhone'));
    setError('');
    setSubmitting(true);
    try {
      const res = await api('/api/orders', {
        method: 'POST',
        body: {
          customer: { name: info.name.trim(), phone: phoneDigits, email: info.email.trim() },
          vehicle: { makeModel: vehicle.makeModel.trim(), size: vehicle.size },
          serviceIds: cart,
          customerNotes: info.notes.trim(),
        },
      });
      onDone(res.orderId);
    } catch {
      setError(t('kiosk.errSubmit'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="kiosk">
      <KioskHeader title={t('kiosk.yourOrder')} onBack={onBack} />
      <div className="card review-list">
        {selected.map((s) => (
          <div className="review-row" key={s.id}>
            <span className="name">{lang === 'zh' ? s.nameZh : s.nameEn}</span>
            <span>{fmtPrice(priceFor(s, vehicle.size))}</span>
            <button className="x" onClick={() => setCart(cart.filter((id) => id !== s.id))}>✕</button>
          </div>
        ))}
        <div className="review-total"><span>{t('kiosk.total')}</span><span>{fmtPrice(total)}</span></div>
      </div>
      <div className="card review-form">
        <h3>{t('kiosk.yourInfo')}</h3>
        <label className="field">{t('kiosk.name')}
          <input value={info.name} onChange={(e) => setInfo({ ...info, name: e.target.value })} />
        </label>
        <label className="field">{t('kiosk.phone')}
          <input inputMode="tel" value={info.phone} onChange={(e) => setInfo({ ...info, phone: fmtPhone(e.target.value) })} />
        </label>
        <label className="field">{t('kiosk.email')}
          <input inputMode="email" value={info.email} onChange={(e) => setInfo({ ...info, email: e.target.value })} />
        </label>
        <label className="field">{t('kiosk.notes')}
          <input placeholder={t('kiosk.notesPlaceholder')} value={info.notes} onChange={(e) => setInfo({ ...info, notes: e.target.value })} />
        </label>
        {error && <p className="error">{error}</p>}
        <p className="disclaimer">{t('kiosk.priceDisclaimer')}</p>
      </div>
      <div className="order-bar">
        <span className="summary">{fmtPrice(total)}</span>
        {!hasPackage && <span className="hint">{t('kiosk.needPackageHint')}</span>}
        <button className="btn btn-primary btn-xl" disabled={submitting || !hasPackage} onClick={submit}>
          {submitting ? t('kiosk.submitting') : t('kiosk.checkIn')}
        </button>
      </div>
    </div>
  );
}
```

`client/src/kiosk/DoneScreen.jsx`:

```jsx
import { useI18n } from '../i18n.jsx';

export default function DoneScreen({ ticket, onNew }) {
  const { t } = useI18n();
  return (
    <div className="done">
      <span className="big">✅</span>
      <h1>{t('kiosk.checkedIn')}</h1>
      <p>{t('kiosk.ticket')}</p>
      <div className="ticket">#{ticket}</div>
      <p>{t('kiosk.pleaseWait')}</p>
      <button className="btn btn-primary btn-xl" onClick={onNew}>{t('kiosk.newOrder')}</button>
    </div>
  );
}
```

`client/src/kiosk/KioskApp.jsx`:

```jsx
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import AttractScreen from './AttractScreen.jsx';
import VehicleStep from './VehicleStep.jsx';
import MenuStep from './MenuStep.jsx';
import ReviewStep from './ReviewStep.jsx';
import DoneScreen from './DoneScreen.jsx';

export default function KioskApp() {
  const [step, setStep] = useState('attract');
  const [shopName, setShopName] = useState('YST Detailing');
  const [services, setServices] = useState([]);
  const [vehicle, setVehicle] = useState({ makeModel: '', size: null });
  const [cart, setCart] = useState([]);
  const [ticket, setTicket] = useState(null);

  useEffect(() => {
    api('/api/config').then((c) => setShopName(c.shopName)).catch(() => {});
  }, []);

  const start = async () => {
    try { setServices(await api('/api/services')); } catch { /* shown empty; retry via attract */ }
    setStep('vehicle');
  };

  const reset = () => {
    setVehicle({ makeModel: '', size: null });
    setCart([]);
    setTicket(null);
    setStep('attract');
  };

  useEffect(() => {
    if (step !== 'done') return;
    const timer = setTimeout(reset, 15000);
    return () => clearTimeout(timer);
  }, [step]);

  if (step === 'attract') return <AttractScreen shopName={shopName} onStart={start} />;
  if (step === 'vehicle') return <VehicleStep vehicle={vehicle} setVehicle={setVehicle} onBack={reset} onNext={() => setStep('menu')} />;
  if (step === 'menu') return <MenuStep services={services} vehicle={vehicle} cart={cart} setCart={setCart} onBack={() => setStep('vehicle')} onNext={() => setStep('review')} />;
  if (step === 'review') return <ReviewStep services={services} vehicle={vehicle} cart={cart} setCart={setCart} onBack={() => setStep('menu')} onDone={(orderId) => { setTicket(orderId); setStep('done'); }} />;
  return <DoneScreen ticket={ticket} onNew={reset} />;
}
```

- [ ] **Step 2: Wire the kiosk into App.jsx**

Replace the kiosk route in `client/src/App.jsx` — the file becomes:

```jsx
import { Routes, Route } from 'react-router-dom';
import KioskApp from './kiosk/KioskApp.jsx';
import { useI18n } from './i18n.jsx';

function Placeholder({ label }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div style={{ padding: 40 }}>
      <h1>{label}</h1>
      <p>{t('common.loading')}</p>
      <button className="lang-toggle" onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}>
        {lang === 'en' ? '中文' : 'EN'}
      </button>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<KioskApp />} />
      <Route path="/admin/*" element={<Placeholder label="Admin" />} />
    </Routes>
  );
}
```

- [ ] **Step 3: Append kiosk styles**

Append to `client/src/styles.css`:

```css
/* ---------- kiosk ---------- */
.kiosk { min-height: 100vh; display: flex; flex-direction: column; max-width: 1100px; margin: 0 auto; padding: 0 16px 120px; }
.kiosk-header { display: flex; align-items: center; gap: 12px; padding: 14px 0; }
.kiosk-header h2 { flex: 1; margin: 0; text-align: center; font-size: 1.5rem; }
.attract { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; background: linear-gradient(160deg, var(--brand) 0%, var(--brand-dark) 100%); color: #fff; text-align: center; padding: 24px; }
.attract-logo { font-size: 5rem; }
.attract h1 { font-size: 3rem; margin: 0; }
.attract-sub { font-size: 1.5rem; opacity: 0.9; animation: pulse 2s infinite; }
@keyframes pulse { 50% { opacity: 0.5; } }
.attract-langs { display: flex; gap: 18px; margin-top: 10px; }
.attract-langs .btn-xl { background: #fff; color: var(--brand-dark); }
.size-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 16px; margin: 18px 0; }
.size-card { padding: 28px 12px; text-align: center; font-size: 1.15rem; font-weight: 700; border: 3px solid transparent; }
.size-card .icon { font-size: 3.2rem; display: block; margin-bottom: 8px; }
.size-card.selected { border: 3px solid var(--brand); }
.menu-layout { display: flex; gap: 16px; align-items: flex-start; }
.cat-rail { display: flex; flex-direction: column; gap: 10px; position: sticky; top: 10px; min-width: 170px; }
.cat-rail button { padding: 16px 12px; border-radius: 12px; border: none; background: #dde5ee; font-weight: 700; font-size: 1.05rem; }
.cat-rail button.active { background: var(--brand); color: #fff; }
.svc-grid { flex: 1; display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 14px; }
.svc-card { padding: 16px; text-align: left; border: 3px solid transparent; position: relative; }
.svc-card .icon { font-size: 2.4rem; }
.svc-card h3 { margin: 8px 0 4px; font-size: 1.1rem; }
.svc-card p { margin: 0 0 8px; color: var(--muted); font-size: 0.9rem; min-height: 2.4em; }
.svc-card .price { font-size: 1.25rem; font-weight: 800; color: var(--brand-dark); }
.svc-card.selected { border: 3px solid var(--ok); }
.svc-card .check { position: absolute; top: 10px; right: 12px; color: var(--ok); font-size: 1.4rem; font-weight: 900; }
.order-bar { position: fixed; left: 0; right: 0; bottom: 0; background: #fff; box-shadow: 0 -4px 16px rgba(20, 40, 60, 0.12); padding: 14px 20px; display: flex; align-items: center; gap: 16px; justify-content: center; flex-wrap: wrap; }
.order-bar .summary { font-size: 1.2rem; font-weight: 800; }
.order-bar .hint { color: var(--warn); font-weight: 600; }
.review-list { padding: 6px 18px; margin-bottom: 16px; }
.review-row { display: flex; align-items: center; gap: 10px; padding: 12px 0; border-bottom: 1px solid #e7edf3; }
.review-row:last-child { border-bottom: none; }
.review-row .name { flex: 1; font-weight: 600; }
.review-total { display: flex; justify-content: space-between; font-size: 1.3rem; font-weight: 800; padding: 12px 18px; }
.review-form { padding: 18px; }
.disclaimer { color: var(--muted); text-align: center; margin: 12px 0; }
.done { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; text-align: center; padding: 24px; }
.done .big { font-size: 4.5rem; }
.done .ticket { font-size: 3.4rem; font-weight: 900; color: var(--brand-dark); background: #fff; border-radius: 20px; padding: 14px 40px; box-shadow: var(--shadow); }
@media (max-width: 700px) {
  .menu-layout { flex-direction: column; }
  .cat-rail { flex-direction: row; position: static; width: 100%; }
  .cat-rail button { flex: 1; }
  .attract h1 { font-size: 2.2rem; }
}
```

- [ ] **Step 4: Build and verify in the browser**

Run:

```bash
npm --prefix client run build
node server/index.js
```

Open `http://localhost:3000/` and verify this checklist (use the in-app browser if available):

1. Attract screen: gradient background, shop name, pulsing "Touch to start", English/中文 buttons.
2. Tapping 中文 starts the flow in Chinese; tapping English in English.
3. Vehicle step: three size cards highlight on tap; Next disabled until size + make/model filled.
4. Menu: Packages/Add-ons rail switches the grid; cards show correct per-size price (pick SUV → Interior + Exterior Wash shows $120); tapping toggles the green check; order bar total updates; View Order disabled until a package is picked (add-on alone shows the hint).
5. Review: line items removable, total updates; submitting with a blank name/phone shows the right error; valid submit shows the ticket number screen.
6. Done screen auto-returns to attract after ~15s (or via New Order).
7. Phone view (narrow window): category rail becomes horizontal tabs; layout still usable.
8. `Ctrl+C` the server when done.

- [ ] **Step 5: Commit**

```bash
git add client/
git commit -m "feat: fast-food-style kiosk intake flow"
```

---

### Task 9: Admin UI part 1 — login, layout, queue board, order detail

**Files:**
- Create: `client/src/admin/AdminApp.jsx`
- Create: `client/src/admin/Login.jsx`
- Create: `client/src/admin/AdminLayout.jsx`
- Create: `client/src/admin/Queue.jsx`
- Create: `client/src/admin/OrderDetail.jsx`
- Create: `client/src/admin/labels.js`
- Modify: `client/src/App.jsx` (replace admin placeholder)
- Modify: `client/src/styles.css` (append admin styles)

**Interfaces:**
- Consumes: `api`, `useI18n`, `fmtPrice`, `fmtPhone`, `priceFor`, all `/api/admin/*` endpoints from Tasks 2 & 4, `GET /api/services`.
- Produces:
  - `<AdminApp />` default export with routes: `login`, index (Queue), `orders/:id` (Task 10 adds customers/services/settings routes to this file).
  - `STATUS_LABEL`, `SIZE_LABEL` maps in `client/src/admin/labels.js` (reused by Task 10).

- [ ] **Step 1: Write shared labels, login, and layout**

`client/src/admin/labels.js`:

```js
export const STATUS_LABEL = {
  waiting: 'admin.waiting',
  in_progress: 'admin.inProgress',
  done: 'admin.done',
  cancelled: 'admin.cancelled',
};

export const SIZE_LABEL = {
  sedan: 'kiosk.sizeSedan',
  suv: 'kiosk.sizeSuv',
  truck_van: 'kiosk.sizeTruckVan',
};
```

`client/src/admin/Login.jsx`:

```jsx
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';

export default function Login() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/login', { method: 'POST', body: { username, password } });
      navigate('/admin');
    } catch {
      setError(t('admin.loginFailed'));
    }
  };

  return (
    <form className="card login-box" onSubmit={submit}>
      <h2>{t('admin.login')}</h2>
      <label className="field">{t('admin.username')}
        <input value={username} onChange={(e) => setUsername(e.target.value)} />
      </label>
      <label className="field">{t('admin.password')}
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {error && <p className="error">{error}</p>}
      <button className="btn btn-primary" type="submit">{t('admin.signIn')}</button>
    </form>
  );
}
```

`client/src/admin/AdminLayout.jsx`:

```jsx
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';

export default function AdminLayout() {
  const { t, lang, setLang } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const [me, setMe] = useState(null);

  useEffect(() => {
    api('/api/admin/me')
      .then((data) => {
        if (!data.loggedIn) navigate('/admin/login');
        else setMe(data);
      })
      .catch(() => navigate('/admin/login'));
  }, [location.pathname, navigate]);

  if (!me) return <div className="admin"><p>{t('common.loading')}</p></div>;

  const logout = async () => {
    await api('/api/admin/logout', { method: 'POST' });
    navigate('/admin/login');
  };

  return (
    <div className="admin">
      <nav className="admin-nav">
        <span className="brand">YST Admin</span>
        <NavLink to="/admin" end>{t('admin.queue')}</NavLink>
        <NavLink to="/admin/customers">{t('admin.customers')}</NavLink>
        <NavLink to="/admin/services">{t('admin.services')}</NavLink>
        <NavLink to="/admin/settings">{t('admin.settings')}</NavLink>
        <span className="spacer" />
        <button className="lang-toggle" onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}>
          {lang === 'en' ? '中文' : 'EN'}
        </button>
        <button className="btn" onClick={logout}>{t('admin.logout')}</button>
      </nav>
      {!me.passwordChanged && <div className="banner-warn">{t('admin.passwordWarning')}</div>}
      <Outlet />
    </div>
  );
}
```

- [ ] **Step 2: Write the queue board (5s polling)**

`client/src/admin/Queue.jsx`:

```jsx
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPrice } from '../format.js';
import { STATUS_LABEL } from './labels.js';

const COLUMNS = ['waiting', 'in_progress', 'done'];

export default function Queue() {
  const { t } = useI18n();
  const [orders, setOrders] = useState([]);

  useEffect(() => {
    let alive = true;
    const load = () => api('/api/admin/orders').then((data) => { if (alive) setOrders(data); }).catch(() => {});
    load();
    const timer = setInterval(load, 5000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  return (
    <div>
      <h2>{t('admin.queue')}</h2>
      <div className="board">
        {COLUMNS.map((col) => (
          <div key={col}>
            <h3>{t(STATUS_LABEL[col])} ({orders.filter((o) => o.status === col).length})</h3>
            {orders.filter((o) => o.status === col).map((o) => (
              <Link className="card order-card" key={o.id} to={`/admin/orders/${o.id}`}>
                <div className="top"><span>#{o.id}</span><span>{fmtPrice(o.total)}</span></div>
                <div className="sub">{o.customer.name} · {o.vehicle.makeModel}</div>
                <div className="sub">{o.createdAt.slice(11, 16)} · {o.items.length} {t('kiosk.items')}</div>
              </Link>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Write the order detail page**

`client/src/admin/OrderDetail.jsx`:

```jsx
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPrice, fmtPhone } from '../format.js';
import { priceFor } from '../kiosk/price.js';
import { STATUS_LABEL, SIZE_LABEL } from './labels.js';

const ACTIONS = {
  waiting: [['in_progress', 'admin.startJob'], ['cancelled', 'admin.cancelOrder']],
  in_progress: [['done', 'admin.markDone'], ['cancelled', 'admin.cancelOrder']],
  done: [['in_progress', 'admin.reopen']],
  cancelled: [['waiting', 'admin.reopen']],
};

export default function OrderDetail() {
  const { t, lang } = useI18n();
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [items, setItems] = useState([]);
  const [staffNotes, setStaffNotes] = useState('');
  const [services, setServices] = useState([]);
  const [addId, setAddId] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    api(`/api/admin/orders/${id}`).then((o) => {
      setOrder(o);
      setItems(o.items);
      setStaffNotes(o.staffNotes || '');
    });
    api('/api/services').then(setServices).catch(() => {});
  }, [id]);

  if (!order) return <p>{t('common.loading')}</p>;

  const applyOrder = (o) => { setOrder(o); setItems(o.items); };
  const setStatus = async (status) => applyOrder(await api(`/api/admin/orders/${id}`, { method: 'PATCH', body: { status } }));
  const saveNotes = async () => {
    applyOrder(await api(`/api/admin/orders/${id}`, { method: 'PATCH', body: { staffNotes } }));
    setMsg(t('admin.saved'));
  };
  const saveItems = async () => {
    applyOrder(await api(`/api/admin/orders/${id}/items`, { method: 'PUT', body: { items } }));
    setMsg(t('admin.saved'));
  };
  const addItem = () => {
    const svc = services.find((s) => s.id === Number(addId));
    if (!svc) return;
    setItems([...items, { serviceId: svc.id, nameEn: svc.nameEn, nameZh: svc.nameZh, price: priceFor(svc, order.vehicle.size) }]);
  };

  return (
    <div>
      <p><Link to="/admin">← {t('admin.queue')}</Link></p>
      <h2>
        {t('admin.ticket')} #{order.id}{' '}
        <span className={`badge ${order.status}`}>{t(STATUS_LABEL[order.status])}</span>
      </h2>
      <div className="detail-grid">
        <div>
          <div className="card panel">
            <h3>{t('admin.customer')}</h3>
            <p>{order.customer.name} · {fmtPhone(order.customer.phone)}</p>
            <p>{order.vehicle.makeModel} ({t(SIZE_LABEL[order.vehicle.size])})</p>
            {order.customerNotes && <p><strong>{t('admin.customerNotes')}:</strong> {order.customerNotes}</p>}
          </div>
          <div className="card panel">
            <h3>{t('admin.staffNotes')}</h3>
            <textarea rows="3" value={staffNotes} onChange={(e) => setStaffNotes(e.target.value)} />
            <p><button className="btn" onClick={saveNotes}>{t('admin.saveNotes')}</button></p>
          </div>
          <div className="status-row">
            {ACTIONS[order.status].map(([status, key]) => (
              <button
                key={status}
                className={status === 'cancelled' ? 'btn btn-danger' : 'btn btn-primary'}
                onClick={() => setStatus(status)}
              >{t(key)}</button>
            ))}
          </div>
        </div>
        <div className="card panel">
          <h3>{t('admin.items')} — {fmtPrice(items.reduce((s, i) => s + Number(i.price || 0), 0))}</h3>
          {items.map((it, idx) => (
            <div className="item-row" key={idx}>
              <span className="name">{lang === 'zh' ? it.nameZh : it.nameEn}</span>
              <input
                className="price-input" type="number" min="0" step="1" value={it.price}
                onChange={(e) => setItems(items.map((x, i) => (i === idx ? { ...x, price: Number(e.target.value) } : x)))}
              />
              <button className="x" onClick={() => setItems(items.filter((_, i) => i !== idx))}>✕</button>
            </div>
          ))}
          <div className="item-row">
            <select className="name" value={addId} onChange={(e) => setAddId(e.target.value)}>
              <option value="">—</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>{lang === 'zh' ? s.nameZh : s.nameEn}</option>
              ))}
            </select>
            <button className="btn" onClick={addItem}>{t('admin.addItem')}</button>
          </div>
          <p>
            <button className="btn btn-primary" onClick={saveItems}>{t('admin.saveItems')}</button>{' '}
            <span className="success">{msg}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Write AdminApp and wire into App.jsx**

`client/src/admin/AdminApp.jsx` (customers/services/settings routes added in Task 10):

```jsx
import { Routes, Route } from 'react-router-dom';
import Login from './Login.jsx';
import AdminLayout from './AdminLayout.jsx';
import Queue from './Queue.jsx';
import OrderDetail from './OrderDetail.jsx';

export default function AdminApp() {
  return (
    <Routes>
      <Route path="login" element={<Login />} />
      <Route element={<AdminLayout />}>
        <Route index element={<Queue />} />
        <Route path="orders/:id" element={<OrderDetail />} />
      </Route>
    </Routes>
  );
}
```

Replace `client/src/App.jsx` entirely with:

```jsx
import { Routes, Route } from 'react-router-dom';
import KioskApp from './kiosk/KioskApp.jsx';
import AdminApp from './admin/AdminApp.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<KioskApp />} />
      <Route path="/admin/*" element={<AdminApp />} />
    </Routes>
  );
}
```

- [ ] **Step 5: Append admin styles**

Append to `client/src/styles.css`:

```css
/* ---------- admin ---------- */
.admin { max-width: 1200px; margin: 0 auto; padding: 0 16px 40px; }
.admin-nav { display: flex; align-items: center; gap: 6px; padding: 12px 0; flex-wrap: wrap; }
.admin-nav .brand { font-weight: 900; margin-right: 12px; }
.admin-nav a { text-decoration: none; color: var(--text); padding: 8px 14px; border-radius: 10px; font-weight: 600; }
.admin-nav a.active { background: var(--brand); color: #fff; }
.admin-nav .spacer { flex: 1; }
.banner-warn { background: #fef3cd; border: 1px solid #f0d27a; color: #7a5b00; padding: 10px 14px; border-radius: 10px; margin-bottom: 14px; font-weight: 600; }
.board { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; }
.board h3 { margin: 4px 0 10px; }
.order-card { display: block; padding: 12px 14px; margin-bottom: 10px; text-decoration: none; color: var(--text); }
.order-card .top { display: flex; justify-content: space-between; font-weight: 800; }
.order-card .sub { color: var(--muted); font-size: 0.92rem; }
.login-box { max-width: 380px; margin: 12vh auto; padding: 26px; }
.detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }
@media (max-width: 800px) { .detail-grid { grid-template-columns: 1fr; } }
.panel { padding: 16px 18px; margin-bottom: 16px; }
.panel h3 { margin-top: 0; }
.status-row { display: flex; gap: 10px; flex-wrap: wrap; margin: 10px 0; }
.badge { padding: 3px 10px; border-radius: 999px; font-size: 0.8rem; font-weight: 700; background: #dde5ee; }
.badge.waiting { background: #fdeccc; color: #92600a; }
.badge.in_progress { background: #d6e8ff; color: #114d92; }
.badge.done { background: #d3f2e0; color: #0f6b3b; }
.badge.cancelled { background: #f4d8d8; color: #8f2727; }
table.list { width: 100%; border-collapse: collapse; background: #fff; border-radius: var(--radius); overflow: hidden; box-shadow: var(--shadow); }
table.list th, table.list td { text-align: left; padding: 10px 14px; border-bottom: 1px solid #edf1f6; }
table.list tr:hover td { background: #f6f9fc; }
.item-row { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
.item-row .name { flex: 1; }
.item-row .price-input { width: 110px; }
.form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
```

- [ ] **Step 6: Build and verify in the browser**

Run:

```bash
npm --prefix client run build
node server/index.js
```

Verify:

1. `http://localhost:3000/admin` redirects to the login page; wrong password shows the error; `admin`/`admin123` logs in.
2. Warning banner about the default password is visible.
3. Submit an order through the kiosk (`/`), then watch it appear on the queue board within 5 seconds without a manual refresh.
4. Open the order: Start Job → badge flips to In Progress; Mark Done → Done column; Reopen works.
5. Edit an item price, remove an item, add a service from the dropdown, Save Items → total updates (server-computed).
6. Staff notes save and persist on reload.
7. Customers/Services/Settings nav links 404 into a blank outlet for now — expected until Task 10.
8. Stop the server.

- [ ] **Step 7: Commit**

```bash
git add client/
git commit -m "feat: admin login, queue board with polling, order detail"
```

---

### Task 10: Admin UI part 2 — customers, services, settings pages

**Files:**
- Create: `client/src/admin/Customers.jsx`
- Create: `client/src/admin/CustomerDetail.jsx`
- Create: `client/src/admin/Services.jsx`
- Create: `client/src/admin/Settings.jsx`
- Modify: `client/src/admin/AdminApp.jsx` (add routes)

**Interfaces:**
- Consumes: `api`, `useI18n`, `fmtPrice`, `fmtPhone`, `STATUS_LABEL` from `labels.js`, admin customers/services/settings endpoints from Tasks 5–6.
- Produces: complete admin panel — no further routes needed.

- [ ] **Step 1: Write the customers list and detail pages**

`client/src/admin/Customers.jsx`:

```jsx
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPhone } from '../format.js';

export default function Customers() {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState([]);

  useEffect(() => {
    const timer = setTimeout(() => {
      api(`/api/admin/customers?search=${encodeURIComponent(search)}`).then(setRows).catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  return (
    <div>
      <h2>{t('admin.customers')}</h2>
      <p style={{ display: 'flex', gap: 10 }}>
        <input placeholder={t('admin.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <Link className="btn btn-primary" to="/admin/customers/new" style={{ whiteSpace: 'nowrap' }}>
          {t('admin.newCustomer')}
        </Link>
      </p>
      <table className="list">
        <thead>
          <tr><th>{t('admin.name')}</th><th>{t('admin.phone')}</th><th>{t('admin.vehicles')}</th></tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <td><Link to={`/admin/customers/${c.id}`}>{c.name}</Link></td>
              <td>{fmtPhone(c.phone)}</td>
              <td>{c.vehicles.map((v) => v.makeModel).join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
```

`client/src/admin/CustomerDetail.jsx`:

```jsx
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPrice } from '../format.js';
import { STATUS_LABEL } from './labels.js';

export default function CustomerDetail({ isNew = false }) {
  const { t, lang } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', phone: '', email: '', notes: '' });
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (isNew) return;
    api(`/api/admin/customers/${id}`).then((d) => {
      setDetail(d);
      setForm({ name: d.name, phone: d.phone, email: d.email || '', notes: d.notes || '' });
    });
  }, [id, isNew]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      if (isNew) {
        const created = await api('/api/admin/customers', { method: 'POST', body: form });
        navigate(`/admin/customers/${created.id}`);
      } else {
        const updated = await api(`/api/admin/customers/${id}`, { method: 'PATCH', body: form });
        setDetail({ ...detail, ...updated });
        setMsg(t('admin.saved'));
      }
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <p><Link to="/admin/customers">← {t('admin.customers')}</Link></p>
      <form className="card panel" onSubmit={save}>
        <h3>{isNew ? t('admin.newCustomer') : form.name}</h3>
        <div className="form-grid">
          <label className="field">{t('admin.name')}<input value={form.name} onChange={set('name')} /></label>
          <label className="field">{t('admin.phone')}<input value={form.phone} onChange={set('phone')} /></label>
          <label className="field">{t('admin.email')}<input value={form.email} onChange={set('email')} /></label>
          <label className="field">{t('admin.notes')}<input value={form.notes} onChange={set('notes')} /></label>
        </div>
        {error && <p className="error">{error}</p>}
        <button className="btn btn-primary" type="submit">{t('common.save')}</button> <span className="success">{msg}</span>
      </form>
      {detail && (
        <>
          <div className="card panel">
            <h3>{t('admin.vehicles')}</h3>
            {detail.vehicles.map((v) => (
              <p key={v.id}>{v.makeModel} <span className="badge">{v.size}</span></p>
            ))}
          </div>
          <div className="card panel">
            <h3>{t('admin.history')} — {t('admin.lifetimeTotal')}: {fmtPrice(detail.lifetimeTotal)}</h3>
            {detail.orders.length === 0 && <p>{t('admin.noOrders')}</p>}
            {detail.orders.map((o) => (
              <p key={o.id}>
                <Link to={`/admin/orders/${o.id}`}>#{o.id}</Link> · {o.createdAt.slice(0, 10)} ·{' '}
                <span className={`badge ${o.status}`}>{t(STATUS_LABEL[o.status])}</span> · {fmtPrice(o.total)}
                <br />
                <small>{o.items.map((i) => (lang === 'zh' ? i.nameZh : i.nameEn)).join(', ')}</small>
              </p>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Write the services page**

`client/src/admin/Services.jsx`:

```jsx
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPrice } from '../format.js';

const EMPTY = {
  category: 'package', nameEn: '', nameZh: '', descriptionEn: '', descriptionZh: '',
  priceSedan: 0, priceSuv: 0, priceTruckVan: 0, sortOrder: 0, active: true,
};

function ServiceForm({ initial, onSaved, onCancel }) {
  const { t } = useI18n();
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setError('');
    const body = {
      ...form,
      priceSedan: Number(form.priceSedan),
      priceSuv: Number(form.priceSuv),
      priceTruckVan: Number(form.priceTruckVan),
      sortOrder: Number(form.sortOrder),
    };
    try {
      if (form.id) await api(`/api/admin/services/${form.id}`, { method: 'PATCH', body });
      else await api('/api/admin/services', { method: 'POST', body });
      onSaved();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <form className="card panel" onSubmit={save}>
      <div className="form-grid">
        <label className="field">{t('admin.category')}
          <select value={form.category} onChange={set('category')}>
            <option value="package">{t('admin.package')}</option>
            <option value="addon">{t('admin.addon')}</option>
          </select>
        </label>
        <label className="field">{t('admin.nameEn')}<input value={form.nameEn} onChange={set('nameEn')} /></label>
        <label className="field">{t('admin.nameZh')}<input value={form.nameZh} onChange={set('nameZh')} /></label>
        <label className="field">{t('admin.descEn')}<input value={form.descriptionEn || ''} onChange={set('descriptionEn')} /></label>
        <label className="field">{t('admin.descZh')}<input value={form.descriptionZh || ''} onChange={set('descriptionZh')} /></label>
        <label className="field">{t('admin.priceSedan')}<input type="number" min="0" value={form.priceSedan} onChange={set('priceSedan')} /></label>
        <label className="field">{t('admin.priceSuv')}<input type="number" min="0" value={form.priceSuv} onChange={set('priceSuv')} /></label>
        <label className="field">{t('admin.priceTruckVan')}<input type="number" min="0" value={form.priceTruckVan} onChange={set('priceTruckVan')} /></label>
        <label className="field">{t('admin.sortOrder')}<input type="number" value={form.sortOrder} onChange={set('sortOrder')} /></label>
        <label className="field">{t('admin.active')}
          <input type="checkbox" checked={!!form.active} onChange={set('active')} style={{ width: 'auto' }} />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      <button className="btn btn-primary" type="submit">{t('common.save')}</button>{' '}
      <button className="btn" type="button" onClick={onCancel}>{t('common.cancel')}</button>
    </form>
  );
}

export default function Services() {
  const { t } = useI18n();
  const [services, setServices] = useState([]);
  const [editing, setEditing] = useState(null);

  const load = () => api('/api/admin/services').then(setServices).catch(() => {});
  useEffect(() => { load(); }, []);

  const onSaved = () => { setEditing(null); load(); };

  return (
    <div>
      <h2>
        {t('admin.services')}{' '}
        <button className="btn btn-primary" onClick={() => setEditing('new')}>{t('admin.addService')}</button>
      </h2>
      {editing === 'new' && <ServiceForm initial={EMPTY} onSaved={onSaved} onCancel={() => setEditing(null)} />}
      {editing && editing !== 'new' && (
        <ServiceForm
          key={editing.id}
          initial={{
            id: editing.id, category: editing.category,
            nameEn: editing.nameEn, nameZh: editing.nameZh,
            descriptionEn: editing.descriptionEn || '', descriptionZh: editing.descriptionZh || '',
            priceSedan: editing.prices.sedan, priceSuv: editing.prices.suv, priceTruckVan: editing.prices.truckVan,
            sortOrder: editing.sortOrder, active: editing.active,
          }}
          onSaved={onSaved}
          onCancel={() => setEditing(null)}
        />
      )}
      <table className="list">
        <thead>
          <tr>
            <th>{t('admin.category')}</th><th>{t('admin.nameEn')}</th><th>{t('admin.nameZh')}</th>
            <th>{t('admin.priceSedan')}</th><th>{t('admin.priceSuv')}</th><th>{t('admin.priceTruckVan')}</th>
            <th>{t('admin.active')}</th><th></th>
          </tr>
        </thead>
        <tbody>
          {services.map((s) => (
            <tr key={s.id} style={{ opacity: s.active ? 1 : 0.5 }}>
              <td>{t(s.category === 'package' ? 'admin.package' : 'admin.addon')}</td>
              <td>{s.nameEn}</td>
              <td>{s.nameZh}</td>
              <td>{fmtPrice(s.prices.sedan)}</td>
              <td>{fmtPrice(s.prices.suv)}</td>
              <td>{fmtPrice(s.prices.truckVan)}</td>
              <td>{s.active ? '✓' : '—'}</td>
              <td><button className="btn" onClick={() => setEditing(s)}>{t('admin.edit')}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 3: Write the settings page**

`client/src/admin/Settings.jsx`:

```jsx
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';

export default function Settings() {
  const { t } = useI18n();
  const [form, setForm] = useState({ shopName: '', defaultLanguage: 'en' });
  const [saved, setSaved] = useState('');
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [pwMsg, setPwMsg] = useState({ text: '', ok: true });

  useEffect(() => {
    api('/api/admin/settings').then((s) => setForm({ shopName: s.shopName, defaultLanguage: s.defaultLanguage }));
  }, []);

  const save = async (e) => {
    e.preventDefault();
    await api('/api/admin/settings', { method: 'PATCH', body: form });
    setSaved(t('admin.saved'));
  };

  const changePw = async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/settings/password', { method: 'PUT', body: pw });
      setPwMsg({ text: t('admin.passwordChanged'), ok: true });
      setPw({ currentPassword: '', newPassword: '' });
    } catch (err) {
      setPwMsg({ text: err.message, ok: false });
    }
  };

  return (
    <div>
      <h2>{t('admin.settings')}</h2>
      <form className="card panel" onSubmit={save}>
        <label className="field">{t('admin.shopName')}
          <input value={form.shopName} onChange={(e) => setForm({ ...form, shopName: e.target.value })} />
        </label>
        <label className="field">{t('admin.defaultLanguage')}
          <select value={form.defaultLanguage} onChange={(e) => setForm({ ...form, defaultLanguage: e.target.value })}>
            <option value="en">English</option>
            <option value="zh">中文</option>
          </select>
        </label>
        <button className="btn btn-primary" type="submit">{t('common.save')}</button> <span className="success">{saved}</span>
      </form>
      <form className="card panel" onSubmit={changePw}>
        <h3>{t('admin.changePassword')}</h3>
        <label className="field">{t('admin.currentPassword')}
          <input type="password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
        </label>
        <label className="field">{t('admin.newPassword')}
          <input type="password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
        </label>
        <button className="btn btn-primary" type="submit">{t('admin.changePassword')}</button>{' '}
        <span className={pwMsg.ok ? 'success' : 'error'}>{pwMsg.text}</span>
      </form>
    </div>
  );
}
```

- [ ] **Step 4: Add the routes**

Replace `client/src/admin/AdminApp.jsx` with:

```jsx
import { Routes, Route } from 'react-router-dom';
import Login from './Login.jsx';
import AdminLayout from './AdminLayout.jsx';
import Queue from './Queue.jsx';
import OrderDetail from './OrderDetail.jsx';
import Customers from './Customers.jsx';
import CustomerDetail from './CustomerDetail.jsx';
import Services from './Services.jsx';
import Settings from './Settings.jsx';

export default function AdminApp() {
  return (
    <Routes>
      <Route path="login" element={<Login />} />
      <Route element={<AdminLayout />}>
        <Route index element={<Queue />} />
        <Route path="orders/:id" element={<OrderDetail />} />
        <Route path="customers" element={<Customers />} />
        <Route path="customers/new" element={<CustomerDetail isNew />} />
        <Route path="customers/:id" element={<CustomerDetail />} />
        <Route path="services" element={<Services />} />
        <Route path="settings" element={<Settings />} />
      </Route>
    </Routes>
  );
}
```

- [ ] **Step 5: Build and verify in the browser**

Run:

```bash
npm --prefix client run build
node server/index.js
```

Verify:

1. Customers: search matches partial name and phone; open a customer → editable form, vehicles, history with lifetime total; New Customer creates one (duplicate phone shows the 409 message).
2. Services: table lists all 12; Add Service creates a new add-on; Edit changes a price and unchecking Active grays the row; kiosk menu (in another tab) no longer shows the deactivated service.
3. Settings: change shop name → kiosk attract screen shows it after reload; switch default language; change password with wrong current → error; correct change → success, and after navigating the banner disappears; re-login works only with the new password.
4. Stop the server.

- [ ] **Step 6: Commit**

```bash
git add client/
git commit -m "feat: admin customers, services, and settings pages"
```

---

### Task 11: Startup polish — LAN URL + QR, demo mode, start.bat, README

**Files:**
- Create: `server/demo-seed.js`
- Modify: `server/index.js` (full version)
- Create: `start.bat`
- Create: `README.md`

**Interfaces:**
- Consumes: everything.
- Produces: `seedDemo(db)` — inserts 3 demo customers/vehicles/orders if the DB has no customers; final `server/index.js` supporting `--demo` (uses `data/demo.db`) and printing LAN URL + QR code.

- [ ] **Step 1: Write the demo seed**

`server/demo-seed.js`:

```js
export function seedDemo(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM customers').get().n > 0) return;
  const svc = (nameEn) => db.prepare('SELECT * FROM services WHERE name_en = ?').get(nameEn);
  const addCustomer = db.prepare('INSERT INTO customers (name, phone) VALUES (?,?)');
  const addVehicle = db.prepare('INSERT INTO vehicles (customer_id, make_model, size) VALUES (?,?,?)');
  const addOrder = db.prepare(`
    INSERT INTO orders (customer_id, vehicle_id, status, total, completed_at)
    VALUES (?,?,?,?, CASE WHEN ? = 'done' THEN datetime('now','localtime') ELSE NULL END)`);
  const addItem = db.prepare('INSERT INTO order_items (order_id, service_id, name_en, name_zh, price) VALUES (?,?,?,?,?)');

  const PEOPLE = [
    { name: 'Ronny Chen', phone: '4379731413', vehicle: ['Tesla Model 3', 'sedan'], status: 'waiting', services: ['Interior + Exterior Wash', 'Wax'] },
    { name: 'Zoe Li', phone: '6479270135', vehicle: ['Mercedes G63', 'suv'], status: 'in_progress', services: ['Full Detail', 'Leather Care'] },
    { name: 'Adam Park', phone: '6479918068', vehicle: ['Porsche 911', 'sedan'], status: 'done', services: ['Exterior Wash'] },
  ];

  db.transaction(() => {
    for (const p of PEOPLE) {
      const c = addCustomer.run(p.name, p.phone);
      const v = addVehicle.run(c.lastInsertRowid, p.vehicle[0], p.vehicle[1]);
      const col = p.vehicle[1] === 'suv' ? 'price_suv' : 'price_sedan';
      const rows = p.services.map(svc);
      const total = rows.reduce((s, r) => s + r[col], 0);
      const o = addOrder.run(c.lastInsertRowid, v.lastInsertRowid, p.status, total, p.status);
      for (const r of rows) addItem.run(o.lastInsertRowid, r.id, r.name_en, r.name_zh, r[col]);
    }
  })();
}
```

- [ ] **Step 2: Upgrade the server entry point**

Replace `server/index.js` entirely with:

```js
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import qrcode from 'qrcode-terminal';
import { createDb } from './db.js';
import { createApp } from './app.js';
import { createLogger } from './logger.js';
import { seedDemo } from './demo-seed.js';

const demo = process.argv.includes('--demo');
const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(root, '..', 'data');

const db = createDb(path.join(dataDir, demo ? 'demo.db' : 'yst.db'));
if (demo) seedDemo(db);

const logger = createLogger(path.join(dataDir, 'logs'));
const app = createApp(db, { logger, serveClient: true, sessionClear: true });
const port = process.env.PORT || 3000;

function lanIp() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return 'localhost';
}

app.listen(port, '0.0.0.0', () => {
  const url = `http://${lanIp()}:${port}/`;
  console.log(`\nYST Detailing is running${demo ? ' (DEMO MODE - data/demo.db)' : ''}`);
  console.log(`  Kiosk:  ${url}`);
  console.log(`  Admin:  ${url}admin`);
  console.log('\nScan to open the kiosk on a tablet or phone (same Wi-Fi):\n');
  qrcode.generate(url, { small: true });
});
```

- [ ] **Step 3: Write start.bat and README**

`start.bat`:

```bat
@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install the LTS version from https://nodejs.org
  pause
  exit /b 1
)
if not exist node_modules call npm run setup
if not exist client\dist call npm --prefix client run build
node server\index.js
pause
```

`README.md`:

```markdown
# YST Detailing — Intake Kiosk + CRM

A locally-run web app for YST Detailing: customers pick wash packages and
add-ons on a fast-food-style kiosk (tablet or phone), which creates work-order
tickets managed in a bilingual (EN/中文) admin panel with a small CRM.

## First-time setup

1. Install Node.js LTS (20+) from https://nodejs.org
2. Double-click `start.bat` (installs dependencies and builds on first run),
   or run `npm run setup` then `npm start`.

## Daily use

- Double-click `start.bat`. The terminal prints two URLs and a QR code:
  - **Kiosk** `http://<pc-ip>:3000/` — open on the front-desk tablet, or let
    customers scan the QR code on shop Wi-Fi.
  - **Admin** `http://<pc-ip>:3000/admin` — the staff panel.
- Default login: username `admin`, password `admin123`.
  **Change it in Settings on first use** (a warning banner reminds you).

## Demo mode

`npm run dev` starts with a separate throwaway database (`data/demo.db`)
pre-filled with sample customers and orders — safe for demos and testing.

## Backup

All data lives in `data/yst.db`. To back up, copy that file somewhere safe
while the server is stopped.

## Development

- `npm test` — API test suite (Vitest + supertest).
- `npm --prefix client run dev` — client dev server with hot reload
  (proxies `/api` to `localhost:3000`; run `npm start` in another terminal).
- After changing client code, rebuild with `npm --prefix client run build`.
```

- [ ] **Step 4: Verify demo mode**

Run: `npm run dev`
Expected: console shows "(DEMO MODE - data/demo.db)", both URLs, and a QR code. `http://localhost:3000/admin` queue shows the three demo orders in Waiting / In Progress / Done columns. Stop the server.

Run: `npm test`
Expected: all tests still PASS.

- [ ] **Step 5: Commit**

```bash
git add server/ start.bat README.md
git commit -m "feat: LAN startup with QR code, demo mode, start.bat, README"
```

---

### Task 12: Full verification pass

**Files:** none created — this task verifies the whole app against the spec.

- [ ] **Step 1: Run the full test suite**

Run: `npm test`
Expected: all test files pass, zero failures.

- [ ] **Step 2: Fresh production-mode boot**

Delete `data/yst.db*` if present from earlier manual testing, then:

```bash
npm --prefix client run build
npm start
```

Expected: DB auto-created and seeded; kiosk and admin URLs printed with QR code.

- [ ] **Step 3: End-to-end kiosk walkthrough (browser)**

1. Attract screen → 中文 → whole flow renders in Chinese; back out, use English.
2. SUV + "BMW X5" → Menu: Interior + Exterior Wash shows $120 (SUV price).
3. Select Full Detail + Leather Care + Pet Hair Removal → order bar shows 3 items, $310.
4. Review: remove Pet Hair Removal → $260. Fill name "Walkthrough Test", phone "647 555 9999", note "left rear scratch". Check In → ticket number displayed.
5. Kiosk auto-resets to attract within ~15s.

- [ ] **Step 4: End-to-end admin walkthrough (browser)**

1. Login `admin`/`admin123` → banner visible.
2. Queue shows the walkthrough order in Waiting; open it — customer note visible; Start Job → Mark Done.
3. Items: change Full Detail price to 190, Save Items → total $240.
4. Customers: search "walk" → open → history shows the order, lifetime total $240.
5. Services: deactivate Polish → kiosk menu no longer shows it; reactivate.
6. Settings: change password to a real one → banner clears after navigating; logout/login with the new password.
7. Language toggle renders the admin panel in Chinese.

- [ ] **Step 5: Spec conformance checklist**

Confirm each spec requirement:

- [ ] Kiosk: attract → vehicle → menu (rail + cards + order bar) → review → confirm w/ ticket → auto-reset
- [ ] ≥1 package enforced client- AND server-side; add-ons optional
- [ ] Prices by vehicle size; totals server-computed; snapshots immune to menu edits
- [ ] Returning customer matched by phone; kiosk never displays existing customer data
- [ ] Admin: queue (5s polling), order status transitions, item/price editing, staff notes
- [ ] CRM: customer search, detail, vehicles, service history, lifetime total
- [ ] Services CRUD incl. category + deactivation; Settings incl. password change + banner
- [ ] Fully bilingual EN/中文 on both surfaces; default language setting respected
- [ ] `start.bat` one-click start; QR code + LAN URL printed; data in `data/yst.db`; errors logged to `data/logs/`

- [ ] **Step 6: Final commit**

```bash
git add -A
git commit -m "chore: final verification pass"
```

If any check fails, fix it before this commit and re-run the relevant checks.
