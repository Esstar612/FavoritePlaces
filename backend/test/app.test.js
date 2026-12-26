import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../app.js';
import { AUTH_HEADER, auth, db, USER } from './mocks.js';

describe('public endpoints', () => {
  it('GET / reports the service', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'Favorite Places Backend' });
  });

  it('GET /health reports healthy', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(typeof res.body.uptime).toBe('number');
  });

  it('sets security headers', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('returns 404 JSON for unknown routes', async () => {
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Not Found', message: 'Route GET /nope not found' });
  });

  it('rejects malformed JSON with 400 and no stack trace', async () => {
    const res = await request(app)
      .put('/user/profile')
      .set('Authorization', AUTH_HEADER)
      .set('Content-Type', 'application/json')
      .send('{"displayName":');
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Something went wrong');
    expect(res.body.stack).toBeUndefined();
  });
});

describe('authentication', () => {
  const protectedRoutes = [
    ['post', '/ai/summarize-notes'],
    ['post', '/ai/suggest-tags'],
    ['post', '/ai/smart-search'],
    ['get', '/user/profile'],
    ['put', '/user/settings'],
    ['post', '/user/seed-demo'],
    ['delete', '/user/account'],
    ['get', '/maps/reverse-geocode'],
  ];

  it.each(protectedRoutes)('%s %s without a token is 401', async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Missing or invalid Authorization header');
    expect(auth.verifyIdToken).not.toHaveBeenCalled();
  });

  it('rejects a non-Bearer Authorization header', async () => {
    const res = await request(app).get('/user/profile').set('Authorization', 'Basic abc');
    expect(res.status).toBe(401);
    expect(auth.verifyIdToken).not.toHaveBeenCalled();
  });

  it('rejects a token Firebase cannot verify', async () => {
    const res = await request(app).get('/user/profile').set('Authorization', 'Bearer forged');
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid or expired token');
    expect(auth.verifyIdToken).toHaveBeenCalledWith('forged');
  });

  it('takes the uid from the verified token, never the request body', async () => {
    const res = await request(app)
      .put('/user/profile')
      .set('Authorization', AUTH_HEADER)
      .send({ displayName: 'Ada', userId: 'someone-else', uid: 'someone-else' });
    expect(res.status).toBe(200);
    expect(db.read('users', USER.uid).displayName).toBe('Ada');
    expect(db.read('users', 'someone-else')).toBeUndefined();
  });
});
