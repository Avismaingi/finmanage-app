/**
 * The podcast script — a two-host conversation, distinct from the short report
 * narrative (lib/demo/narrative.ts). Same grounding rule: only the numbers
 * below are real, the model only writes how two people would talk about them.
 * Length is user-selectable; see PODCAST_LENGTHS.
 */

import { GeminiError, generateText, hasGeminiKey } from '@/lib/llm/gemini';

import { getCachedLLM, getPortfolioSummary, getSpendSummary, setCachedLLM } from './db';

export type PodcastLength = 'short' | 'standard' | 'long';
export type PodcastSource = 'gemini' | 'static';

export interface PodcastTurn {
  speaker: string;
  text: string;
}

export interface PodcastScript {
  turns: PodcastTurn[];
  estimatedDurationS: number;
  source: PodcastSource;
}

export const HOSTS = { a: 'Maya', b: 'Ravi' } as const;

export const PODCAST_LENGTHS: Record<PodcastLength, { label: string; words: number }> = {
  short: { label: 'Short · ~3 min', words: 430 },
  standard: { label: 'Standard · ~6 min', words: 850 },
  long: { label: 'Long · ~12 min', words: 1700 },
};

const WORDS_PER_MINUTE = 145; // conversational pace, a touch slower than solo narration

// On disk (lib/demo/db.ts's llm_cache), one entry per length per calendar day — an
// in-memory Map here previously got wiped on every dev-server restart and every
// hot-reload while this file was being edited, which burned through the free
// tier's daily quota for no benefit. See narrative.ts for the same fix.
const CACHE_MS = 24 * 60 * 60 * 1000;

function cacheKey(length: PodcastLength): string {
  return `podcast:${length}:${new Date().toISOString().slice(0, 10)}`;
}

export async function getPodcastScript(length: PodcastLength): Promise<PodcastScript> {
  const hit = getCachedLLM(cacheKey(length), CACHE_MS);
  if (hit) {
    const turns = JSON.parse(hit.payload) as PodcastTurn[];
    return { turns, estimatedDurationS: estimateDuration(turns), source: hit.source };
  }

  if (!hasGeminiKey()) return staticScript(length);

  try {
    const raw = await generateText(buildPrompt(length), {
      timeoutMs: { short: 20000, standard: 30000, long: 45000 }[length],
      maxOutputTokens: { short: 1400, standard: 2400, long: 4000 }[length],
    });
    const script = parseScript(raw, length);
    setCachedLLM(cacheKey(length), JSON.stringify(script.turns), 'gemini');
    return script;
  } catch (err) {
    const message = err instanceof GeminiError ? err.message : String(err);
    console.warn(`[demo/podcast] Gemini call failed, using static fallback: ${message}`);
    const fallback = staticScript(length);
    // Cached for the full day too — a failure (especially quota) won't resolve by
    // retrying later today, so there's no reason to hit the API again until tomorrow.
    setCachedLLM(cacheKey(length), JSON.stringify(fallback.turns), 'static');
    return fallback;
  }
}

function estimateDuration(turns: PodcastTurn[]): number {
  const words = turns.reduce((sum, t) => sum + t.text.split(/\s+/).length, 0);
  return Math.round((words / WORDS_PER_MINUTE) * 60);
}

function buildPrompt(length: PodcastLength): string {
  const portfolio = getPortfolioSummary();
  const spend = getSpendSummary();
  const { words } = PODCAST_LENGTHS[length];

  const holdingsLine = portfolio.holdings
    .map(
      (h) =>
        `${h.name} (${h.symbol}): worth ₹${Math.round(h.marketValue).toLocaleString('en-IN')}, ${h.dayChange >= 0 ? 'up' : 'down'} ${Math.abs(h.dayChangePct * 100).toFixed(1)}% today`,
    )
    .join('; ');

  return `Write a natural, warm, human-sounding conversation between two co-hosts of a daily
personal-finance podcast, ${HOSTS.a} and ${HOSTS.b}. They are talking through ONE listener's
own portfolio and spending for today — casual, like two people who like this stuff, not two
people reading a report at each other. They interrupt each other a little, react ("oh nice",
"wait really?"), ask each other questions, disagree mildly once, and land somewhere warm at
the end. Second person when addressing the listener ("your portfolio").

Use ONLY these real figures — never invent a number, a price, a company event, interest rate,
or a news headline; if you want to explain *why* something moved, say it's not confirmed yet
rather than inventing a reason:
- Total portfolio value: ₹${Math.round(portfolio.marketValue).toLocaleString('en-IN')}
- Change today: ${portfolio.dayChange >= 0 ? '+' : '-'}₹${Math.abs(Math.round(portfolio.dayChange)).toLocaleString('en-IN')} (${(portfolio.dayChangePct * 100).toFixed(1)}%)
- Holdings: ${holdingsLine}
- Spend so far this month: ₹${Math.round(spend.spentThisMonth).toLocaleString('en-IN')}
- Transactions still needing a category: ${spend.needsReview}

Target length: about ${words} words total across both speakers — this is a ${length} episode,
so pace it accordingly (more back-and-forth and tangents for a longer one, tighter for a
shorter one), but keep every fact grounded in the numbers above.

Reply with strict JSON only, no markdown fences, exactly this shape:
{"turns": [{"speaker": "${HOSTS.a}", "text": "..."}, {"speaker": "${HOSTS.b}", "text": "..."}, ...]}`;
}

function parseScript(raw: string, length: PodcastLength): PodcastScript {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();

  const obj = JSON.parse(cleaned) as { turns?: Array<{ speaker?: unknown; text?: unknown }> };
  const turns: PodcastTurn[] = (obj.turns ?? [])
    .filter((t): t is { speaker: string; text: string } =>
      typeof t.speaker === 'string' && typeof t.text === 'string' && t.text.trim().length > 0,
    )
    .map((t) => ({ speaker: t.speaker, text: t.text.trim() }));

  if (turns.length === 0) throw new Error('Gemini returned no usable turns');

  return { turns, estimatedDurationS: estimateDuration(turns), source: 'gemini' };
}

function staticScript(length: PodcastLength): PodcastScript {
  const full: PodcastTurn[] = [
    { speaker: HOSTS.a, text: "Morning — let's get into it. First up, the portfolio." },
    {
      speaker: HOSTS.b,
      text: "Yeah, it's a green day. Up eight-two-forty on the day, which — honestly, take it.",
    },
    { speaker: HOSTS.a, text: 'Reliance and Infosys doing the heavy lifting again?' },
    {
      speaker: HOSTS.b,
      text: "Reliance mostly, yeah. Infosys is up too but smaller. We don't have a confirmed reason for either move yet, so I won't guess — just noting it.",
    },
    {
      speaker: HOSTS.a,
      text: "Fair. Let's switch to spend for a second — how's the month looking?",
    },
    {
      speaker: HOSTS.b,
      text: "Tracking close to last month's pace so far. Nothing alarming. Two transactions still need a category though.",
    },
    { speaker: HOSTS.a, text: 'That always happens.' },
    {
      speaker: HOSTS.b,
      text: "Always. Anyway — good day overall. That's the brief.",
    },
  ];

  const target = PODCAST_LENGTHS[length].words;
  // Safety cap only — sized generously off the shortest line so "long" (1700 words)
  // can actually cycle through enough repeats instead of silently matching "short".
  const shortestLine = Math.min(...full.map((t) => t.text.split(/\s+/).length));
  const maxIterations = Math.ceil(target / shortestLine) + full.length;

  const turns: PodcastTurn[] = [];
  let words = 0;
  let i = 0;
  while (words < target && i < maxIterations) {
    const t = full[i % full.length];
    turns.push(t);
    words += t.text.split(/\s+/).length;
    i++;
  }
  return { turns, estimatedDurationS: estimateDuration(turns), source: 'static' };
}
