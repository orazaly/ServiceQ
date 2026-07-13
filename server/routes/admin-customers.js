import express from 'express';
import { requireAdmin } from '../auth.js';
import { normalizePhone } from './intake.js';
import { orderJson } from '../serialize.js';

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);

function vehiclesFor(db, customerId) {
  return db.prepare('SELECT * FROM vehicles WHERE customer_id = ? ORDER BY id').all(customerId)
    .map((v) => ({ id: v.id, make: v.make, model: v.model, makeModel: v.make_model, size: v.size }));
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
    const q = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const rows = q
      ? db.prepare(`
          SELECT * FROM customers
          WHERE name LIKE '%' || ? || '%' ESCAPE '\\' OR phone LIKE '%' || ? || '%' ESCAPE '\\'
          ORDER BY name LIMIT 50`).all(escapeLike(q), escapeLike(q.replace(/\D/g, '') || q))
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
    const b = req.body || {};
    const name = b.name === undefined ? row.name : b.name === null ? '' : String(b.name).trim();
    if (!name) return res.status(400).json({ error: 'Name is required' });
    let phone = row.phone;
    if (b.phone !== undefined) {
      phone = normalizePhone(b.phone);
      if (!phone) return res.status(400).json({ error: 'Valid phone is required' });
      if (db.prepare('SELECT id FROM customers WHERE phone = ? AND id != ?').get(phone, id)) {
        return res.status(409).json({ error: 'A customer with this phone already exists' });
      }
    }
    const clean = (v, prev) => (v === undefined ? prev : v === null ? null : String(v).trim() || null);
    const email = clean(b.email, row.email);
    const notes = clean(b.notes, row.notes);
    db.prepare('UPDATE customers SET name = ?, phone = ?, email = ?, notes = ? WHERE id = ?')
      .run(name, phone, email, notes, id);
    res.json(customerJson(db, db.prepare('SELECT * FROM customers WHERE id = ?').get(id)));
  });

  return router;
}
