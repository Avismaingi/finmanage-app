/**
 * Shared shaping for real (non-demo) spend rows. The Supabase queries live inline
 * in each page (passing the typed client across a function boundary defeats its
 * embedded-select inference), but the row→view mapping is the same everywhere, so
 * it lives here.
 */
import type { DemoTransaction } from '@/lib/demo/db';
import { prettyMerchant } from '@/lib/format';

/** A transactions row joined to its account, as selected by the spend/dashboard pages. */
export interface TxnRow {
  id: string;
  txn_at: string;
  amount: number;
  direction: 'debit' | 'credit';
  merchant_raw: string;
  needs_review: boolean;
  recurring: boolean;
  channel: string | null;
  category_id: string | null;
  accounts: { display_name: string; kind: string } | null;
  categories: { name: string; icon: string | null } | null;
}

/** Column list for `.select(...)` — keep the two pages in sync. */
export const TXN_SELECT =
  'id, txn_at, amount, direction, merchant_raw, needs_review, recurring, channel, category_id, ' +
  'accounts!inner(display_name, kind), categories(name, icon)';

/**
 * Map DB rows to the shape the shared ActivityList/TransactionRow components take.
 * Amount is signed (debit negative) to match the demo store's convention; the
 * source card fills the secondary line until the categoriser computes categories.
 */
export function mapTxnRows(rows: TxnRow[] | null | undefined): DemoTransaction[] {
  return (rows ?? []).map((r) => ({
    id: r.id,
    txnAt: r.txn_at,
    amount: r.direction === 'debit' ? -Math.abs(Number(r.amount)) : Math.abs(Number(r.amount)),
    direction: r.direction,
    merchant: prettyMerchant(r.merchant_raw),
    // Real category on the row; the source card moves to `account` (shown in the
    // detail sheet) so the row stays uncluttered.
    category: r.categories?.name ?? null,
    categoryIcon: r.categories?.icon ?? null,
    needsReview: r.needs_review,
    recurring: r.recurring,
    channel: r.channel,
    account: r.accounts?.display_name ?? null,
    categoryId: r.category_id,
  }));
}

/** True for a card-spend row (transfers/UPI/IMPS are everything else). */
export function isCardSpend(t: DemoTransaction): boolean {
  return !t.channel || t.channel === 'credit_card';
}

/** Sum of this-calendar-month card-spend debits, in rupees (transfers excluded). */
export function spentThisMonth(transactions: DemoTransaction[], now = new Date()): number {
  return transactions
    .filter((t) => {
      const d = new Date(t.txnAt);
      return (
        t.direction === 'debit' &&
        isCardSpend(t) &&
        d.getMonth() === now.getMonth() &&
        d.getFullYear() === now.getFullYear()
      );
    })
    .reduce((s, t) => s + Math.abs(t.amount), 0);
}

/** Sum of all card-spend debits in the set, in rupees (transfers excluded). */
export function totalSpend(transactions: DemoTransaction[]): number {
  return transactions
    .filter((t) => t.direction === 'debit' && isCardSpend(t))
    .reduce((s, t) => s + Math.abs(t.amount), 0);
}

/**
 * A human label for the span the loaded transactions cover: the current month's
 * name when everything sits inside it, otherwise a "Mon YY – Mon YY" range. Keeps
 * the Activity header honest whether the data is live or a historical backfill.
 */
export function activityRangeLabel(transactions: DemoTransaction[], now = new Date()): string {
  const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long' }).format(now);
  if (transactions.length === 0) return monthName;
  const dates = transactions.map((t) => new Date(t.txnAt));
  const min = new Date(Math.min(...dates.map((d) => d.getTime())));
  const max = new Date(Math.max(...dates.map((d) => d.getTime())));
  const inThisMonth = (d: Date) =>
    d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  if (inThisMonth(min) && inThisMonth(max)) return monthName;
  const fmt = new Intl.DateTimeFormat('en-IN', { month: 'short', year: '2-digit' });
  const lo = fmt.format(min);
  const hi = fmt.format(max);
  return lo === hi ? lo : `${lo} – ${hi}`;
}

/**
 * Days of activity loaded when no period is chosen.
 *
 * Lives here rather than in PeriodPicker because that module is `'use client'`:
 * Next compiles a client module's exports into client references, so a server
 * component importing this constant from there receives undefined, not 90.
 */
export const DEFAULT_WINDOW_DAYS = 90;

/** Channels that move money rather than spend it at a third party. */
const TRANSFER_CHANNELS = new Set(['imps', 'neft', 'transfer']);

/** A row carrying a running balance, as selected by the dashboard/cards queries. */
export interface BalanceRow {
  running_balance: number | string;
  amount: number | string;
  direction: 'debit' | 'credit';
  txn_at: string;
  /** Position in the source statement ledger; null for email alerts. */
  ledger_seq?: number | null;
}

/**
 * The closing balance for an account, given its balance-bearing rows.
 *
 * A statement ledger has no intra-day time, so the newest day's rows all share a
 * `txn_at` (and, being parsed from one PDF, a `created_at` to the second). Simply
 * taking "the first row" therefore picked an arbitrary member of the tie — so
 * an account could show ₹1,50,000 instead of ₹1,20,000, an error that also flowed
 * into net worth.
 *
 * The tie is resolvable from the balances themselves. Each row implies an opening
 * balance (`running_balance` minus its own signed amount), so a row that another
 * row opens on cannot be the last one. In the example above:
 *
 *     Salary   +50,000 → 1,50,000     (1,50,000 is the debit's opening)
 *     Transfer -30,000 → 1,20,000     (nobody opens on this) → closing
 *
 * When the chain is ambiguous — gaps in the ledger leave more than one candidate —
 * fall back to the caller's deterministic ordering rather than guessing.
 *
 * `ledger_seq` short-circuits all of this when present: it records the row's real
 * position in the statement, so the highest one on the day *is* the closing row.
 * The chain logic stays for rows ingested before that column existed, and for
 * email alerts, which carry no sequence.
 */
export function closingBalance(rows: BalanceRow[]): number | null {
  if (rows.length === 0) return null;
  const newest = rows[0].txn_at;
  const tied = rows.filter((r) => r.txn_at === newest);
  if (tied.length === 1) return Number(tied[0].running_balance);

  const sequenced = tied.filter((r) => r.ledger_seq != null);
  if (sequenced.length > 0) {
    const last = sequenced.reduce((a, b) => (Number(a.ledger_seq) >= Number(b.ledger_seq) ? a : b));
    return Number(last.running_balance);
  }

  const opening = (r: BalanceRow) => {
    const signed = r.direction === 'credit' ? Math.abs(Number(r.amount)) : -Math.abs(Number(r.amount));
    return Number(r.running_balance) - signed;
  };
  const openings = tied.map(opening);
  const terminal = tied.filter(
    (r) => !openings.some((o) => Math.abs(o - Number(r.running_balance)) < 0.005),
  );
  return Number((terminal.length === 1 ? terminal[0] : tied[0]).running_balance);
}

export interface DebitSplit {
  /** Outflow to a third party — what "spending" normally means. */
  spent: number;
  /** Money moved out by transfer, whoever the counterparty is. */
  transfersOut: number;
  /** The part of `transfersOut` that landed in another of the user's own accounts. */
  selfTransfers: number;
}

/**
 * Split an account's debits into spending, transfers, and self-transfers.
 *
 * A single "debited" total is misleading on a bank account, because most of what
 * leaves a current account is not spending. A transfer from a salary
 * account to the holder's own second account shows up *again* as UPI spend leaving
 * that one — the same rupees counted twice across two tiles, presented as if both
 * were outflow.
 *
 * `ownRefs` are strings that identify the user's other accounts (last4s, and the
 * account-holder's name), so a transfer to themselves can be named as such rather
 * than inflating either figure silently.
 */
export function splitDebits(
  rows: Array<{ direction: string; amount: number | string; channel?: string | null; merchant?: string | null }>,
  ownRefs: string[] = [],
): DebitSplit {
  const refs = ownRefs.map((r) => r.toLowerCase()).filter((r) => r.length >= 4);
  const split: DebitSplit = { spent: 0, transfersOut: 0, selfTransfers: 0 };

  for (const r of rows) {
    if (r.direction !== 'debit') continue;
    const value = Math.abs(Number(r.amount));
    if (!TRANSFER_CHANNELS.has(r.channel ?? '')) {
      split.spent += value;
      continue;
    }
    split.transfersOut += value;
    const merchant = (r.merchant ?? '').toLowerCase();
    if (merchant && refs.some((ref) => merchant.includes(ref))) split.selfTransfers += value;
  }
  return split;
}

export interface CategorySlice {
  name: string;
  total: number;
  count: number;
  /** Fraction of the period's spend, 0–1. */
  share: number;
}

/**
 * Spend grouped by category, largest first.
 *
 * `transfersAsSpend: false` (the default) drops money that only moved — transfer
 * channels, and anything the categoriser filed under a transfer-ish category.
 * That matters: person-to-person UPI payments are categorised "Transfers" and
 * can be most of the raw debit total. Counting them as spend makes every other category look negligible and flatters nothing.
 */
export function categoryBreakdown(
  txns: DemoTransaction[],
  { transfersAsSpend = false }: { transfersAsSpend?: boolean } = {},
): CategorySlice[] {
  const totals = new Map<string, { total: number; count: number }>();

  for (const t of txns) {
    if (t.direction !== 'debit') continue;
    // A null category and the seeded category named "Uncategorised" are the same
    // fact to a reader; folding them keeps this from splitting into two bars.
    const category = t.category ?? 'Uncategorised';
    if (!transfersAsSpend && (isTransferChannel(t.channel) || category === 'Transfers')) continue;
    const entry = totals.get(category) ?? { total: 0, count: 0 };
    entry.total += Math.abs(t.amount);
    entry.count += 1;
    totals.set(category, entry);
  }

  const grand = [...totals.values()].reduce((s, v) => s + v.total, 0);
  return [...totals.entries()]
    .map(([name, v]) => ({ name, ...v, share: grand > 0 ? v.total / grand : 0 }))
    .sort((a, b) => b.total - a.total);
}

/** True for a channel that moves money rather than spending it. */
export function isTransferChannel(channel: string | null | undefined): boolean {
  return TRANSFER_CHANNELS.has(channel ?? '');
}

export interface MonthPoint {
  /** YYYY-MM */
  month: string;
  total: number;
  count: number;
}

/**
 * Spend per calendar month, oldest first, with empty months filled in.
 *
 * The gaps are the point: a month that reads zero between two busy ones means
 * ingestion missed it, not that nothing was spent. Dropping empty months from the
 * series would hide exactly the failure this is meant to reveal.
 */
export function monthlySpend(
  txns: DemoTransaction[],
  { transfersAsSpend = false }: { transfersAsSpend?: boolean } = {},
): MonthPoint[] {
  const totals = new Map<string, { total: number; count: number }>();

  for (const t of txns) {
    if (t.direction !== 'debit') continue;
    if (!transfersAsSpend && (isTransferChannel(t.channel) || t.category === 'Transfers')) continue;
    const month = t.txnAt.slice(0, 7);
    const entry = totals.get(month) ?? { total: 0, count: 0 };
    entry.total += Math.abs(t.amount);
    entry.count += 1;
    totals.set(month, entry);
  }
  if (totals.size === 0) return [];

  const keys = [...totals.keys()].sort();
  const out: MonthPoint[] = [];
  const [startY, startM] = keys[0].split('-').map(Number);
  const [endY, endM] = keys[keys.length - 1].split('-').map(Number);
  for (let y = startY, m = startM; y < endY || (y === endY && m <= endM); ) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    out.push({ month: key, ...(totals.get(key) ?? { total: 0, count: 0 }) });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}


/**
 * Month-end bank balance, oldest first — a real series, unlike net worth.
 *
 * Net worth cannot be plotted: it needs the *portfolio's* value on each past
 * date, and `holdings_snapshots` only begins when the broker was connected (two
 * days, here). Kite's free tier cannot backfill it either — the same constraint
 * that defers Phase 2b. Bank balances are different: every statement line carries
 * the balance after it, so 14 months of history already exist. Plotting what we
 * have and labelling it honestly beats inventing the curve the mock asked for.
 *
 * Takes the last balance-bearing row of each month, using `ledger_seq` to settle
 * a same-day tie the way `closingBalance` does.
 */
export function monthlyBalance(
  rows: Array<BalanceRow & { account_id?: string }>,
): Array<{ month: string; total: number }> {
  // Per account, per month: the closing row. Summing across accounts only makes
  // sense once each account has been reduced to one figure for the month.
  const perAccountMonth = new Map<string, BalanceRow[]>();
  for (const r of rows) {
    if (r.running_balance === null || r.running_balance === undefined) continue;
    const key = `${r.account_id ?? 'one'}|${r.txn_at.slice(0, 7)}`;
    perAccountMonth.set(key, [...(perAccountMonth.get(key) ?? []), r]);
  }

  const byMonth = new Map<string, Map<string, number>>();
  for (const [key, group] of perAccountMonth) {
    const [account, month] = key.split('|');
    const sorted = [...group].sort((a, b) => (a.txn_at < b.txn_at ? 1 : -1));
    const closing = closingBalance(sorted);
    if (closing === null) continue;
    const row = byMonth.get(month) ?? new Map<string, number>();
    row.set(account, closing);
    byMonth.set(month, row);
  }

  // Carry each account's last known balance forward through months it had no
  // activity — an account with no transactions in March did not drop to zero.
  const months = [...byMonth.keys()].sort();
  const carried = new Map<string, number>();
  return months.map((month) => {
    for (const [account, value] of byMonth.get(month) ?? []) carried.set(account, value);
    return { month, total: [...carried.values()].reduce((s, v) => s + v, 0) };
  });
}
