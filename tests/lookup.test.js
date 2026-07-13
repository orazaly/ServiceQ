import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loginAgent, submitOrder } from './helpers.js';

let db, app;
beforeEach(() => { db = createDb(':memory:'); app = createApp(db); });

describe('GET /api/customers/lookup', () => {
  it('requires an admin session', async () => {
    const res = await request(app).get('/api/customers/lookup?phone=6475551234');
    expect(res.status).toBe(401);
  });

  it('returns found:false for an unknown phone', async () => {
    const agent = await loginAgent(app);
    const res = await agent.get('/api/customers/lookup?phone=6475550000');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ found: false });
  });

  it('returns found:false for a malformed phone (not an error)', async () => {
    const agent = await loginAgent(app);
    const res = await agent.get('/api/customers/lookup?phone=123');
    expect(res.body).toEqual({ found: false });
  });

  it('returns the customer with vehicles and membership flag', async () => {
    await submitOrder(app, db); // creates Test Person / 6475551234 / Civic sedan
    const custId = db.prepare('SELECT id FROM customers WHERE phone = ?').get('6475551234').id;
    const vehId = db.prepare('SELECT id FROM vehicles WHERE customer_id = ?').get(custId).id;
    db.prepare('INSERT INTO memberships (customer_id, vehicle_id, plan_amount) VALUES (?,?,?)').run(custId, vehId, 300);
    const agent = await loginAgent(app);
    const res = await agent.get('/api/customers/lookup?phone=(647) 555-1234');
    expect(res.status).toBe(200);
    expect(res.body.found).toBe(true);
    expect(res.body.customer.name).toBe('Test Person');
    expect(res.body.customer.vehicles[0]).toMatchObject({ makeModel: 'Civic', size: 'sedan' });
    expect(res.body.customer.hasMembership).toBe(true);
  });
});

describe('POST /api/orders auth', () => {
  it('rejects unauthenticated order creation', async () => {
    const res = await request(app).post('/api/orders').send({});
    expect(res.status).toBe(401);
  });
});
