import { vi } from 'vitest';
import { FakeFirestore } from './fakeFirestore.js';

export const db = new FakeFirestore();
export const auth = { verifyIdToken: vi.fn(), deleteUser: vi.fn() };
export const admin = { auth: () => auth, firestore: () => db };
export const generateContent = vi.fn();
export const annotateImage = vi.fn();

export const USER = { uid: 'user-1', email: 'ada@example.com', name: 'Ada' };
export const TOKEN = 'valid-token';
export const AUTH_HEADER = `Bearer ${TOKEN}`;

export const geminiReturns = (value) =>
  generateContent.mockResolvedValue({ text: typeof value === 'string' ? value : JSON.stringify(value) });

export const lastPrompt = () => generateContent.mock.lastCall[0].contents;
