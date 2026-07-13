import request from 'supertest';

export async function loginAgent(app) {
  const agent = request.agent(app);
  await agent.post('/api/admin/login').send({ username: 'admin', password: 'admin123' });
  return agent;
}

const PNG_STUB = Buffer.from('89504e470d0a1a0a', 'hex');

export function postOrder(agent, payload, { signature = PNG_STUB, photos = [] } = {}) {
  const req = agent.post('/api/orders').field('payload', JSON.stringify(payload));
  if (signature) req.attach('signature', signature, 'signature.png');
  photos.forEach((p) => req.attach('photos', p.buffer, `${p.label || 'photo'}.png`));
  if (photos.length) req.field('labels', JSON.stringify(photos.map((p) => p.label || null)));
  return req;
}

export async function submitOrder(app, db, overrides = {}) {
  const pkg = db.prepare("SELECT id FROM services WHERE category = 'package' ORDER BY sort_order LIMIT 1").get().id;
  const agent = await loginAgent(app);
  return postOrder(agent, {
    customer: { name: 'Test Person', phone: '6475551234' },
    vehicle: { makeModel: 'Civic', size: 'sedan' },
    serviceIds: [pkg],
    disclaimerLang: 'en',
    ...overrides,
  });
}
