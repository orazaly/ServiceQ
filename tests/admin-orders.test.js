import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loginAgent, submitOrder } from './helpers.js';

let db, app;
beforeEach(() => { db = createDb(':memory:'); app = createApp(db); });

describe('admin orders API', () => {
  it('requires login', async () => {
    expect((await request(app).get('/api/admin/orders')).status).toBe(401);
  });

  it("lists today's orders with customer, vehicle, and items", async () => {
    await submitOrder(app, db);
    const agent = await loginAgent(app);
    const res = await agent.get('/api/admin/orders');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].customer.name).toBe('Test Person');
    expect(res.body[0].vehicle.makeModel).toBe('Civic');
    expect(res.body[0].items).toHaveLength(1);
    expect(res.body[0].status).toBe('waiting');
  });

  it('fetches a single order and 404s for unknown ids', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    expect((await agent.get(`/api/admin/orders/${body.orderId}`)).body.id).toBe(body.orderId);
    expect((await agent.get('/api/admin/orders/9999')).status).toBe(404);
  });

  it('updates status, stamping completed_at only while done', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    let res = await agent.patch(`/api/admin/orders/${body.orderId}`).send({ status: 'in_progress' });
    expect(res.body.status).toBe('in_progress');
    expect(res.body.completedAt).toBeNull();
    res = await agent.patch(`/api/admin/orders/${body.orderId}`).send({ status: 'done' });
    expect(res.body.completedAt).toBeTruthy();
    res = await agent.patch(`/api/admin/orders/${body.orderId}`).send({ status: 'in_progress' });
    expect(res.body.completedAt).toBeNull();
  });

  it('rejects an invalid status', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    expect((await agent.patch(`/api/admin/orders/${body.orderId}`).send({ status: 'nope' })).status).toBe(400);
  });

  it('saves staff notes', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    const res = await agent.patch(`/api/admin/orders/${body.orderId}`).send({ staffNotes: 'customer waiting inside' });
    expect(res.body.staffNotes).toBe('customer waiting inside');
  });

  it('replaces items and recomputes the total', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    const res = await agent.put(`/api/admin/orders/${body.orderId}/items`).send({
      items: [
        { serviceId: null, nameEn: 'Custom Job', nameZh: '自定义项目', price: 75 },
        { serviceId: null, nameEn: 'Extra', nameZh: '额外项目', price: 25.5 },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(100.5);
    expect(res.body.items).toHaveLength(2);
  });

  it('rejects an empty items list and bad prices', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    expect((await agent.put(`/api/admin/orders/${body.orderId}/items`).send({ items: [] })).status).toBe(400);
    expect((await agent.put(`/api/admin/orders/${body.orderId}/items`).send({
      items: [{ nameEn: 'X', nameZh: 'X', price: -5 }],
    })).status).toBe(400);
  });

  it('rejects malformed or unknown serviceId values on item replacement', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    const put = (items) => agent.put(`/api/admin/orders/${body.orderId}/items`).send({ items });
    expect((await put([{ serviceId: {}, nameEn: 'X', nameZh: 'X', price: 10 }])).status).toBe(400);
    expect((await put([{ serviceId: ['1'], nameEn: 'X', nameZh: 'X', price: 10 }])).status).toBe(400);
    expect((await put([{ serviceId: 999999, nameEn: 'X', nameZh: 'X', price: 10 }])).status).toBe(400);
    expect((await agent.put('/api/admin/orders/9999/items').send({ items: [{ nameEn: 'X', nameZh: 'X', price: 1 }] })).status).toBe(404);
  });

  it('clears staff notes when null or blank is sent', async () => {
    const { body } = await submitOrder(app, db);
    const agent = await loginAgent(app);
    await agent.patch(`/api/admin/orders/${body.orderId}`).send({ staffNotes: 'keep me' });
    let res = await agent.patch(`/api/admin/orders/${body.orderId}`).send({ staffNotes: '   ' });
    expect(res.body.staffNotes).toBeNull();
    await agent.patch(`/api/admin/orders/${body.orderId}`).send({ staffNotes: 'again' });
    res = await agent.patch(`/api/admin/orders/${body.orderId}`).send({ staffNotes: null });
    expect(res.body.staffNotes).toBeNull();
  });
});
