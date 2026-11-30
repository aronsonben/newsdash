import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readHistorySnapshot, writeHistorySnapshot } from '../src/lib/historyCache';

describe('history snapshot cache', () => {
  let storage: Map<string, string>;

  beforeEach(() => {
    storage = new Map();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T00:00:00Z'));
    vi.stubGlobal('window', { localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    } });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('stores snapshots per shortcut and expires them after 24 hours', () => {
    writeHistorySnapshot('boston', { stats: null, entries: [] });
    expect(readHistorySnapshot('boston')).toEqual({ stats: null, entries: [] });
    expect(readHistorySnapshot('other')).toBeNull();
    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    expect(readHistorySnapshot('boston')).toBeNull();
  });

  it('evicts old snapshots and refuses oversized entries', () => {
    for (let index = 0; index < 6; index++) {
      writeHistorySnapshot(`prompt-${index}`, { stats: null, entries: [] });
      vi.advanceTimersByTime(1);
    }
    expect(readHistorySnapshot('prompt-0')).toBeNull();
    expect(readHistorySnapshot('prompt-5')).not.toBeNull();
    writeHistorySnapshot('large', { stats: null, entries: [{ textHeadings: ['x'.repeat(100_000)] } as never] });
    expect(readHistorySnapshot('large')).toBeNull();
    expect(readHistorySnapshot('prompt-5')).not.toBeNull();
  });

  it('handles malformed data and unavailable storage', () => {
    storage.set('newsdash_history_snapshot_v1', '{invalid');
    expect(readHistorySnapshot('boston')).toBeNull();
    vi.stubGlobal('window', { localStorage: { getItem: () => { throw new Error('blocked'); } } });
    expect(readHistorySnapshot('boston')).toBeNull();
    expect(() => writeHistorySnapshot('boston', { stats: null, entries: [] })).not.toThrow();
  });
});