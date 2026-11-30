import { useState } from 'react';
import { HistoryEntry } from 'src/types';

interface RunTimelineProps {
  entries: HistoryEntry[];
  /** Total runs ever recorded; used to number entries. Defaults to entries.length. */
  totalRuns?: number;
}

/** Parses a serialized capture time, returning null when missing or invalid. */
function parseCapturedAt(capturedAt: string | null): Date | null {
  const date = capturedAt ? new Date(capturedAt) : null;
  return date && !isNaN(date.getTime()) ? date : null;
}

/** Formats a capture time as a short date, e.g. "Nov 30, 2026". */
function formatRunDate(capturedAt: string | null): string {
  const date = parseCapturedAt(capturedAt);
  if (!date) return 'Unknown date';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Formats a capture time as a clock time, or an empty string when unknown. */
function formatRunTime(capturedAt: string | null): string {
  const date = parseCapturedAt(capturedAt);
  return date ? date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';
}

/** Formats a history run's serialized capture time for the timeline. */
function formatTimestamp(capturedAt: string | null): string {
  const time = formatRunTime(capturedAt);
  return time ? `${formatRunDate(capturedAt)} · ${time}` : formatRunDate(capturedAt);
}

/** Number of past runs shown per page. */
const PAGE_SIZE = 5;

/** Chronological list of the last N history runs for a given shortcut */
export default function RunTimeline({ entries, totalRuns }: RunTimelineProps) {
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const [page, setPage] = useState(0);

  if (entries.length === 0) {
    return (
      <p className="text-sm italic" style={{ color: 'rgb(var(--text-muted))' }}>
        No history entries found for this topic.
      </p>
    );
  }

  const [latest, ...pastEntries] = entries;
  const pageCount = Math.ceil(pastEntries.length / PAGE_SIZE);
  const currentPage = Math.min(page, Math.max(pageCount - 1, 0));
  const pageStart = currentPage * PAGE_SIZE;
  const pagedEntries = pastEntries.slice(pageStart, pageStart + PAGE_SIZE);

  /** Switches page and collapses any open run so the list doesn't jump. */
  const goToPage = (next: number) => {
    setPage(next);
    setExpandedIndex(null);
  };

  return (
    <div className="space-y-6">
      <section>
        <h4 className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: 'rgb(var(--text-muted))' }}>
          Latest Run
        </h4>
        <div
          className="rounded-lg border px-4 py-3"
          style={{ backgroundColor: 'rgb(var(--bg-secondary))', borderColor: 'rgb(var(--border))' }}
        >
          <span className="block text-sm font-mono" style={{ color: 'rgb(var(--text-primary))' }}>
            {formatTimestamp(latest.capturedAt)}
          </span>
          <p className="mt-1 text-xs" style={{ color: 'rgb(var(--text-muted))' }}>
            View the full response for this run in the main dashboard.
          </p>
        </div>
      </section>

      {pastEntries.length > 0 && (
        <section>
          <h4 className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: 'rgb(var(--text-muted))' }}>
            Past Runs
          </h4>
          <div className="flex flex-col gap-2">
      {pagedEntries.map((entry, pageIndex) => {
        const i = pageStart + pageIndex + 1;
        const isExpanded = expandedIndex === i;
        const runNumber = Math.max(totalRuns ?? entries.length, entries.length) - i;
        const topics = entry.textHeadings ?? [];
        return (
          <div
            key={i}
            className="rounded-lg border overflow-hidden"
            style={{ backgroundColor: 'rgb(var(--bg-secondary))', borderColor: 'rgb(var(--border))' }}
          >
            {/* Collapsed header — always visible */}
            <button
              type="button"
              onClick={() => setExpandedIndex(isExpanded ? null : i)}
              className="w-full flex items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[rgb(var(--bg-tertiary))]"
            >
              <span className="w-8 shrink-0 text-xs font-mono" style={{ color: 'rgb(var(--text-muted))' }}>
                #{runNumber}
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-sm font-medium" style={{ color: 'rgb(var(--text-primary))' }}>
                  {formatRunDate(entry.capturedAt)}
                  {formatRunTime(entry.capturedAt) && (
                    <span className="ml-2 text-xs font-normal" style={{ color: 'rgb(var(--text-muted))' }}>
                      {formatRunTime(entry.capturedAt)}
                    </span>
                  )}
                </span>
                <span className="block mt-1 text-xs" style={{ color: 'rgb(var(--text-muted))' }}>
                  Key Topics: {topics.slice(0, 2).join(' · ') || 'none recorded'}
                  {topics.length > 2 ? ` · +${topics.length - 2} more` : ''}
                </span>
              </div>
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`h-4 w-4 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                style={{ color: 'rgb(var(--text-muted))' }}
              >
                <path d="M7 4l6 6-6 6" />
              </svg>
            </button>

            {/* Expanded body */}
            {isExpanded && (
              <div
                className="px-4 pb-4 space-y-3 border-t"
                style={{ borderColor: 'rgb(var(--border))' }}
              >
                {/* Text headings */}
                {entry.textHeadings?.length > 0 && (
                  <div className="pt-3">
                    <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: 'rgb(var(--text-muted))' }}>
                      Headings
                    </p>
                    <ul className="space-y-1 pl-3 border-l-2" style={{ borderColor: 'rgb(var(--border))' }}>
                      {entry.textHeadings.map((h, hi) => (
                        <li key={hi} className="text-sm" style={{ color: 'rgb(var(--text-secondary))' }}>
                          {h}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Search queries */}
                {entry.searchQueries?.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: 'rgb(var(--text-muted))' }}>
                      Search Queries
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {entry.searchQueries.map((q, qi) => (
                        <span
                          key={qi}
                          className="text-xs px-2 py-1 rounded-full border"
                          style={{
                            backgroundColor: 'rgb(var(--bg-tertiary))',
                            borderColor: 'rgb(var(--border))',
                            color: 'rgb(var(--text-secondary))',
                          }}
                        >
                          {q}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Top citations */}
                {entry.citations?.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: 'rgb(var(--text-muted))' }}>
                      Sources
                    </p>
                    <div className="flex flex-col gap-1">
                      {entry.citations.slice(0, 5).map((c, ci) => (
                        <div key={ci} className="flex items-center gap-2">
                          <span className="text-xs font-mono w-4 text-right shrink-0" style={{ color: 'rgb(var(--text-muted))' }}>
                            {c.citationCount}×
                          </span>
                          <span className="text-xs truncate" style={{ color: 'rgb(var(--text-secondary))' }}>
                            {c.displayTitle}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
          </div>
          {pageCount > 1 && (
            <div className="mt-3 flex items-center justify-between text-xs" style={{ color: 'rgb(var(--text-muted))' }}>
              <span>
                Showing {pageStart + 1}–{pageStart + pagedEntries.length} of {pastEntries.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => goToPage(currentPage - 1)}
                  disabled={currentPage === 0}
                  className="rounded-md border px-2 py-1 transition-colors hover:bg-[rgb(var(--bg-tertiary))] disabled:opacity-40 disabled:pointer-events-none"
                  style={{ borderColor: 'rgb(var(--border))', color: 'rgb(var(--text-secondary))' }}
                >
                  Previous
                </button>
                <span>Page {currentPage + 1} of {pageCount}</span>
                <button
                  type="button"
                  onClick={() => goToPage(currentPage + 1)}
                  disabled={currentPage >= pageCount - 1}
                  className="rounded-md border px-2 py-1 transition-colors hover:bg-[rgb(var(--bg-tertiary))] disabled:opacity-40 disabled:pointer-events-none"
                  style={{ borderColor: 'rgb(var(--border))', color: 'rgb(var(--text-secondary))' }}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
