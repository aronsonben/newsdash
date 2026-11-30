import { describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const { orderBy, limit, select, get } = vi.hoisted(() => ({
  orderBy: vi.fn().mockReturnThis(),
  limit: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  get: vi.fn(),
}));

vi.mock('../api/_lib/admin.js', () => ({
  getAdminDb: () => ({ collection: () => ({ orderBy, limit, select, get }) }),
}));

import handler from '../api/history-read';

describe('history-read', () => {
  it('projects recent run data and clamps invalid negative limits', async () => {
    get.mockResolvedValueOnce({ docs: [{ data: () => ({
      capturedAt: { toDate: () => new Date('2026-11-30T00:00:00Z') },
      citations: [{ title: 'boston.gov', displayTitle: 'boston.gov', citationCount: 2, avgAppearanceIndex: 100 }],
      searchQueries: ['Boston flood protection'],
      textHeadings: ['Coastal resilience'],
      unused: 'not returned',
    }) }] });
    const req = { method: 'GET', query: { promptId: 'boston-climate-news-monthly', limit: '-5' } } as unknown as VercelRequest;
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() } as unknown as VercelResponse;

    await handler(req, res);

    expect(limit).toHaveBeenCalledWith(1);
    expect(select).toHaveBeenCalledWith('capturedAt', 'citations', 'searchQueries', 'textHeadings');
    expect(res.json).toHaveBeenCalledWith({ entries: [{
      capturedAt: '2026-11-30T00:00:00.000Z',
      citations: [{ title: 'boston.gov', displayTitle: 'boston.gov', citationCount: 2 }],
      searchQueries: ['Boston flood protection'],
      textHeadings: ['Coastal resilience'],
    }] });
  });
});