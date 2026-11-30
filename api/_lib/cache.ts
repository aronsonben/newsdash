import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from './admin.js';
import type { GeneratedNews, GroundingChunk, GroundingSupport } from './gemini.js';

interface CitationSummary {
  title: string;
  displayTitle: string;
  citationCount: number;
  firstAppearanceIndex: number;
  firstAppearanceNormalized: number;
  avgAppearanceIndex: number;
}

/** Replaces characters that are unsafe in Firestore map keys; must stay stable so existing stats keys keep matching. */
export function toFieldKey(s: string): string {
  return s.replace(/\./g, '-').replace(/\//g, '-').substring(0, 500);
}

/** Extracts markdown headings from response text, stripping emojis for clean keys */
export function extractHeadings(text: string): string[] {
  const headingRegex = /^#{1,6}\s+(.+)$/gm;
  const emojiRegex = /[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu;
  const headings: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = headingRegex.exec(text)) !== null) {
    const cleaned = match[1].replace(emojiRegex, '').trim();
    if (cleaned) headings.push(cleaned);
  }
  return headings;
}

/** Joins groundingChunks + groundingSupports into compact per-source citation metrics */
export function buildCitationSummaries(
  chunks: GroundingChunk[],
  supports: GroundingSupport[],
  textLength: number
): CitationSummary[] {
  const chunkMap = new Map<number, { title: string; displayTitle: string }>();
  for (let i = 0; i < chunks.length; i++) {
    const raw = chunks[i]?.web?.title;
    if (!raw) continue;
    chunkMap.set(i, { displayTitle: raw, title: raw.toLowerCase().trim() });
  }

  const accumulator = new Map<string, { displayTitle: string; count: number; appearances: number[] }>();
  for (const support of supports) {
    const startIndex = support.segment?.startIndex ?? 0;
    for (const chunkIdx of support.groundingChunkIndices ?? []) {
      const chunk = chunkMap.get(chunkIdx);
      if (!chunk) continue;
      const existing = accumulator.get(chunk.title);
      if (existing) {
        existing.count++;
        existing.appearances.push(startIndex);
      } else {
        accumulator.set(chunk.title, { displayTitle: chunk.displayTitle, count: 1, appearances: [startIndex] });
      }
    }
  }

  return Array.from(accumulator.entries()).map(([title, data]) => {
    const firstAppearanceIndex = Math.min(...data.appearances);
    const avgAppearanceIndex = Math.round(
      data.appearances.reduce((a, b) => a + b, 0) / data.appearances.length
    );
    return {
      title,
      displayTitle: data.displayTitle,
      citationCount: data.count,
      firstAppearanceIndex,
      firstAppearanceNormalized: textLength > 0 ? firstAppearanceIndex / textLength : 0,
      avgAppearanceIndex,
    };
  });
}

/** Converts a Firestore Timestamp to the {seconds, nanoseconds} shape the client expects. */
export function serializeTimestamp(ts: Timestamp | undefined | null): { seconds: number; nanoseconds: number } | null {
  return ts ? { seconds: ts.seconds, nanoseconds: ts.nanoseconds } : null;
}

/** One Gemini-grouped topic and how many items (searches or headings) fell under it. */
export interface SummarizedTopic {
  topic: string;
  count: number;
}

export type SummaryKind = 'queries' | 'topics';

// Each kind is stored in its own prompt_stats field; queries keep their original `searches` count key.
const SUMMARY_STORAGE: Record<SummaryKind, { field: string; countKey: string }> = {
  queries: { field: 'summarizedSearchQueries', countKey: 'searches' },
  topics: { field: 'summarizedTopics', countKey: 'mentions' },
};

const MAX_SUMMARIZED_TOPICS = 100;

/** Normalizes a topic title so casing and punctuation differences still match when upserting. */
function topicKey(topic: string): string {
  return topic.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Keeps only well-formed stored entries, mapping the kind-specific count key to `count`. */
function parseSummarized(value: unknown, countKey: string): SummarizedTopic[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v) => typeof v?.topic === 'string' && v.topic.trim() !== '' && Number.isInteger(v[countKey]) && v[countKey] > 0)
    .map((v) => ({ topic: v.topic as string, count: v[countKey] as number }));
}

/** Reads the search queries from the most recent history entries, the same window the history dashboard shows. */
export async function readRecentSearchQueries(shortcutId: string, runLimit = 10): Promise<string[]> {
  const snap = await getAdminDb()
    .collection(`prompt_cache/${shortcutId}/history`)
    .orderBy('capturedAt', 'desc')
    .limit(runLimit)
    .select('searchQueries')
    .get();
  return snap.docs
    .flatMap((d) => (Array.isArray(d.data().searchQueries) ? (d.data().searchQueries as unknown[]) : []))
    .filter((q): q is string => typeof q === 'string' && q.trim() !== '')
    .map((q) => q.trim().slice(0, 300));
}

/** Reads the text headings from the most recent history entries, the same window the history dashboard shows. */
export async function readRecentHeadings(shortcutId: string, runLimit = 10): Promise<string[]> {
  const snap = await getAdminDb()
    .collection(`prompt_cache/${shortcutId}/history`)
    .orderBy('capturedAt', 'desc')
    .limit(runLimit)
    .select('textHeadings')
    .get();
  return snap.docs
    .flatMap((d) => (Array.isArray(d.data().textHeadings) ? (d.data().textHeadings as unknown[]) : []))
    .filter((h): h is string => typeof h === 'string' && h.trim() !== '')
    .map((h) => h.trim().slice(0, 300));
}

/** Reads the stored topic summary of the given kind from prompt_stats/{id}, or an empty list if none exists. */
export async function readSummarized(shortcutId: string, kind: SummaryKind): Promise<SummarizedTopic[]> {
  const { field, countKey } = SUMMARY_STORAGE[kind];
  const snap = await getAdminDb().doc(`prompt_stats/${shortcutId}`).get();
  return parseSummarized(snap.data()?.[field], countKey);
}

/**
 * Upserts topics into the kind's prompt_stats/{id} field by normalized title: a matching topic's count
 * is replaced (each summary covers the same recent window, so adding would double-count) and topics not in
 * this summary are kept. Returns the stored list.
 */
export async function upsertSummarized(
  shortcutId: string,
  kind: SummaryKind,
  incoming: SummarizedTopic[]
): Promise<SummarizedTopic[]> {
  const { field, countKey } = SUMMARY_STORAGE[kind];
  const db = getAdminDb();
  const ref = db.doc(`prompt_stats/${shortcutId}`);

  // Collapse titles that normalize to the same key within this summary.
  const fresh = new Map<string, SummarizedTopic>();
  for (const t of incoming) {
    const key = topicKey(t.topic);
    if (!key) continue;
    const prior = fresh.get(key);
    fresh.set(key, { topic: prior?.topic ?? t.topic, count: (prior?.count ?? 0) + t.count });
  }

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const merged = new Map(parseSummarized(snap.data()?.[field], countKey).map((e) => [topicKey(e.topic), e]));
    for (const [key, t] of fresh) {
      merged.set(key, { topic: merged.get(key)?.topic ?? t.topic, count: t.count });
    }
    const result = [...merged.values()].sort((a, b) => b.count - a.count).slice(0, MAX_SUMMARIZED_TOPICS);
    tx.set(
      ref,
      { promptId: shortcutId, [field]: result.map((e) => ({ topic: e.topic, [countKey]: e.count })) },
      { merge: true }
    );
    return result;
  });
}

/** Appends a history doc and merges aggregate counters into prompt_stats. */
async function writeHistoryAndStats(shortcutId: string, data: GeneratedNews): Promise<void> {
  const db = getAdminDb();
  const now = Timestamp.now();

  const searchQueries = data.searchQueries ?? [];
  const textHeadings = extractHeadings(data.text);
  const citations = buildCitationSummaries(data.groundingChunks ?? [], data.groundingSupports ?? [], data.text.length);

  await db.collection(`prompt_cache/${shortcutId}/history`).add({
    capturedAt: now,
    promptId: shortcutId,
    citations,
    searchQueries,
    textHeadings,
  });

  const citationFrequency: Record<string, FieldValue> = {};
  const citationFirstAppearanceSum: Record<string, FieldValue> = {};
  const citationGenerationCount: Record<string, FieldValue> = {};
  for (const c of citations) {
    const key = toFieldKey(c.title);
    citationFrequency[key] = FieldValue.increment(c.citationCount);
    citationFirstAppearanceSum[key] = FieldValue.increment(c.firstAppearanceNormalized);
    citationGenerationCount[key] = FieldValue.increment(1);
  }

  await db.doc(`prompt_stats/${shortcutId}`).set(
    {
      promptId: shortcutId,
      totalGenerations: FieldValue.increment(1),
      lastUpdatedAt: now,
      ...(citations.length > 0 ? { citationFrequency, citationFirstAppearanceSum, citationGenerationCount } : {}),
    },
    { merge: true }
  );
}

/**
 * Writes the generated result to prompt_cache/{id}, then records history and stats.
 * History/stats failures are logged and never fail the cache write.
 * Returns the server timestamp stored as updatedAt.
 */
export async function writeCacheEntry(shortcutId: string, data: GeneratedNews, savedBy: string): Promise<Timestamp> {
  const updatedAt = Timestamp.now();

  await getAdminDb().doc(`prompt_cache/${shortcutId}`).set({
    id: shortcutId,
    data: {
      text: data.text,
      textWithCitations: data.textWithCitations,
      searchQueries: data.searchQueries ?? [],
      groundingChunks: data.groundingChunks ?? [],
      groundingSupports: data.groundingSupports ?? [],
      searchEntryPoint: data.searchEntryPoint ?? null,
    },
    updatedAt,
    savedBy,
  });

  try {
    await writeHistoryAndStats(shortcutId, data);
  } catch (err) {
    console.error('[cache] History/stats write error:', err);
  }

  return updatedAt;
}
