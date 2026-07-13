import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loginAgent, submitOrder } from './helpers.js';

let db, app;
beforeEach(() => { db = createDb(':memory:'); app = createApp(db); });

describe('admin customers API', () => {
  it('requires login', async () => {
    expect((await request(app).get('/api/admin/customers')).status).toBe(401);
  });

  it('searches by partial name and by phone digits', async () => {
    await submitOrder(app, db);
    const agent = await loginAgent(app);
    expect((await agent.get('/api/admin/customers?search=test')).body).toHaveLength(1);
    expect((await agent.get('/api/admin/customers?search=647555')).body).toHaveLength(1);
    expect((await agent.get('/api/admin/customers?search=zzz')).body).toHaveLength(0);
    const all = await agent.get('/api/admin/customers');
    expect(all.body).toHaveLength(1);
    expect(all.body[0].vehicles).toHaveLength(1);
  });

  it('returns detail with order history and lifetime total excluding cancelled', async () => {
    const first = await submitOrder(app, db);
    await submitOrder(app, db);
    const agent = await loginAgent(app);
    await agent.patch(`/api/admin/orders/${first.body.orderId}`).send({ status: 'cancelled' });
    const custId = db.prepare('SELECT id FROM customers LIMIT 1').get().id;
    const res = await agent.get(`/api/admin/customers/${custId}`);
    expect(res.body.orders).toHaveLength(2);
    expect(res.body.lifetimeTotal).toBe(first.body.total);
    expect((await agent.get('/api/admin/customers/9999')).status).toBe(404);
  });

  it('creates a customer and rejects duplicate phones with 409', async () => {
    const agent = await loginAgent(app);
    const res = await agent.post('/api/admin/customers').send({ name: 'Zoe Li', phone: '(647) 927-0135' });
    expect(res.status).toBe(201);
    expect(res.body.phone).toBe('6479270135');
    const dup = await agent.post('/api/admin/customers').send({ name: 'Other', phone: '647-927-0135' });
    expect(dup.status).toBe(409);
  });

  it('updates a customer, validating phone uniqueness', async () => {
    const agent = await loginAgent(app);
    const a = (await agent.post('/api/admin/customers').send({ name: 'A', phone: '6470000001' })).body;
    const b = (await agent.post('/api/admin/customers').send({ name: 'B', phone: '6470000002' })).body;
    const ok = await agent.patch(`/api/admin/customers/${a.id}`).send({ name: 'A2', email: 'a@x.com' });
    expect(ok.body.name).toBe('A2');
    expect(ok.body.email).toBe('a@x.com');
    const clash = await agent.patch(`/api/admin/customers/${b.id}`).send({ phone: '647 000 0001' });
    expect(clash.status).toBe(409);
  });

  it('clears email and notes with explicit null and rejects null name', async () => {
    const agent = await loginAgent(app);
    const c = (await agent.post('/api/admin/customers').send({ name: 'C', phone: '6470000009', email: 'c@x.com', notes: 'vip' })).body;
    const cleared = await agent.patch(`/api/admin/customers/${c.id}`).send({ email: null, notes: null });
    expect(cleared.body.email).toBeNull();
    expect(cleared.body.notes).toBeNull();
    expect((await agent.patch(`/api/admin/customers/${c.id}`).send({ name: null })).status).toBe(400);
    expect((await agent.patch('/api/admin/customers/9999').send({ name: 'X' })).status).toBe(404);
  });

  it('handles hostile search values without crashing and treats wildcards literally', async () => {
    const agent = await loginAgent(app);
    await agent.post('/api/admin/customers').send({ name: 'Percent Test', phone: '6470000008' });
    const objSearch = await agent.get('/api/admin/customers?search[toString]=x');
    expect(objSearch.status).toBe(200);
    expect(Array.isArray(objSearch.body)).toBe(true);
    const wildcard = await agent.get('/api/admin/customers?search=' + encodeURIComponent('%'));
    expect(wildcard.status).toBe(200);
    expect(wildcard.body).toEqual([]);
  });
});
