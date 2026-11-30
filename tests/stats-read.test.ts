import { describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const { getAll } = vi.hoisted(() => ({ getAll: vi.fn() }));

vi.mock('../api/_lib/admin.js', () => ({
  getAdminDb: () => ({ doc: (path: string) => path, getAll }),
}));

import handler from '../api/stats-read';

describe('stats-read', () => {
  it('projects used fields and returns only the ten most cited sources', async () => {
    getAll.mockResolvedValueOnce([{
      exists: true,
      data: () => ({
        totalGenerations: 12,
        lastUpdatedAt: { toDate: () => new Date('2026-11-30T00:00:00Z') },
        citationFrequency: Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`source-${index}`, index + 1])),
        citationGenerationCount: { 'source-11': 4 },
        allSearchQueries: ['legacy query'],
      }),
    }]);
    const req = { method: 'GET', query: { promptId: 'boston-climate-news-monthly' } } as unknown as VercelRequest;
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() } as unknown as VercelResponse;

    await handler(req, res);

    expect(getAll).toHaveBeenCalledWith('prompt_stats/boston-climate-news-monthly', {
      fieldMask: ['totalGenerations', 'lastUpdatedAt', 'citationFrequency', 'citationGenerationCount'],
    });
    const body = vi.mocked(res.json).mock.calls[0][0];
    expect(Object.keys(body.stats.citationFrequency)).toHaveLength(10);
    expect(body.stats.citationFrequency['source-11']).toBe(12);
    expect(body.stats.citationFrequency['source-0']).toBeUndefined();
    expect(body.stats.citationGenerationCount['source-11']).toBe(4);
    expect(body.stats).not.toHaveProperty('allSearchQueries');
  });
});