import express from 'express';
import bcrypt from 'bcryptjs';
import { requireAdmin } from '../auth.js';
import { getSetting, setSetting } from '../db.js';

const settingsJson = (db) => ({
  shopName: getSetting(db, 'shop_name'),
  defaultLanguage: getSetting(db, 'default_language'),
  passwordChanged: getSetting(db, 'password_changed') === '1',
  disclaimerEn: getSetting(db, 'disclaimer_en'),
  disclaimerZh: getSetting(db, 'disclaimer_zh'),
});

export function adminSettingsRoutes(db) {
  const router = express.Router();
  router.use(requireAdmin);

  router.get('/', (req, res) => res.json(settingsJson(db)));

  router.patch('/', (req, res) => {
    const b = req.body || {};
    if (b.shopName !== undefined) {
      if (typeof b.shopName !== 'string' || !b.shopName.trim()) {
        return res.status(400).json({ error: 'Shop name cannot be empty' });
      }
      setSetting(db, 'shop_name', b.shopName.trim());
    }
    if (b.defaultLanguage !== undefined) {
      if (!['en', 'zh'].includes(b.defaultLanguage)) return res.status(400).json({ error: 'Invalid language' });
      setSetting(db, 'default_language', b.defaultLanguage);
    }
    for (const [field, key] of [['disclaimerEn', 'disclaimer_en'], ['disclaimerZh', 'disclaimer_zh']]) {
      if (b[field] !== undefined) {
        if (typeof b[field] !== 'string' || !b[field].trim()) {
          return res.status(400).json({ error: 'Disclaimer text cannot be empty' });
        }
        setSetting(db, key, b[field].trim());
      }
    }
    res.json(settingsJson(db));
  });

  router.put('/password', (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!bcrypt.compareSync(String(currentPassword || ''), getSetting(db, 'admin_password_hash'))) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters' });
    }
    setSetting(db, 'admin_password_hash', bcrypt.hashSync(newPassword, 10));
    setSetting(db, 'password_changed', '1');
    res.json({ ok: true });
  });

  return router;
}
