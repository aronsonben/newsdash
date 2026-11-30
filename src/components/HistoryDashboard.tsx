import { useEffect, useState } from 'react';
import type { Shortcut, HistoryEntry, PromptStats, SummaryTopic, SummaryType } from 'src/types';
import { statsClient, summarize } from '../lib/apiClient';
import { readHistorySnapshot, writeHistorySnapshot, type HistorySnapshot } from '../lib/historyCache';
import RunTimeline from './RunTimeline';
import CitationChart from './CitationChart';
import SearchQueryCloud from './SearchQueryCloud';

interface HistoryDashboardProps {
  shortcut: Shortcut;
}

// Fails closed: VITE_VERCEL_ENV is only set when Vercel system env vars are exposed to the build.
const SHOW_SUMMARY = import.meta.env.DEV || import.meta.env.VITE_VERCEL_ENV === 'preview';

interface SummaryState {
  status: 'idle' | 'loading' | 'done' | 'error';
  topics?: SummaryTopic[];
  error?: string;
}

interface DashboardState {
  promptId: string;
  snapshot: HistorySnapshot | null;
  loading: boolean;
  error: boolean;
}

/** Builds a source-title lookup using the same keys as the stored citation counters. */
function buildTitleMap(entries: HistoryEntry[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const entry of entries) {
    for (const c of entry.citations ?? []) {
      if (c.title && c.displayTitle) map[c.title.replace(/\./g, '-').replace(/\//g, '-').substring(0, 500)] = c.displayTitle;
    }
  }
  return map;
}

/** Renders a single labelled number in the overview grid. */
function StatTile({ label, value }: { label: string; value: string | number }) {
  return (
    <div
      className="rounded-lg border px-3 py-2"
      style={{ borderColor: 'rgb(var(--border))', backgroundColor: 'rgb(var(--bg-secondary))' }}
    >
      <div className="text-xl font-semibold tabular-nums" style={{ color: 'rgb(var(--text-primary))' }}>{value}</div>
      <div className="text-xs" style={{ color: 'rgb(var(--text-muted))' }}>{label}</div>
    </div>
  );
}

/** Formats an ISO timestamp as a short local date, or a dash when missing or invalid. */
function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Button plus result table that has Gemini group a prompt's queries or headings into topics; remount per prompt to reset. */
function TopicSummary({ promptId, type, description, buttonLabel, countLabel, itemsDisabled }: {
  promptId: string;
  type: SummaryType;
  description: string;
  buttonLabel: string;
  countLabel: string;
  itemsDisabled: boolean;
}) {
  const [summary, setSummary] = useState<SummaryState>({ status: 'idle' });

  /** Asks the server to group this prompt's recent items into topics, which it also upserts into prompt_stats. */
  const handleSummarize = async () => {
    if (itemsDisabled || summary.status === 'loading') return;
    setSummary({ status: 'loading' });
    try {
      const topics = await summarize(promptId, type);
      setSummary(topics.length > 0 ? { status: 'done', topics } : { status: 'error', error: 'No summary was returned.' });
    } catch (err) {
      setSummary({ status: 'error', error: err instanceof Error ? err.message : 'Failed to summarize.' });
    }
  };

  return (
    <div className="flex flex-col gap-1 justify-start mt-4 mb-8">
      <label className="text-xs text-[rgb(var(--text-muted))] font-semibold">{description}</label>
      <button
        onClick={handleSummarize}
        disabled={itemsDisabled || summary.status === 'loading'}
        className="px-2 rounded-4xl text-sm font-semibold cursor-pointer hover:shadow-md bg-[rgb(var(--button-primary))] hover:bg-[rgb(var(--button-primary))]/50 transition-all duration-100 text-white disabled:opacity-50 disabled:cursor-not-allowed">
        {summary.status === 'loading' ? 'Summarizing…' : buttonLabel}
      </button>
      {summary.status === 'done' && summary.topics && (
        <table className="mt-2 w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs uppercase tracking-wide" style={{ borderColor: 'rgb(var(--border))', color: 'rgb(var(--text-muted))' }}>
              <th className="py-1 font-semibold">Topic</th>
              <th className="py-1 text-right font-semibold">{countLabel}</th>
            </tr>
          </thead>
          <tbody>
            {summary.topics.map(({ topic, count, items }, i) => (
              <tr key={`${topic}-${i}`} className="border-b align-top" style={{ borderColor: 'rgb(var(--border))' }}>
                <td className="py-1.5 pr-3">
                  <details>
                    <summary className="cursor-pointer" style={{ color: 'rgb(var(--text-primary))' }}>{topic}</summary>
                    <ul className="mt-1 ml-4 list-disc text-xs" style={{ color: 'rgb(var(--text-muted))' }}>
                      {items.map(item => <li key={item}>{item}</li>)}
                    </ul>
                  </details>
                </td>
                <td className="py-1.5 text-right tabular-nums font-semibold" style={{ color: 'rgb(var(--text-primary))' }}>{count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {summary.status === 'error' && (
        <p role="status" className="mt-2 text-xs" style={{ color: 'rgb(var(--text-muted))' }}>{summary.error}</p>
      )}
    </div>
  );
}

/** Displays recent runs and shared source statistics, refreshing a compact local snapshot. */
export default function HistoryDashboard({ shortcut }: HistoryDashboardProps) {
  const [state, setState] = useState<DashboardState | null>(null);

  useEffect(() => {
    let cancelled = false;
    const cached = readHistorySnapshot(shortcut.id);
    setState({ promptId: shortcut.id, snapshot: cached, loading: true, error: false });

    /** Refreshes the shared snapshot without replacing cached data on failure. */
    const refresh = async () => {
      try {
        const [stats, entries] = await Promise.all([
          statsClient.readStats(shortcut.id),
          statsClient.readHistory(shortcut.id, 10),
        ]);
        if (cancelled) return;
        const snapshot = { stats, entries };
        writeHistorySnapshot(shortcut.id, snapshot);
        setState({ promptId: shortcut.id, snapshot, loading: false, error: false });
      } catch {
        if (!cancelled) setState({ promptId: shortcut.id, snapshot: cached, loading: false, error: true });
      }
    };
    refresh();
    return () => { cancelled = true; };
  }, [shortcut.id]);

  const current = state?.promptId === shortcut.id ? state : null;
  const snapshot = current?.snapshot;
  const stats = snapshot?.stats;
  const entries = snapshot?.entries ?? [];
  const titleMap = buildTitleMap(entries);
  const topSourceEntries = Object.entries(stats?.citationFrequency ?? {})
    .sort(([, first], [, second]) => second - first)
    .slice(0, 5);
  // Same shape as PromptStats, restricted to the top sources, so CitationChart can render it directly.
  const topSources: PromptStats | null = stats && topSourceEntries.length > 0
    ? {
        ...stats,
        citationFrequency: Object.fromEntries(topSourceEntries),
        citationGenerationCount: Object.fromEntries(
          topSourceEntries.map(([key]) => [key, stats.citationGenerationCount?.[key] ?? 0]),
        ),
      }
    : null;
  const allQueries = entries.flatMap(entry => entry.searchQueries ?? []);
  const queries = [...new Set(allQueries)];
  const hasHeadings = entries.some(entry => (entry.textHeadings?.length ?? 0) > 0);
  const totalRuns = stats?.totalGenerations ?? 0;
  const totalCitations = Object.values(stats?.citationFrequency ?? {}).reduce((sum, n) => sum + n, 0);
  const uniqueSources = Object.keys(stats?.citationFrequency ?? {}).length;
  const avgCitationsPerRun = totalRuns > 0 ? (totalCitations / totalRuns).toFixed(1) : '—';
  const recentQueryCount = entries.reduce((sum, entry) => sum + (entry.searchQueries?.length ?? 0), 0);
  const avgQueriesPerRun = entries.length > 0 ? (recentQueryCount / entries.length).toFixed(1) : '—';
  const topSourceShare = topSourceEntries.length > 0 && totalRuns > 0 && stats?.citationGenerationCount
    ? `${Math.round(((stats.citationGenerationCount[topSourceEntries[0][0]] ?? 0) / totalRuns) * 100)}%`
    : '—';
  const loading = !current || current.loading;
  const hasHistory = !!stats || entries.length > 0;

  return (
    <div className="my-6 space-y-6">
      <div
        className="flex items-center gap-3 pb-3 border-b"
        style={{ borderColor: 'rgb(var(--border))' }}
      >
        <div>
          <h2 className="text-lg font-semibold" style={{ color: 'rgb(var(--text-primary))' }}>
            History for <span className="bg-linear-to-r from-green-800 to-[rgb(var(--text-primary))] bg-clip-text text-transparent dark:from-green-300 dark:to-white">{shortcut.name}</span>
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'rgb(var(--text-muted))' }}>
            {snapshot
              ? `${stats ? `${stats.totalGenerations} total ${stats.totalGenerations === 1 ? 'run' : 'runs'} · ` : ''}${entries.length} recent ${entries.length === 1 ? 'run' : 'runs'} shown`
              : loading ? 'Loading…' : 'History unavailable'}
            {snapshot && loading ? ' · Updating…' : ''}
          </p>
        </div>
      </div>

      {current?.error && (
        <p role="status" className="text-sm" style={{ color: 'rgb(var(--text-muted))' }}>
          {snapshot ? 'Showing saved history. Could not refresh.' : 'Failed to load history data.'}
        </p>
      )}

      {loading && !snapshot && (
        <div className="space-y-3">
          {[...Array(3)].map((_, i) => (
            <div
              key={i}
              className="h-14 rounded-lg animate-pulse"
              style={{ backgroundColor: 'rgb(var(--bg-secondary))' }}
            />
          ))}
        </div>
      )}

      {!loading && !current?.error && !hasHistory && (
        <div
          className="rounded-xl border p-6 text-center"
          style={{ borderColor: 'rgb(var(--border))', backgroundColor: 'rgb(var(--bg-secondary))' }}
        >
          <p className="text-sm italic" style={{ color: 'rgb(var(--text-muted))' }}>
            No history yet for this topic. Run a search to start tracking.
          </p>
        </div>
      )}

      {snapshot && hasHistory && (
        <>
          <section>
            <p className="text-sm mb-3">Review the historical run information for this prompt below. </p>
          </section>
          <section>
            <h3 className="text-lg font-semibold mb-3" style={{ color: 'rgb(var(--text-primary))' }}>Overview</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatTile label="Total runs" value={totalRuns || entries.length} />
              <StatTile label="Unique sources" value={uniqueSources} />
              <StatTile label="Total citations" value={totalCitations} />
              <StatTile label="Avg citations / run" value={avgCitationsPerRun} />
              <StatTile label="Avg searches / run" value={avgQueriesPerRun} />
              <StatTile label="Unique queries (recent)" value={queries.length} />
              <StatTile label="Top source run share" value={topSourceShare} />
              <StatTile label="Last updated" value={formatDate(stats?.lastUpdatedAt)} />
            </div>
          </section>
          {topSources && (
            <section>
              <h3 className="text-lg font-semibold mb-3" style={{ color: 'rgb(var(--text-primary))' }}>Most Cited Sources</h3>
              <CitationChart stats={topSources} titleMap={titleMap} mode="topSources" />
              <p className="mt-3 text-xs" style={{ color: 'rgb(var(--text-muted))' }}>
                Want more? View advanced stats in Additional Details below.
              </p>
            </section>
          )}
          <section>
            <h3 className="text-lg font-semibold mb-3" style={{ color: 'rgb(var(--text-primary))' }}>Run History</h3>
            <RunTimeline entries={entries} totalRuns={stats?.totalGenerations} />
            {SHOW_SUMMARY && (
              <TopicSummary
                key={shortcut.id}
                promptId={shortcut.id}
                type="topics"
                description="Use this button to have Gemini group these run headings into broad climate news topics and count how often each came up:"
                buttonLabel="Summarize Topics"
                countLabel="Mentions"
                itemsDisabled={!hasHeadings}
              />
            )}
          </section>
          <section className="border-t pt-4" style={{ borderColor: 'rgb(var(--border))' }}>
            <h3 className="text-lg font-semibold mb-3" style={{ color: 'rgb(var(--text-primary))' }}>Additional Details</h3>
            <div className="space-y-6">
              {stats && (
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: 'rgb(var(--text-muted))' }}>Citation Frequency</h3>
                  <CitationChart stats={stats} titleMap={titleMap} />
                  <p className="mt-3 text-xs" style={{ color: 'rgb(var(--text-muted))' }}>
                    How often each source is cited across all runs. "Citations" is the total number of times it was cited; "Runs" is how many runs it appeared in.
                  </p>
                </section>
              )}
              <section className="mb-16">
                <h3 className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: 'rgb(var(--text-muted))' }}>Search Query Cloud</h3>
                <p className="my-3 text-xs" style={{ color: 'rgb(var(--text-muted))' }}>
                  Each time Gemini issues a grounded web search, it splits the prompt into a series of search queries that it uses to search the web. 
                  This is a display of all search queries used for this prompt. 
                </p>
                <SearchQueryCloud queries={queries} />
                {SHOW_SUMMARY && (
                  <TopicSummary
                    key={shortcut.id}
                    promptId={shortcut.id}
                    type="queries"
                    description="Use this button to have Gemini group these searches into topics and count how often each was searched:"
                    buttonLabel="Summarize This"
                    countLabel="Searches"
                    itemsDisabled={allQueries.length === 0}
                  />
                )}
              </section>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
