import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAdminAuth, getAdminDb } from './_lib/admin.js';
import { requireUser } from './_lib/auth.js';

const RECENT_SIGN_IN_SECONDS = 5 * 60;

/**
 * Permanently deletes the signed-in user's data and Firebase Auth account.
 * Order matters: Auth user goes last so a partial failure can be retried with the same token.
 * Shared prompt_cache.savedBy is a display name only (no uid) and is intentionally left in place.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = await requireUser(req, res);
  if (!user) return;

  // Anonymous users have no credential to re-authenticate with, so the recency check can't apply.
  const ageSeconds = Math.floor(Date.now() / 1000) - user.authTime;
  if (!user.isAnonymous && ageSeconds > RECENT_SIGN_IN_SECONDS) {
    return res.status(403).json({ error: 'Recent sign-in required', code: 'reauth-required' });
  }

  try {
    const db = getAdminDb();
    // Deletes users/{uid} and its saved_blocks subcollection.
    await db.recursiveDelete(db.doc(`users/${user.uid}`));
    await db.doc(`email_subscriptions/${user.uid}`).delete();

    try {
      await getAdminAuth().deleteUser(user.uid);
    } catch (err) {
      if ((err as { code?: string }).code !== 'auth/user-not-found') throw err;
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('[delete-account] failed:', err);
    return res.status(500).json({ error: 'Failed to delete account' });
  }
}
