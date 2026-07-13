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
