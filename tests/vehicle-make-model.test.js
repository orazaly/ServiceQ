import { describe, it, expect, beforeEach } from 'vitest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { orderJson } from '../server/serialize.js';
import { loginAgent } from './helpers.js';

let db, app;
beforeEach(() => { db = createDb(':memory:'); app = createApp(db); });
const pkgId = () => db.prepare("SELECT id FROM services WHERE category = 'package' ORDER BY sort_order LIMIT 1").get().id;

it('stores make/model on a new vehicle and exposes them via orderJson', async () => {
  const agent = await loginAgent(app);
  const res = await agent.post('/api/orders').send({
    customer: { name: 'Al', phone: '6475551000' },
    vehicle: { makeModel: 'Toyota Camry', make: 'Toyota', model: 'Camry', size: 'sedan' },
    serviceIds: [pkgId()],
  });
  expect(res.status).toBe(201);
  const veh = db.prepare('SELECT * FROM vehicles WHERE make_model = ?').get('Toyota Camry');
  expect(veh.make).toBe('Toyota');
  expect(veh.model).toBe('Camry');
  const json = orderJson(db, res.body.orderId);
  expect(json.vehicle).toMatchObject({ makeModel: 'Toyota Camry', make: 'Toyota', model: 'Camry' });
});
