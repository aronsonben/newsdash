import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/auth', () => ({ auth: {} }));

import { statsClient } from '../src/lib/apiClient';

describe('history API client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('distinguishes an empty stats document from a failed response', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'miss' }) })
      .mockResolvedValueOnce({ ok: false, status: 500 }));
    await expect(statsClient.readStats('boston')).resolves.toBeNull();
    await expect(statsClient.readStats('boston')).rejects.toThrow('Failed to load stats (500)');
  });

  it('reports history request failures instead of returning an empty list', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: false, status: 503 }));
    await expect(statsClient.readHistory('boston')).rejects.toThrow('Failed to load history (503)');
  });
});