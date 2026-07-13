import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { SEED_SERVICES } from './seed-data.js';

const DEFAULT_DISCLAIMER_EN =
  'YST Detailing inspects every vehicle before service and records its condition in the photos above. '
  + 'We are not responsible for pre-existing damage, wear, or defects not caused by our work. By signing below '
  + 'you confirm this is your vehicle and that its condition is accurately shown. '
  + '[PLACEHOLDER — replace with wording approved by your own legal counsel before use.]';
const DEFAULT_DISCLAIMER_ZH =
  'YST Detailing 在服务前会检查每辆车并通过以上照片记录其状况。对于并非由我们的作业造成的原有损伤、磨损或缺陷，本店概不负责。'
  + '签名即表示您确认这是您的车辆，且以上照片准确反映其当前状况。'
  + '【占位文本——正式使用前请替换为经您自己法律顾问审核的条款。】';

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
  make TEXT,
  model TEXT,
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
  inspection_notes TEXT,
  signature_path TEXT,
  signed_at TEXT,
  disclaimer_text TEXT,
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
CREATE TABLE IF NOT EXISTS memberships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  vehicle_id INTEGER REFERENCES vehicles(id),
  plan_amount REAL,
  start_date TEXT,
  end_date TEXT,
  remaining_services TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS order_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  file_path TEXT NOT NULL,
  label TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
`;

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

export function createDb(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  migrate(db);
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
  for (const [key, value] of [
    ['password_changed', '0'], ['shop_name', 'YST Detailing'], ['default_language', 'en'],
    ['disclaimer_en', DEFAULT_DISCLAIMER_EN], ['disclaimer_zh', DEFAULT_DISCLAIMER_ZH],
  ]) {
    if (getSetting(db, key) === null) setSetting(db, key, value);
  }
}
