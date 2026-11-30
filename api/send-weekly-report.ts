import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHmac } from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { Resend } from 'resend';
import type { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from './_lib/admin.js';
import { requireCron } from './_lib/auth.js';

/** Escapes text for safe interpolation into HTML. */
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

// ─── Shortcut metadata ────────────────────────────────────────────────────────

const SHORTCUTS = [
  { id: 'global-climate-headlines-weekly',    name: 'Latest Climate Headlines Weekly',   icon: '/earth.png' },
  { id: 'massachusetts-climate-news-weekly',  name: 'Massachusetts Climate News Weekly', icon: '/mass.png' },
  { id: 'new-england-climate-news-weekly',    name: 'New England Climate News Weekly',   icon: '/newengland.png' },
  { id: 'boston-climate-news-monthly',        name: 'Boston Climate News Monthly',       icon: '/boston.png' },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Extracts the first section from a markdown string — the section heading
 * plus the first substantive paragraph beneath it.
 * Falls back to the first non-heading paragraph if no heading is found,
 * and to the raw first 500 characters if no paragraph exists at all.
 */
function extractFirstParagraph(text: string): string {
  const stripInline = (s: string) =>
    s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
     .replace(/[*_`]/g, '')
     .replace(/\n/g, ' ')
     .trim();

  const blocks = text.split(/\n\n+/);

  // Find the first heading block and the first paragraph that follows it
  for (let i = 0; i < blocks.length; i++) {
    const trimmed = blocks[i].trim();
    if (!trimmed.startsWith('#')) continue;

    const heading = trimmed.replace(/^#+\s*/, '').trim();

    // Find the first plain paragraph after this heading
    for (let j = i + 1; j < blocks.length; j++) {
      const next = blocks[j].trim();
      if (!next) continue;
      const firstChar = next[0];
      if (firstChar === '#' || firstChar === '-' || firstChar === '*' || firstChar === '>' || firstChar === '|') continue;
      return `${heading}: ${stripInline(next)}`;
    }

    // Heading found but no paragraph beneath it — return just the heading
    return heading;
  }

  // Fallback: first non-heading paragraph
  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const firstChar = trimmed[0];
    if (firstChar === '#' || firstChar === '-' || firstChar === '*' || firstChar === '>' || firstChar === '|') continue;
    return stripInline(trimmed);
  }

  // Last resort: raw text capped at 500 characters
  return text.replace(/\n/g, ' ').substring(0, 500).trim();
}

// System instruction adapted from .github/agents/ClimateNews.agent.md
const CLIMATE_NEWS_SYSTEM_INSTRUCTION = `You are an experienced climate journalist writing a short summary for a weekly climate news email newsletter.

The text you are given is a research summary of the latest climate, environment, and sustainability news.

Your job is to distill it into the most important points for a quick at-a-glance email digest. Follow these rules strictly:

- Write no more than 4 sentences of prose. If there are multiple distinct events worth highlighting, use a short bullet list (3-4 items) instead of run-on sentences.
- Use **bold** to highlight key subjects: organization names, policy names, dollar amounts, legislation, and deadlines.
- Lead with the biggest, most action-oriented news. Prioritize near-term, timeline-based stories over long-term background topics.
- Include relevant inline citation links from the source text in the format [text](url).
- Do not use headings. Use bold and lists instead of markdown headers.
- Tone: direct and no-fluff. Your audience is climate-minded professionals who want rapid, scannable summaries.`;

const CLIMATE_NEWS_FUN_SYSTEM_INSTRUCTION = `You are a climate journalist writing a short summary for a weekly climate news email newsletter.

The text you are given to summarize is a research summary of the latest climate, environment, and sustainability news from the past week, pulled from an online web search.

Your job is to distill it into the most important points for a quick at-a-glance email digest. 

- Write no more than 4 sentences of prose. If there are multiple distinct events worth highlighting, use a short bullet list (3-4 items) instead of run-on sentences.
- Use **bold** to highlight key subjects: organization names, policy names, dollar amounts, legislation, and deadlines.
- Lead with the biggest, most action-oriented news. Prioritize near-term, timeline-based stories over long-term background topics.
- Do not use headings. Use bold and lists instead of markdown headers.
- Tone: Direct to the point but energetic and optimistic.

Your audience is climate-minded individuals wanting to stay up to date on the latest climate news happening around them so they can take part in climate action, celebrate climate victories, or be aware of ongoing climate publications so they can be fully aware of what's happening in their area.
`


/**
 * Calls Gemini to distill the full cached text into a 3-4 sentence email digest summary.
 * Falls back to extractFirstParagraph if the API call fails.
 */
async function summarizeWithLLM(text: string, shortcutName: string, tone: Tone): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn('[send-weekly-report] GEMINI_API_KEY not set; falling back to extractFirstParagraph');
    return extractFirstParagraph(text);
  }

  let instruction = CLIMATE_NEWS_SYSTEM_INSTRUCTION;
  if (tone === "fun") {
    instruction = CLIMATE_NEWS_FUN_SYSTEM_INSTRUCTION;
  }

  const ai = new GoogleGenAI({ apiKey });

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents: `Summarize the following ${shortcutName} report:\n\n${text}`,
      config: { systemInstruction: instruction },
    });

    const summary = response.text?.trim();
    if (!summary) {
      console.warn(`[send-weekly-report] Empty LLM summary for "${shortcutName}"; falling back`);
      return extractFirstParagraph(text);
    }

    console.log(`[send-weekly-report] Summarized "${shortcutName}" (${summary.length} chars)`);
    return summary;
  } catch (err) {
    console.error(`[send-weekly-report] Gemini summarization failed for "${shortcutName}":`, err);
    return extractFirstParagraph(text);
  }
}

/**
 * Generates the HMAC-SHA256 token used to authenticate one-click
 * unsubscribe links embedded in outbound emails.
 */
function generateUnsubscribeToken(userId: string): string {
  const secret = process.env.UNSUBSCRIBE_HMAC_SECRET;
  if (!secret) throw new Error('UNSUBSCRIBE_HMAC_SECRET is not configured on the server.');
  return createHmac('sha256', secret).update(userId).digest('hex');
}

// ─── Email template ───────────────────────────────────────────────────────────

/** Subset of a prompt_cache document (see CacheData in src/types.ts) using the Admin SDK Timestamp. */
type PromptCacheDoc = {
  data?: { text?: string };
  updatedAt?: Timestamp;
};

type ShortcutSection = { name: string; icon: string; paragraph: string; generatedAt?: string };
type Tone = "direct" | "fun";

/**
 * Builds the full HTML email string for a single subscriber.
 * Each shortcut gets a named section with a one-paragraph excerpt.
 * Styled to match the NewsDash app's warm earthy light-theme palette.
 */
function buildEmailHtml(sections: ShortcutSection[], unsubscribeUrl: string, appUrl: string): string {
  const date = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const logoUrl = `${appUrl}/newsdash_green.png`;

  /** Renders markdown bold, italic, ordered/unordered lists, and https-only inline links to HTML; input is HTML-escaped first. */
  const renderMarkdown = (text: string): string => {
    const applyInline = (raw: string) =>
      escapeHtml(raw)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/_(.+?)_/g, '<em>$1</em>')
        .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" style="color:#8B4513;text-decoration:underline;" target="_blank" rel="noopener noreferrer">$1</a>');

    const lines = text.split('\n');
    const parts: string[] = [];
    let ulItems: string[] = [];
    let olItems: string[] = [];

    const flushUl = () => {
      if (!ulItems.length) return;
      parts.push(`<ul style="margin:8px 0;padding-left:20px;color:#4A3528;">${ulItems.map(li => `<li style="margin:2px 0;font-size:14px;line-height:1.75;">${li}</li>`).join('')}</ul>`);
      ulItems = [];
    };
    const flushOl = () => {
      if (!olItems.length) return;
      parts.push(`<ol style="margin:8px 0;padding-left:20px;color:#4A3528;">${olItems.map(li => `<li style="margin:2px 0;font-size:14px;line-height:1.75;">${li}</li>`).join('')}</ol>`);
      olItems = [];
    };

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) { flushUl(); flushOl(); continue; }
      const ulMatch = trimmed.match(/^[-*]\s+(.*)/);
      const olMatch = trimmed.match(/^\d+\.\s+(.*)/);
      if (ulMatch) {
        flushOl();
        ulItems.push(applyInline(ulMatch[1]));
      } else if (olMatch) {
        flushUl();
        olItems.push(applyInline(olMatch[1]));
      } else {
        flushUl();
        flushOl();
        parts.push(applyInline(trimmed));
      }
    }
    flushUl();
    flushOl();

    return parts.join(' ');
  };

  const sectionHtml = sections.map(({ name, icon, paragraph, generatedAt }, i) => `
    <tr>
      <td style="padding:20px 36px 0;">
        <table cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;">
          <tr>
            <td style="vertical-align:middle;padding-right:6px;">
              <img src="${appUrl}${icon}" alt="" height="18" style="display:block;border-radius:3px;height:18px;width:auto;">
            </td>
            <td style="vertical-align:middle;">
              <p style="margin:0;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;color:#8B4513;">${escapeHtml(name)}</p>
            </td>
          </tr>
        </table>
        <p style="margin:0;font-size:14px;line-height:1.75;color:#4A3528;">${renderMarkdown(paragraph)}</p>
        <p style="margin:8px 0 0;font-size:12px;padding-bottom:20px;${i < sections.length - 1 ? 'border-bottom:1px solid #D4C4B0;' : ''}">
          <a href="${appUrl}" style="color:#8B4513;text-decoration:underline;" target="_blank" rel="noopener noreferrer">Click to dive deeper on ${escapeHtml(name)} &rarr;</a>
          ${generatedAt ? `<br><span style="font-size:10px;color:#A08060;">Generated at ${escapeHtml(generatedAt)}</span>` : ''}
        </p>
      </td>
    </tr>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>NewsDash Weekly Digest</title>
</head>
<body style="margin:0;padding:0;background-color:#F5F3F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F5F3F0;padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #D4C4B0;">
          <tr>
            <td style="background-color:#2D1B0F;padding:24px 36px;">
              <table cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="padding-right:14px;vertical-align:middle;">
                    <img src="${logoUrl}" alt="NewsDash logo" height="40" style="display:block;border-radius:8px;height:40px;width:auto;">
                  </td>
                  <td style="vertical-align:middle;">
                    <p style="margin:0 0 2px;font-size:22px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;font-family:'Courier New',Courier,monospace;font-style:italic;">NewsDash</p>
                    <p style="margin:0;font-size:13px;color:#A08060;">Weekly Digest &mdash; ${date}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 36px 8px;">
              <table cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="vertical-align:middle;padding-right:10px;">
                    <img src="${appUrl}/benicon.png" alt="Ben" height="32" style="display:block;border-radius:50%;height:32px;width:auto;">
                  </td>
                  <td style="vertical-align:middle;">
                    <p style="margin:0;font-size:14px;line-height:1.6;color:#6B4E3D;">Hey! It&rsquo;s Ben (NewsDash dev). Here&rsquo;s a summary of the top climate news stories going on locally, all generated fresh this morning. Enjoy and have a nice week!</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          ${sectionHtml}
          <tr>
            <td style="padding:24px 36px;border-top:1px solid #D4C4B0;margin-top:8px;">
              <p style="margin:0;font-size:12px;color:#6B4E3D;text-align:center;line-height:1.8;">
                You&rsquo;re receiving this because you subscribed to the NewsDash weekly digest.<br>
                <a href="${unsubscribeUrl}" style="color:#8B4513;text-decoration:underline;">Unsubscribe</a>
                &nbsp;&middot;&nbsp;
                <a href="${appUrl}" style="color:#8B4513;text-decoration:underline;">Open NewsDash</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ─── Handler ──────────────────────────────────────────────────────────────────

// maxDuration (300s) is set in vercel.json: 4 sequential Gemini calls need more than the default limit

/**
 * Triggered weekly by a GitHub Actions cron job.
 * Reads cached responses for all 5 shortcuts from Firestore, extracts one
 * paragraph each, then sends a digest email to every active subscriber via Resend.
 * Protected by a CRON_SECRET bearer token to prevent unauthorised execution.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // ── Auth guard ─────────────────────────────────────────────────────────────
  if (!requireCron(req, res)) return;

  const resend = new Resend(process.env.RESEND_API_KEY);
  const appUrl = process.env.NODE_ENV === 'development' ? (process.env.DEV_APP_URL ?? 'https://newsdash.concourse.codes') : (process.env.APP_URL ?? 'https://newsdash.concourse.codes');
  const fromEmail = process.env.NODE_ENV === 'development' ? (process.env.LOCAL_EMAIL_FROM ?? 'onboarding@resend.dev') : (process.env.EMAIL_FROM ?? 'onboarding@resend.dev');

  // Trying this out, eventually want to parameterize this (11/30)
  const tone = "fun"; // | "direct"

  try {
    const db = getAdminDb();

    // ── 1. Fetch all prompt_cache documents in parallel ──────────────────
    const cacheSnapshots = await Promise.all(
      SHORTCUTS.map(s => db.doc(`prompt_cache/${s.id}`).get())
    );

    // ── 1b. Summarize each cached response with Gemini (sequential to stay within timeout) ──
    // Dev Note (11/30): Hardcoding reverse of shortcut list as personally preferring the most local to be top
    const sections: ShortcutSection[] = [];
    const NO_DATA_MESSAGE = 'No recent data available — open NewsDash to generate this week\'s content.';

    for (let i = SHORTCUTS.length - 1; i >= 0; i--) {
      const { name, icon } = SHORTCUTS[i];
      const entry = cacheSnapshots[i].data() as PromptCacheDoc | undefined; // undefined when the doc doesn't exist
      const text = entry?.data?.text;
      const generatedAt = entry?.updatedAt?.toDate().toLocaleString('en-US', {
        month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
        timeZone: 'America/New_York', timeZoneName: 'short',
      });

      const paragraph = text
        ? await summarizeWithLLM(text, name, tone)
        : NO_DATA_MESSAGE;

      sections.push({ name, icon, paragraph, generatedAt });
    }

    // ── 2. Fetch all active subscribers ────────────────────────────────────
    const subsSnapshot = await db.collection('email_subscriptions').where('active', '==', true).get();

    if (subsSnapshot.empty) {
      return res.status(200).json({ sent: 0, message: 'No active subscribers' });
    }

    // ── 3. Send one email per subscriber ───────────────────────────────────
    let sent = 0;
    const errors: string[] = [];

    for (const subDoc of subsSnapshot.docs) {
      const { email } = subDoc.data() as { email: string };
      const userId = subDoc.id;

      const sig = generateUnsubscribeToken(userId);
      const unsubscribeUrl = `${appUrl}/api/unsubscribe?uid=${encodeURIComponent(userId)}&sig=${sig}`;
      const html = buildEmailHtml(sections, unsubscribeUrl, appUrl);

      const { error } = await resend.emails.send({
        from: fromEmail,
        to: email,
        subject: `NewsDash Weekly Digest — ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`,
        html,
      });

      if (error) {
        console.error(`[send-weekly-report] Failed to send to ${email}:`, error);
        errors.push(email);
      } else {
        sent++;
      }
    }

    console.log(`[send-weekly-report] Sent ${sent} emails. Errors: ${errors.length}`);
    return res.status(200).json({ sent, errors: errors.length > 0 ? errors : undefined });

  } catch (err) {
    console.error('[send-weekly-report] Fatal error:', err);
    return res.status(500).json({ error: 'Failed to send weekly report' });
  }
}
