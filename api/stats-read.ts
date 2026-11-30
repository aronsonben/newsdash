import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAdminDb } from './_lib/admin.js';
import { isShortcutId } from './_lib/shortcuts.js';

/** Reads the aggregate prompt_stats document for a given promptId */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { promptId } = req.query;
  if (!isShortcutId(promptId)) {
    return res.status(400).json({ error: 'Unknown or missing `promptId`' });
  }

  try {
    const db = getAdminDb();
    const [snap] = await db.getAll(db.doc(`prompt_stats/${promptId}`), {
      fieldMask: ['totalGenerations', 'lastUpdatedAt', 'citationFrequency', 'citationGenerationCount'],
    });
    if (!snap.exists) {
      return res.status(200).json({ status: 'miss' });
    }

    const data = snap.data()!;
    const topSources = Object.entries(data.citationFrequency ?? {})
      .filter((entry): entry is [string, number] => typeof entry[1] === 'number')
      .sort(([, first], [, second]) => second - first)
      .slice(0, 10);
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');
    return res.status(200).json({
      status: 'ok',
      stats: {
        promptId,
        totalGenerations: data.totalGenerations ?? 0,
        lastUpdatedAt: data.lastUpdatedAt?.toDate?.()?.toISOString() ?? null,
        citationFrequency: Object.fromEntries(topSources),
        citationGenerationCount: Object.fromEntries(
          topSources.map(([key]) => [key, data.citationGenerationCount?.[key] ?? 0])
        ),
      },
    });
  } catch (err) {
    console.error('[stats-read] Firestore error:', err);
    return res.status(500).json({ error: 'Failed to read stats' });
  }
}
