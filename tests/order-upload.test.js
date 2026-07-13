import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { orderJson } from '../server/serialize.js';
import { loginAgent, postOrder } from './helpers.js';

let db, app, uploadsDir;
beforeEach(() => {
  db = createDb(':memory:');
  uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yst-up-'));
  app = createApp(db, { uploadsDir });
});
afterEach(() => fs.rmSync(uploadsDir, { recursive: true, force: true }));

const pkgId = () => db.prepare("SELECT id FROM services WHERE category = 'package' ORDER BY sort_order LIMIT 1").get().id;
const validPayload = () => ({
  customer: { name: 'Sig Ner', phone: '6475552222' },
  vehicle: { makeModel: 'Toyota Camry', make: 'Toyota', model: 'Camry', size: 'sedan' },
  serviceIds: [pkgId()],
  inspectionNotes: 'scratch on left door',
  disclaimerLang: 'en',
});
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

it('creates an order with a signature, photo, inspection notes and disclaimer snapshot', async () => {
  const agent = await loginAgent(app);
  const res = await postOrder(agent, validPayload(), { photos: [{ buffer: PNG, label: 'front' }] });
  expect(res.status).toBe(201);
  const id = res.body.orderId;
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  expect(order.inspection_notes).toBe('scratch on left door');
  expect(order.disclaimer_text).toContain('YST Detailing');
  expect(order.signed_at).toBeTruthy();
  expect(order.signature_path).toBe(`orders/${id}/signature.png`);
  const photos = db.prepare('SELECT * FROM order_photos WHERE order_id = ?').all(id);
  expect(photos).toHaveLength(1);
  expect(photos[0].label).toBe('front');
  expect(fs.existsSync(path.join(uploadsDir, `orders/${id}/signature.png`))).toBe(true);
  expect(fs.existsSync(path.join(uploadsDir, photos[0].file_path))).toBe(true);
  expect(orderJson(db, id)).toMatchObject({ inspectionNotes: 'scratch on left door', hasSignature: true });
});

it('rejects an order with no signature', async () => {
  const agent = await loginAgent(app);
  const res = await postOrder(agent, validPayload(), { signature: null });
  expect(res.status).toBe(400);
});

it('snapshots the Chinese disclaimer when signed in zh', async () => {
  const agent = await loginAgent(app);
  const res = await postOrder(agent, { ...validPayload(), disclaimerLang: 'zh' });
  const order = db.prepare('SELECT disclaimer_text FROM orders WHERE id = ?').get(res.body.orderId);
  expect(order.disclaimer_text).toContain('YST Detailing');
  expect(order.disclaimer_text).toMatch(/占位文本/);
});

it('exposes the current disclaimers publicly', async () => {
  const res = await postOrder(await loginAgent(app), validPayload()); // ensure app warm
  expect(res.status).toBe(201);
  const pub = await (await import('supertest')).default(app).get('/api/disclaimer');
  expect(pub.body).toHaveProperty('en');
  expect(pub.body).toHaveProperty('zh');
});
