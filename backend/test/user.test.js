import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import app from '../app.js';
import { AUTH_HEADER, auth, db, USER } from './mocks.js';

const as = (method, path) => request(app)[method](path).set('Authorization', AUTH_HEADER);

const place = (overrides) => ({
  userId: USER.uid, title: 'Place', category: 'cafe', tags: [], notes: '', rating: 4,
  isFavorite: false, createdAt: '2026-01-01T00:00:00.000Z', ...overrides,
});

describe('GET /user/profile', () => {
  it('creates and returns a default profile on first visit', async () => {
    const res = await as('get', '/user/profile');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      userId: USER.uid, email: USER.email, displayName: 'Ada', photoURL: null,
      settings: { theme: 'dark', defaultRadius: 1000 },
    });
    expect(db.read('users', USER.uid)).toEqual(res.body);
  });

  it('returns the stored profile', async () => {
    db.seed('users', USER.uid, { displayName: 'Stored' });
    const res = await as('get', '/user/profile');
    expect(res.body).toEqual({ displayName: 'Stored' });
  });

  it('returns 500 when Firestore fails', async () => {
    vi.spyOn(db, 'collection').mockImplementation(() => { throw new Error('unavailable'); });
    const res = await as('get', '/user/profile');
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Failed to fetch profile');
  });
});

describe('PUT /user/profile', () => {
  it('merges only the provided fields', async () => {
    db.seed('users', USER.uid, { displayName: 'Old', photoURL: 'old.jpg', settings: { theme: 'light' } });
    const res = await as('put', '/user/profile').send({ displayName: 'New' });
    expect(res.status).toBe(200);
    expect(res.body.updates).not.toHaveProperty('photoURL');
    expect(db.read('users', USER.uid)).toMatchObject({
      displayName: 'New', photoURL: 'old.jpg', settings: { theme: 'light' },
    });
  });

  it('creates the document when none exists', async () => {
    await as('put', '/user/profile').send({ photoURL: 'me.jpg' });
    expect(db.read('users', USER.uid).photoURL).toBe('me.jpg');
  });
});

describe('/user/settings', () => {
  it('returns defaults when there is no profile', async () => {
    const res = await as('get', '/user/settings');
    expect(res.body).toEqual({
      defaultRadius: 1000, theme: 'dark', emailNotifications: true, pushNotifications: true, dataSharing: false,
    });
  });

  it('returns stored settings', async () => {
    db.seed('users', USER.uid, { settings: { theme: 'light' } });
    const res = await as('get', '/user/settings');
    expect(res.body).toEqual({ theme: 'light' });
  });

  it('rejects an unknown theme', async () => {
    const res = await as('put', '/user/settings').send({ theme: 'neon' });
    expect(res.status).toBe(400);
    expect(db.read('users', USER.uid)).toBeUndefined();
  });

  it('rejects an unknown distance unit', async () => {
    const res = await as('put', '/user/settings').send({ distanceUnit: 'furlongs' });
    expect(res.status).toBe(400);
  });

  it('merges new settings and keeps the ones not sent', async () => {
    db.seed('users', USER.uid, { settings: { theme: 'dark', emailNotifications: true } });
    const res = await as('put', '/user/settings').send({ theme: 'system', distanceUnit: 'mi', defaultRadius: '2500' });
    expect(res.status).toBe(200);
    expect(res.body.settings).toEqual({ theme: 'system', distanceUnit: 'mi', defaultRadius: 2500 });
    expect(db.read('users', USER.uid).settings).toEqual({
      theme: 'system', distanceUnit: 'mi', defaultRadius: 2500, emailNotifications: true,
    });
  });
});

describe('POST /user/seed-demo', () => {
  it('seeds five photoless sample places for an empty account', async () => {
    const res = await as('post', '/user/seed-demo');
    expect(res.body).toEqual({ seeded: true, count: 5 });
    const places = db.all('places');
    expect(places).toHaveLength(5);
    expect(places.every(p => p.userId === USER.uid && p.isSample && p.photoUrls.length === 0)).toBe(true);
  });

  it('does nothing for an account that already has places', async () => {
    db.seed('places', 'mine', place());
    const res = await as('post', '/user/seed-demo');
    expect(res.body).toEqual({ seeded: false, reason: 'account already has places' });
    expect(db.all('places')).toHaveLength(1);
  });

  it('ignores other users\' places when deciding', async () => {
    db.seed('places', 'theirs', place({ userId: 'other' }));
    const res = await as('post', '/user/seed-demo');
    expect(res.body.seeded).toBe(true);
  });
});

describe('GET /user/stats', () => {
  it('computes stats from the caller\'s places only', async () => {
    db.seed('places', 'a', place({ isFavorite: true, category: 'cafe', tags: ['x', 'y'], notes: 'n', rating: 5, createdAt: '2026-01-01T00:00:00.000Z' }));
    db.seed('places', 'b', place({ category: 'park', tags: ['y'], rating: 3, createdAt: '2026-03-01T00:00:00.000Z' }));
    db.seed('places', 'c', place({ userId: 'other', isFavorite: true, rating: 1 }));
    const res = await as('get', '/user/stats');
    expect(res.body).toEqual({
      truncated: false,
      totalPlaces: 2,
      favoriteCount: 1,
      categoriesUsed: 2,
      totalTags: 2,
      averageRating: '4.0',
      placesWithNotes: 1,
      oldestPlace: '2026-01-01T00:00:00.000Z',
      newestPlace: '2026-03-01T00:00:00.000Z',
    });
  });

  it('handles an account with no places', async () => {
    const res = await as('get', '/user/stats');
    expect(res.body).toMatchObject({ totalPlaces: 0, averageRating: 0, oldestPlace: null, newestPlace: null });
  });
});

describe('POST /user/export', () => {
  it('exports the profile and the caller\'s places with their ids', async () => {
    db.seed('users', USER.uid, { displayName: 'Ada' });
    db.seed('places', 'a', place({ title: 'Mine' }));
    db.seed('places', 'b', place({ userId: 'other', title: 'Theirs' }));
    const res = await as('post', '/user/export');
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({ uid: USER.uid, email: USER.email, profile: { displayName: 'Ada' } });
    expect(res.body.places).toEqual([expect.objectContaining({ id: 'a', title: 'Mine' })]);
    expect(res.body.metadata).toMatchObject({ totalPlaces: 1, truncated: false });
  });

  it('exports a null profile when none exists', async () => {
    const res = await as('post', '/user/export');
    expect(res.body.user.profile).toBeNull();
    expect(res.body.places).toEqual([]);
  });
});

describe('DELETE /user/account', () => {
  it('refuses when the confirmation email does not match', async () => {
    db.seed('places', 'a', place());
    const res = await as('delete', '/user/account').send({ confirmEmail: 'wrong@example.com' });
    expect(res.status).toBe(400);
    expect(db.all('places')).toHaveLength(1);
    expect(auth.deleteUser).not.toHaveBeenCalled();
  });

  it('deletes the caller\'s places, profile and auth account only', async () => {
    db.seed('users', USER.uid, { displayName: 'Ada' });
    db.seed('users', 'other', { displayName: 'Other' });
    db.seed('places', 'a', place());
    db.seed('places', 'b', place());
    db.seed('places', 'c', place({ userId: 'other' }));
    const res = await as('delete', '/user/account').send({ confirmEmail: USER.email });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(db.all('places')).toEqual([expect.objectContaining({ userId: 'other' })]);
    expect(db.read('users', USER.uid)).toBeUndefined();
    expect(db.read('users', 'other')).toBeDefined();
    expect(auth.deleteUser).toHaveBeenCalledWith(USER.uid);
  });

  it('pages through more places than one batch holds', async () => {
    for (let i = 0; i < 501; i++) db.seed('places', `p${i}`, place());
    const res = await as('delete', '/user/account').send({ confirmEmail: USER.email });
    expect(res.status).toBe(200);
    expect(db.all('places')).toHaveLength(0);
  });

  it('returns 500 when deleting the auth account fails', async () => {
    auth.deleteUser.mockRejectedValue(new Error('auth down'));
    const res = await as('delete', '/user/account').send({ confirmEmail: USER.email });
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Failed to delete account');
  });
});
