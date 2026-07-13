import path from 'node:path';
import express from 'express';
import { requireAdmin } from '../auth.js';
import { orderJson } from '../serialize.js';

const STATUSES = ['waiting', 'in_progress', 'done', 'cancelled'];

export function adminOrderRoutes(db, { uploadsDir } = {}) {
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
      const cleaned = staffNotes === null ? null : String(staffNotes).trim() || null;
      db.prepare('UPDATE orders SET staff_notes = ? WHERE id = ?').run(cleaned, id);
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
      if (it.serviceId != null && !Number.isInteger(it.serviceId)) {
        return res.status(400).json({ error: 'Item serviceId must be an integer or null' });
      }
    }
    const refIds = [...new Set(items.map((it) => it.serviceId).filter((v) => v != null))];
    if (refIds.length > 0) {
      const placeholders = refIds.map(() => '?').join(',');
      const found = db.prepare(`SELECT COUNT(*) AS n FROM services WHERE id IN (${placeholders})`).get(...refIds).n;
      if (found !== refIds.length) return res.status(400).json({ error: 'Unknown service referenced by an item' });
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
