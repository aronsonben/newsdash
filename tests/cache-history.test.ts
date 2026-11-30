import { describe, expect, it, vi } from 'vitest';

const { historyAdd, cacheSet, statsSet } = vi.hoisted(() => ({
  historyAdd: vi.fn().mockResolvedValue(undefined),
  cacheSet: vi.fn().mockResolvedValue(undefined),
  statsSet: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../api/_lib/admin.js', () => ({
  getAdminDb: () => ({
    collection: () => ({ add: historyAdd }),
    doc: (path: string) => ({ set: path.startsWith('prompt_stats/') ? statsSet : cacheSet }),
  }),
}));

import { writeCacheEntry } from '../api/_lib/cache';

describe('cache history', () => {
  it('retains per-run queries and headings without growing cumulative arrays', async () => {
    await writeCacheEntry('boston-climate-news-monthly', {
      text: '### Coastal resilience\nNews',
      textWithCitations: '### Coastal resilience\nNews',
      searchQueries: ['Boston flood protection'],
      groundingChunks: [],
      groundingSupports: [],
    }, 'test');

    expect(historyAdd).toHaveBeenCalledWith(expect.objectContaining({
      searchQueries: ['Boston flood protection'],
      textHeadings: ['Coastal resilience'],
    }));
    const [stats, options] = statsSet.mock.calls[0];
    expect(stats).not.toHaveProperty('allSearchQueries');
    expect(stats).not.toHaveProperty('allHeadings');
    expect(options).toEqual({ merge: true });
  });
});