import { useState, useEffect } from 'react';
import type { User } from 'firebase/auth';
import { reauthenticateWithPopup } from 'firebase/auth';
import Modal from './Modal';
import { useLocalStorage } from '../services/useLocalStorage';
import { getUserProfile } from '../lib/firestore';
import { auth, googleProvider } from '../lib/auth';

// Browser storage written by the app; wiped after account deletion.
const LOCAL_KEYS = ['newsdash_username', 'newsdash_prompt_cache', 'newsdash_response_cache', 'newsdash_api_usage', 'newsdash_saved_blocks', 'temp_email'];

interface AccountModalProps {
  user: User;
  onSignOut: () => void;
  onClose: () => void;
}

export default function AccountModal({ user, onSignOut, onClose }: AccountModalProps) {
  const createdAt = user.metadata.creationTime
    ? new Date(user.metadata.creationTime).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
    : 'Unknown';

  const [storedUsername, setStoredUsername] = useLocalStorage<string>('newsdash_username', '');
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState('');

  // ── Weekly digest subscription state ─────────────────────────────────────
  const [weeklyReport, setWeeklyReport] = useState(false);
  const [profileLoading, setProfileLoading] = useState(true);
  const [subscribeLoading, setSubscribeLoading] = useState(false);
  const [showDigestTooltip, setShowDigestTooltip] = useState(false);

  // ── Account deletion state ───────────────────────────────────────────────
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  // Load current subscription status from the users/{uid} Firestore document on open.
  useEffect(() => {
    getUserProfile(user.uid)
      .then(profile => setWeeklyReport(profile?.weeklyReport ?? false))
      .catch(() => {})
      .finally(() => setProfileLoading(false));
  }, [user.uid]);

  const startEditing = () => {
    setEditValue(storedUsername);
    setIsEditing(true);
  };

  const handleSave = () => {
    const trimmed = editValue.trim();
    if (trimmed) setStoredUsername(trimmed);
    setIsEditing(false);
  };

  const handleCancel = () => setIsEditing(false);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') handleSave();
    if (e.key === 'Escape') handleCancel();
  };

  /**
   * Calls the subscribe or unsubscribe API endpoint when the user toggles
   * the weekly digest opt-in, then updates local UI state on success.
   * The server identifies the user from the ID token, not the request body.
   */
  const handleToggleWeeklyReport = async () => {
    const newValue = !weeklyReport;
    setSubscribeLoading(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Not signed in');
      const res = await fetch(newValue ? '/api/subscribe' : '/api/unsubscribe', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      setWeeklyReport(newValue);
    } catch (err) {
      console.error('[AccountModal] Failed to update subscription:', err);
    } finally {
      setSubscribeLoading(false);
    }
  };

  /**
   * Deletes the account via /api/delete-account. If the server says the sign-in is too old,
   * Google users re-authenticate via popup and the request is retried; other providers are
   * asked to sign in again. On success, local data is wiped and the app reloads signed out.
   */
  const handleDeleteAccount = async () => {
    setDeleting(true);
    setDeleteError('');
    try {
      const callApi = async (forceRefresh: boolean) => {
        const token = await auth.currentUser?.getIdToken(forceRefresh);
        if (!token) throw new Error('Not signed in');
        return fetch('/api/delete-account', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      };

      let res = await callApi(false);
      if (res.status === 403 && (await res.clone().json().catch(() => ({}))).code === 'reauth-required') {
        const isGoogle = user.providerData.some(p => p.providerId === 'google.com');
        if (!isGoogle) {
          setDeleteError('For security, please sign out, sign in again, and then retry within a few minutes.');
          return;
        }
        await reauthenticateWithPopup(user, googleProvider);
        res = await callApi(true);
      }
      if (!res.ok) throw new Error(`Request failed (${res.status})`);

      onSignOut();
      LOCAL_KEYS.forEach(k => localStorage.removeItem(k));
      sessionStorage.clear();
      window.location.reload();
    } catch (err) {
      console.error('[AccountModal] Failed to delete account:', err);
      setDeleteError('Could not delete your account. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <h2 className="text-xl font-semibold mb-5">My Account</h2>
      <div className="space-y-4 mb-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide mb-1" style={{ color: 'rgb(var(--text-muted))' }}>Display name</p>
          {isEditing ? (
            <div className="flex items-center gap-2">
              <input
                autoFocus
                type="text"
                value={editValue}
                onChange={e => setEditValue(e.target.value)}
                onKeyDown={handleKeyDown}
                maxLength={32}
                className="flex-1 px-2 py-1 rounded-lg border text-sm focus:outline-none"
                style={{
                  backgroundColor: 'rgb(var(--bg-secondary))',
                  borderColor: 'rgb(var(--border))',
                  color: 'rgb(var(--text-primary))',
                }}
              />
              <button
                onClick={handleSave}
                className="px-2 py-1 text-xs font-semibold rounded-lg transition-colors"
                style={{ backgroundColor: 'rgb(var(--button-primary))', color: 'white' }}
              >
                Save
              </button>
              <button
                onClick={handleCancel}
                className="px-2 py-1 text-xs rounded-lg border transition-colors"
                style={{ borderColor: 'rgb(var(--border))', color: 'rgb(var(--text-secondary))' }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <p style={{ color: storedUsername ? 'rgb(var(--text-primary))' : 'rgb(var(--text-muted))' }}>
                {storedUsername || 'Not set'}
              </p>
              <button
                onClick={startEditing}
                className="text-xs underline opacity-60 hover:opacity-100 transition-opacity"
                style={{ color: 'rgb(var(--text-muted))' }}
              >
                Edit
              </button>
            </div>
          )}
          <p className="text-xs mt-1" style={{ color: 'rgb(var(--text-muted))' }}>
            Shown to others on news summaries you generate, and kept there even if you delete your account.
          </p>
        </div>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide mb-1" style={{ color: 'rgb(var(--text-muted))' }}>Email</p>
          <p style={{ color: 'rgb(var(--text-primary))' }}>{user.email ?? '—'}</p>
        </div>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide mb-1" style={{ color: 'rgb(var(--text-muted))' }}>Member since</p>
          <p style={{ color: 'rgb(var(--text-primary))' }}>{createdAt}</p>
        </div>
        

        {/* Weekly digest opt-in */}
        <div>
          <div className="flex items-center justify-start gap-2">
            <p className="text-xs font-medium uppercase tracking-wide mb-2" style={{ color: 'rgb(var(--text-muted))' }}>Weekly Digest</p>
            <div
              id="weekly-digest-help-tip"
              className="relative inline-flex items-center justify-center w-4 h-4 rounded-full text-white text-xs cursor-default mb-2 bg-[rgb(var(--text-muted))]"
              onMouseEnter={() => setShowDigestTooltip(true)}
              onMouseLeave={() => setShowDigestTooltip(false)}
            >
              ?
              {showDigestTooltip && (
                <div
                  className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-56 rounded-lg px-3 py-2 text-xs shadow-lg z-50 pointer-events-none"
                  style={{
                    backgroundColor: 'rgb(var(--bg-secondary))',
                    color: 'rgb(var(--text-secondary))',
                    border: '1px solid rgb(var(--border))',
                  }}
                >
                  The Weekly Digest is a once-a-week email containing the latest in the climate news shortcuts found on NewsDash. It fires once a week at 9am EST.
                </div>
              )}
            </div>
          </div>
          {profileLoading ? (
            <p className="text-sm" style={{ color: 'rgb(var(--text-muted))' }}>Loading…</p>
          ) : (
            <div className="flex items-center gap-3">
              <button
                role="switch"
                aria-checked={weeklyReport}
                disabled={subscribeLoading}
                onClick={handleToggleWeeklyReport}
                className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none disabled:opacity-50"
                style={{ backgroundColor: weeklyReport ? 'rgb(var(--button-primary))' : 'rgb(var(--border))' }}
              >
                <span
                  className="inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform duration-200"
                  style={{ transform: weeklyReport ? 'translateX(18px)' : 'translateX(2px)' }}
                />
              </button>
              <p className="text-sm" style={{ color: 'rgb(var(--text-secondary))' }}>
                {weeklyReport ? 'Subscribed' : 'Not subscribed'} &mdash; weekly news digest to {user.email}
              </p>
            </div>
          )}
        </div>
      </div>
      <button
        onClick={() => { onSignOut(); onClose(); }}
        className="w-full px-4 py-2 rounded-lg text-white font-medium transition-colors duration-200"
        style={{ backgroundColor: 'rgb(var(--button-primary))' }}
        onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgb(var(--button-primary-hover))'; }}
        onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'rgb(var(--button-primary))'; }}
      >
        Sign out
      </button>

      {/* Account deletion */}
      <div className="mt-5 pt-4 border-t" style={{ borderColor: 'rgb(var(--border))' }}>
        {!confirmingDelete ? (
          <button
            onClick={() => setConfirmingDelete(true)}
            className="text-xs underline text-red-500 opacity-80 hover:opacity-100"
          >
            Delete account
          </button>
        ) : (
          <div className="space-y-2">
            <p className="text-sm" style={{ color: 'rgb(var(--text-secondary))' }}>
              This permanently deletes your saved blocks, digest subscription and sign-in account. It cannot be undone.
              Type <b>DELETE</b> to confirm.
            </p>
            <input
              type="text"
              value={deleteText}
              onChange={e => setDeleteText(e.target.value)}
              disabled={deleting}
              className="w-full px-2 py-1 rounded-lg border text-sm focus:outline-none"
              style={{ backgroundColor: 'rgb(var(--bg-secondary))', borderColor: 'rgb(var(--border))', color: 'rgb(var(--text-primary))' }}
            />
            {deleteError && <p className="text-xs text-red-500">{deleteError}</p>}
            <div className="flex gap-2">
              <button
                onClick={handleDeleteAccount}
                disabled={deleteText !== 'DELETE' || deleting}
                className="px-3 py-1 text-sm rounded-lg bg-red-600 text-white disabled:opacity-40"
              >
                {deleting ? 'Deleting…' : 'Permanently delete'}
              </button>
              <button
                onClick={() => { setConfirmingDelete(false); setDeleteText(''); setDeleteError(''); }}
                disabled={deleting}
                className="px-3 py-1 text-sm rounded-lg border"
                style={{ borderColor: 'rgb(var(--border))', color: 'rgb(var(--text-secondary))' }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
