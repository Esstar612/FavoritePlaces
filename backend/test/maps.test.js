import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../app.js';
import { AUTH_HEADER } from './mocks.js';

const geocode = (query) =>
  request(app).get('/maps/reverse-geocode').query(query).set('Authorization', AUTH_HEADER);

const respondWith = (...bodies) => {
  for (const body of bodies) fetch.mockResolvedValueOnce({ json: async () => body });
};

describe('GET /maps/reverse-geocode', () => {
  beforeEach(() => {
    vi.stubEnv('GOOGLE_MAPS_SERVER_KEY', 'test-maps-key');
  });

  it.each([
    [{}],
    [{ lat: 'abc', lng: '1' }],
    [{ lat: '91', lng: '0' }],
    [{ lat: '0', lng: '-181' }],
  ])('rejects invalid coordinates %j', async (query) => {
    const res = await geocode(query);
    expect(res.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns 503 when the server key is not configured', async () => {
    vi.stubEnv('GOOGLE_MAPS_SERVER_KEY', '');
    const res = await geocode({ lat: '37.7', lng: '-122.4' });
    expect(res.status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns the street-level address', async () => {
    respondWith({ status: 'OK', results: [{ formatted_address: '1 Ferry Building, San Francisco' }] });
    const res = await geocode({ lat: '37.7955', lng: '-122.3937' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ address: '1 Ferry Building, San Francisco', status: 'OK' });
    const url = new URL(fetch.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('https://maps.googleapis.com/maps/api/geocode/json');
    expect(url.searchParams.get('latlng')).toBe('37.7955,-122.3937');
    expect(url.searchParams.get('result_type')).toBe('street_address|premise|route');
    expect(url.searchParams.get('key')).toBe('test-maps-key');
  });

  it('falls back to an unfiltered lookup when there is no street result', async () => {
    respondWith(
      { status: 'ZERO_RESULTS', results: [] },
      { status: 'OK', results: [{ formatted_address: 'Golden Gate Park' }] },
    );
    const res = await geocode({ lat: '37.7694', lng: '-122.4862' });
    expect(res.body.address).toBe('Golden Gate Park');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(new URL(fetch.mock.calls[1][0]).searchParams.has('result_type')).toBe(false);
  });

  it('returns a null address when Google has no result', async () => {
    respondWith({ status: 'ZERO_RESULTS', results: [] }, { status: 'ZERO_RESULTS', results: [] });
    const res = await geocode({ lat: '0', lng: '0' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ address: null, status: 'ZERO_RESULTS' });
  });

  it('does not leak the key when Google denies the request', async () => {
    respondWith({ status: 'REQUEST_DENIED', error_message: 'bad key test-maps-key', results: [] });
    const res = await geocode({ lat: '1', lng: '1' });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('test-maps-key');
  });

  it('returns 500 when the network call fails', async () => {
    const res = await geocode({ lat: '1', lng: '1' });
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Failed to look up address');
  });
});
