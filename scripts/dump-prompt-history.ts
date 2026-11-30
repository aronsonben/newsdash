import { getAdminDb } from '../api/_lib/admin';

/**
 * Dev helper: prints every doc in prompt_cache/{promptId}/history as one JSON array to stdout.
 * Admin SDK is used because firestore.rules deny client reads of prompt_cache.
 * Usage: VERCEL_ENV=development npx tsx scripts/dump-prompt-history.ts <promptId> > history.json
 */
async function dumpPromptHistory(promptId: string): Promise<void> {
  const snap = await getAdminDb().collection(`prompt_cache/${promptId}/history`).get();

  const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));

  // Firestore Timestamps are converted to ISO strings so the JSON is readable.
  const json = JSON.stringify(
    rows,
    (_key, value) => (value && typeof value.toDate === 'function' ? value.toDate().toISOString() : value),
    2,
  );

  console.log(json);
}

const promptId = process.argv[2];
if (!promptId) {
  console.error('Usage: npx tsx scripts/dump-prompt-history.ts <promptId>');
  process.exit(1);
}

dumpPromptHistory(promptId).catch(err => {
  console.error('[dump-prompt-history] Failed:', err);
  process.exit(1);
});
