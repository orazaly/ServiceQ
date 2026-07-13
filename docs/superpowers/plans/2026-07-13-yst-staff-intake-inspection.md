# Staff Intake — Phone-First Lookup, Vehicle Picker & Inspection Sign-off — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convert the customer self-serve kiosk into a staff-run, login-gated intake that starts with a phone lookup, picks the vehicle from a bundled make/model list, and ends with a photographed inspection the customer signs off under a liability disclaimer.

**Architecture:** No new services. The existing Express + better-sqlite3 API gains an auth gate on intake writes, a phone-lookup endpoint, and a multipart order-creation endpoint that stores photos/signatures as files on disk. The React (Vite) kiosk SPA is restructured into a staff flow behind the existing admin login. Additive, idempotent DB migration upgrades the existing `yst.db`.

**Tech Stack:** Node ≥20 (ESM), Express, express-session, better-sqlite3, `multer` (new, Phase 3), React + Vite, Vitest + supertest.

## Global Constraints

- **Branch:** all work on `feature/staff-intake-inspection`. Commit after every task.
- **ESM only** (`"type": "module"`); use `import`, not `require`.
- **Bilingual:** every new user-facing string MUST have both an `en.json` and a `zh.json` key under the same path. Never hard-code display text in components.
- **Server tests:** Vitest + supertest, in-memory DB via `createDb(':memory:')` + `createApp(db)`. Authenticated requests use `loginAgent(app)` from `tests/helpers.js`.
- **No client component-test framework exists.** Client tasks are verified by a successful `npm --prefix client run build` plus a manual browser check against `npm run dev` (demo DB). Do not invent a React test runner.
- **Only one new runtime dependency is allowed:** `multer` (Phase 3, Task 9). No others.
- **Money:** order totals are always recomputed server-side from the DB; never trust a client total.
- **Phone:** normalize with the existing `normalizePhone()` (10–11 digits) everywhere.
- **Uploaded files:** stored under `<uploadsDir>/orders/<orderId>/`; the DB stores paths relative to `<uploadsDir>`; files are served ONLY through `requireAdmin` routes, never statically.
- **Disclaimer default text is a legal PLACEHOLDER.** Do not describe it as binding; keep the "replace with lawyer-approved wording" note in the seeded value.

---

## Phase 1 — Auth gate + phone-first lookup

Outcome: staff must log in on the tablet; intake starts with a phone number that either pulls up an existing customer (name + saved vehicles + membership badge) or starts a new one; orders are still created (now authenticated). Vehicle stays free-text (picker is Phase 2); photos/sign-off are Phase 3.

### Task 1: Additive schema + idempotent migration

**Files:**
- Modify: `server/db.js`
- Test: `tests/migration.test.js` (create)

**Interfaces:**
- Produces: `createDb(path)` unchanged signature, but the resulting DB now has `vehicles.make`, `vehicles.model`, `orders.inspection_notes`, `orders.signature_path`, `orders.signed_at`, `orders.disclaimer_text`, an `order_photos` table, and `disclaimer_en` / `disclaimer_zh` settings. Also exports `migrate(db)`.

- [ ] **Step 1: Write the failing test**

Create `tests/migration.test.js`:

```js
import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { createDb, migrate, getSetting } from '../server/db.js';

const cols = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
const tables = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);

describe('schema migration', () => {
  it('a fresh db has the new columns, order_photos table, and disclaimer settings', () => {
    const db = createDb(':memory:');
    expect(cols(db, 'vehicles')).toEqual(expect.arrayContaining(['make', 'model']));
    expect(cols(db, 'orders')).toEqual(
      expect.arrayContaining(['inspection_notes', 'signature_path', 'signed_at', 'disclaimer_text']),
    );
    expect(tables(db)).toContain('order_photos');
    expect(getSetting(db, 'disclaimer_en')).toBeTruthy();
    expect(getSetting(db, 'disclaimer_zh')).toBeTruthy();
  });

  it('migrate() is idempotent (safe to run repeatedly)', () => {
    const db = createDb(':memory:');
    expect(() => { migrate(db); migrate(db); }).not.toThrow();
    expect(cols(db, 'vehicles')).toEqual(expect.arrayContaining(['make', 'model']));
  });

  it('migrate() upgrades a legacy-shaped db in place', () => {
    const db = new Database(':memory:');
    db.exec(`
      CREATE TABLE vehicles (id INTEGER PRIMARY KEY, customer_id INTEGER, make_model TEXT, size TEXT);
      CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER, vehicle_id INTEGER, status TEXT, total REAL);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);`);
    migrate(db);
    expect(cols(db, 'vehicles')).toEqual(expect.arrayContaining(['make', 'model']));
    expect(cols(db, 'orders')).toEqual(expect.arrayContaining(['inspection_notes', 'signature_path', 'signed_at', 'disclaimer_text']));
    expect(tables(db)).toContain('order_photos');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- migration`
Expected: FAIL — `migrate` is not exported / columns missing.

- [ ] **Step 3: Implement schema + migration in `server/db.js`**

In the `SCHEMA` string, add the two vehicle columns and the four order columns to the existing `CREATE TABLE` statements (so fresh DBs have them), and append an `order_photos` table. Change the `vehicles` and `orders` blocks and add the new table:

```js
CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  make_model TEXT NOT NULL,
  make TEXT,
  model TEXT,
  size TEXT NOT NULL CHECK (size IN ('sedan','suv','truck_van')),
  color TEXT,
  plate TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
```

In the `orders` block add after `staff_notes TEXT,`:

```js
  inspection_notes TEXT,
  signature_path TEXT,
  signed_at TEXT,
  disclaimer_text TEXT,
```

Append to `SCHEMA`:

```js
CREATE TABLE IF NOT EXISTS order_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  file_path TEXT NOT NULL,
  label TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
```

Add the default disclaimer constants near the top of the file:

```js
const DEFAULT_DISCLAIMER_EN =
  'YST Detailing inspects every vehicle before service and records its condition in the photos above. '
  + 'We are not responsible for pre-existing damage, wear, or defects not caused by our work. By signing below '
  + 'you confirm this is your vehicle and that its condition is accurately shown. '
  + '[PLACEHOLDER — replace with wording approved by your own legal counsel before use.]';
const DEFAULT_DISCLAIMER_ZH =
  'YST Detailing 在服务前会检查每辆车并通过以上照片记录其状况。对于并非由我们的作业造成的原有损伤、磨损或缺陷，本店概不负责。'
  + '签名即表示您确认这是您的车辆，且以上照片准确反映其当前状况。'
  + '【占位文本——正式使用前请替换为经您自己法律顾问审核的条款。】';
```

Add a `columnExists` helper and an exported `migrate`, and call it inside `createDb` right after `db.exec(SCHEMA)`:

```js
function columnExists(db, table, col) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
}

export function migrate(db) {
  if (!columnExists(db, 'vehicles', 'make')) db.exec('ALTER TABLE vehicles ADD COLUMN make TEXT');
  if (!columnExists(db, 'vehicles', 'model')) db.exec('ALTER TABLE vehicles ADD COLUMN model TEXT');
  for (const col of ['inspection_notes', 'signature_path', 'signed_at', 'disclaimer_text']) {
    if (!columnExists(db, 'orders', col)) db.exec(`ALTER TABLE orders ADD COLUMN ${col} TEXT`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS order_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    file_path TEXT NOT NULL,
    label TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  )`);
}
```

In `createDb`, after `db.exec(SCHEMA);` add `migrate(db);`. In `seedSettings`, add the two disclaimer defaults to the seeded loop:

```js
  for (const [key, value] of [
    ['password_changed', '0'], ['shop_name', 'YST Detailing'], ['default_language', 'en'],
    ['disclaimer_en', DEFAULT_DISCLAIMER_EN], ['disclaimer_zh', DEFAULT_DISCLAIMER_ZH],
  ]) {
    if (getSetting(db, key) === null) setSetting(db, key, value);
  }
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- migration`
Expected: PASS (3 tests).

- [ ] **Step 5: Run the full suite (no regressions)**

Run: `npm test`
Expected: all existing tests still PASS.

- [ ] **Step 6: Commit**

```bash
git add server/db.js tests/migration.test.js
git commit -m "feat(db): add vehicle make/model, order inspection columns, order_photos, disclaimer settings + migration"
```

### Task 2: Gate order creation behind auth + phone-lookup endpoint

**Files:**
- Modify: `server/routes/intake.js`
- Modify: `tests/helpers.js`
- Modify: `tests/intake.test.js`
- Test: `tests/lookup.test.js` (create)

**Interfaces:**
- Consumes: `requireAdmin` from `server/auth.js`; `normalizePhone` (already in this file).
- Produces:
  - `POST /api/orders` now requires an admin session (401 otherwise); body/behaviour otherwise unchanged.
  - `GET /api/customers/lookup?phone=<raw>` (requireAdmin) → `{ found: false }` or `{ found: true, customer: { id, name, phone, email, vehicles: [{ id, make, model, makeModel, size }], hasMembership: boolean } }`.
  - `tests/helpers.js` `submitOrder(app, db, overrides)` now authenticates internally and returns the response.

- [ ] **Step 1: Write the failing test**

Create `tests/lookup.test.js`:

```js
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loginAgent, submitOrder } from './helpers.js';

let db, app;
beforeEach(() => { db = createDb(':memory:'); app = createApp(db); });

describe('GET /api/customers/lookup', () => {
  it('requires an admin session', async () => {
    const res = await request(app).get('/api/customers/lookup?phone=6475551234');
    expect(res.status).toBe(401);
  });

  it('returns found:false for an unknown phone', async () => {
    const agent = await loginAgent(app);
    const res = await agent.get('/api/customers/lookup?phone=6475550000');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ found: false });
  });

  it('returns found:false for a malformed phone (not an error)', async () => {
    const agent = await loginAgent(app);
    const res = await agent.get('/api/customers/lookup?phone=123');
    expect(res.body).toEqual({ found: false });
  });

  it('returns the customer with vehicles and membership flag', async () => {
    await submitOrder(app, db); // creates Test Person / 6475551234 / Civic sedan
    const custId = db.prepare('SELECT id FROM customers WHERE phone = ?').get('6475551234').id;
    const vehId = db.prepare('SELECT id FROM vehicles WHERE customer_id = ?').get(custId).id;
    db.prepare('INSERT INTO memberships (customer_id, vehicle_id, plan_amount) VALUES (?,?,?)').run(custId, vehId, 300);
    const agent = await loginAgent(app);
    const res = await agent.get('/api/customers/lookup?phone=(647) 555-1234');
    expect(res.status).toBe(200);
    expect(res.body.found).toBe(true);
    expect(res.body.customer.name).toBe('Test Person');
    expect(res.body.customer.vehicles[0]).toMatchObject({ makeModel: 'Civic', size: 'sedan' });
    expect(res.body.customer.hasMembership).toBe(true);
  });
});

describe('POST /api/orders auth', () => {
  it('rejects unauthenticated order creation', async () => {
    const res = await request(app).post('/api/orders').send({});
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- lookup`
Expected: FAIL — lookup route missing (404), order POST returns 400 not 401.

- [ ] **Step 3: Implement the auth gate + lookup in `server/routes/intake.js`**

Add imports at the top:

```js
import { requireAdmin } from '../auth.js';
```

Add a `requireAdmin` argument to the `POST /orders` route (route-level, so `/config` and `/services` stay public):

```js
  router.post('/orders', requireAdmin, (req, res) => {
```

Add the lookup route (place it before `return router;`):

```js
  router.get('/customers/lookup', requireAdmin, (req, res) => {
    const phone = normalizePhone(req.query.phone);
    if (!phone) return res.json({ found: false });
    const cust = db.prepare('SELECT * FROM customers WHERE phone = ?').get(phone);
    if (!cust) return res.json({ found: false });
    const vehicles = db.prepare('SELECT id, make, model, make_model, size FROM vehicles WHERE customer_id = ? ORDER BY id')
      .all(cust.id)
      .map((v) => ({ id: v.id, make: v.make, model: v.model, makeModel: v.make_model, size: v.size }));
    const hasMembership = !!db.prepare('SELECT 1 FROM memberships WHERE customer_id = ? LIMIT 1').get(cust.id);
    res.json({
      found: true,
      customer: { id: cust.id, name: cust.name, phone: cust.phone, email: cust.email, vehicles, hasMembership },
    });
  });
```

- [ ] **Step 4: Update `tests/helpers.js` so `submitOrder` authenticates**

Replace the body of `submitOrder`:

```js
export async function submitOrder(app, db, overrides = {}) {
  const pkg = db.prepare("SELECT id FROM services WHERE category = 'package' ORDER BY sort_order LIMIT 1").get().id;
  const agent = await loginAgent(app);
  return agent.post('/api/orders').send({
    customer: { name: 'Test Person', phone: '6475551234' },
    vehicle: { makeModel: 'Civic', size: 'sedan' },
    serviceIds: [pkg],
    ...overrides,
  });
}
```

- [ ] **Step 5: Update `tests/intake.test.js` to authenticate order posts**

At the top add `import { loginAgent } from './helpers.js';`, add an `agent` in `beforeEach`, and replace every `request(app).post('/api/orders')` with `agent.post('/api/orders')`. The `GET /api/config` and `GET /api/services` tests stay on `request(app)` (still public).

```js
let db, app, agent;
beforeEach(async () => { db = createDb(':memory:'); app = createApp(db); agent = await loginAgent(app); });
```

(Do a find/replace of `request(app).post('/api/orders')` → `agent.post('/api/orders')` throughout this file. Leave the two GET tests untouched.)

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npm test -- lookup intake`
Expected: PASS.

- [ ] **Step 7: Run the full suite**

Run: `npm test`
Expected: all PASS (admin-orders tests use the updated `submitOrder`).

- [ ] **Step 8: Commit**

```bash
git add server/routes/intake.js tests/helpers.js tests/intake.test.js tests/lookup.test.js
git commit -m "feat(api): require admin session for order creation, add phone lookup endpoint"
```

### Task 3: Gate the intake SPA behind the existing login

**Files:**
- Modify: `client/src/admin/Login.jsx`
- Modify: `client/src/kiosk/KioskApp.jsx`

**Interfaces:**
- Consumes: `GET /api/admin/me` → `{ loggedIn }`; `POST /api/admin/login`.
- Produces: `Login` accepts an optional `onSuccess` callback; when present it is called instead of navigating to `/admin`. `KioskApp` renders `Login` until authenticated.

- [ ] **Step 1: Add an `onSuccess` prop to `Login.jsx`**

Change the component signature and submit handler only:

```jsx
export default function Login({ onSuccess }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/login', { method: 'POST', body: { username, password } });
      if (onSuccess) onSuccess(); else navigate('/admin');
    } catch {
      setError(t('admin.loginFailed'));
    }
  };
  // ...unchanged JSX...
}
```

- [ ] **Step 2: Guard `KioskApp.jsx`**

Add an auth check at the top of the component; render `Login` until authed. Add import `import Login from '../admin/Login.jsx';` and:

```jsx
  const [authed, setAuthed] = useState(null); // null = checking

  useEffect(() => {
    api('/api/admin/me').then((m) => setAuthed(!!m.loggedIn)).catch(() => setAuthed(false));
  }, []);

  // ...existing config effect...

  if (authed === null) return null;
  if (!authed) return <div className="kiosk"><Login onSuccess={() => setAuthed(true)} /></div>;
```

Place these lines above the existing `if (step === 'attract')` returns.

- [ ] **Step 3: Build the client**

Run: `npm --prefix client run build`
Expected: build succeeds with no errors.

- [ ] **Step 4: Manual verification**

Run `npm run dev` (demo DB), open `http://localhost:3000/`. Expected: the login card appears; logging in with `admin` / `admin123` reveals the kiosk. Reloading keeps you logged in (session cookie). Stop the server when done.

- [ ] **Step 5: Commit**

```bash
git add client/src/admin/Login.jsx client/src/kiosk/KioskApp.jsx
git commit -m "feat(kiosk): require admin login before intake"
```

### Task 4: Phone-first flow (PhoneStep + CustomerStep, ReviewStep summary-only)

**Files:**
- Create: `client/src/kiosk/PhoneStep.jsx`
- Create: `client/src/kiosk/CustomerStep.jsx`
- Modify: `client/src/kiosk/KioskApp.jsx`
- Modify: `client/src/kiosk/VehicleStep.jsx`
- Modify: `client/src/kiosk/ReviewStep.jsx`
- Modify: `client/src/locales/en.json`, `client/src/locales/zh.json`
- Delete usage of: `client/src/kiosk/AttractScreen.jsx` (leave the file; just stop importing it)

**Interfaces:**
- Consumes: `GET /api/customers/lookup` (Task 2).
- Produces: intake state now carries `customer = { id?, name, phone, email }` and an optional `selectedVehicleId`. Flow order: `phone → customer → vehicle → menu → review → done`. `ReviewStep` no longer collects name/phone/email — it reads them from `customer` state and submits.

- [ ] **Step 1: Add i18n keys**

Add to `client/src/locales/en.json` under `kiosk` (and matching Chinese under `zh.json`):

`en.json`:
```json
    "enterPhone": "Customer phone number",
    "lookUp": "Look Up",
    "returningCustomer": "Returning customer",
    "member": "Member",
    "savedVehicles": "Saved vehicles",
    "addVehicle": "Add another vehicle",
    "newCustomerTitle": "New customer",
    "customerName": "Customer name",
    "startIntake": "Start Intake",
    "continue": "Continue",
    "errLookup": "Couldn't look up that number — try again."
```

`zh.json`:
```json
    "enterPhone": "客户电话号码",
    "lookUp": "查询",
    "returningCustomer": "老客户",
    "member": "会员",
    "savedVehicles": "已保存车辆",
    "addVehicle": "添加其他车辆",
    "newCustomerTitle": "新客户",
    "customerName": "客户姓名",
    "startIntake": "开始登记",
    "continue": "继续",
    "errLookup": "无法查询该号码，请重试。"
```

- [ ] **Step 2: Create `client/src/kiosk/PhoneStep.jsx`**

```jsx
import { useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPhone } from '../format.js';
import KioskHeader from './KioskHeader.jsx';

export default function PhoneStep({ shopName, onFound, onNew }) {
  const { t } = useI18n();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const digits = phone.replace(/\D/g, '');
  const ready = digits.length >= 10 && digits.length <= 11;

  const lookUp = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await api(`/api/customers/lookup?phone=${encodeURIComponent(digits)}`);
      if (res.found) onFound(res.customer);
      else onNew(digits);
    } catch {
      setError(t('kiosk.errLookup'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="kiosk">
      <KioskHeader title={shopName} onBack={null} />
      <label className="field field-xl">{t('kiosk.enterPhone')}
        <input
          inputMode="tel"
          autoFocus
          value={phone}
          onChange={(e) => setPhone(fmtPhone(e.target.value))}
        />
      </label>
      {error && <p className="error">{error}</p>}
      <div className="order-bar">
        <button className="btn btn-primary btn-xl" disabled={!ready || busy} onClick={lookUp}>
          {busy ? t('kiosk.submitting') : t('kiosk.lookUp')}
        </button>
      </div>
    </div>
  );
}
```

Note: `KioskHeader` must tolerate `onBack={null}` (hide the back button). Update `KioskHeader.jsx` to render the back button only when `onBack` is set:

```jsx
      {onBack ? <button className="btn" onClick={onBack}>← {t('common.back')}</button> : <span />}
```

- [ ] **Step 3: Create `client/src/kiosk/CustomerStep.jsx`**

```jsx
import { useState } from 'react';
import { useI18n } from '../i18n.jsx';
import { fmtPhone } from '../format.js';
import { SIZE_LABEL } from '../admin/labels.js';
import KioskHeader from './KioskHeader.jsx';

export default function CustomerStep({ customer, existing, onBack, onPickVehicle, onNewVehicle, onContinue, setCustomer }) {
  const { t } = useI18n();

  if (existing) {
    return (
      <div className="kiosk">
        <KioskHeader title={customer.name} onBack={onBack} />
        <p className="sub">
          {t('kiosk.returningCustomer')} · {fmtPhone(customer.phone)}
          {customer.hasMembership && <span className="badge"> {t('kiosk.member')}</span>}
        </p>
        <h3>{t('kiosk.savedVehicles')}</h3>
        <div className="size-grid">
          {customer.vehicles.map((v) => (
            <button key={v.id} className="card size-card" onClick={() => onPickVehicle(v)}>
              <span className="icon">🚗</span>{v.makeModel}
              <small>{t(SIZE_LABEL[v.size])}</small>
            </button>
          ))}
        </div>
        <div className="order-bar">
          <button className="btn btn-xl" onClick={onNewVehicle}>{t('kiosk.addVehicle')}</button>
        </div>
      </div>
    );
  }

  const ready = customer.name.trim().length > 0;
  return (
    <div className="kiosk">
      <KioskHeader title={t('kiosk.newCustomerTitle')} onBack={onBack} />
      <p className="sub">{fmtPhone(customer.phone)}</p>
      <label className="field">{t('kiosk.customerName')}
        <input autoFocus value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
      </label>
      <label className="field">{t('kiosk.email')}
        <input inputMode="email" value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} />
      </label>
      <div className="order-bar">
        <button className="btn btn-primary btn-xl" disabled={!ready} onClick={onNewVehicle}>{t('kiosk.continue')}</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Rewire `client/src/kiosk/KioskApp.jsx`**

Replace the flow with phone-first. Full new file:

```jsx
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Login from '../admin/Login.jsx';
import PhoneStep from './PhoneStep.jsx';
import CustomerStep from './CustomerStep.jsx';
import VehicleStep from './VehicleStep.jsx';
import MenuStep from './MenuStep.jsx';
import ReviewStep from './ReviewStep.jsx';
import DoneScreen from './DoneScreen.jsx';

const emptyCustomer = { id: null, name: '', phone: '', email: '', hasMembership: false, vehicles: [] };

export default function KioskApp() {
  const [authed, setAuthed] = useState(null);
  const [step, setStep] = useState('phone');
  const [shopName, setShopName] = useState('YST Detailing');
  const [services, setServices] = useState([]);
  const [customer, setCustomer] = useState(emptyCustomer);
  const [existing, setExisting] = useState(false);
  const [vehicle, setVehicle] = useState({ makeModel: '', make: '', model: '', size: null });
  const [cart, setCart] = useState([]);
  const [ticket, setTicket] = useState(null);

  useEffect(() => { api('/api/admin/me').then((m) => setAuthed(!!m.loggedIn)).catch(() => setAuthed(false)); }, []);
  useEffect(() => { api('/api/config').then((c) => setShopName(c.shopName)).catch(() => {}); }, []);

  const loadServices = async () => { try { setServices(await api('/api/services')); } catch { /* retry via menu */ } };

  const reset = () => {
    setCustomer(emptyCustomer);
    setExisting(false);
    setVehicle({ makeModel: '', make: '', model: '', size: null });
    setCart([]);
    setTicket(null);
    setStep('phone');
  };

  if (authed === null) return null;
  if (!authed) return <div className="kiosk"><Login onSuccess={() => setAuthed(true)} /></div>;

  if (step === 'phone') {
    return (
      <PhoneStep
        shopName={shopName}
        onFound={(c) => { setCustomer({ ...emptyCustomer, ...c }); setExisting(true); setStep('customer'); }}
        onNew={(phone) => { setCustomer({ ...emptyCustomer, phone }); setExisting(false); setStep('customer'); }}
      />
    );
  }
  if (step === 'customer') {
    return (
      <CustomerStep
        customer={customer}
        existing={existing}
        setCustomer={setCustomer}
        onBack={reset}
        onPickVehicle={(v) => { setVehicle({ makeModel: v.makeModel, make: v.make || '', model: v.model || '', size: v.size }); loadServices(); setStep('menu'); }}
        onNewVehicle={() => { loadServices(); setStep('vehicle'); }}
      />
    );
  }
  if (step === 'vehicle') {
    return <VehicleStep vehicle={vehicle} setVehicle={setVehicle} onBack={() => setStep('customer')} onNext={() => setStep('menu')} />;
  }
  if (step === 'menu') {
    return <MenuStep services={services} vehicle={vehicle} cart={cart} setCart={setCart} onBack={() => setStep('customer')} onNext={() => setStep('review')} />;
  }
  if (step === 'review') {
    return <ReviewStep services={services} customer={customer} vehicle={vehicle} cart={cart} setCart={setCart} onBack={() => setStep('menu')} onDone={(orderId) => { setTicket(orderId); setStep('done'); }} />;
  }
  return <DoneScreen ticket={ticket} onNew={reset} />;
}
```

(Note: the 15-second auto-reset effect is intentionally removed.)

- [ ] **Step 5: Make `ReviewStep.jsx` summary-only**

The customer info block moves out; `ReviewStep` reads `customer` from props and submits it. Replace the component's state/submit and drop the "Your Info" inputs:

```jsx
export default function ReviewStep({ services, customer, vehicle, cart, setCart, onBack, onDone }) {
  const { t, lang } = useI18n();
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selected = services.filter((s) => cart.includes(s.id));
  const total = selected.reduce((sum, s) => sum + priceFor(s, vehicle.size), 0);
  const hasPackage = selected.some((s) => s.category === 'package');

  const submit = async () => {
    setError('');
    setSubmitting(true);
    try {
      const res = await api('/api/orders', {
        method: 'POST',
        body: {
          customer: { name: customer.name.trim(), phone: customer.phone, email: (customer.email || '').trim() },
          vehicle: { makeModel: vehicle.makeModel.trim(), make: vehicle.make || null, model: vehicle.model || null, size: vehicle.size },
          serviceIds: cart,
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
        <h3>{customer.name} · {fmtPhone(customer.phone)}</h3>
        <p>{vehicle.makeModel}</p>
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

Keep the existing imports (`useState`, `api`, `useI18n`, `fmtPrice`, `fmtPhone`, `priceFor`, `KioskHeader`).

- [ ] **Step 6: Build**

Run: `npm --prefix client run build`
Expected: succeeds.

- [ ] **Step 7: Manual verification (both paths)**

`npm run dev`, open `/`, log in. New customer: enter a fresh phone → name screen → vehicle → menu → review → check in → ticket. Returning: enter `6479731413` (demo Ronny Chen) → see saved Tesla Model 3 + pick it → jumps to menu → check in. Confirm the order shows in `/admin`. Stop the server.

- [ ] **Step 8: Commit**

```bash
git add client/src/kiosk/ client/src/locales/en.json client/src/locales/zh.json
git commit -m "feat(kiosk): phone-first staff intake with returning-customer lookup"
```

---

## Phase 2 — Vehicle make/model picker

Outcome: the Vehicle step offers searchable Make + Model fields from a bundled, offline dataset, with free-typed values accepted for anything not listed. Make/model are stored on the vehicle and shown in admin.

### Task 5: Bundle the offline make/model dataset

**Files:**
- Create: `scripts/build-vehicle-list.js`
- Create: `client/src/data/vehicles.json` (generated + committed)

**Interfaces:**
- Produces: `client/src/data/vehicles.json` shaped as `[{ "make": "Toyota", "models": ["4Runner", "Camry", …] }, …]`, imported by the client at build time.

- [ ] **Step 1: Write the generator script**

Create `scripts/build-vehicle-list.js`. It pulls models from the public NHTSA vPIC API for a curated list of common consumer makes and writes the JSON. Node 20 has global `fetch`.

```js
// Regenerate the bundled vehicle list:  node scripts/build-vehicle-list.js
// Source: NHTSA vPIC (public domain). Network required only when regenerating.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, '..', 'client', 'src', 'data', 'vehicles.json');

// Curated common consumer makes sold in North America.
const MAKES = [
  'Acura', 'Audi', 'BMW', 'Buick', 'Cadillac', 'Chevrolet', 'Chrysler', 'Dodge', 'Fiat', 'Ford',
  'Genesis', 'GMC', 'Honda', 'Hyundai', 'Infiniti', 'Jaguar', 'Jeep', 'Kia', 'Land Rover', 'Lexus',
  'Lincoln', 'Mazda', 'Mercedes-Benz', 'Mini', 'Mitsubishi', 'Nissan', 'Polestar', 'Porsche', 'Ram',
  'Rivian', 'Subaru', 'Tesla', 'Toyota', 'Volkswagen', 'Volvo',
];

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function modelsForMake(make) {
  const url = `https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMake/${encodeURIComponent(make)}?format=json`;
  const data = await getJson(url);
  const names = [...new Set((data.Results || []).map((r) => r.Model_Name).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return names;
}

async function main() {
  const out = [];
  for (const make of MAKES) {
    process.stdout.write(`Fetching ${make}… `);
    const models = await modelsForMake(make);
    console.log(`${models.length} models`);
    if (models.length) out.push({ make, models });
  }
  out.sort((a, b) => a.make.localeCompare(b.make));
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 0) + '\n');
  console.log(`\nWrote ${out.length} makes to ${OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
```

- [ ] **Step 2: Generate the dataset (needs network, one-time)**

Run: `node scripts/build-vehicle-list.js`
Expected: prints each make with a model count and "Wrote 35 makes…". If the network is unavailable, the file cannot be generated here — flag it to the user rather than committing an empty/partial list.

- [ ] **Step 3: Verify the generated file**

Run:
```bash
node -e "const v=require('./client/src/data/vehicles.json'); console.log(v.length, v.find(m=>m.make==='Toyota').models.length)"
```
Expected: a make count ≥30 and a non-zero Toyota model count.

- [ ] **Step 4: Commit**

```bash
git add scripts/build-vehicle-list.js client/src/data/vehicles.json
git commit -m "feat(data): bundle offline NHTSA make/model list + generator script"
```

### Task 6: Make/Model picker in the Vehicle step

**Files:**
- Create: `client/src/kiosk/MakeModelPicker.jsx`
- Modify: `client/src/kiosk/VehicleStep.jsx`
- Modify: `client/src/locales/en.json`, `client/src/locales/zh.json`

**Interfaces:**
- Consumes: `client/src/data/vehicles.json` (Task 5); `vehicle` state shape `{ makeModel, make, model, size }` (KioskApp, Task 4).
- Produces: `MakeModelPicker` calls `onChange({ make, model })`; `VehicleStep` derives `makeModel = "<make> <model>".trim()`.

- [ ] **Step 1: Add i18n keys**

`en.json` `kiosk`:
```json
    "make": "Make",
    "model": "Model",
    "selectMake": "Type or pick a make",
    "selectModel": "Type or pick a model"
```
`zh.json` `kiosk`:
```json
    "make": "品牌",
    "model": "型号",
    "selectMake": "输入或选择品牌",
    "selectModel": "输入或选择型号"
```

- [ ] **Step 2: Create `client/src/kiosk/MakeModelPicker.jsx`**

Uses native `<datalist>`, which gives type-to-search suggestions AND accepts any free-typed value (the "Other" fallback is implicit).

```jsx
import { useMemo } from 'react';
import { useI18n } from '../i18n.jsx';
import VEHICLES from '../data/vehicles.json';

export default function MakeModelPicker({ make, model, onChange }) {
  const { t } = useI18n();
  const models = useMemo(() => {
    const found = VEHICLES.find((x) => x.make.toLowerCase() === (make || '').trim().toLowerCase());
    return found ? found.models : [];
  }, [make]);

  return (
    <>
      <label className="field">{t('kiosk.make')}
        <input
          list="make-list"
          value={make}
          placeholder={t('kiosk.selectMake')}
          onChange={(e) => onChange({ make: e.target.value, model })}
        />
        <datalist id="make-list">
          {VEHICLES.map((x) => <option key={x.make} value={x.make} />)}
        </datalist>
      </label>
      <label className="field">{t('kiosk.model')}
        <input
          list="model-list"
          value={model}
          placeholder={t('kiosk.selectModel')}
          onChange={(e) => onChange({ make, model: e.target.value })}
        />
        <datalist id="model-list">
          {models.map((m) => <option key={m} value={m} />)}
        </datalist>
      </label>
    </>
  );
}
```

- [ ] **Step 3: Update `client/src/kiosk/VehicleStep.jsx` to use the picker**

Replace the make/model text `<label>` with `MakeModelPicker` and derive `makeModel`:

```jsx
import { useI18n } from '../i18n.jsx';
import KioskHeader from './KioskHeader.jsx';
import MakeModelPicker from './MakeModelPicker.jsx';

const SIZES = [
  { key: 'sedan', icon: '🚗', labelKey: 'kiosk.sizeSedan' },
  { key: 'suv', icon: '🚙', labelKey: 'kiosk.sizeSuv' },
  { key: 'truck_van', icon: '🛻', labelKey: 'kiosk.sizeTruckVan' },
];

export default function VehicleStep({ vehicle, setVehicle, onBack, onNext }) {
  const { t } = useI18n();
  const setMakeModel = ({ make, model }) =>
    setVehicle({ ...vehicle, make, model, makeModel: `${make} ${model}`.trim() });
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
      <MakeModelPicker make={vehicle.make} model={vehicle.model} onChange={setMakeModel} />
      <div className="order-bar">
        <button className="btn btn-primary btn-xl" disabled={!ready} onClick={onNext}>{t('common.next')}</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Build**

Run: `npm --prefix client run build`
Expected: succeeds (the JSON import is bundled).

- [ ] **Step 5: Manual verification**

`npm run dev`, log in, new customer → Vehicle step. Typing "Toy" suggests Toyota; picking it then typing in Model suggests Camry/Corolla/etc. Typing a made-up make like "DeLorean" is accepted (free text). Stop the server.

- [ ] **Step 6: Commit**

```bash
git add client/src/kiosk/MakeModelPicker.jsx client/src/kiosk/VehicleStep.jsx client/src/locales/en.json client/src/locales/zh.json
git commit -m "feat(kiosk): searchable make/model picker with free-text fallback"
```

### Task 7: Persist make/model server-side

**Files:**
- Modify: `server/routes/intake.js`
- Modify: `server/serialize.js`
- Modify: `server/routes/admin-customers.js`
- Test: `tests/vehicle-make-model.test.js` (create)

**Interfaces:**
- Consumes: order body `vehicle.make`, `vehicle.model` (optional strings).
- Produces: new vehicles store `make`/`model`; `orderJson().vehicle` includes `make`/`model`; `vehiclesFor()` includes `make`/`model`.

- [ ] **Step 1: Write the failing test**

Create `tests/vehicle-make-model.test.js`:

```js
import { describe, it, expect, beforeEach } from 'vitest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { orderJson } from '../server/serialize.js';
import { loginAgent } from './helpers.js';

let db, app;
beforeEach(() => { db = createDb(':memory:'); app = createApp(db); });
const pkgId = () => db.prepare("SELECT id FROM services WHERE category = 'package' ORDER BY sort_order LIMIT 1").get().id;

it('stores make/model on a new vehicle and exposes them via orderJson', async () => {
  const agent = await loginAgent(app);
  const res = await agent.post('/api/orders').send({
    customer: { name: 'Al', phone: '6475551000' },
    vehicle: { makeModel: 'Toyota Camry', make: 'Toyota', model: 'Camry', size: 'sedan' },
    serviceIds: [pkgId()],
  });
  expect(res.status).toBe(201);
  const veh = db.prepare('SELECT * FROM vehicles WHERE make_model = ?').get('Toyota Camry');
  expect(veh.make).toBe('Toyota');
  expect(veh.model).toBe('Camry');
  const json = orderJson(db, res.body.orderId);
  expect(json.vehicle).toMatchObject({ makeModel: 'Toyota Camry', make: 'Toyota', model: 'Camry' });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test -- vehicle-make-model`
Expected: FAIL — `veh.make` is null / `json.vehicle.make` undefined.

- [ ] **Step 3: Store make/model in `server/routes/intake.js`**

In `runCreateOrder`, extend the destructure and the vehicle INSERT:

```js
  const runCreateOrder = db.transaction(({ name, phone, email, makeModel, make, model, size, rows, sizeCol, customerNotes }) => {
    // ...customer upsert unchanged...
    let veh = db.prepare('SELECT * FROM vehicles WHERE customer_id = ? AND lower(make_model) = lower(?) AND size = ?')
      .get(cust.id, makeModel, size);
    if (!veh) {
      const info = db.prepare('INSERT INTO vehicles (customer_id, make_model, make, model, size) VALUES (?,?,?,?,?)')
        .run(cust.id, makeModel, make, model, size);
      veh = { id: Number(info.lastInsertRowid) };
    }
    // ...order + items unchanged...
  });
```

In the `POST /orders` handler, parse and pass make/model (place near the other `body.vehicle` reads):

```js
    const make = String(body.vehicle?.make || '').trim() || null;
    const model = String(body.vehicle?.model || '').trim() || null;
```
and add `make, model,` to the `runCreateOrder({ … })` call.

- [ ] **Step 4: Expose make/model in `server/serialize.js`**

In `orderJson`'s SQL SELECT, add `v.make, v.model`:

```js
    SELECT o.*, c.name AS c_name, c.phone AS c_phone, v.make_model, v.make, v.model, v.size
```
and in the returned object change the vehicle line to:
```js
    vehicle: { id: o.vehicle_id, makeModel: o.make_model, make: o.make, model: o.model, size: o.size },
```

- [ ] **Step 5: Include make/model in `server/routes/admin-customers.js`**

Update `vehiclesFor`:
```js
function vehiclesFor(db, customerId) {
  return db.prepare('SELECT * FROM vehicles WHERE customer_id = ? ORDER BY id').all(customerId)
    .map((v) => ({ id: v.id, make: v.make, model: v.model, makeModel: v.make_model, size: v.size }));
}
```

- [ ] **Step 6: Run tests**

Run: `npm test -- vehicle-make-model`
Expected: PASS.

- [ ] **Step 7: Full suite**

Run: `npm test`
Expected: all PASS.

- [ ] **Step 8: Commit**

```bash
git add server/routes/intake.js server/serialize.js server/routes/admin-customers.js tests/vehicle-make-model.test.js
git commit -m "feat(api): persist and serialize vehicle make/model"
```

---

## Phase 3 — Inspection photos + signature sign-off

Outcome: after Services, staff photograph the car and add notes, then the customer signs under the disclaimer; the order is submitted as one multipart request that stores photos + signature on disk and snapshots the disclaimer. Admin can view all of it.

### Task 8: Disclaimer settings (admin) + public read

**Files:**
- Modify: `server/routes/admin-settings.js`
- Test: `tests/disclaimer.test.js` (create)

**Interfaces:**
- Produces: `GET /api/admin/settings` includes `disclaimerEn`, `disclaimerZh`; `PATCH /api/admin/settings` accepts them (non-empty strings).

- [ ] **Step 1: Write the failing test**

Create `tests/disclaimer.test.js`:

```js
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loginAgent } from './helpers.js';

let db, app;
beforeEach(() => { db = createDb(':memory:'); app = createApp(db); });

describe('disclaimer settings', () => {
  it('exposes seeded disclaimers via GET /api/admin/settings', async () => {
    const agent = await loginAgent(app);
    const res = await agent.get('/api/admin/settings');
    expect(res.body.disclaimerEn).toContain('YST Detailing');
    expect(typeof res.body.disclaimerZh).toBe('string');
  });

  it('updates disclaimers via PATCH and rejects empty', async () => {
    const agent = await loginAgent(app);
    const ok = await agent.patch('/api/admin/settings').send({ disclaimerEn: 'New EN text', disclaimerZh: '新中文' });
    expect(ok.status).toBe(200);
    expect(ok.body.disclaimerEn).toBe('New EN text');
    const bad = await agent.patch('/api/admin/settings').send({ disclaimerEn: '   ' });
    expect(bad.status).toBe(400);
  });

  it('requires auth', async () => {
    expect((await request(app).get('/api/admin/settings')).status).toBe(401);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test -- disclaimer`
Expected: FAIL — `disclaimerEn` undefined.

- [ ] **Step 3: Implement in `server/routes/admin-settings.js`**

Extend `settingsJson` and the `PATCH` handler:

```js
const settingsJson = (db) => ({
  shopName: getSetting(db, 'shop_name'),
  defaultLanguage: getSetting(db, 'default_language'),
  passwordChanged: getSetting(db, 'password_changed') === '1',
  disclaimerEn: getSetting(db, 'disclaimer_en'),
  disclaimerZh: getSetting(db, 'disclaimer_zh'),
});
```

In `PATCH /`, before `res.json(settingsJson(db));`, add:

```js
    for (const [field, key] of [['disclaimerEn', 'disclaimer_en'], ['disclaimerZh', 'disclaimer_zh']]) {
      if (b[field] !== undefined) {
        if (typeof b[field] !== 'string' || !b[field].trim()) {
          return res.status(400).json({ error: 'Disclaimer text cannot be empty' });
        }
        setSetting(db, key, b[field].trim());
      }
    }
```

- [ ] **Step 4: Run tests**

Run: `npm test -- disclaimer`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/routes/admin-settings.js tests/disclaimer.test.js
git commit -m "feat(api): editable bilingual disclaimer settings"
```

### Task 9: Multipart order creation with photos, signature, inspection & disclaimer snapshot

**Files:**
- Modify: `package.json` (add `multer`)
- Modify: `server/app.js` (thread `uploadsDir`)
- Modify: `server/index.js` (real `uploadsDir`)
- Modify: `server/routes/intake.js` (multipart, file writes, `GET /api/disclaimer`)
- Modify: `server/serialize.js` (inspection fields in `orderJson`)
- Modify: `tests/helpers.js` (multipart `postOrder` helper; `submitOrder` uses it)
- Modify: `tests/intake.test.js` (use `postOrder`)
- Test: `tests/order-upload.test.js` (create)

**Interfaces:**
- Produces:
  - `POST /api/orders` accepts `multipart/form-data`: field `payload` (JSON: `{ customer, vehicle, serviceIds, customerNotes?, inspectionNotes?, disclaimerLang }`), file `signature` (PNG, **required**), files `photos` (≤12), field `labels` (JSON array aligned to photos). Writes files under `<uploadsDir>/orders/<orderId>/`, inserts `order_photos`, sets `orders.signature_path`, `signed_at`, `disclaimer_text` (server's `disclaimer_<lang>` snapshot), `inspection_notes`.
  - `GET /api/disclaimer` (public) → `{ en, zh }`.
  - `createApp(db, { uploadsDir })`; defaults to a fresh temp dir when omitted (keeps existing tests isolated).
  - `orderJson()` gains `inspectionNotes`, `signedAt`, `disclaimerText`, `hasSignature`.
  - `tests/helpers.js` `postOrder(agent, payload, { signature?, photos? })` builds the multipart request.

- [ ] **Step 1: Install multer**

Run: `npm install multer`
Expected: `multer` added to `package.json` dependencies.

- [ ] **Step 2: Write the failing test**

Create `tests/order-upload.test.js`:

```js
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { orderJson } from '../server/serialize.js';
import { loginAgent, postOrder } from './helpers.js';

let db, app, uploadsDir;
beforeEach(() => {
  db = createDb(':memory:');
  uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yst-up-'));
  app = createApp(db, { uploadsDir });
});
afterEach(() => fs.rmSync(uploadsDir, { recursive: true, force: true }));

const pkgId = () => db.prepare("SELECT id FROM services WHERE category = 'package' ORDER BY sort_order LIMIT 1").get().id;
const validPayload = () => ({
  customer: { name: 'Sig Ner', phone: '6475552222' },
  vehicle: { makeModel: 'Toyota Camry', make: 'Toyota', model: 'Camry', size: 'sedan' },
  serviceIds: [pkgId()],
  inspectionNotes: 'scratch on left door',
  disclaimerLang: 'en',
});
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

it('creates an order with a signature, photo, inspection notes and disclaimer snapshot', async () => {
  const agent = await loginAgent(app);
  const res = await postOrder(agent, validPayload(), { photos: [{ buffer: PNG, label: 'front' }] });
  expect(res.status).toBe(201);
  const id = res.body.orderId;
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  expect(order.inspection_notes).toBe('scratch on left door');
  expect(order.disclaimer_text).toContain('YST Detailing');
  expect(order.signed_at).toBeTruthy();
  expect(order.signature_path).toBe(`orders/${id}/signature.png`);
  const photos = db.prepare('SELECT * FROM order_photos WHERE order_id = ?').all(id);
  expect(photos).toHaveLength(1);
  expect(photos[0].label).toBe('front');
  expect(fs.existsSync(path.join(uploadsDir, `orders/${id}/signature.png`))).toBe(true);
  expect(fs.existsSync(path.join(uploadsDir, photos[0].file_path))).toBe(true);
  expect(orderJson(db, id)).toMatchObject({ inspectionNotes: 'scratch on left door', hasSignature: true });
});

it('rejects an order with no signature', async () => {
  const agent = await loginAgent(app);
  const res = await postOrder(agent, validPayload(), { signature: null });
  expect(res.status).toBe(400);
});

it('snapshots the Chinese disclaimer when signed in zh', async () => {
  const agent = await loginAgent(app);
  const res = await postOrder(agent, { ...validPayload(), disclaimerLang: 'zh' });
  const order = db.prepare('SELECT disclaimer_text FROM orders WHERE id = ?').get(res.body.orderId);
  expect(order.disclaimer_text).toContain('YST Detailing');
  expect(order.disclaimer_text).toMatch(/占位文本/);
});

it('exposes the current disclaimers publicly', async () => {
  const res = await postOrder(await loginAgent(app), validPayload()); // ensure app warm
  expect(res.status).toBe(201);
  const pub = await (await import('supertest')).default(app).get('/api/disclaimer');
  expect(pub.body).toHaveProperty('en');
  expect(pub.body).toHaveProperty('zh');
});
```

- [ ] **Step 3: Add the `postOrder` helper and update `submitOrder` in `tests/helpers.js`**

```js
const PNG_STUB = Buffer.from('89504e470d0a1a0a', 'hex');

export function postOrder(agent, payload, { signature = PNG_STUB, photos = [] } = {}) {
  const req = agent.post('/api/orders').field('payload', JSON.stringify(payload));
  if (signature) req.attach('signature', signature, 'signature.png');
  photos.forEach((p) => req.attach('photos', p.buffer, `${p.label || 'photo'}.png`));
  if (photos.length) req.field('labels', JSON.stringify(photos.map((p) => p.label || null)));
  return req;
}

export async function submitOrder(app, db, overrides = {}) {
  const pkg = db.prepare("SELECT id FROM services WHERE category = 'package' ORDER BY sort_order LIMIT 1").get().id;
  const agent = await loginAgent(app);
  return postOrder(agent, {
    customer: { name: 'Test Person', phone: '6475551234' },
    vehicle: { makeModel: 'Civic', size: 'sedan' },
    serviceIds: [pkg],
    disclaimerLang: 'en',
    ...overrides,
  });
}
```

- [ ] **Step 4: Convert `tests/intake.test.js` order posts to multipart**

Import the helper: `import { loginAgent, postOrder } from './helpers.js';`. Replace every `agent.post('/api/orders').send(X)` with `postOrder(agent, X)`. For the total-ignoring test, `{ ...validBody(), total: 1 }` still works (extra key ignored). Leave the `GET` tests unchanged.

- [ ] **Step 5: Thread `uploadsDir` through `server/app.js`**

Add imports `import fs from 'node:fs';` and `import os from 'node:os';`. In `createApp`, accept and resolve `uploadsDir`, and pass to the two routers:

```js
export function createApp(db, {
  sessionSecret = 'yst-local-secret',
  logger = { error() {} },
  serveClient = false,
  sessionClear = false,
  uploadsDir,
} = {}) {
  const resolvedUploads = uploadsDir || fs.mkdtempSync(path.join(os.tmpdir(), 'yst-uploads-'));
  // ...app + session setup unchanged...
  app.use('/api', intakeRoutes(db, { uploadsDir: resolvedUploads }));
  app.use('/api/admin', authRoutes(db));
  app.use('/api/admin/orders', adminOrderRoutes(db, { uploadsDir: resolvedUploads }));
  // ...rest unchanged...
}
```

- [ ] **Step 6: Set the real uploads dir in `server/index.js`**

```js
const app = createApp(db, {
  logger, serveClient: true, sessionClear: true,
  uploadsDir: path.join(dataDir, 'uploads'),
});
```

- [ ] **Step 7: Implement multipart create + disclaimer read in `server/routes/intake.js`**

Add imports:

```js
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
```

Change the signature to `export function intakeRoutes(db, { uploadsDir } = {}) {` and add the multer instance inside:

```js
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 13 } })
    .fields([{ name: 'signature', maxCount: 1 }, { name: 'photos', maxCount: 12 }]);
```

Extend `runCreateOrder` to also set inspection/signature/disclaimer and to write files. Replace the transaction with one that returns the order id, then write files outside/after in the handler. Concretely, change `runCreateOrder` to accept the new fields and set the order columns:

```js
  const runCreateOrder = db.transaction((p) => {
    let cust = db.prepare('SELECT * FROM customers WHERE phone = ?').get(p.phone);
    if (!cust) {
      const info = db.prepare('INSERT INTO customers (name, phone, email) VALUES (?,?,?)').run(p.name, p.phone, p.email);
      cust = { id: Number(info.lastInsertRowid) };
    }
    let veh = db.prepare('SELECT * FROM vehicles WHERE customer_id = ? AND lower(make_model) = lower(?) AND size = ?')
      .get(cust.id, p.makeModel, p.size);
    if (!veh) {
      const info = db.prepare('INSERT INTO vehicles (customer_id, make_model, make, model, size) VALUES (?,?,?,?,?)')
        .run(cust.id, p.makeModel, p.make, p.model, p.size);
      veh = { id: Number(info.lastInsertRowid) };
    }
    const total = p.rows.reduce((sum, s) => sum + s[p.sizeCol], 0);
    const orderInfo = db.prepare(`
      INSERT INTO orders (customer_id, vehicle_id, status, total, customer_notes, inspection_notes, disclaimer_text, signed_at)
      VALUES (?,?,?,?,?,?,?, datetime('now','localtime'))`)
      .run(cust.id, veh.id, 'waiting', total, p.customerNotes, p.inspectionNotes, p.disclaimerText);
    const insertItem = db.prepare('INSERT INTO order_items (order_id, service_id, name_en, name_zh, price) VALUES (?,?,?,?,?)');
    for (const s of p.rows) insertItem.run(orderInfo.lastInsertRowid, s.id, s.name_en, s.name_zh, s[p.sizeCol]);
    return { orderId: Number(orderInfo.lastInsertRowid), total };
  });

  function saveFiles(orderId, signatureFile, photoFiles, labels) {
    const dir = path.join(uploadsDir, 'orders', String(orderId));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'signature.png'), signatureFile.buffer);
    db.prepare('UPDATE orders SET signature_path = ? WHERE id = ?').run(`orders/${orderId}/signature.png`, orderId);
    const insertPhoto = db.prepare('INSERT INTO order_photos (order_id, file_path, label, sort_order) VALUES (?,?,?,?)');
    photoFiles.forEach((f, i) => {
      const name = `photo-${i + 1}.jpg`;
      fs.writeFileSync(path.join(dir, name), f.buffer);
      insertPhoto.run(orderId, `orders/${orderId}/${name}`, labels[i] || null, i);
    });
  }
```

Replace the `POST /orders` route with the multipart version:

```js
  router.post('/orders', requireAdmin, upload, (req, res) => {
    let body;
    try { body = JSON.parse(req.body.payload || '{}'); } catch { return res.status(400).json({ error: 'Invalid payload' }); }
    const name = String(body.customer?.name || '').trim();
    const phone = normalizePhone(body.customer?.phone);
    const email = String(body.customer?.email || '').trim() || null;
    const makeModel = String(body.vehicle?.makeModel || '').trim();
    const make = String(body.vehicle?.make || '').trim() || null;
    const model = String(body.vehicle?.model || '').trim() || null;
    const size = body.vehicle?.size;
    const serviceIds = Array.isArray(body.serviceIds) ? [...new Set(body.serviceIds)] : [];
    const signatureFile = req.files?.signature?.[0];

    if (!name) return res.status(400).json({ error: 'Name is required' });
    if (!phone) return res.status(400).json({ error: 'Valid phone is required' });
    if (!makeModel) return res.status(400).json({ error: 'Vehicle make and model is required' });
    if (typeof size !== 'string' || !Object.hasOwn(PRICE_COLUMN, size)) {
      return res.status(400).json({ error: 'Invalid vehicle size' });
    }
    if (serviceIds.length === 0) return res.status(400).json({ error: 'At least one service is required' });
    if (!serviceIds.every((id) => Number.isInteger(id))) {
      return res.status(400).json({ error: 'Unknown or inactive service selected' });
    }
    if (!signatureFile) return res.status(400).json({ error: 'Signature is required' });

    const placeholders = serviceIds.map(() => '?').join(',');
    const rows = db.prepare(`SELECT * FROM services WHERE active = 1 AND id IN (${placeholders})`).all(...serviceIds);
    if (rows.length !== serviceIds.length) return res.status(400).json({ error: 'Unknown or inactive service selected' });
    if (!rows.some((r) => r.category === 'package')) return res.status(400).json({ error: 'At least one wash package is required' });

    const lang = body.disclaimerLang === 'zh' ? 'zh' : 'en';
    const disclaimerText = getSetting(db, `disclaimer_${lang}`);
    let labels = [];
    try { labels = Array.isArray(JSON.parse(req.body.labels || '[]')) ? JSON.parse(req.body.labels) : []; } catch { labels = []; }

    let result;
    try {
      result = runCreateOrder({
        name, phone, email, makeModel, make, model, size,
        rows, sizeCol: PRICE_COLUMN[size],
        customerNotes: String(body.customerNotes || '').trim() || null,
        inspectionNotes: String(body.inspectionNotes || '').trim() || null,
        disclaimerText,
      });
      saveFiles(result.orderId, signatureFile, req.files?.photos || [], labels);
    } catch (err) {
      if (result?.orderId) {
        fs.rmSync(path.join(uploadsDir, 'orders', String(result.orderId)), { recursive: true, force: true });
        db.prepare('DELETE FROM order_items WHERE order_id = ?').run(result.orderId);
        db.prepare('DELETE FROM order_photos WHERE order_id = ?').run(result.orderId);
        db.prepare('DELETE FROM orders WHERE id = ?').run(result.orderId);
      }
      throw err;
    }
    res.status(201).json(result);
  });
```

Add the public disclaimer read (near the `GET /config` route):

```js
  router.get('/disclaimer', (req, res) => {
    res.json({ en: getSetting(db, 'disclaimer_en'), zh: getSetting(db, 'disclaimer_zh') });
  });
```

- [ ] **Step 8: Add inspection fields to `orderJson` in `server/serialize.js`**

In the returned object add (after `staffNotes: o.staff_notes,`):

```js
    inspectionNotes: o.inspection_notes,
    signedAt: o.signed_at,
    disclaimerText: o.disclaimer_text,
    hasSignature: !!o.signature_path,
```

- [ ] **Step 9: Run the tests**

Run: `npm test -- order-upload intake`
Expected: PASS.

- [ ] **Step 10: Full suite**

Run: `npm test`
Expected: all PASS.

- [ ] **Step 11: Commit**

```bash
git add package.json package-lock.json server/app.js server/index.js server/routes/intake.js server/serialize.js tests/helpers.js tests/intake.test.js tests/order-upload.test.js
git commit -m "feat(api): multipart order intake with photos, signature, and disclaimer snapshot"
```

### Task 10: Auth-gated file serving + photos in order detail

**Files:**
- Modify: `server/routes/admin-orders.js`
- Test: `tests/order-files.test.js` (create)

**Interfaces:**
- Consumes: `uploadsDir` (Task 9), `order_photos`, `orders.signature_path`.
- Produces (all `requireAdmin`):
  - `GET /api/admin/orders/:id` now returns `photos: [{ id, label, sortOrder }]` alongside the order.
  - `GET /api/admin/orders/:id/signature` → the PNG.
  - `GET /api/admin/orders/:id/photos/:photoId` → the image.

- [ ] **Step 1: Write the failing test**

Create `tests/order-files.test.js`:

```js
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loginAgent, postOrder } from './helpers.js';

let db, app, uploadsDir;
beforeEach(() => {
  db = createDb(':memory:');
  uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yst-files-'));
  app = createApp(db, { uploadsDir });
});
afterEach(() => fs.rmSync(uploadsDir, { recursive: true, force: true }));

const pkgId = () => db.prepare("SELECT id FROM services WHERE category = 'package' ORDER BY sort_order LIMIT 1").get().id;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const payload = () => ({
  customer: { name: 'Pic Ture', phone: '6475553333' },
  vehicle: { makeModel: 'Honda Civic', make: 'Honda', model: 'Civic', size: 'sedan' },
  serviceIds: [pkgId()], disclaimerLang: 'en',
});

it('serves the signature and photo to an admin, and lists photos in the detail', async () => {
  const agent = await loginAgent(app);
  const created = await postOrder(agent, payload(), { photos: [{ buffer: PNG, label: 'front' }] });
  const id = created.body.orderId;

  const detail = await agent.get(`/api/admin/orders/${id}`);
  expect(detail.body.photos).toHaveLength(1);
  expect(detail.body.photos[0]).toMatchObject({ label: 'front' });
  const photoId = detail.body.photos[0].id;

  const sig = await agent.get(`/api/admin/orders/${id}/signature`);
  expect(sig.status).toBe(200);
  const photo = await agent.get(`/api/admin/orders/${id}/photos/${photoId}`);
  expect(photo.status).toBe(200);
});

it('requires auth for files', async () => {
  const agent = await loginAgent(app);
  const created = await postOrder(agent, payload());
  const id = created.body.orderId;
  expect((await request(app).get(`/api/admin/orders/${id}/signature`)).status).toBe(401);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test -- order-files`
Expected: FAIL — routes missing / `photos` absent.

- [ ] **Step 3: Implement in `server/routes/admin-orders.js`**

Add `import path from 'node:path';`, change the signature to `export function adminOrderRoutes(db, { uploadsDir } = {}) {`, add `photos` to the detail route, and add two file routes:

```js
  router.get('/:id', (req, res) => {
    const order = orderJson(db, Number(req.params.id));
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const photos = db.prepare('SELECT id, label, sort_order FROM order_photos WHERE order_id = ? ORDER BY sort_order, id')
      .all(order.id)
      .map((p) => ({ id: p.id, label: p.label, sortOrder: p.sort_order }));
    res.json({ ...order, photos });
  });

  router.get('/:id/signature', (req, res) => {
    const row = db.prepare('SELECT signature_path FROM orders WHERE id = ?').get(Number(req.params.id));
    if (!row?.signature_path) return res.status(404).json({ error: 'Not found' });
    res.sendFile(path.resolve(uploadsDir, row.signature_path));
  });

  router.get('/:id/photos/:photoId', (req, res) => {
    const row = db.prepare('SELECT file_path FROM order_photos WHERE id = ? AND order_id = ?')
      .get(Number(req.params.photoId), Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.sendFile(path.resolve(uploadsDir, row.file_path));
  });
```

(Insert the two file routes after the existing `GET /:id`. The router already applies `requireAdmin` via `router.use(requireAdmin)`.)

- [ ] **Step 4: Run tests**

Run: `npm test -- order-files`
Expected: PASS.

- [ ] **Step 5: Full suite**

Run: `npm test`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add server/routes/admin-orders.js tests/order-files.test.js
git commit -m "feat(api): serve inspection photos and signature to admin; list photos in order detail"
```

### Task 11: Inspection step (camera capture + client downscale)

**Files:**
- Create: `client/src/kiosk/image.js`
- Create: `client/src/kiosk/InspectionStep.jsx`
- Modify: `client/src/styles.css` (append)
- Modify: `client/src/locales/en.json`, `client/src/locales/zh.json`

**Interfaces:**
- Produces: `downscaleImage(file, max?, quality?) → Promise<Blob>` (JPEG); `InspectionStep` manages a `photos` array of `{ id, blob, url, label }` via `setPhotos`, and inspection `notes` via `setNotes`.

- [ ] **Step 1: Add i18n keys**

`en.json` `kiosk`:
```json
    "inspection": "Vehicle Inspection",
    "angleFront": "Front",
    "angleRear": "Rear",
    "angleLeft": "Left",
    "angleRight": "Right",
    "addPhoto": "Add photo",
    "inspectionNotes": "Inspection notes",
    "inspectionNotesPlaceholder": "e.g. dent on left door, cracked windshield"
```
`zh.json` `kiosk`:
```json
    "inspection": "车辆检查",
    "angleFront": "前部",
    "angleRear": "后部",
    "angleLeft": "左侧",
    "angleRight": "右侧",
    "addPhoto": "添加照片",
    "inspectionNotes": "检查备注",
    "inspectionNotesPlaceholder": "例如：左门凹陷、挡风玻璃开裂"
```

- [ ] **Step 2: Create `client/src/kiosk/image.js`**

```js
// Downscale a camera image to keep uploads small. Returns a JPEG Blob.
export async function downscaleImage(file, max = 1600, quality = 0.8) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', quality));
}
```

- [ ] **Step 3: Create `client/src/kiosk/InspectionStep.jsx`**

```jsx
import { useI18n } from '../i18n.jsx';
import KioskHeader from './KioskHeader.jsx';
import { downscaleImage } from './image.js';

const ANGLES = [
  { key: 'front', labelKey: 'kiosk.angleFront' },
  { key: 'rear', labelKey: 'kiosk.angleRear' },
  { key: 'left', labelKey: 'kiosk.angleLeft' },
  { key: 'right', labelKey: 'kiosk.angleRight' },
];

export default function InspectionStep({ photos, setPhotos, notes, setNotes, onBack, onNext }) {
  const { t } = useI18n();

  const add = async (file, label) => {
    if (!file) return;
    const blob = await downscaleImage(file);
    const url = URL.createObjectURL(blob);
    setPhotos((prev) => [...prev, { id: `${Date.now()}-${Math.random()}`, blob, url, label }]);
  };
  const remove = (id) => setPhotos((prev) => {
    const p = prev.find((x) => x.id === id);
    if (p) URL.revokeObjectURL(p.url);
    return prev.filter((x) => x.id !== id);
  });

  const tile = (labelText, label) => (
    <label className="card angle-tile">
      📷 {labelText}
      <input type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => { add(e.target.files[0], label); e.target.value = ''; }} />
    </label>
  );

  return (
    <div className="kiosk">
      <KioskHeader title={t('kiosk.inspection')} onBack={onBack} />
      <div className="angle-grid">
        {ANGLES.map((a) => <span key={a.key}>{tile(t(a.labelKey), a.key)}</span>)}
        {tile(t('kiosk.addPhoto'), 'other')}
      </div>
      <div className="photo-thumbs">
        {photos.map((p) => (
          <div key={p.id} className="thumb">
            <img src={p.url} alt={p.label} />
            <button className="x" onClick={() => remove(p.id)}>✕</button>
          </div>
        ))}
      </div>
      <label className="field">{t('kiosk.inspectionNotes')}
        <textarea rows="3" value={notes} placeholder={t('kiosk.inspectionNotesPlaceholder')}
          onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div className="order-bar">
        <button className="btn btn-primary btn-xl" onClick={onNext}>{t('common.next')}</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Append inspection styles to `client/src/styles.css`**

```css
.field-xl input { font-size: 1.6rem; padding: 0.6rem 0.8rem; }
.sub { color: #666; margin: 0 0 0.5rem; }
.angle-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 0.75rem; }
.angle-tile { display: flex; align-items: center; justify-content: center; gap: 0.4rem; padding: 1.25rem; cursor: pointer; text-align: center; }
.photo-thumbs { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0.75rem 0; }
.photo-thumbs .thumb { position: relative; }
.photo-thumbs img { width: 96px; height: 96px; object-fit: cover; border-radius: 8px; }
.photo-thumbs .thumb .x { position: absolute; top: -6px; right: -6px; }
```

- [ ] **Step 5: Build**

Run: `npm --prefix client run build`
Expected: succeeds.

- [ ] **Step 6: Commit**

```bash
git add client/src/kiosk/image.js client/src/kiosk/InspectionStep.jsx client/src/styles.css client/src/locales/en.json client/src/locales/zh.json
git commit -m "feat(kiosk): vehicle inspection step with camera capture and downscaling"
```

### Task 12: Sign-off step (disclaimer + signature) + wire the full flow

**Files:**
- Create: `client/src/kiosk/SignaturePad.jsx`
- Create: `client/src/kiosk/SignoffStep.jsx`
- Modify: `client/src/api.js` (add `apiForm`)
- Modify: `client/src/kiosk/ReviewStep.jsx` (summary + Next; submit moves to Sign-off)
- Modify: `client/src/kiosk/KioskApp.jsx` (add inspection + signoff steps + state)
- Modify: `client/src/styles.css` (append)
- Modify: `client/src/locales/en.json`, `client/src/locales/zh.json`

**Interfaces:**
- Consumes: `GET /api/disclaimer`, `POST /api/orders` multipart (Task 9).
- Produces: `apiForm(path, formData) → Promise<json>`; `SignaturePad({ onChange })` calls `onChange(Blob|null)`; flow order becomes `phone → customer → vehicle → menu → review → inspection → signoff → done`.

- [ ] **Step 1: Add i18n keys**

`en.json` `kiosk`:
```json
    "signoff": "Review & Sign",
    "completeCheckIn": "Complete Check-In",
    "clearSignature": "Clear",
    "signHere": "Customer signature",
    "errSign": "Please sign to continue."
```
`zh.json` `kiosk`:
```json
    "signoff": "确认并签名",
    "completeCheckIn": "完成登记",
    "clearSignature": "清除",
    "signHere": "客户签名",
    "errSign": "请签名后继续。"
```

- [ ] **Step 2: Add `apiForm` to `client/src/api.js`**

```js
export async function apiForm(path, formData) {
  const res = await fetch(path, { method: 'POST', body: formData });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}
```

- [ ] **Step 3: Create `client/src/kiosk/SignaturePad.jsx`**

```jsx
import { useEffect, useRef } from 'react';
import { useI18n } from '../i18n.jsx';

export default function SignaturePad({ onChange }) {
  const { t } = useI18n();
  const canvasRef = useRef(null);
  const drawing = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = '#111';
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      const pt = e.touches ? e.touches[0] : e;
      return { x: pt.clientX - r.left, y: pt.clientY - r.top };
    };
    const start = (e) => { drawing.current = true; const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); e.preventDefault(); };
    const move = (e) => { if (!drawing.current) return; const p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); e.preventDefault(); };
    const end = () => { if (!drawing.current) return; drawing.current = false; canvas.toBlob((b) => onChange(b), 'image/png'); };
    canvas.addEventListener('mousedown', start);
    canvas.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);
    canvas.addEventListener('touchstart', start, { passive: false });
    canvas.addEventListener('touchmove', move, { passive: false });
    canvas.addEventListener('touchend', end);
    return () => {
      canvas.removeEventListener('mousedown', start);
      canvas.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', end);
      canvas.removeEventListener('touchstart', start);
      canvas.removeEventListener('touchmove', move);
      canvas.removeEventListener('touchend', end);
    };
  }, [onChange]);

  const clear = () => {
    const c = canvasRef.current;
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
    onChange(null);
  };

  return (
    <div className="sig-wrap">
      <p className="sub">{t('kiosk.signHere')}</p>
      <canvas ref={canvasRef} width="600" height="200" className="sig-pad" />
      <button className="btn" onClick={clear}>{t('kiosk.clearSignature')}</button>
    </div>
  );
}
```

- [ ] **Step 4: Create `client/src/kiosk/SignoffStep.jsx`**

```jsx
import { useEffect, useState } from 'react';
import { apiForm } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { fmtPrice, fmtPhone } from '../format.js';
import { priceFor } from './price.js';
import KioskHeader from './KioskHeader.jsx';
import SignaturePad from './SignaturePad.jsx';

export default function SignoffStep({ services, customer, vehicle, cart, photos, inspectionNotes, onBack, onDone }) {
  const { t, lang } = useI18n();
  const [disclaimer, setDisclaimer] = useState('');
  const [sigBlob, setSigBlob] = useState(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selected = services.filter((s) => cart.includes(s.id));
  const total = selected.reduce((sum, s) => sum + priceFor(s, vehicle.size), 0);

  useEffect(() => {
    fetch('/api/disclaimer').then((r) => r.json())
      .then((d) => setDisclaimer(lang === 'zh' ? d.zh : d.en)).catch(() => {});
  }, [lang]);

  const submit = async () => {
    if (!sigBlob) return setError(t('kiosk.errSign'));
    setError(''); setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('payload', JSON.stringify({
        customer: { name: customer.name.trim(), phone: customer.phone, email: (customer.email || '').trim() },
        vehicle: { makeModel: vehicle.makeModel.trim(), make: vehicle.make || null, model: vehicle.model || null, size: vehicle.size },
        serviceIds: cart,
        inspectionNotes: (inspectionNotes || '').trim(),
        disclaimerLang: lang,
      }));
      fd.append('signature', sigBlob, 'signature.png');
      photos.forEach((p) => fd.append('photos', p.blob, `${p.label}.jpg`));
      fd.append('labels', JSON.stringify(photos.map((p) => p.label || null)));
      const res = await apiForm('/api/orders', fd);
      onDone(res.orderId);
    } catch {
      setError(t('kiosk.errSubmit'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="kiosk">
      <KioskHeader title={t('kiosk.signoff')} onBack={onBack} />
      <div className="card review-list">
        {selected.map((s) => (
          <div className="review-row" key={s.id}>
            <span className="name">{lang === 'zh' ? s.nameZh : s.nameEn}</span>
            <span>{fmtPrice(priceFor(s, vehicle.size))}</span>
          </div>
        ))}
        <div className="review-total"><span>{t('kiosk.total')}</span><span>{fmtPrice(total)}</span></div>
      </div>
      <p className="sub">{customer.name} · {fmtPhone(customer.phone)} · {vehicle.makeModel}</p>
      <div className="card disclaimer-box"><p>{disclaimer}</p></div>
      <SignaturePad onChange={setSigBlob} />
      {error && <p className="error">{error}</p>}
      <div className="order-bar">
        <span className="summary">{fmtPrice(total)}</span>
        <button className="btn btn-primary btn-xl" disabled={submitting || !sigBlob} onClick={submit}>
          {submitting ? t('kiosk.submitting') : t('kiosk.completeCheckIn')}
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: Make `ReviewStep.jsx` a summary that advances to inspection**

Replace the submit logic with an `onNext` prop (no network call here anymore):

```jsx
import { useI18n } from '../i18n.jsx';
import { fmtPrice, fmtPhone } from '../format.js';
import { priceFor } from './price.js';
import KioskHeader from './KioskHeader.jsx';

export default function ReviewStep({ services, customer, vehicle, cart, setCart, onBack, onNext }) {
  const { t, lang } = useI18n();
  const selected = services.filter((s) => cart.includes(s.id));
  const total = selected.reduce((sum, s) => sum + priceFor(s, vehicle.size), 0);
  const hasPackage = selected.some((s) => s.category === 'package');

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
        <h3>{customer.name} · {fmtPhone(customer.phone)}</h3>
        <p>{vehicle.makeModel}</p>
        <p className="disclaimer">{t('kiosk.priceDisclaimer')}</p>
      </div>
      <div className="order-bar">
        <span className="summary">{fmtPrice(total)}</span>
        {!hasPackage && <span className="hint">{t('kiosk.needPackageHint')}</span>}
        <button className="btn btn-primary btn-xl" disabled={!hasPackage} onClick={onNext}>{t('common.next')}</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 6: Wire the new steps into `client/src/kiosk/KioskApp.jsx`**

Add imports:
```jsx
import InspectionStep from './InspectionStep.jsx';
import SignoffStep from './SignoffStep.jsx';
```
Add state (near the other `useState`s):
```jsx
  const [photos, setPhotos] = useState([]);
  const [inspectionNotes, setInspectionNotes] = useState('');
```
In `reset()`, revoke photo URLs and clear the new state:
```jsx
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
    setInspectionNotes('');
```
Change the `review` branch to advance to inspection, and add the two new branches (place before the final `return <DoneScreen … />`):
```jsx
  if (step === 'review') {
    return <ReviewStep services={services} customer={customer} vehicle={vehicle} cart={cart} setCart={setCart} onBack={() => setStep('menu')} onNext={() => setStep('inspection')} />;
  }
  if (step === 'inspection') {
    return <InspectionStep photos={photos} setPhotos={setPhotos} notes={inspectionNotes} setNotes={setInspectionNotes} onBack={() => setStep('review')} onNext={() => setStep('signoff')} />;
  }
  if (step === 'signoff') {
    return <SignoffStep services={services} customer={customer} vehicle={vehicle} cart={cart} photos={photos} inspectionNotes={inspectionNotes} onBack={() => setStep('inspection')} onDone={(orderId) => { setTicket(orderId); setStep('done'); }} />;
  }
```

- [ ] **Step 7: Append sign-off styles to `client/src/styles.css`**

```css
.disclaimer-box { max-height: 180px; overflow-y: auto; background: #fafafa; font-size: 0.95rem; }
.sig-wrap { margin: 0.5rem 0 1rem; }
.sig-pad { border: 2px dashed #bbb; border-radius: 8px; width: 100%; max-width: 600px; touch-action: none; background: #fff; }
```

- [ ] **Step 8: Build**

Run: `npm --prefix client run build`
Expected: succeeds.

- [ ] **Step 9: Manual verification (full flow)**

`npm run dev`, log in, run a new-customer intake through to Sign-off: add an inspection photo (file picker stands in for the tablet camera), type notes, draw a signature, Complete Check-In → ticket shown. Confirm in `/admin` (next task shows the panel). Stop the server.

- [ ] **Step 10: Commit**

```bash
git add client/src/api.js client/src/kiosk/ client/src/styles.css client/src/locales/en.json client/src/locales/zh.json
git commit -m "feat(kiosk): disclaimer sign-off with signature capture and multipart submit"
```

### Task 13: Admin — inspection panel + disclaimer settings UI

**Files:**
- Modify: `client/src/admin/OrderDetail.jsx`
- Modify: `client/src/admin/Settings.jsx`
- Modify: `client/src/styles.css` (append)
- Modify: `client/src/locales/en.json`, `client/src/locales/zh.json`

**Interfaces:**
- Consumes: `GET /api/admin/orders/:id` (now includes `photos`, `inspectionNotes`, `signedAt`, `disclaimerText`, `hasSignature`); the file routes (Task 10); `GET/PATCH /api/admin/settings` disclaimers (Task 8).

- [ ] **Step 1: Add i18n keys**

`en.json` `admin`:
```json
    "inspection": "Inspection",
    "photos": "Photos",
    "signature": "Signature",
    "signedAt": "Signed",
    "disclaimer": "Disclaimer signed",
    "disclaimerEn": "Disclaimer text (EN)",
    "disclaimerZh": "Disclaimer text (中文)"
```
`zh.json` `admin`:
```json
    "inspection": "车辆检查",
    "photos": "照片",
    "signature": "签名",
    "signedAt": "签署时间",
    "disclaimer": "已签署免责声明",
    "disclaimerEn": "免责声明文本（英文）",
    "disclaimerZh": "免责声明文本（中文）"
```

- [ ] **Step 2: Add the inspection panel to `client/src/admin/OrderDetail.jsx`**

Inside the left column `<div>`, after the customer `card panel` block, insert:

```jsx
          {(order.photos?.length > 0 || order.hasSignature || order.inspectionNotes) && (
            <div className="card panel">
              <h3>{t('admin.inspection')}</h3>
              {order.inspectionNotes && <p>{order.inspectionNotes}</p>}
              {order.photos?.length > 0 && (
                <div className="photo-thumbs">
                  {order.photos.map((p) => (
                    <a key={p.id} href={`/api/admin/orders/${order.id}/photos/${p.id}`} target="_blank" rel="noreferrer">
                      <img src={`/api/admin/orders/${order.id}/photos/${p.id}`} alt={p.label || 'photo'} />
                    </a>
                  ))}
                </div>
              )}
              {order.hasSignature && (
                <p><strong>{t('admin.signature')}:</strong><br />
                  <img className="sig-view" src={`/api/admin/orders/${order.id}/signature`} alt="signature" />
                </p>
              )}
              {order.signedAt && <p><small>{t('admin.signedAt')}: {order.signedAt}</small></p>}
              {order.disclaimerText && <p><small><strong>{t('admin.disclaimer')}:</strong> {order.disclaimerText}</small></p>}
            </div>
          )}
```

(`order` already comes from `GET /api/admin/orders/:id`; the new fields are present. No other change to the component's data flow.)

- [ ] **Step 3: Add disclaimer fields to `client/src/admin/Settings.jsx`**

Extend the initial form state and the load mapping to include disclaimers:

```jsx
  const [form, setForm] = useState({ shopName: '', defaultLanguage: 'en', disclaimerEn: '', disclaimerZh: '' });
  // ...
    api('/api/admin/settings')
      .then((s) => setForm({
        shopName: s.shopName, defaultLanguage: s.defaultLanguage,
        disclaimerEn: s.disclaimerEn || '', disclaimerZh: s.disclaimerZh || '',
      }))
      .catch(() => {});
```

In the first settings `<form>`, before the submit button, add:

```jsx
        <label className="field">{t('admin.disclaimerEn')}
          <textarea rows="4" value={form.disclaimerEn} onChange={(e) => setForm({ ...form, disclaimerEn: e.target.value })} />
        </label>
        <label className="field">{t('admin.disclaimerZh')}
          <textarea rows="4" value={form.disclaimerZh} onChange={(e) => setForm({ ...form, disclaimerZh: e.target.value })} />
        </label>
```

(The existing `save` already `PATCH`es the whole `form`, so disclaimers are included.)

- [ ] **Step 4: Append the signature-view style to `client/src/styles.css`**

```css
.sig-view { max-width: 320px; border: 1px solid #ddd; border-radius: 6px; background: #fff; }
```

- [ ] **Step 5: Build**

Run: `npm --prefix client run build`
Expected: succeeds.

- [ ] **Step 6: Manual verification**

`npm run dev`, log in, complete one intake with a photo + signature, then open the order in `/admin` — the Inspection panel shows the photo, signature, notes, signed time, and disclaimer text. In Settings, edit the EN disclaimer, save, and confirm a new intake's Sign-off shows the edited text. Stop the server.

- [ ] **Step 7: Commit**

```bash
git add client/src/admin/OrderDetail.jsx client/src/admin/Settings.jsx client/src/styles.css client/src/locales/en.json client/src/locales/zh.json
git commit -m "feat(admin): inspection panel on orders and editable disclaimer in settings"
```

### Task 14: Backup docs, gitignore, demo seed, final verification

**Files:**
- Modify: `README.md`
- Modify: `.gitignore`
- Modify: `server/demo-seed.js`

- [ ] **Step 1: Ignore uploaded files**

Append to `.gitignore`:
```
data/uploads/
```

- [ ] **Step 2: Update the backup instructions in `README.md`**

Replace the "Backup" section body with:
```markdown
## Backup

All data lives in the `data/` folder — the `yst.db` database plus the
`uploads/` folder of inspection photos and signatures. To back up, copy the
whole `data/` folder somewhere safe while the server is stopped.
```

- [ ] **Step 3: Seed inspection text on the demo "done" order (nicer demo)**

In `server/demo-seed.js`, inside the `db.transaction(() => { … })`, after the `for (const p of PEOPLE)` loop, add:

```js
    db.prepare(`UPDATE orders SET inspection_notes = ?, disclaimer_text = ?, signed_at = datetime('now','localtime')
                WHERE status = 'done'`)
      .run('Pre-existing scratch on rear bumper (noted at intake).', getSetting(db, 'disclaimer_en'));
```
Add the import at the top: `import { getSetting } from './db.js';`. (Photos/signature files are omitted from the seed; the panel still shows notes, disclaimer, and signed time.)

- [ ] **Step 4: Run the full test suite**

Run: `npm test`
Expected: ALL tests PASS (migration, lookup, intake, vehicle-make-model, disclaimer, order-upload, order-files, plus the pre-existing suites).

- [ ] **Step 5: Build the client**

Run: `npm --prefix client run build`
Expected: succeeds with no errors.

- [ ] **Step 6: End-to-end manual verification**

Run `npm run dev`. In a browser:
1. Load `/` → login → phone screen.
2. New customer: new phone → name → Vehicle (type-ahead make/model) → Services → Review → Inspection (attach a photo, add notes) → Sign-off (disclaimer visible, draw signature) → Complete → ticket.
3. Returning customer: phone `6479731413` → saved Tesla Model 3 → pick it → straight to Services → finish.
4. `/admin` → open the new order → Inspection panel shows photo, signature, notes, disclaimer.
5. Confirm the demo "done" order (Adam Park) shows the seeded inspection note.

Capture a screenshot of the admin Inspection panel as proof. Stop the server.

- [ ] **Step 7: Commit**

```bash
git add README.md .gitignore server/demo-seed.js
git commit -m "chore: uploads gitignore, folder-backup docs, demo inspection seed"
```

---

## Self-review notes (author checklist — completed)

- **Spec coverage:** staff auth (T2, T3) · phone-first lookup (T2, T4) · make/model picker + "Other" fallback (T5, T6, T7) · inspection photos + downscale (T11) · signature + disclaimer snapshot server-side (T8, T9, T12) · files on disk + auth-gated serving (T9, T10) · admin inspection view + settings (T13) · additive idempotent migration (T1) · backup/docs (T14) · bilingual keys (every client task). All spec sections map to a task.
- **Ordering ripples called out:** `POST /api/orders` becomes authed in T2 (tests + `submitOrder` updated) and multipart in T9 (`postOrder` helper + `intake.test.js` re-converted); `ReviewStep` is summary-with-submit in T4 then summary-with-Next in T12. These are intentional and each keeps the suite green at its task boundary.
- **Type consistency:** `vehicle` state shape `{ makeModel, make, model, size }` is used identically across KioskApp/VehicleStep/MakeModelPicker/ReviewStep/SignoffStep; the multipart contract (`payload` JSON + `signature` + `photos` + `labels`) matches between `postOrder`, `SignoffStep`, and the server handler; `orderJson` inspection fields match what OrderDetail reads.
- **No placeholders:** every code step contains complete code; no TBD/TODO.
