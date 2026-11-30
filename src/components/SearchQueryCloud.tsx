import { useEffect, useRef, useState } from 'react';

interface SearchQueryCloudProps {
  queries: string[];
}

const MAX_HEIGHT_PX = 250;

/** Flex-wrap chip cloud of all search queries for a shortcut, collapsed to a fixed height with a click-to-expand fade. */
export default function SearchQueryCloud({ queries }: SearchQueryCloudProps) {
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const cloudRef = useRef<HTMLDivElement>(null);

  // Measure only while collapsed; once expanded the height is uncapped and can't reveal overflow.
  useEffect(() => {
    const el = cloudRef.current;
    if (!el || expanded) return;
    const measure = () => setOverflowing(el.scrollHeight > MAX_HEIGHT_PX);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [queries, expanded]);

  if (queries.length === 0) {
    return (
      <p className="text-sm italic" style={{ color: 'rgb(var(--text-muted))' }}>
        No search queries recorded yet.
      </p>
    );
  }

  return (
    <div className="relative">
      <div
        ref={cloudRef}
        className="flex flex-wrap gap-2 overflow-hidden"
        style={expanded ? undefined : { maxHeight: MAX_HEIGHT_PX }}
      >
        {queries.map((q, i) => (
        <span
          key={i}
          className="text-xs px-2.5 py-1 rounded-full border transition-colors cursor-default"
          style={{
            backgroundColor: 'rgb(var(--bg-secondary))',
            borderColor: 'rgb(var(--border))',
            color: 'rgb(var(--text-secondary))',
          }}
          onMouseEnter={e => {
            e.currentTarget.style.borderColor = 'rgb(var(--accent))';
            e.currentTarget.style.color = 'rgb(var(--text-primary))';
          }}
          onMouseLeave={e => {
            e.currentTarget.style.borderColor = 'rgb(var(--border))';
            e.currentTarget.style.color = 'rgb(var(--text-secondary))';
          }}
        >
          {q}
        </span>
      ))}
      </div>
      {overflowing && !expanded && (
        <button
          type="button"
          aria-expanded={false}
          onClick={() => setExpanded(true)}
          className="absolute inset-x-0 bottom-0 h-24 flex items-end justify-center pb-1 text-xs font-semibold cursor-pointer"
          style={{
            background: 'linear-gradient(to bottom, rgb(var(--bg-primary) / 0), rgb(var(--bg-primary)))',
            color: 'rgb(var(--text-muted))',
          }}
        >
          Click to expand
        </button>
      )}
      {overflowing && expanded && (
        <button
          type="button"
          aria-expanded
          onClick={() => setExpanded(false)}
          className="mt-2 text-xs font-semibold cursor-pointer"
          style={{ color: 'rgb(var(--text-muted))' }}
        >
          Show less
        </button>
      )}
    </div>
  );
}
