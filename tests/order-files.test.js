import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loginAgent, postOrder } from './helpers.js';

let db, app, uploadsDir;
beforeEach(() => {
  db = createDb(':memory:');
  uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yst-files-'));
  app = createApp(db, { uploadsDir });
});
afterEach(() => fs.rmSync(uploadsDir, { recursive: true, force: true }));

const pkgId = () => db.prepare("SELECT id FROM services WHERE category = 'package' ORDER BY sort_order LIMIT 1").get().id;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const payload = () => ({
  customer: { name: 'Pic Ture', phone: '6475553333' },
  vehicle: { makeModel: 'Honda Civic', make: 'Honda', model: 'Civic', size: 'sedan' },
  serviceIds: [pkgId()], disclaimerLang: 'en',
});

it('serves the signature and photo to an admin, and lists photos in the detail', async () => {
  const agent = await loginAgent(app);
  const created = await postOrder(agent, payload(), { photos: [{ buffer: PNG, label: 'front' }] });
  const id = created.body.orderId;

  const detail = await agent.get(`/api/admin/orders/${id}`);
  expect(detail.body.photos).toHaveLength(1);
  expect(detail.body.photos[0]).toMatchObject({ label: 'front' });
  const photoId = detail.body.photos[0].id;

  const sig = await agent.get(`/api/admin/orders/${id}/signature`);
  expect(sig.status).toBe(200);
  const photo = await agent.get(`/api/admin/orders/${id}/photos/${photoId}`);
  expect(photo.status).toBe(200);
});

it('requires auth for files', async () => {
  const agent = await loginAgent(app);
  const created = await postOrder(agent, payload());
  const id = created.body.orderId;
  expect((await request(app).get(`/api/admin/orders/${id}/signature`)).status).toBe(401);
});

it('does not serve a photo through a different order id', async () => {
  const agent = await loginAgent(app);
  const orderA = await postOrder(agent, payload(), { photos: [{ buffer: PNG, label: 'front' }] });
  const orderB = await postOrder(agent, payload(), { photos: [{ buffer: PNG, label: 'front' }] });
  const idA = orderA.body.orderId;
  const idB = orderB.body.orderId;

  const detailA = await agent.get(`/api/admin/orders/${idA}`);
  const detailB = await agent.get(`/api/admin/orders/${idB}`);
  const photoIdA = detailA.body.photos[0].id;
  const photoIdB = detailB.body.photos[0].id;

  expect((await agent.get(`/api/admin/orders/${idA}/photos/${photoIdB}`)).status).toBe(404);
  expect((await agent.get(`/api/admin/orders/${idB}/photos/${photoIdA}`)).status).toBe(404);
});

it('requires auth for the photo route', async () => {
  const agent = await loginAgent(app);
  const created = await postOrder(agent, payload(), { photos: [{ buffer: PNG, label: 'front' }] });
  const id = created.body.orderId;
  const detail = await agent.get(`/api/admin/orders/${id}`);
  const photoId = detail.body.photos[0].id;
  expect((await request(app).get(`/api/admin/orders/${id}/photos/${photoId}`)).status).toBe(401);
});
