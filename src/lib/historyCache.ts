import type { HistoryEntry, PromptStats } from '../types';

export interface HistorySnapshot {
  stats: PromptStats | null;
  entries: HistoryEntry[];
}

interface CachedSnapshot extends HistorySnapshot {
  savedAt: number;
}

const CACHE_KEY = 'newsdash_history_snapshot_v1';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SNAPSHOTS = 5;
const MAX_CACHE_CHARS = 100_000;

/** Reads the bounded, versioned set of shared history snapshots from browser storage. */
function readCache(): Record<string, CachedSnapshot> {
  try {
    const stored = JSON.parse(window.localStorage.getItem(CACHE_KEY) ?? 'null');
    if (stored?.version !== 1 || !stored.snapshots || typeof stored.snapshots !== 'object' || Array.isArray(stored.snapshots)) return {};
    return Object.fromEntries(Object.entries(stored.snapshots).filter(([, value]) => {
      const snapshot = value as CachedSnapshot | null;
      return snapshot && typeof snapshot.savedAt === 'number' && Number.isFinite(snapshot.savedAt)
        && snapshot.savedAt <= Date.now() && Date.now() - snapshot.savedAt < CACHE_TTL_MS
        && Array.isArray(snapshot.entries)
        && (snapshot.stats === null || (typeof snapshot.stats === 'object' && typeof snapshot.stats?.totalGenerations === 'number'));
    })) as Record<string, CachedSnapshot>;
  } catch {
    return {};
  }
}

/** Returns a recent shared dashboard snapshot for immediate display while it refreshes. */
export function readHistorySnapshot(promptId: string): HistorySnapshot | null {
  const cached = readCache()[promptId];
  return cached ? { stats: cached.stats, entries: cached.entries } : null;
}

/** Stores a dashboard snapshot while limiting age, entry count, and total browser storage. */
export function writeHistorySnapshot(promptId: string, snapshot: HistorySnapshot): void {
  try {
    const snapshots = readCache();
    const newSnapshot = { ...snapshot, savedAt: Date.now() };
    if (JSON.stringify({ version: 1, snapshots: { [promptId]: newSnapshot } }).length > MAX_CACHE_CHARS) return;
    snapshots[promptId] = newSnapshot;
    const keys = Object.keys(snapshots).sort((first, second) => snapshots[first].savedAt - snapshots[second].savedAt);
    let serialized = JSON.stringify({ version: 1, snapshots });
    while (keys.length > MAX_SNAPSHOTS || serialized.length > MAX_CACHE_CHARS) {
      const oldest = keys.shift();
      if (!oldest) return;
      delete snapshots[oldest];
      serialized = JSON.stringify({ version: 1, snapshots });
    }
    window.localStorage.setItem(CACHE_KEY, serialized);
  } catch {
    return;
  }
}