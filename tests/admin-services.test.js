import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loginAgent } from './helpers.js';

let db, app;
beforeEach(() => { db = createDb(':memory:'); app = createApp(db); });

describe('admin services API', () => {
  it('requires login', async () => {
    expect((await request(app).get('/api/admin/services')).status).toBe(401);
  });

  it('lists all services including inactive ones', async () => {
    db.prepare('UPDATE services SET active = 0 WHERE id = 1').run();
    const agent = await loginAgent(app);
    const res = await agent.get('/api/admin/services');
    expect(res.body).toHaveLength(12);
    expect(res.body.some((s) => s.active === false)).toBe(true);
  });

  it('creates a service', async () => {
    const agent = await loginAgent(app);
    const res = await agent.post('/api/admin/services').send({
      category: 'addon', nameEn: 'Headlight Restore', nameZh: '大灯翻新',
      priceSedan: 80, priceSuv: 80, priceTruckVan: 80, sortOrder: 7,
    });
    expect(res.status).toBe(201);
    expect(res.body.nameZh).toBe('大灯翻新');
    expect(res.body.active).toBe(true);
  });

  it('rejects bad payloads', async () => {
    const agent = await loginAgent(app);
    expect((await agent.post('/api/admin/services').send({ category: 'nope', nameEn: 'X', nameZh: 'X', priceSedan: 1, priceSuv: 1, priceTruckVan: 1 })).status).toBe(400);
    expect((await agent.post('/api/admin/services').send({ category: 'addon', nameEn: '', nameZh: 'X', priceSedan: 1, priceSuv: 1, priceTruckVan: 1 })).status).toBe(400);
    expect((await agent.post('/api/admin/services').send({ category: 'addon', nameEn: 'X', nameZh: 'X', priceSedan: -1, priceSuv: 1, priceTruckVan: 1 })).status).toBe(400);
  });

  it('updates prices and deactivation hides a service from the public menu', async () => {
    const agent = await loginAgent(app);
    const res = await agent.patch('/api/admin/services/1').send({ priceSedan: 45, active: false });
    expect(res.body.prices.sedan).toBe(45);
    expect(res.body.active).toBe(false);
    const publicMenu = await request(app).get('/api/services');
    expect(publicMenu.body).toHaveLength(11);
  });

  it('rejects non-string names and clears descriptions with explicit null', async () => {
    const agent = await loginAgent(app);
    expect((await agent.post('/api/admin/services').send({ category: 'addon', nameEn: 12345, nameZh: 'X', priceSedan: 1, priceSuv: 1, priceTruckVan: 1 })).status).toBe(400);
    expect((await agent.patch('/api/admin/services/1').send({ nameEn: {} })).status).toBe(400);
    const set = await agent.patch('/api/admin/services/1').send({ descriptionEn: 'temp', descriptionZh: '临时' });
    expect(set.body.descriptionEn).toBe('temp');
    const cleared = await agent.patch('/api/admin/services/1').send({ descriptionEn: null, descriptionZh: null });
    expect(cleared.body.descriptionEn).toBeNull();
    expect(cleared.body.descriptionZh).toBeNull();
    expect((await agent.patch('/api/admin/services/9999').send({ priceSedan: 5 })).status).toBe(404);
  });
});

describe('admin settings API', () => {
  it('reads and updates settings', async () => {
    const agent = await loginAgent(app);
    const before = await agent.get('/api/admin/settings');
    expect(before.body).toMatchObject({ shopName: 'YST Detailing', defaultLanguage: 'en', passwordChanged: false });
    const after = await agent.patch('/api/admin/settings').send({ shopName: 'YST Detailing 2', defaultLanguage: 'zh' });
    expect(after.body.shopName).toBe('YST Detailing 2');
    expect(after.body.defaultLanguage).toBe('zh');
    expect((await agent.patch('/api/admin/settings').send({ defaultLanguage: 'fr' })).status).toBe(400);
  });

  it('changes the password with validation and flips the banner flag', async () => {
    const agent = await loginAgent(app);
    expect((await agent.put('/api/admin/settings/password').send({ currentPassword: 'wrong', newPassword: 'longenough' })).status).toBe(400);
    expect((await agent.put('/api/admin/settings/password').send({ currentPassword: 'admin123', newPassword: 'short' })).status).toBe(400);
    const ok = await agent.put('/api/admin/settings/password').send({ currentPassword: 'admin123', newPassword: 'newpass-123' });
    expect(ok.status).toBe(200);
    expect((await agent.get('/api/admin/me')).body.passwordChanged).toBe(true);
    const fresh = request.agent(app);
    expect((await fresh.post('/api/admin/login').send({ username: 'admin', password: 'newpass-123' })).status).toBe(200);
    expect((await fresh.post('/api/admin/login').send({ username: 'admin', password: 'admin123' })).status).toBe(401);
  });

  it('rejects null or non-string shop name and 401s without a session', async () => {
    const agent = await loginAgent(app);
    expect((await agent.patch('/api/admin/settings').send({ shopName: null })).status).toBe(400);
    expect((await agent.patch('/api/admin/settings').send({ shopName: '  ' })).status).toBe(400);
    expect((await request(app).patch('/api/admin/settings').send({ shopName: 'X' })).status).toBe(401);
  });
});
