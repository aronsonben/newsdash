import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const { send, fakeDb } = vi.hoisted(() => {
  const ts = (iso: string) => ({ toDate: () => new Date(iso) });
  const cacheDocs: Record<string, unknown> = {
    'global-climate-headlines-weekly': { data: { text: '# Global\n\nWorld leaders agreed on a new methane pledge.' }, updatedAt: ts('2026-11-30T13:00:00Z') },
    'massachusetts-climate-news-weekly': { data: { text: '# MA\n\nMassachusetts expanded its heat pump rebates.' }, updatedAt: ts('2026-11-30T13:00:00Z') },
    // new-england and boston intentionally missing to exercise the "no data" path
  };

  const fakeDb = {
    doc: (path: string) => ({
      get: async () => ({ data: () => cacheDocs[path.split('/')[1]] }),
    }),
    collection: () => ({
      where: () => ({
        get: async () => ({
          empty: false,
          docs: [{ id: 'user1', data: () => ({ email: 'test@example.com' }) }],
        }),
      }),
    }),
  };

  return { send: vi.fn().mockResolvedValue({ error: null }), fakeDb };
});

vi.mock('resend', () => ({ Resend: class { emails = { send }; } }));
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: async () => ({ text: '**Mock summary** of this week\'s news.' }) };
  },
}));
vi.mock('../api/_lib/admin.js', () => ({ getAdminDb: () => fakeDb }));
vi.mock('../api/_lib/auth.js', () => ({ requireCron: () => true }));

import handler from '../api/send-weekly-report';

/** Crude HTML-to-text so the email body is readable in the terminal. */
const toText = (html: string) =>
  html.replace(/<(style|head)[\s\S]*?<\/\1>/g, '').replace(/<br\s*\/?>|<\/(p|li|tr)>/g, '\n').replace(/<[^>]+>/g, '').replace(/\n\s*\n+/g, '\n').trim();

describe('send-weekly-report', () => {
  beforeEach(() => {
    send.mockClear();
    process.env.GEMINI_API_KEY = 'test';
    process.env.UNSUBSCRIBE_HMAC_SECRET = 'test-secret';
  });

  it('builds the digest email without sending it', async () => {
    const req = { method: 'POST', headers: {} } as VercelRequest;
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as VercelResponse;

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(send).toHaveBeenCalledOnce();

    const { to, subject, html } = send.mock.calls[0][0];
    console.log(`\nTO: ${to}\nSUBJECT: ${subject}\n\n${toText(html)}\n`);

    expect(html).toContain('Generated at');
    expect(html).toContain('No recent data available');
  });
});