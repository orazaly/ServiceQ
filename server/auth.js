import express from 'express';
import bcrypt from 'bcryptjs';
import { getSetting } from './db.js';

export function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin) return next();
  res.status(401).json({ error: 'Not logged in' });
}

export function authRoutes(db) {
  const router = express.Router();

  router.post('/login', (req, res) => {
    const { username, password } = req.body || {};
    const hash = getSetting(db, 'admin_password_hash');
    if (username === 'admin' && bcrypt.compareSync(String(password || ''), hash)) {
      req.session.isAdmin = true;
      return res.json({ ok: true });
    }
    res.status(401).json({ error: 'Invalid username or password' });
  });

  router.post('/logout', (req, res) => {
    req.session.destroy(() => res.json({ ok: true }));
  });

  router.get('/me', (req, res) => {
    if (!req.session || !req.session.isAdmin) return res.json({ loggedIn: false });
    res.json({ loggedIn: true, passwordChanged: getSetting(db, 'password_changed') === '1' });
  });

  return router;
}
