import express from 'express';
import { getSetting } from '../db.js';
import { serviceJson } from '../serialize.js';
import { requireAdmin } from '../auth.js';

const PRICE_COLUMN = { sedan: 'price_sedan', suv: 'price_suv', truck_van: 'price_truck_van' };

export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 11 ? digits : null;
}

export function intakeRoutes(db) {
  const router = express.Router();

  const runCreateOrder = db.transaction(({ name, phone, email, makeModel, make, model, size, rows, sizeCol, customerNotes }) => {
    let cust = db.prepare('SELECT * FROM customers WHERE phone = ?').get(phone);
    if (!cust) {
      const info = db.prepare('INSERT INTO customers (name, phone, email) VALUES (?,?,?)').run(name, phone, email);
      cust = { id: Number(info.lastInsertRowid) };
    }
    let veh = db.prepare('SELECT * FROM vehicles WHERE customer_id = ? AND lower(make_model) = lower(?) AND size = ?')
      .get(cust.id, makeModel, size);
    if (!veh) {
      const info = db.prepare('INSERT INTO vehicles (customer_id, make_model, make, model, size) VALUES (?,?,?,?,?)')
        .run(cust.id, makeModel, make, model, size);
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

  router.post('/orders', requireAdmin, (req, res) => {
    const body = req.body || {};
    const name = String(body.customer?.name || '').trim();
    const phone = normalizePhone(body.customer?.phone);
    const email = String(body.customer?.email || '').trim() || null;
    const makeModel = String(body.vehicle?.makeModel || '').trim();
    const make = String(body.vehicle?.make || '').trim() || null;
    const model = String(body.vehicle?.model || '').trim() || null;
    const size = body.vehicle?.size;
    const serviceIds = Array.isArray(body.serviceIds) ? [...new Set(body.serviceIds)] : [];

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

    const placeholders = serviceIds.map(() => '?').join(',');
    const rows = db.prepare(`SELECT * FROM services WHERE active = 1 AND id IN (${placeholders})`).all(...serviceIds);
    if (rows.length !== serviceIds.length) return res.status(400).json({ error: 'Unknown or inactive service selected' });
    if (!rows.some((r) => r.category === 'package')) return res.status(400).json({ error: 'At least one wash package is required' });

    const result = runCreateOrder({
      name, phone, email, makeModel, make, model, size,
      rows, sizeCol: PRICE_COLUMN[size],
      customerNotes: String(body.customerNotes || '').trim() || null,
    });
    res.status(201).json(result);
  });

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

  return router;
}
