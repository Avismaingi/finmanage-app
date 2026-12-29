import Link from 'next/link';
import { Link2, Radio } from 'lucide-react';

import { HoldingRow } from '@/components/ds/holding-row';
import { NewsList, NewsMore, type NewsListItem } from '@/components/ds/news-list';
import { Sparkline } from '@/components/ds/sparkline';
import { StatPill } from '@/components/ds/stat-pill';
import { TransactionRow } from '@/components/ds/transaction-row';
import { getPortfolioSummary, getSpendSummary, getTransactions } from '@/lib/demo/db';
import { isDemoMode, DEMO_USER } from '@/lib/demo/mode';
import { getTodayReportNarrative } from '@/lib/demo/narrative';
import {
  direction,
  inrCompact,
  inrWhole,
  istDate,
  istShort,
  istShortY,
  pct,
  signedInr,
  stalenessLabel,
} from '@/lib/format';
import {
  absoluteReturnPct,
  concentrationFlags,
  summarizeHoldings,
  type RawHoldingRow,
} from '@/lib/portfolio';
import {
  closingBalance,
  mapTxnRows,
  monthlyBalance,
  TXN_SELECT,
  type BalanceRow,
  type TxnRow,
} from '@/lib/spend';
import { createClient } from '@/lib/supabase/server';

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string }>;
}) {
  const demo = isDemoMode();
  const { connected } = await searchParams;

  if (demo) {
    const portfolio = getPortfolioSummary();
    const spend = getSpendSummary();
    const report = await getTodayReportNarrative();
    const recent = getTransactions().slice(0, 4);

    return (
      <main className="md:max-w-[1100px]">
        <div className="flex items-center justify-between px-6 pt-4 md:px-0">
          <div>
            <p className="kicker">{istDate(new Date())}</p>
            <h1 className="mt-0.5 text-[23px] md:text-[28px]">Morning, {DEMO_USER.name}</h1>
          </div>
          <Link
            href="/settings"
            className="grid h-[42px] w-[42px] place-items-center rounded-pill bg-sage-300 font-bold text-sage-900"
          >
            {DEMO_USER.name.slice(0, 2).toUpperCase()}
          </Link>
        </div>

        <div className="md:mt-6 md:grid md:grid-cols-[1fr_360px] md:items-start md:gap-8">
          {/* main column */}
          <div>
            <section className="mx-5 mt-5 rounded-[32px] bg-surface px-6 pb-5 pt-6 md:mx-0 md:mt-0 md:px-8 md:pb-7 md:pt-8">
              <div className="text-[12.5px] text-muted">Portfolio value</div>
              <div className="mt-1 font-heading text-[44px] leading-none tracking-tight md:text-[56px]">
                {inrWhole(portfolio.marketValue).replace(/\.00$/, '')}
              </div>
              <div className="mt-2 flex items-center gap-[7px]">
                <span
                  className={`tag ${direction(portfolio.dayChange) === 'gain' ? 'tag-sage' : 'tag-accent'}`}
                >
                  {direction(portfolio.dayChange) === 'gain' ? '↑' : '↓'}{' '}
                  {signedInr(portfolio.dayChange)} today
                </span>
                <span className="text-muted text-[11.5px]">{pct(portfolio.dayChangePct)}</span>
              </div>
              <div className="mt-[18px] md:mt-6 md:max-w-[520px]">
                <Sparkline points={portfolio.trend} />
              </div>
            </section>

            <div className="mt-4 flex gap-[10px] px-5 md:mx-0 md:px-0">
              <StatPill
                label="Spent this month"
                value={inrCompact(spend.spentThisMonth)}
              />
              <StatPill
                label="Needs review"
                value={String(spend.needsReview)}
                delta={spend.needsReview > 0 ? 'tap Activity' : 'all clear'}
                tone={spend.needsReview > 0 ? 'loss' : 'gain'}
              />
            </div>

            <div className="hidden md:mt-8 md:block">
              <div className="flex items-baseline justify-between">
                <h4 className="text-[17px]">Recent activity</h4>
                <Link href="/spend" className="text-[12px] font-semibold text-accent-700">
                  See all
                </Link>
              </div>
              <div className="mt-2 flex flex-col gap-0.5">
                {recent.map((t) => (
                  <TransactionRow key={t.id} txn={t} />
                ))}
              </div>
            </div>
          </div>

          {/* aside column (desktop) — same content reflows under the fold on mobile */}
          <div>
            <div className="mt-6 flex items-baseline justify-between px-6 md:mt-0 md:px-0">
              <h3 className="text-[17px]">Today&apos;s briefing</h3>
              <Link href="/briefing" className="text-[12px] font-semibold text-accent-700">
                Listen
              </Link>
            </div>
            <Link
              href="/briefing"
              className="on-accent mx-5 mt-2 block rounded-[28px] bg-accent px-5 py-5 transition-opacity hover:opacity-95 md:mx-0"
            >
              <p className="kicker">New episode</p>
              <p className="mt-1 font-heading text-[18px] leading-tight">{report.headline}</p>
            </Link>

            <div className="mt-6 flex items-baseline justify-between px-6 md:hidden">
              <h4 className="text-[17px]">Recent activity</h4>
              <Link href="/spend" className="text-[12px] font-semibold text-accent-700">
                See all
              </Link>
            </div>
            <div className="mx-3 mt-1 flex flex-col gap-0.5 md:hidden">
              {recent.map((t) => (
                <TransactionRow key={t.id} txn={t} />
              ))}
            </div>
          </div>
        </div>
      </main>
    );
  }

  // ── real (non-demo) path ────────────────────────────────────────────────
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: accountRaw } = await supabase
    .from('accounts')
    .select('id, display_name, status')
    .eq('vendor', 'zerodha')
    .limit(1)
    .maybeSingle();
  const account = accountRaw as { id: string; display_name: string; status: string } | null;

  const hasAccounts = account !== null;
  const isStale = account?.status === 'stale';
  const greetingName = account?.display_name?.split(' ')[0] ?? user?.email?.split('@')[0] ?? 'there';
  const kiteLoginUrl = `https://kite.zerodha.com/connect/login?api_key=${process.env.KITE_API_KEY}&v=3`;

  // Inlined rather than extracted to a helper — passing this specific Supabase client
  // type across a function boundary defeats its own embedded-select type inference
  // (a known @supabase/ssr rough edge). RLS already scopes every query below to the
  // caller's own accounts; no explicit user_id filter needed.
  let portfolio: ReturnType<typeof summarizeHoldings> | null = null;
  let sips: Array<{ name: string; amount: number; next_instalment: string | null }> = [];
  let cash: number | null = null;
  if (hasAccounts) {
    const { data: latestRaw } = await supabase
      .from('holdings_snapshots')
      .select('as_of_date')
      .order('as_of_date', { ascending: false })
      .limit(1)
      .maybeSingle();
    const latest = latestRaw as { as_of_date: string } | null;

    if (latest) {
      const { data, error } = await supabase
        .from('holdings_snapshots')
        .select(
          'instrument_id, qty, avg_price, ltp, market_value, unrealised_pnl, day_change, instruments(symbol, name, kind)',
        )
        .eq('as_of_date', latest.as_of_date);
      if (error) console.error('[dashboard] failed to load holdings_snapshots:', error);
      portfolio = summarizeHoldings((data as unknown as RawHoldingRow[]) ?? [], latest.as_of_date);
    } else {
      portfolio = summarizeHoldings([], null);
    }

    const { data: sipRows } = await supabase
      .from('sips')
      .select('name, amount, next_instalment')
      .eq('status', 'ACTIVE')
      .order('amount', { ascending: false });
    sips = (sipRows as typeof sips) ?? [];

    const { data: cashRow } = await supabase
      .from('cash_balances')
      .select('amount')
      .order('as_of_date', { ascending: false })
      .limit(1)
      .maybeSingle();
    cash = cashRow ? Number((cashRow as { amount: number }).amount) : null;
  }

  // Spend is independent of a broker link — a user may connect email only. RLS
  // scopes this to their own accounts.
  const { data: txnRows } = await supabase
    .from('transactions')
    .select(TXN_SELECT)
    .eq('excluded', false)
    .order('txn_at', { ascending: false })
    .limit(6);
  const recent = mapTxnRows(txnRows as unknown as TxnRow[]);
  const hasSpend = recent.length > 0;

  // Bank balances (latest running balance per bank account) → net worth.
  // A statement ledger carries no intra-day time, so several rows share a
  // txn_at — and rows parsed from one PDF share a created_at to the second too.
  // Ordering by txn_at alone left the "latest balance" to an unstable sort, and
  // this screen and /cards picked different rows for the same account (they
  // disagreed by a whole transaction on HDFC A/c). Sorting by id last makes the
  // choice deterministic so the two screens always agree.
  //
  // KNOWN LIMIT: deterministic is not the same as correct. Which row holds a
  // day's *closing* balance can't be recovered without an explicit ledger
  // sequence, which we don't store. On a tie we may show
  // an intra-day balance rather than the day's last.
  const { data: bankBalRows } = await supabase
    .from('transactions')
    .select(
      'account_id, running_balance, amount, direction, txn_at, ledger_seq, accounts!inner(kind)',
    )
    .eq('accounts.kind', 'bank')
    .not('running_balance', 'is', null)
    .order('txn_at', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    // Enough to reach back over the whole balance history, not just the latest
    // row per account — the series below needs every month, and PostgREST caps a
    // response at max_rows (1000) anyway.
    .limit(1000);
  // Group per account, then let closingBalance resolve the newest day's tie by
  // chaining the balances — picking an arbitrary tied row overstated the
  // account by any transfer that settled after that day's salary credit.
  const byAccount = new Map<string, Array<BalanceRow & { account_id: string }>>();
  for (const r of (bankBalRows as unknown as Array<
    BalanceRow & { account_id: string }
  >) ?? []) {
    const list = byAccount.get(r.account_id) ?? [];
    list.push(r);
    byAccount.set(r.account_id, list);
  }
  const latestBankBal = new Map<string, number>();
  const bankBalAsOf = new Map<string, string>();
  for (const [accountId, rows] of byAccount) {
    const bal = closingBalance(rows);
    if (bal === null) continue;
    latestBankBal.set(accountId, bal);
    bankBalAsOf.set(accountId, rows[0].txn_at);
  }
  const bankBalance = [...latestBankBal.values()].reduce((s, v) => s + v, 0);

  // A real series, unlike net worth: every statement line carries the balance
  // after it, so the months exist. Net worth would need the portfolio's value on
  // each past date, which the broker cannot backfill — see lib/spend.ts.
  const balanceSeries = monthlyBalance(
    (bankBalRows as unknown as Array<BalanceRow & { account_id: string }>) ?? [],
  ).map((p) => p.total);

  // Card dues (latest statement per credit card) → total due + nearest due date.
  // `desc` sorts NULLs first in Postgres, so a statement with no period_end
  // would otherwise pose as the newest one for its card.
  const { data: dueRows } = await supabase
    .from('card_statements')
    .select('account_id, total_due, due_date, period_end, accounts!inner(kind)')
    .eq('accounts.kind', 'credit_card')
    .order('period_end', { ascending: false, nullsFirst: false });
  const latestDue = new Map<string, { total: number; due: string | null; stale: boolean }>();
  for (const r of (dueRows as unknown as Array<{
    account_id: string;
    total_due: number | null;
    due_date: string | null;
    period_end: string | null;
  }>) ?? []) {
    if (!latestDue.has(r.account_id)) {
      latestDue.set(r.account_id, {
        total: Number(r.total_due ?? 0),
        due: r.due_date,
        // A months-old statement means ingestion stopped for that card, not that
        // the balance is outstanding — don't bank it as money owed today.
        stale: r.period_end ? stalenessLabel(r.period_end) !== null : true,
      });
    }
  }
  const currentDues = [...latestDue.values()].filter((v) => !v.stale && v.total > 0);
  const staleDueCards = [...latestDue.values()].filter((v) => v.stale && v.total > 0).length;
  const duesTotal = currentDues.reduce((s, v) => s + v.total, 0);
  // The *nearest* due date, not the furthest — this was `.sort().at(-1)`, which
  // is the maximum, and only ever looked right by accident.
  const nearestDue =
    currentDues
      .map((v) => v.due)
      .filter((d): d is string => !!d)
      .sort()[0] ?? null;

  // Card spend this calendar month.
  const now = new Date();
  const { data: monthRows } = await supabase
    .from('transactions')
    .select('amount, direction, channel')
    .eq('excluded', false)
    .gte('txn_at', new Date(now.getFullYear(), now.getMonth(), 1).toISOString());
  const spentMonth = (
    (monthRows as unknown as Array<{ amount: number; direction: string; channel: string | null }>) ??
    []
  )
    .filter((t) => t.direction === 'debit' && (!t.channel || t.channel === 'credit_card'))
    .reduce((s, t) => s + Math.abs(Number(t.amount)), 0);

  // Hand-entered assets (PPF, FDs, gold). Without these, net worth silently
  // valued at zero whatever no API and no mailbox can report — often the largest,
  // dullest part of the balance sheet.
  const { data: manualRows } = await supabase
    .from('manual_assets')
    .select('label, kind, amount, as_of_date');
  const manualAssets =
    (manualRows as Array<{ label: string; kind: string; amount: number; as_of_date: string }>) ?? [];
  const manualTotal = manualAssets.reduce((s, a) => s + Number(a.amount), 0);

  const portfolioValue = portfolio?.marketValue ?? 0;
  const netWorth = portfolioValue + bankBalance + manualTotal;

  // Allocation segments for the net-worth bar (value + colour).
  const alloc: Array<{ label: string; value: number; color: string }> = [];
  if (portfolio) {
    const palette = ['var(--color-accent-2)', 'var(--color-accent)', 'var(--color-neutral-500)'];
    portfolio.groups.forEach((g, i) => {
      if (g.marketValue > 0) alloc.push({ label: g.label, value: g.marketValue, color: palette[i % palette.length] });
    });
  }
  if (bankBalance > 0) alloc.push({ label: 'Bank', value: bankBalance, color: 'var(--color-neutral-400)' });
  if (manualTotal > 0)
    alloc.push({ label: 'PPF / FD', value: manualTotal, color: 'var(--color-neutral-600)' });
  const allocTotal = alloc.reduce((s, a) => s + a.value, 0) || 1;

  // Attention rail: how many transactions need review, and named bank balances.
  const { count: reviewCount } = await supabase
    .from('transactions')
    .select('*', { count: 'exact', head: true })
    .eq('needs_review', true)
    .eq('excluded', false);
  const { data: bankAcctRows } = await supabase
    .from('accounts')
    .select('id, display_name')
    .eq('kind', 'bank');
  const bankList = ((bankAcctRows as Array<{ id: string; display_name: string }>) ?? [])
    .map((b) => {
      const asOf = bankBalAsOf.get(b.id);
      return {
        name: b.display_name,
        balance: latestBankBal.get(b.id) ?? null,
        stale: asOf ? stalenessLabel(asOf) : null,
      };
    })
    .filter((b): b is { name: string; balance: number; stale: string | null } => b.balance !== null)
    .sort((a, b) => b.balance - a.balance);

  // News about what you hold, for the attention rail. Matches carry their reason,
  // so the rail can show why an item is there instead of asserting relevance.
  const { data: railNewsRaw } = await supabase
    .from('news_matches')
    .select('kind, reason, news_items(id, source, url, title, published_at)')
    .limit(200);
  const railNews: NewsListItem[] = (
    (railNewsRaw as unknown as Array<{
      kind: 'name' | 'theme';
      reason: string;
      news_items: {
        id: string;
        source: string;
        url: string;
        title: string;
        published_at: string;
      } | null;
    }>) ?? []
  )
    .filter((r) => r.news_items !== null)
    .map((r) => ({ ...r.news_items!, reason: r.reason, kind: r.kind }))
    .sort((a, b) => (a.published_at < b.published_at ? 1 : -1))
    // One row per article: a market-wide story can match several holdings, and
    // three copies of one headline is not three pieces of news.
    .filter((item, i, all) => all.findIndex((o) => o.id === item.id) === i)
    .slice(0, 4);

  const nextSip = [...sips]
    .filter((s) => s.next_instalment)
    .sort((a, b) => (a.next_instalment! < b.next_instalment! ? -1 : 1))[0]?.next_instalment;

  const sipTotal = sips.reduce((sum, s) => sum + Number(s.amount), 0);
  const flags = portfolio ? concentrationFlags(portfolio) : [];
  const totalReturn = portfolio ? absoluteReturnPct(portfolio) : 0;
  void totalReturn;

  return (
    /* 2a Home: main column (hero + tiles side by side, then the activity panel)
       with the attention rail as a third, full-height column at ≥1024. */
    <main className="lg:flex lg:items-start">
      <div className="flex min-w-0 flex-1 flex-col md:gap-[18px] lg:mx-auto lg:max-w-[1080px]">
        <header className="flex items-center justify-between px-6 pt-4 md:px-0 md:pt-0">
          <div>
            <p className="kicker md:hidden">{istDate(new Date())}</p>
            <h1 className="mt-0.5 text-[23px] md:mt-0 lg:text-[26px]">Morning, {greetingName}</h1>
          </div>
          {/* Desktop puts the date opposite the greeting; the avatar lives in the rail. */}
          <p className="text-muted hidden text-[12.5px] font-semibold md:block">
            {istDate(new Date())}
          </p>
          <Link
            href="/settings"
            className="grid h-[42px] w-[42px] place-items-center rounded-pill bg-sage-300 font-bold text-sage-900 md:hidden"
          >
            {greetingName.slice(0, 2).toUpperCase()}
          </Link>
        </header>

      {connected === 'zerodha' && !isStale && (
        <div className="mx-5 mt-4 rounded-[20px] bg-sage-200 px-4 py-3 text-[13px] font-semibold text-sage-900 md:mx-0">
          Zerodha connected — {portfolio?.holdings.length ?? 0} holdings synced.
        </div>
      )}

      {isStale && (
        <div className="mx-5 mt-4 flex flex-col gap-2 rounded-[20px] bg-accent-100 px-4 py-3 md:mx-0 md:flex-row md:items-center md:justify-between">
          <span className="text-[13px] font-semibold text-accent-800">
            Zerodha session expired — reconnect to refresh. Your last snapshot still shows below.
          </span>
          <a href={kiteLoginUrl} className="btn btn-primary flex-none">
            Reconnect
          </a>
        </div>
      )}

        <div className="lg:flex lg:items-stretch lg:gap-4">
          {netWorth > 0 ? (
            <section className="mx-5 mt-5 rounded-[32px] bg-surface px-6 pb-5 pt-6 md:mx-0 md:mt-0 md:px-8 lg:flex-[1.5]">
              <div className="kicker">Net worth</div>
              <div className="mt-1 flex flex-wrap items-end gap-x-4 gap-y-1">
                <span className="font-heading text-[40px] leading-none tracking-tight tabular-nums md:text-[52px]">
                  {inrWhole(netWorth).replace(/\.00$/, '')}
                </span>
                {portfolio?.dayChangeKnown && (
                  <span className="mb-1 inline-flex items-center gap-2 text-[12.5px] font-semibold text-sage-800">
                    <span
                      className={`tag ${direction(portfolio.dayChange) === 'gain' ? 'tag-sage' : 'tag-accent'}`}
                    >
                      {direction(portfolio.dayChange) === 'gain' ? '▲' : '▼'}{' '}
                      {signedInr(portfolio.dayChange)}
                    </span>
                    {pct(portfolio.dayChange / (portfolioValue - portfolio.dayChange || 1))} today
                  </span>
                )}
              </div>

              {alloc.length > 0 && (
                <>
                  <div className="mt-4 flex h-2 gap-[3px] overflow-hidden rounded-pill">
                    {alloc.map((a) => (
                      <div key={a.label} style={{ flexGrow: a.value / allocTotal, background: a.color }} />
                    ))}
                  </div>
                  <div className="text-muted mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] font-semibold">
                    {alloc.map((a) => (
                      <span key={a.label}>
                        {a.label} {inrCompact(a.value)}
                      </span>
                    ))}
                  </div>
                </>
              )}
              {portfolio?.asOfDate && (
                <div className="text-muted mt-2 text-[11px]">as of {istShortY(portfolio.asOfDate)}</div>
              )}
              {flags.length > 0 && (
                <div className="mt-3 rounded-[18px] bg-accent-100 px-3 py-2 text-[11.5px] text-accent-800">
                  <span className="font-semibold">Concentration:</span>{' '}
                  {flags.map((f) => `${f.symbol} is ${Math.round(f.weightPct)}%`).join(', ')} of your
                  portfolio.
                </div>
              )}
            </section>
          ) : (
            <section className="mx-5 mt-5 rounded-[32px] bg-surface px-6 py-7 md:mx-0 md:mt-0 lg:flex-[1.5]">
              <div className="grid h-11 w-11 place-items-center rounded-pill bg-accent-200 text-accent-800">
                <Link2 size={20} strokeWidth={2.75} />
              </div>
              <h2 className="mt-3 text-[20px]">Connect an account</h2>
              <p className="text-muted mt-1 text-sm">
                Link Zerodha to see your holdings, then give email access for credit-card spend.
              </p>
              <a href={kiteLoginUrl} className="btn btn-primary btn-block mt-3 md:inline-flex md:w-auto">
                Connect Zerodha
              </a>
            </section>
          )}

          {/* Warm Ledger tiles — spent this month + card dues */}
          {(hasSpend || duesTotal > 0) && (
            <div className="mt-4 flex gap-[11px] px-5 md:mx-0 md:px-0 lg:mt-0 lg:w-0 lg:flex-1 lg:flex-col lg:gap-4">
              <div className="flex-1 rounded-[24px] border border-divider bg-card px-4 py-4 lg:px-5 lg:py-[18px]">
                <div className="kicker">Spent in {istShort(new Date()).split(' ')[1]}</div>
                <div className="mt-1.5 font-heading text-[22px] leading-none tabular-nums">
                  {inrWhole(spentMonth).replace(/\.00$/, '')}
                </div>
              </div>
              {duesTotal > 0 && (
                <div className="flex-1 rounded-[24px] bg-accent-200 px-4 py-4 lg:px-5 lg:py-[18px]">
                  <div className="kicker kicker-accent">Card dues</div>
                  <div className="mt-1.5 font-heading text-[22px] leading-none tabular-nums text-accent-900">
                    {inrWhole(duesTotal).replace(/\.00$/, '')}
                  </div>
                  {nearestDue && (
                    <span className="tag mt-2 bg-card text-accent-700">
                      Due {istShortY(nearestDue)}
                    </span>
                  )}
                  {staleDueCards > 0 && (
                    <div className="mt-1.5 text-[10.5px] font-semibold text-accent-800">
                      +{staleDueCards} card{staleDueCards === 1 ? '' : 's'} with no recent statement
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

          {/* Recent activity — a bordered reading panel in the main column (1a) */}
        {hasSpend && (
          <section className="mx-5 mt-4 rounded-[28px] border border-divider bg-card px-5 pb-3 pt-4 md:mx-0 md:mt-0 lg:min-h-0 lg:flex-1 lg:px-[22px] lg:pt-[18px]">
            <div className="flex items-baseline justify-between gap-3">
              <h4 className="text-[17px] lg:text-[18px]">Recent activity</h4>
              <div className="flex items-center gap-[7px]">
                {(reviewCount ?? 0) > 0 && (
                  <Link href="/spend" className="tag tag-accent">
                    Review · {reviewCount}
                  </Link>
                )}
                <Link href="/spend" className="text-[12px] font-semibold text-accent-700">
                  See all
                </Link>
              </div>
            </div>
            <div className="mt-1 flex flex-col lg:mt-2">
              {recent.slice(0, 6).map((t) => (
                <TransactionRow key={t.id} txn={t} ledger />
              ))}
            </div>
          </section>
        )}

          {hasAccounts && portfolio && portfolio.groups.length > 0 && (
            <>
              {portfolio.groups.map((group) => (
                <section key={group.kind} className="mt-6">
                  <div className="flex items-baseline justify-between px-6 md:px-0">
                    <h4 className="text-[17px]">{group.label}</h4>
                    <span className="text-muted text-[11.5px]">
                      {group.holdings.length} · {inrCompact(group.marketValue)}
                    </span>
                  </div>
                  <div className="mx-3 mt-1 flex flex-col gap-0.5 md:mx-0">
                    {group.holdings.map((h) => (
                      <HoldingRow key={h.instrumentId} holding={h} />
                    ))}
                  </div>
                </section>
              ))}
            </>
          )}

          {/* Nothing connected at all — nudge the two data sources. */}
          {!hasAccounts && !hasSpend && duesTotal === 0 && (
            <div className="mt-4 flex gap-[10px] px-5 md:mx-0 md:px-0">
              <StatPill label="Spent this month" value="₹—" delta="connect email" />
              <StatPill label="Invested" value="₹—" delta="connect Zerodha" />
            </div>
          )}
        </div>

      {/* Attention rail (2a) — briefing, what needs you, balances, next SIP.
          A sticky full-height column: it holds still while the main column
          scrolls, and negative margins bleed it to the top/right window edges.
          Below lg it just reflows under the main content. */}
      <aside className="mx-5 mt-6 flex flex-col gap-4 md:mx-0 md:mt-6 lg:sticky lg:top-0 lg:-mr-7 lg:-mt-6 lg:ml-7 lg:h-dvh lg:w-[284px] lg:flex-none lg:overflow-y-auto lg:border-l lg:border-divider lg:bg-neutral-100 lg:px-5 lg:py-6">
          {/* Morning briefing */}
          <Link
            href="/briefing"
            className="on-dark flex items-center gap-3 rounded-[26px] bg-text px-5 py-4 transition-opacity hover:opacity-95"
          >
            <span className="grid h-11 w-11 flex-none place-items-center rounded-pill bg-accent">
              <Radio size={20} strokeWidth={2.75} className="text-bg" />
            </span>
            <span className="min-w-0">
              <span className="block font-heading text-[16px] leading-tight">Morning briefing</span>
              <span className="text-muted text-[11.5px] font-semibold">
                Your daily audio recap — live in Phase 5
              </span>
            </span>
          </Link>

          {/* Needs you */}
          {(reviewCount ?? 0) > 0 && (
            <div className="rounded-[26px] bg-accent-200 px-5 py-4">
              <div className="kicker kicker-accent">Needs you</div>
              <div className="mt-1 font-heading text-[20px] text-accent-900">
                {reviewCount} to review
              </div>
              <p className="mt-1 text-[11.5px] font-semibold text-accent-800">
                Transactions we couldn&apos;t categorise with confidence.
              </p>
              <Link href="/spend" className="btn btn-primary mt-3 w-full">
                Start reviewing
              </Link>
            </div>
          )}

          {/* In the news */}
          {railNews.length > 0 && (
            <div className="rounded-[26px] border border-divider bg-card px-5 py-4">
              <div className="flex items-baseline justify-between gap-3">
                <div className="kicker">In the news</div>
                <NewsMore />
              </div>
              <div className="mt-2.5">
                <NewsList items={railNews} />
              </div>
            </div>
          )}

          {/* Balances */}
          {bankList.length > 0 && (
            <div className="rounded-[26px] border border-divider bg-card px-5 py-4">
              <div className="kicker">Balances</div>
              <div className="mt-1 font-heading text-[22px] tabular-nums">
                {inrWhole(bankBalance).replace(/\.00$/, '')}
              </div>
              {balanceSeries.length > 2 && (
                <div className="mt-2">
                  <Sparkline points={balanceSeries} stroke="var(--color-accent-2)" height={34} />
                  <p className="text-muted mt-1 text-[10.5px] font-semibold">
                    Across {balanceSeries.length} months of statements
                  </p>
                </div>
              )}
              <div className="mt-2 flex flex-col gap-1.5">
                {bankList.slice(0, 5).map((b) => (
                  <div key={b.name} className="flex justify-between text-[12.5px] font-semibold">
                    <span className="text-muted truncate pr-2">
                      {b.name}
                      {b.stale && (
                        <span className="ml-1 text-[10.5px] text-accent-700">· {b.stale}</span>
                      )}
                    </span>
                    <span className="tabular-nums">{inrWhole(b.balance)}</span>
                  </div>
                ))}
                {cash !== null && (
                  <div className="flex justify-between text-[12.5px] font-semibold">
                    <span className="text-muted">Zerodha cash</span>
                    <span className="tabular-nums">{inrWhole(cash)}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Upcoming SIPs */}
          {sips.length > 0 && (
            <div className="rounded-[26px] bg-sage-200 px-5 py-4 lg:mt-auto">
              <div className="flex items-baseline justify-between">
                <div className="kicker kicker-sage">Next SIP</div>
                <span className="text-[11px] font-semibold text-sage-800">
                  {inrCompact(sipTotal)}/mo · {sips.length}
                </span>
              </div>
              <div className="mt-1 font-heading text-[18px] text-sage-900">
                {inrWhole(sipTotal).replace(/\.00$/, '')}
                {nextSip && (
                  <span className="text-[12px] font-semibold text-sage-800"> on {istShortY(nextSip)}</span>
                )}
              </div>
              <div className="mt-2 flex flex-col gap-1">
                {sips.slice(0, 4).map((s) => (
                  <div key={s.name} className="flex justify-between text-[12px] font-semibold text-sage-900">
                    <span className="truncate pr-2">{s.name}</span>
                    <span className="tabular-nums">{inrWhole(Number(s.amount))}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
      </aside>
    </main>
  );
}
