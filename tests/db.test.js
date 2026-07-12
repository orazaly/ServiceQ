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
    const db1 = createDb(file);
    db1.close();
    const db2 = createDb(file);
    setSetting(db2, 'shop_name', 'Renamed');
    db2.close();
    const db3 = createDb(file);
    expect(db3.prepare('SELECT COUNT(*) AS n FROM services').get().n).toBe(12);
    expect(getSetting(db3, 'shop_name')).toBe('Renamed');
    db3.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('setSetting upserts values', () => {
    const db = createDb(':memory:');
    setSetting(db, 'shop_name', 'X');
    expect(getSetting(db, 'shop_name')).toBe('X');
  });
});
