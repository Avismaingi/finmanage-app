import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
// Experimental in Node 22-24 (stable warning only) — fine for a local demo store.
// Server-only: never imported from a 'use client' module.
import { DatabaseSync } from 'node:sqlite';

let _db: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (_db) return _db;

  const dir = path.join(process.cwd(), '.data');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'demo.sqlite'));
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    create table if not exists instruments (
      id text primary key,
      symbol text not null,
      name text not null,
      kind text not null,
      sector text
    );
    create table if not exists holdings (
      instrument_id text primary key references instruments(id),
      qty real not null,
      avg_price real not null,
      ltp real not null,
      prev_close real not null
    );
    create table if not exists categories (
      id text primary key,
      name text not null,
      icon text
    );
    create table if not exists transactions (
      id text primary key,
      txn_at text not null,
      amount real not null,
      direction text not null check (direction in ('debit','credit')),
      merchant text not null,
      category_id text references categories(id),
      needs_review integer not null default 0,
      recurring integer not null default 0,
      excluded integer not null default 0
    );
    create table if not exists reports (
      report_date text primary key,
      headline text not null,
      body_md text not null,
      duration_s integer not null,
      holdings_as_of text not null
    );
    create table if not exists episodes (
      id text primary key,
      title text not null,
      subtitle text not null,
      aired_on text not null,
      duration_s integer not null,
      kind text not null
    );
    create table if not exists llm_cache (
      cache_key text primary key,
      payload text not null,
      source text not null,
      created_at text not null
    );
  `);

  const seeded = db.prepare('select count(*) as n from instruments').get() as { n: number };
  if (seeded.n === 0) seed(db);

  _db = db;
  return db;
}

function seed(db: DatabaseSync): void {
  const insertInstrument = db.prepare(
    'insert into instruments (id, symbol, name, kind, sector) values (?, ?, ?, ?, ?)',
  );
  const insertHolding = db.prepare(
    'insert into holdings (instrument_id, qty, avg_price, ltp, prev_close) values (?, ?, ?, ?, ?)',
  );
  const insertCategory = db.prepare('insert into categories (id, name, icon) values (?, ?, ?)');
  const insertTxn = db.prepare(`
    insert into transactions (id, txn_at, amount, direction, merchant, category_id, needs_review, recurring, excluded)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertReport = db.prepare(`
    insert into reports (report_date, headline, body_md, duration_s, holdings_as_of) values (?, ?, ?, ?, ?)
  `);
  const insertEpisode = db.prepare(`
    insert into episodes (id, title, subtitle, aired_on, duration_s, kind) values (?, ?, ?, ?, ?, ?)
  `);

  const holdings: [string, string, string, string, number, number, number, number][] = [
    ['RELIANCE', 'RELIANCE', 'Reliance Industries', 'equity', 25, 2400, 2568.4, 2541.1],
    ['INFY', 'INFY', 'Infosys', 'equity', 40, 1450, 1612.75, 1629.3],
    ['TCS', 'TCS', 'Tata Consultancy Services', 'equity', 15, 3600, 3849.2, 3822.6],
    ['HDFCBANK', 'HDFCBANK', 'HDFC Bank', 'equity', 30, 1550, 1618.9, 1611.4],
    ['NIFTYBEES', 'NIFTYBEES', 'Nippon India ETF Nifty BeES', 'etf', 200, 245.1, 262.35, 260.9],
    ['PPFCF', 'PPFCF', 'Parag Parikh Flexi Cap Fund', 'mf', 850.482, 68.21, 74.83, 74.51],
  ];
  for (const [id, symbol, name, kind, qty, avgPrice, ltp, prevClose] of holdings) {
    insertInstrument.run(id, symbol, name, kind, kind === 'equity' ? sectorFor(symbol) : null);
    insertHolding.run(id, qty, avgPrice, ltp, prevClose);
  }

  const categories: [string, string, string][] = [
    ['food', 'Food & Dining', 'utensils-crossed'],
    ['groceries', 'Groceries', 'shopping-basket'],
    ['transport', 'Transport', 'car'],
    ['shopping', 'Shopping', 'shopping-bag'],
    ['bills', 'Bills & Utilities', 'receipt'],
    ['rent', 'Rent & Housing', 'house'],
    ['health', 'Health', 'heart-pulse'],
    ['subs', 'Subscriptions', 'repeat'],
    ['income', 'Income', 'banknote'],
    ['transfers', 'Transfers', 'arrow-left-right'],
    ['uncategorised', 'Uncategorised', 'circle-help'],
  ];
  for (const [id, name, icon] of categories) insertCategory.run(id, name, icon);

  const today = new Date();
  const daysAgo = (n: number, hour = 12, min = 0) => {
    const d = new Date(today);
    d.setDate(d.getDate() - n);
    d.setHours(hour, min, 0, 0);
    return d.toISOString();
  };

  const txns: [number, number, number, string, string, boolean, boolean][] = [
    [0, 8.2 * 60, -449, 'Swiggy', 'food', false, false],
    [0, 7.5 * 60, -1240, 'BigBasket', 'groceries', false, false],
    [1, 21 * 60, -320, 'Zomato', 'food', false, false],
    [1, 9 * 60, -280, 'Uber', 'transport', false, false],
    [2, 19 * 60, -2400, 'Amazon', 'shopping', false, false],
    [3, 10 * 60, -649, 'Netflix', 'subs', false, true],
    [4, 8 * 60, -119, 'Spotify', 'subs', false, true],
    [5, 11 * 60, -2100, 'BESCOM', 'bills', false, true],
    [6, 15 * 60, -1500, 'Cult.fit', 'health', false, true],
    [1, 0, 145000, 'Northlight Studio', 'income', false, false],
    [1, 0, -32000, 'Ashfield Apartments', 'rent', false, true],
    [7, 13 * 60, -18500, 'HDFC Credit Card', 'transfers', false, false],
    [2, 17 * 60, -842, 'Sunrise Hardware', 'uncategorised', true, false],
    [8, 12 * 60, -1180, 'Kindred Books', 'uncategorised', true, false],
    [3, 20 * 60, -560, 'Third Wave Coffee', 'food', false, false],
  ];
  for (const [d, minOffset, amount, merchant, categoryId, needsReview, recurring] of txns) {
    const t = new Date(daysAgo(d));
    t.setMinutes(t.getMinutes() + (minOffset % 60));
    insertTxn.run(
      randomUUID(),
      t.toISOString(),
      amount,
      amount < 0 ? 'debit' : 'credit',
      merchant,
      categoryId,
      needsReview ? 1 : 0,
      recurring ? 1 : 0,
      0,
    );
  }

  insertReport.run(
    today.toISOString().slice(0, 10),
    "Reliance and Infosys carried you today — up ₹8,240 on the day.",
    [
      'Your portfolio closed **up 0.8%** today, adding **₹8,240**. Reliance led the gainers after ' +
        'a strong refining-margin update, and Infosys extended its rally on a large deal win reported ' +
        'this morning. HDFC Bank was roughly flat.\n\n',
      'On the news side, the RBI held the repo rate steady at its policy review, which markets had ' +
        'largely priced in — Bank Nifty barely moved on the announcement. Brent crude eased slightly, ' +
        'a mild tailwind for Reliance\'s refining margins over the coming weeks.\n\n',
      'Spend check: you\'re tracking close to last month\'s pace, with the HDFC card due in 6 days. ' +
        'Two transactions still need a category — worth a look next time you\'re in Activity.',
    ].join(''),
    252,
    today.toISOString().slice(0, 10),
  );

  const episodes: [string, string, string, number, number, string][] = [
    ['e1', "Reliance and Infosys carried you today", 'Daily · played', 0, 252, 'daily'],
    ['e2', 'Rent went out — here\'s what\'s left', 'Daily · played', 1, 175, 'daily'],
    ['e3', 'A quiet week, in six minutes', 'Weekly recap', 6, 380, 'weekly'],
  ];
  for (const [id, title, subtitle, agoDays, duration, kind] of episodes) {
    insertEpisode.run(id, title, subtitle, daysAgo(agoDays), duration, kind);
  }
}

function sectorFor(symbol: string): string {
  const map: Record<string, string> = {
    RELIANCE: 'Energy',
    INFY: 'IT Services',
    TCS: 'IT Services',
    HDFCBANK: 'Banking',
  };
  return map[symbol] ?? 'Other';
}

// ── LLM response cache ──────────────────────────────────────────────────────
// On disk, not in a JS variable — an in-memory cache gets wiped by every dev-
// server restart and every hot-reload of the file that holds it, which made it
// nearly useless during active development and burned through the Gemini free
// tier's daily quota. This survives both. See lib/demo/narrative.ts / podcast.ts.

export interface CachedLLMResult {
  payload: string;
  source: 'gemini' | 'static';
}

export function getCachedLLM(key: string, maxAgeMs: number): CachedLLMResult | null {
  const row = getDb()
    .prepare('select payload, source, created_at from llm_cache where cache_key = ?')
    .get(key) as { payload: string; source: string; created_at: string } | undefined;
  if (!row) return null;
  if (Date.now() - new Date(row.created_at).getTime() > maxAgeMs) return null;
  return { payload: row.payload, source: row.source as 'gemini' | 'static' };
}

export function setCachedLLM(key: string, payload: string, source: 'gemini' | 'static'): void {
  getDb()
    .prepare(
      `insert into llm_cache (cache_key, payload, source, created_at) values (?, ?, ?, ?)
       on conflict(cache_key) do update set payload = excluded.payload, source = excluded.source, created_at = excluded.created_at`,
    )
    .run(key, payload, source, new Date().toISOString());
}

// ── typed reads used by the pages ──────────────────────────────────────────

export interface DemoHolding {
  instrumentId: string;
  symbol: string;
  name: string;
  kind: string;
  sector: string | null;
  qty: number;
  avgPrice: number;
  ltp: number;
  marketValue: number;
  costBasis: number;
  unrealisedPnl: number;
  dayChange: number;
  dayChangePct: number;
}

export function getHoldings(): DemoHolding[] {
  const rows = getDb()
    .prepare(
      `select i.id as instrument_id, i.symbol, i.name, i.kind, i.sector,
              h.qty, h.avg_price, h.ltp, h.prev_close
       from holdings h join instruments i on i.id = h.instrument_id
       order by (h.qty * h.ltp) desc`,
    )
    .all() as Array<{
    instrument_id: string;
    symbol: string;
    name: string;
    kind: string;
    sector: string | null;
    qty: number;
    avg_price: number;
    ltp: number;
    prev_close: number;
  }>;

  return rows.map((r) => {
    const marketValue = r.qty * r.ltp;
    const costBasis = r.qty * r.avg_price;
    const dayChange = r.qty * (r.ltp - r.prev_close);
    return {
      instrumentId: r.instrument_id,
      symbol: r.symbol,
      name: r.name,
      kind: r.kind,
      sector: r.sector,
      qty: r.qty,
      avgPrice: r.avg_price,
      ltp: r.ltp,
      marketValue,
      costBasis,
      unrealisedPnl: marketValue - costBasis,
      dayChange,
      dayChangePct: dayChange / (r.qty * r.prev_close),
    };
  });
}

export function getPortfolioSummary() {
  const holdings = getHoldings();
  const marketValue = holdings.reduce((s, h) => s + h.marketValue, 0);
  const dayChange = holdings.reduce((s, h) => s + h.dayChange, 0);
  const unrealisedPnl = holdings.reduce((s, h) => s + h.unrealisedPnl, 0);
  const prevValue = marketValue - dayChange;
  return {
    holdings,
    marketValue,
    dayChange,
    dayChangePct: prevValue !== 0 ? dayChange / prevValue : 0,
    unrealisedPnl,
    trend: synthTrend(marketValue),
  };
}

/** A plausible-looking 10-day trend ending exactly at today's real value. */
function synthTrend(endValue: number): number[] {
  const ratios = [0.94, 0.965, 0.955, 0.975, 0.97, 0.99, 0.985, 1.005, 0.998];
  return [...ratios.map((r) => Math.round(endValue * r)), Math.round(endValue)];
}

export interface DemoTransaction {
  id: string;
  txnAt: string;
  amount: number;
  direction: 'debit' | 'credit';
  merchant: string;
  category: string | null;
  categoryIcon: string | null;
  needsReview: boolean;
  recurring: boolean;
  // How the money moved (credit_card | upi | imps | neft | pos | atm | transfer).
  // Only the real path sets this; the demo store leaves it undefined.
  channel?: string | null;
  // Source account label ("HDFC ··3333"), shown in the detail sheet. Real path only.
  account?: string | null;
  // Current category id, for the recategorise picker. Real path only.
  categoryId?: string | null;
}

export function getTransactions(): DemoTransaction[] {
  const rows = getDb()
    .prepare(
      `select t.id, t.txn_at, t.amount, t.direction, t.merchant, t.needs_review, t.recurring,
              c.name as category, c.icon as category_icon
       from transactions t left join categories c on c.id = t.category_id
       where t.excluded = 0
       order by t.txn_at desc`,
    )
    .all() as Array<{
    id: string;
    txn_at: string;
    amount: number;
    direction: 'debit' | 'credit';
    merchant: string;
    needs_review: number;
    recurring: number;
    category: string | null;
    category_icon: string | null;
  }>;

  return rows.map((r) => ({
    id: r.id,
    txnAt: r.txn_at,
    amount: r.amount,
    direction: r.direction,
    merchant: r.merchant,
    category: r.category,
    categoryIcon: r.category_icon,
    needsReview: !!r.needs_review,
    recurring: !!r.recurring,
  }));
}

export function getSpendSummary() {
  const txns = getTransactions();
  const spentThisMonth = txns
    .filter((t) => t.direction === 'debit' && sameMonth(t.txnAt))
    .reduce((s, t) => s + Math.abs(t.amount), 0);
  const investedThisMonth = 0; // wired up once SIP/order ingestion exists (Phase 1/2)
  const needsReview = txns.filter((t) => t.needsReview).length;
  return { spentThisMonth, investedThisMonth, needsReview, transactionCount: txns.length };
}

function sameMonth(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
}

export interface DemoReport {
  reportDate: string;
  headline: string;
  bodyMd: string;
  durationS: number;
  holdingsAsOf: string;
}

export function getTodayReport(): DemoReport {
  const row = getDb()
    .prepare('select * from reports order by report_date desc limit 1')
    .get() as {
    report_date: string;
    headline: string;
    body_md: string;
    duration_s: number;
    holdings_as_of: string;
  };
  return {
    reportDate: row.report_date,
    headline: row.headline,
    bodyMd: row.body_md,
    durationS: row.duration_s,
    holdingsAsOf: row.holdings_as_of,
  };
}

export interface DemoEpisode {
  id: string;
  title: string;
  subtitle: string;
  airedOn: string;
  durationS: number;
  kind: string;
}

export function getEpisodes(): DemoEpisode[] {
  const rows = getDb().prepare('select * from episodes order by aired_on desc').all() as Array<{
    id: string;
    title: string;
    subtitle: string;
    aired_on: string;
    duration_s: number;
    kind: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    subtitle: r.subtitle,
    airedOn: r.aired_on,
    durationS: r.duration_s,
    kind: r.kind,
  }));
}
