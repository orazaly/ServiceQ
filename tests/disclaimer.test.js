import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loginAgent } from './helpers.js';

let db, app;
beforeEach(() => { db = createDb(':memory:'); app = createApp(db); });

describe('disclaimer settings', () => {
  it('exposes seeded disclaimers via GET /api/admin/settings', async () => {
    const agent = await loginAgent(app);
    const res = await agent.get('/api/admin/settings');
    expect(res.body.disclaimerEn).toContain('YST Detailing');
    expect(typeof res.body.disclaimerZh).toBe('string');
  });

  it('updates disclaimers via PATCH and rejects empty', async () => {
    const agent = await loginAgent(app);
    const ok = await agent.patch('/api/admin/settings').send({ disclaimerEn: 'New EN text', disclaimerZh: '新中文' });
    expect(ok.status).toBe(200);
    expect(ok.body.disclaimerEn).toBe('New EN text');
    const bad = await agent.patch('/api/admin/settings').send({ disclaimerEn: '   ' });
    expect(bad.status).toBe(400);
  });

  it('requires auth', async () => {
    expect((await request(app).get('/api/admin/settings')).status).toBe(401);
  });
});
