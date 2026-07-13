import request from 'supertest';

export async function loginAgent(app) {
  const agent = request.agent(app);
  await agent.post('/api/admin/login').send({ username: 'admin', password: 'admin123' });
  return agent;
}

export async function submitOrder(app, db, overrides = {}) {
  const pkg = db.prepare("SELECT id FROM services WHERE category = 'package' ORDER BY sort_order LIMIT 1").get().id;
  const agent = await loginAgent(app);
  return agent.post('/api/orders').send({
    customer: { name: 'Test Person', phone: '6475551234' },
    vehicle: { makeModel: 'Civic', size: 'sedan' },
    serviceIds: [pkg],
    ...overrides,
  });
}
