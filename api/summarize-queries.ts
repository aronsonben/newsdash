import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireUser } from './_lib/auth.js';
import { groupSearchQueries } from './_lib/gemini.js';
import { getShortcut } from './_lib/shortcuts.js';
import {
  readRecentSearchQueries,
  readSummarizedSearchQueries,
  upsertSummarizedSearchQueries,
} from './_lib/cache.js';

const MAX_QUERIES = 200;

/**
 * Groups a prompt's recent search queries into topics with per-topic counts, returns them, and upserts
 * them into prompt_stats. Queries are read from stored history, not the client, since the result is shared.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = await requireUser(req, res);
  if (!user) return;

  // The prompt text comes from the server-side shortcut, never from the client.
  const shortcut = getShortcut(req.body?.promptId);
  if (!shortcut) {
    return res.status(400).json({ error: 'Unknown promptId' });
  }

  try {
    const [recent, existing] = await Promise.all([
      readRecentSearchQueries(shortcut.id),
      readSummarizedSearchQueries(shortcut.id),
    ]);
    const queries = recent.slice(0, MAX_QUERIES);
    if (queries.length === 0) {
      return res.status(200).json({ topics: [] });
    }

    const topics = await groupSearchQueries(queries, shortcut, existing.map((e) => e.topic));

    // The catch-all "Other" bucket has no stable meaning to upsert against, so it is returned but not stored.
    const toStore = topics.filter((t) => t.topic !== 'Other').map((t) => ({ topic: t.topic, searches: t.count }));
    if (toStore.length > 0) {
      await upsertSummarizedSearchQueries(shortcut.id, toStore).catch((err) => {
        console.error('[api/summarize-queries] Failed to store summary:', err);
      });
    }

    return res.status(200).json({ topics });
  } catch (err) {
    console.error('[api/summarize-queries] Error:', err);
    return res.status(500).json({ error: 'Failed to summarize queries. Please try again later.' });
  }
}
