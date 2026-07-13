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
    if (typeof b.nameEn !== 'string' || !b.nameEn.trim() || typeof b.nameZh !== 'string' || !b.nameZh.trim()) {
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
      if (b[k] !== undefined && (typeof b[k] !== 'string' || !b[k].trim())) {
        return res.status(400).json({ error: 'Names cannot be empty' });
      }
    }
    const cleanText = (v, prev) => (v === undefined ? prev : v === null ? null : String(v).trim() || null);
    const updated = {
      id,
      category: b.category ?? row.category,
      name_en: b.nameEn !== undefined ? b.nameEn.trim() : row.name_en,
      name_zh: b.nameZh !== undefined ? b.nameZh.trim() : row.name_zh,
      description_en: cleanText(b.descriptionEn, row.description_en),
      description_zh: cleanText(b.descriptionZh, row.description_zh),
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
