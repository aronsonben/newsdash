import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireUser } from './_lib/auth.js';
import { groupHeadings, groupSearchQueries } from './_lib/gemini.js';
import { getShortcut } from './_lib/shortcuts.js';
import { readRecentHeadings, readRecentSearchQueries, readSummarized, upsertSummarized, type SummaryKind } from './_lib/cache.js';

const MAX_ITEMS = 200;

const SUMMARIES = {
  queries: { read: readRecentSearchQueries, group: groupSearchQueries },
  topics: { read: readRecentHeadings, group: groupHeadings },
} as const;

/**
 * Groups a prompt's recent search queries ("queries") or run headings ("topics") into topics with per-topic counts,
 * returns them, and upserts them into prompt_stats. Items are read from stored history, not the client, since the result is shared.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = await requireUser(req, res);
  if (!user) return;

  const kind: unknown = req.body?.type;
  if (kind !== 'queries' && kind !== 'topics') {
    return res.status(400).json({ error: 'Unknown summary type' });
  }

  // The prompt text comes from the server-side shortcut, never from the client.
  const shortcut = getShortcut(req.body?.promptId);
  if (!shortcut) {
    return res.status(400).json({ error: 'Unknown promptId' });
  }

  try {
    const { read, group } = SUMMARIES[kind as SummaryKind];
    const [recent, existing] = await Promise.all([read(shortcut.id), readSummarized(shortcut.id, kind)]);
    const items = recent.slice(0, MAX_ITEMS);
    if (items.length === 0) {
      return res.status(200).json({ topics: [] });
    }

    const topics = await group(items, shortcut, existing.map((e) => e.topic));

    // The catch-all "Other" bucket has no stable meaning to upsert against, so it is returned but not stored.
    const toStore = topics.filter((t) => t.topic !== 'Other').map((t) => ({ topic: t.topic, count: t.count }));
    if (toStore.length > 0) {
      await upsertSummarized(shortcut.id, kind, toStore).catch((err) => {
        console.error('[api/summarize] Failed to store summary:', err);
      });
    }

    return res.status(200).json({ topics });
  } catch (err) {
    console.error('[api/summarize] Error:', err);
    return res.status(500).json({ error: 'Failed to summarize. Please try again later.' });
  }
}
