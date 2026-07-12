import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';

let app;
beforeEach(() => { app = createApp(createDb(':memory:')); });

describe('admin auth', () => {
  it('rejects a wrong password', async () => {
    const res = await request(app).post('/api/admin/login').send({ username: 'admin', password: 'nope' });
    expect(res.status).toBe(401);
  });

  it('rejects a wrong username', async () => {
    const res = await request(app).post('/api/admin/login').send({ username: 'root', password: 'admin123' });
    expect(res.status).toBe(401);
  });

  it('logs in with default credentials and reports passwordChanged=false', async () => {
    const agent = request.agent(app);
    const login = await agent.post('/api/admin/login').send({ username: 'admin', password: 'admin123' });
    expect(login.status).toBe(200);
    const me = await agent.get('/api/admin/me');
    expect(me.body).toEqual({ loggedIn: true, passwordChanged: false });
  });

  it('reports loggedIn=false without a session', async () => {
    const res = await request(app).get('/api/admin/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ loggedIn: false });
  });

  it('logout ends the session', async () => {
    const agent = request.agent(app);
    await agent.post('/api/admin/login').send({ username: 'admin', password: 'admin123' });
    await agent.post('/api/admin/logout');
    const me = await agent.get('/api/admin/me');
    expect(me.body.loggedIn).toBe(false);
  });

  it('returns JSON 404 for unknown API paths', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Not found' });
  });

  it('does not start a session-cleanup interval by default (sessionClear: false)', () => {
    const spy = vi.spyOn(globalThis, 'setInterval');
    createApp(createDb(':memory:'));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
