import { afterEach, beforeEach, vi } from 'vitest';
import { annotateImage, auth, db, generateContent, TOKEN, USER } from './mocks.js';

vi.mock('firebase-admin', async () => ({ default: (await import('./mocks.js')).admin }));

vi.mock('@google/genai', async () => {
  const { generateContent } = await import('./mocks.js');
  return {
    GoogleGenAI: class {
      models = { generateContent };
    },
  };
});

vi.mock('@google-cloud/vision', async () => {
  const { annotateImage } = await import('./mocks.js');
  return {
    default: {
      ImageAnnotatorClient: class {
        annotateImage = annotateImage;
      },
    },
  };
});

beforeEach(() => {
  db.reset();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  auth.verifyIdToken.mockImplementation(async (token) => {
    if (token === TOKEN) return { ...USER };
    throw new Error('Decoding Firebase ID token failed');
  });
  auth.deleteUser.mockResolvedValue();
  generateContent.mockRejectedValue(new Error('Gemini not stubbed'));
  annotateImage.mockRejectedValue(new Error('Vision not stubbed'));
  vi.stubGlobal('fetch', vi.fn(async () => {
    throw new Error('Network access in tests');
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  auth.verifyIdToken.mockReset();
  auth.deleteUser.mockReset();
  generateContent.mockReset();
  annotateImage.mockReset();
});
