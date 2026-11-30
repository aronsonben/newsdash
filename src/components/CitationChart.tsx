import { PromptStats } from 'src/types';

interface CitationChartProps {
  stats: PromptStats;
  /** Maps normalized citation key → human-readable display title */
  titleMap: Record<string, string>;
  /** 'topSources' renders larger ranked rows with medal-colored top 3 */
  mode?: 'default' | 'topSources';
}

/** Gold, silver and bronze badge colors for the top three ranks */
const MEDAL_COLORS = ['#d4af37', '#9ca3af', '#b87333'];

/** Rank badge; medal-colored for the top three, neutral otherwise. */
const Medal = ({ medal, position }: { medal?: string; position: number }) => {
  return (
    <span
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold"
      style={medal
        ? { backgroundColor: medal, color: '#fff' }
        : { backgroundColor: 'rgb(var(--bg-tertiary))', color: 'rgb(var(--text-muted))' }}
    >
      {position + 1}
    </span>
  );
}

/** Pure CSS horizontal bar chart of citation frequency across all runs */
export default function CitationChart({ stats, titleMap, mode = 'default' }: CitationChartProps) {
  const { citationFrequency = {}, citationGenerationCount = {}, totalGenerations = 0 } = stats;

  const entries = Object.entries(citationFrequency)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 10);

  if (entries.length === 0) {
    return (
      <p className="text-sm italic" style={{ color: 'rgb(var(--text-muted))' }}>
        No citation data yet.
      </p>
    );
  }

  const maxFreq = entries[0][1];

  if (mode === 'topSources') {
    return (
      <ol className="space-y-3">
        {entries.map(([key, freq], i) => {
          const displayTitle = titleMap[key] ?? key;
          const runCount = citationGenerationCount[key] ?? 0;
          const barWidth = maxFreq > 0 ? (freq / maxFreq) * 100 : 0;
          const medal = MEDAL_COLORS[i];

          return (
            <li
              key={key}
              className="rounded-lg border px-4 py-3"
              style={{ borderColor: 'rgb(var(--border))', backgroundColor: 'rgb(var(--bg-secondary))' }}
            >
              <div className="flex items-center gap-3">
                <Medal medal={medal} position={i} />
                <span
                  className="flex-1 min-w-0 truncate text-base font-medium"
                  style={{ color: 'rgb(var(--text-primary))' }}
                  title={displayTitle}
                >
                  {displayTitle}
                </span>
                <div className="shrink-0 text-right">
                  <div className="text-2xl font-semibold tabular-nums leading-none" style={{ color: 'rgb(var(--text-primary))' }}>
                    {freq} <span className="text-xs font-normal text-[rgb(var(--text-muted))]">appearances</span>
                  </div>
                  <div className="mt-1 text-xs" style={{ color: 'rgb(var(--text-muted))' }}>
                     ...in {runCount} out of {totalGenerations} {totalGenerations === 1 ? 'run' : 'runs'}
                  </div>
                </div>
              </div>
              <div
                className="ml-11 mt-2 h-1.5 rounded-full overflow-hidden"
                style={{ backgroundColor: 'rgb(var(--bg-tertiary))' }}
              >
                <div
                  className="h-full rounded-full"
                  style={{ width: `${barWidth}%`, backgroundColor: medal ?? 'rgb(var(--accent))' }}
                />
              </div>
            </li>
          );
        })}
      </ol>
    );
  }

  return (
    <div className="space-y-3">
      {/* Column headers */}
      <div className="flex items-center gap-2 px-1">
        <span className="text-xs font-mono w-4 shrink-0" style={{ color: 'rgb(var(--text-muted))' }}>#</span>
        <span className="text-xs flex-1 min-w-0" style={{ color: 'rgb(var(--text-muted))' }}>Source</span>
        <span className="text-xs font-mono w-20 text-right shrink-0" style={{ color: 'rgb(var(--text-muted))' }}>Citations</span>
        <span className="text-xs font-mono w-14 text-right shrink-0" style={{ color: 'rgb(var(--text-muted))' }}>Runs</span>
      </div>

      {entries.map(([key, freq], i) => {
        const displayTitle = titleMap[key] ?? key;
        const runCount = citationGenerationCount[key] ?? 0;
        const appearanceRate = totalGenerations > 0 ? Math.round((runCount / totalGenerations) * 100) : 0;
        const barWidth = maxFreq > 0 ? (freq / maxFreq) * 100 : 0;
        // Fade opacity for lower-ranked entries
        const opacity = Math.max(0.4, 1 - i * 0.07);

        return (
          <div key={key} className="space-y-1">
            <div className="flex items-center gap-2">
              <span
                className="text-xs font-mono w-4 shrink-0 text-right"
                style={{ color: 'rgb(var(--text-muted))' }}
              >
                {i + 1}
              </span>
              <span
                className="text-xs flex-1 min-w-0 truncate"
                style={{ color: 'rgb(var(--text-secondary))' }}
                title={displayTitle}
              >
                {displayTitle}
              </span>
              <span className="text-xs font-mono w-20 text-right shrink-0" style={{ color: 'rgb(var(--text-primary))' }}>
                {freq}×
              </span>
              <span
                className="text-xs font-mono w-14 text-right shrink-0"
                style={{ color: 'rgb(var(--text-muted))' }}
                title={`Appeared in ${appearanceRate}% of runs`}
              >
                {runCount}/{totalGenerations}
              </span>
            </div>
            {/* Bar track */}
            <div
              className="ml-6 h-1.5 rounded-full overflow-hidden"
              style={{ backgroundColor: 'rgb(var(--bg-tertiary))' }}
            >
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${barWidth}%`,
                  backgroundColor: 'rgb(var(--accent))',
                  opacity,
                }}
              />
            </div>
          </div>
        );
      })}

      <p className="text-xs pt-1" style={{ color: 'rgb(var(--text-muted))' }}>
        Across {totalGenerations} total {totalGenerations === 1 ? 'run' : 'runs'}
      </p>
    </div>
  );
}
