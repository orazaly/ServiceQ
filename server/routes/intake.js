import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { getSetting } from '../db.js';
import { serviceJson } from '../serialize.js';
import { requireAdmin } from '../auth.js';

const PRICE_COLUMN = { sedan: 'price_sedan', suv: 'price_suv', truck_van: 'price_truck_van' };

export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 11 ? digits : null;
}

export function intakeRoutes(db, { uploadsDir } = {}) {
  const router = express.Router();

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 13 } })
    .fields([{ name: 'signature', maxCount: 1 }, { name: 'photos', maxCount: 12 }]);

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

  router.get('/config', (req, res) => {
    res.json({ shopName: getSetting(db, 'shop_name'), defaultLanguage: getSetting(db, 'default_language') });
  });

  router.get('/disclaimer', (req, res) => {
    res.json({ en: getSetting(db, 'disclaimer_en'), zh: getSetting(db, 'disclaimer_zh') });
  });

  router.get('/services', (req, res) => {
    const rows = db.prepare(`
      SELECT * FROM services WHERE active = 1
      ORDER BY CASE category WHEN 'package' THEN 0 ELSE 1 END, sort_order, id`).all();
    res.json(rows.map(serviceJson));
  });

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
