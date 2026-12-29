/**
 * Report narrative for demo mode — real Zerodha/spend *numbers* come from the
 * SQLite mock store (lib/demo/db.ts) and are never touched by the model; only
 * the connective prose is generated, and only from those numbers. This is the
 * same split the real pipeline uses (docs/PROJECT_PLAN.md §6, "templated numbers
 * + LLM commentary") — proving it out here, against mock data, before Phase 5.
 *
 * Cached on disk (lib/demo/db.ts's llm_cache table), one entry per calendar
 * day — this is meant to be a *daily* report, so there's no reason to ever call
 * the model more than once a day even ignoring quota. An in-memory cache here
 * previously got wiped by every dev-server restart and every hot-reload during
 * active editing, which defeated the whole point and burned through the free
 * tier's quota — this survives both.
 */

import { GeminiError, generateText, hasGeminiKey } from '@/lib/llm/gemini';

import {
  getCachedLLM,
  getPortfolioSummary,
  getSpendSummary,
  getTodayReport,
  setCachedLLM,
  type DemoReport,
} from './db';

export type ReportSource = 'gemini' | 'static';

const CACHE_MS = 24 * 60 * 60 * 1000;

function cacheKey(): string {
  return `narrative:${new Date().toISOString().slice(0, 10)}`;
}

export async function getTodayReportNarrative(): Promise<DemoReport & { source: ReportSource }> {
  const staticReport = getTodayReport();

  const hit = getCachedLLM(cacheKey(), CACHE_MS);
  if (hit) {
    const parsed = JSON.parse(hit.payload) as { headline: string; bodyMd: string };
    return { ...staticReport, ...parsed, source: hit.source };
  }

  if (!hasGeminiKey()) {
    // Not cached as 'static' — no key means every call would be a guaranteed miss
    // forever; cheaper to just skip the cache round-trip than to write it each time.
    return { ...staticReport, source: 'static' };
  }

  try {
    const portfolio = getPortfolioSummary();
    const spend = getSpendSummary();
    const raw = await generateText(buildPrompt(portfolio, spend), {
      timeoutMs: 15000,
      maxOutputTokens: 700,
    });
    const generated = parseNarrative(raw, staticReport);
    setCachedLLM(
      cacheKey(),
      JSON.stringify({ headline: generated.headline, bodyMd: generated.bodyMd }),
      'gemini',
    );
    return { ...generated, source: 'gemini' };
  } catch (err) {
    const message = err instanceof GeminiError ? err.message : String(err);
    console.warn(`[demo/narrative] Gemini call failed, using static fallback: ${message}`);
    // Cache the fallback too, at a much shorter effective lifetime isn't worth the
    // complexity here — a failure (esp. quota) means retrying today won't help
    // anyway, so caching it for the full day avoids hammering an exhausted quota.
    setCachedLLM(
      cacheKey(),
      JSON.stringify({ headline: staticReport.headline, bodyMd: staticReport.bodyMd }),
      'static',
    );
    return { ...staticReport, source: 'static' };
  }
}

function buildPrompt(
  portfolio: ReturnType<typeof getPortfolioSummary>,
  spend: ReturnType<typeof getSpendSummary>,
): string {
  const movers = [...portfolio.holdings]
    .sort((a, b) => Math.abs(b.dayChange) - Math.abs(a.dayChange))
    .slice(0, 3)
    .map(
      (h) =>
        `${h.symbol} ${h.dayChange >= 0 ? '+' : '-'}₹${Math.abs(Math.round(h.dayChange)).toLocaleString('en-IN')} (${(h.dayChangePct * 100).toFixed(1)}%)`,
    )
    .join(', ');

  return `You write a short, warm daily financial briefing inside a personal finance app, in second person ("your portfolio"). Indian rupees.

Use ONLY these real figures — never invent a number, a price, a company event, or a news item:
- Portfolio value: ₹${Math.round(portfolio.marketValue).toLocaleString('en-IN')}
- Change today: ${portfolio.dayChange >= 0 ? '+' : '-'}₹${Math.abs(Math.round(portfolio.dayChange)).toLocaleString('en-IN')} (${(portfolio.dayChangePct * 100).toFixed(1)}%)
- Today's biggest movers: ${movers}
- Spend so far this month: ₹${Math.round(spend.spentThisMonth).toLocaleString('en-IN')}
- Transactions still needing a category: ${spend.needsReview}

No real news, earnings, or rate decisions were provided — do not fabricate any. Reply with
strict JSON only, no markdown code fences, exactly this shape:
{"headline": "one sentence, under 90 characters", "body": "two short paragraphs separated by \\n\\n, plain text, no markdown"}`;
}

function parseNarrative(raw: string, fallback: DemoReport): DemoReport {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();
  try {
    const obj = JSON.parse(cleaned) as { headline?: unknown; body?: unknown };
    if (typeof obj.headline !== 'string' || typeof obj.body !== 'string') {
      throw new Error('missing headline/body');
    }
    return { ...fallback, headline: obj.headline, bodyMd: obj.body };
  } catch {
    // Model didn't return clean JSON. If it at least wrote plain prose (no
    // JSON/braces), still show that rather than discard it — but a dangling
    // "{...}" fragment (e.g. truncated by the output-token cap) is worse than
    // the honest static fallback, not better, so don't ever render it as the
    // report body.
    if (/[{}[\]]/.test(cleaned)) return fallback;
    return { ...fallback, bodyMd: cleaned };
  }
}
