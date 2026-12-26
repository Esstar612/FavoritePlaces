import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../app.js';
import { annotateImage, AUTH_HEADER, generateContent, geminiReturns, lastPrompt } from './mocks.js';

const post = (path, body) => request(app).post(path).set('Authorization', AUTH_HEADER).send(body);

describe('POST /ai/summarize-notes', () => {
  const summary = { whyILikedIt: 'Great coffee', tips: 'Go early', bestTimeToGo: 'Morning' };

  it('requires notes', async () => {
    const res = await post('/ai/summarize-notes', { title: 'Cafe' });
    expect(res.status).toBe(400);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('rejects whitespace-only notes', async () => {
    const res = await post('/ai/summarize-notes', { notes: '   ' });
    expect(res.status).toBe(400);
  });

  it('returns the parsed summary and sends the place to Gemini', async () => {
    geminiReturns(summary);
    const res = await post('/ai/summarize-notes', {
      title: 'Blue Bottle', category: 'cafe', address: '1 Ferry Building', notes: 'Quiet at 8am',
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(summary);
    expect(generateContent.mock.lastCall[0]).toMatchObject({
      model: 'gemini-2.5-flash-lite',
      config: { responseMimeType: 'application/json' },
    });
    expect(lastPrompt()).toContain('Place: Blue Bottle');
    expect(lastPrompt()).toContain('Quiet at 8am');
  });

  it('parses JSON wrapped in a markdown code block', async () => {
    geminiReturns('```json\n' + JSON.stringify(summary) + '\n```');
    const res = await post('/ai/summarize-notes', { notes: 'ok' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(summary);
  });

  it('caps the notes sent to Gemini at 5000 characters', async () => {
    geminiReturns(summary);
    await post('/ai/summarize-notes', { notes: 'a'.repeat(4999) + 'XYZ' });
    expect(lastPrompt()).toContain('a'.repeat(4999) + 'X');
    expect(lastPrompt()).not.toContain('XY');
  });

  it('returns 500 when Gemini fails', async () => {
    generateContent.mockRejectedValue(new Error('quota'));
    const res = await post('/ai/summarize-notes', { notes: 'ok' });
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Failed to generate summary');
    expect(res.body.details).toBeUndefined();
  });

  it('returns 500 when Gemini returns invalid JSON', async () => {
    geminiReturns('not json');
    const res = await post('/ai/summarize-notes', { notes: 'ok' });
    expect(res.status).toBe(500);
  });
});

describe('POST /ai/suggest-tags', () => {
  it('requires a photo, title or category', async () => {
    const res = await post('/ai/suggest-tags', {});
    expect(res.status).toBe(400);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('suggests tags from the title alone without calling Vision', async () => {
    geminiReturns({ tags: ['cozy', 'quiet'] });
    const res = await post('/ai/suggest-tags', { title: 'Blue Bottle', category: 'cafe' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ tags: ['cozy', 'quiet'] });
    expect(annotateImage).not.toHaveBeenCalled();
    expect(lastPrompt()).not.toContain('Image analysis');
  });

  it('adds Vision labels and landmarks to the prompt when there is a photo', async () => {
    annotateImage.mockResolvedValue([{
      labelAnnotations: [{ description: 'Coffee' }],
      landmarkAnnotations: [{ description: 'Ferry Building' }],
      imagePropertiesAnnotation: { dominantColors: { colors: [{ color: { red: 1, green: 2, blue: 3 }, score: 0.5 }] } },
    }]);
    geminiReturns({ tags: ['coffee'] });
    const res = await post('/ai/suggest-tags', { photoUrl: 'https://example.com/p.jpg' });
    expect(res.status).toBe(200);
    expect(annotateImage.mock.lastCall[0].image.source.imageUri).toBe('https://example.com/p.jpg');
    expect(lastPrompt()).toContain('Labels detected: Coffee');
    expect(lastPrompt()).toContain('Landmarks: Ferry Building');
    expect(lastPrompt()).toContain('Dominant colors: 50%');
  });

  it('falls back to Gemini alone when Vision fails', async () => {
    annotateImage.mockRejectedValue(new Error('vision down'));
    geminiReturns({ tags: ['park'] });
    const res = await post('/ai/suggest-tags', { photoUrl: 'https://example.com/p.jpg', title: 'Park' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ tags: ['park'] });
  });

  it('returns an empty list when Gemini does not return an array', async () => {
    geminiReturns({ tags: 'cozy' });
    const res = await post('/ai/suggest-tags', { title: 'Cafe' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ tags: [] });
  });

  it('returns 500 when Gemini fails', async () => {
    const res = await post('/ai/suggest-tags', { title: 'Cafe' });
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Failed to generate tags');
  });
});

describe('POST /ai/smart-search', () => {
  const places = [
    { id: 'p1', title: 'Tartine', category: 'restaurant', tags: ['Good Food'], notes: 'Morning bun' },
    { id: 'p2', title: 'SFMOMA', category: 'museum' },
  ];

  it('requires a query', async () => {
    const res = await post('/ai/smart-search', { places });
    expect(res.status).toBe(400);
  });

  it('requires places to be an array', async () => {
    const res = await post('/ai/smart-search', { query: 'pastry', places: 'p1' });
    expect(res.status).toBe(400);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('returns the matching ids and lists each place in the prompt', async () => {
    geminiReturns({ matchingIds: ['p1'], explanation: 'Your notes mention a morning bun.' });
    const res = await post('/ai/smart-search', { query: 'pastry', places });
    expect(res.status).toBe(200);
    expect(res.body.matchingIds).toEqual(['p1']);
    expect(lastPrompt()).toContain('User query: "pastry"');
    expect(lastPrompt()).toContain('ID: p1 | Title: Tartine | Category: restaurant | Tags: Good Food | Notes: Morning bun');
    expect(lastPrompt()).toContain('ID: p2 | Title: SFMOMA | Category: museum | Tags: none | Notes: none');
  });

  it('caps the query at 500 characters and the places at 200', async () => {
    geminiReturns({ matchingIds: [], explanation: 'none' });
    const many = Array.from({ length: 250 }, (_, i) => ({ id: `id-${i}`, title: 't', category: 'c' }));
    await post('/ai/smart-search', { query: 'q'.repeat(600), places: many });
    expect(lastPrompt()).toContain(`"${'q'.repeat(500)}"`);
    expect(lastPrompt()).toContain('ID: id-199 ');
    expect(lastPrompt()).not.toContain('ID: id-200 ');
  });

  it('returns 500 when Gemini fails', async () => {
    const res = await post('/ai/smart-search', { query: 'pastry', places });
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Failed to process search');
  });
});
