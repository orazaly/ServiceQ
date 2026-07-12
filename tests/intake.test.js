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

  it('rejects prototype-chain size values and non-integer service ids', async () => {
    const proto = validBody();
    proto.vehicle = { makeModel: 'Civic', size: 'constructor' };
    expect((await request(app).post('/api/orders').send(proto)).status).toBe(400);
    const badIds = validBody();
    badIds.serviceIds = [{}];
    expect((await request(app).post('/api/orders').send(badIds)).status).toBe(400);
  });

  it('rejects a blank name and an empty service list', async () => {
    const noName = validBody();
    noName.customer.name = '   ';
    expect((await request(app).post('/api/orders').send(noName)).status).toBe(400);
    const noServices = validBody();
    noServices.serviceIds = [];
    expect((await request(app).post('/api/orders').send(noServices)).status).toBe(400);
  });

  it('reuses vehicles case-insensitively and freezes item prices at order time', async () => {
    await request(app).post('/api/orders').send(validBody());
    const upper = validBody();
    upper.vehicle = { makeModel: 'TESLA MODEL 3', size: 'sedan' };
    const res = await request(app).post('/api/orders').send(upper);
    expect(res.status).toBe(201);
    expect(db.prepare('SELECT COUNT(*) AS n FROM vehicles').get().n).toBe(1);
    const before = db.prepare('SELECT price FROM order_items WHERE order_id = ? ORDER BY id').all(res.body.orderId);
    db.prepare('UPDATE services SET price_sedan = price_sedan + 1000').run();
    const after = db.prepare('SELECT price FROM order_items WHERE order_id = ? ORDER BY id').all(res.body.orderId);
    expect(after).toEqual(before);
  });
});
