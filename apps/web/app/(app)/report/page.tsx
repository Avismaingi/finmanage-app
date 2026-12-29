import Link from 'next/link';
import { Play, Sparkles } from 'lucide-react';

import { CategoryBars } from '@/components/ds/category-bars';
import { DataHealth, type AccountCoverage, type HealthSignal } from '@/components/ds/data-health';
import { MonthColumns } from '@/components/ds/month-columns';
import { PeriodPicker } from '@/components/ds/period-picker';
import { ScreenHeader } from '@/components/ds/screen-header';
import { StatPill } from '@/components/ds/stat-pill';
import { getPortfolioSummary } from '@/lib/demo/db';
import { isDemoMode } from '@/lib/demo/mode';
import { getTodayReportNarrative } from '@/lib/demo/narrative';
import { direction, duration, inrCompact, inrWhole, pct, signedInr } from '@/lib/format';
import {
  categoryBreakdown,
  isTransferChannel,
  mapTxnRows,
  monthlySpend,
  TXN_SELECT,
  type TxnRow,
} from '@/lib/spend';
import { createClient } from '@/lib/supabase/server';

/** Resolve ?month= or ?from=&to= to an inclusive window, or null for everything. */
function resolveRange(sp: {
  month?: string;
  from?: string;
  to?: string;
}): { from: string; to: string; label: string } | null {
  if (sp.month && /^\d{4}-\d{2}$/.test(sp.month)) {
    const [y, m] = sp.month.split('-').map(Number);
    return {
      from: `${sp.month}-01`,
      to: new Date(y, m, 0).toISOString().slice(0, 10),
      label: new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
    };
  }
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (sp.from && sp.to && iso.test(sp.from) && iso.test(sp.to)) {
    return { from: sp.from, to: sp.to, label: `${sp.from} → ${sp.to}` };
  }
  return null;
}

export default async function ReportPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; from?: string; to?: string; all?: string }>;
}) {
  const demo = isDemoMode();

  if (demo) {
    const report = await getTodayReportNarrative();
    const portfolio = getPortfolioSummary();
    const maxAbs = Math.max(...portfolio.holdings.map((h) => Math.abs(h.dayChange)), 1);
    const paragraphs = report.bodyMd.split('\n\n').filter(Boolean);

    return (
      <main className="md:mx-auto md:max-w-[760px]">
        <ScreenHeader
          kicker="Report"
          title={new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long' }).format(
            new Date(),
          )}
        />

        <div className="mx-5 mt-4 rounded-[32px] bg-sage-200 p-6 md:mx-0 md:p-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-wider text-sage-900 opacity-75">
              <Sparkles size={14} strokeWidth={2.75} />
              Written for you
            </div>
            <span
              className="tag tag-sage"
              style={
                report.source === 'gemini'
                  ? { background: 'var(--color-accent-2-800)', color: 'var(--color-bg)' }
                  : undefined
              }
              title={
                report.source === 'gemini'
                  ? 'Generated live by Gemini from the mock numbers below'
                  : 'Static preview text — set GEMINI_API_KEY to generate this live'
              }
            >
              {report.source === 'gemini' ? 'Gemini' : 'preview text'}
            </span>
          </div>
          <div className="mt-2.5 flex flex-col gap-3 text-[14.5px] leading-relaxed text-sage-900 md:text-[15.5px]">
            {paragraphs.map((p, i) => (
              <p key={i} dangerouslySetInnerHTML={{ __html: mdBold(p) }} />
            ))}
          </div>
          <Link
            href="/briefing"
            className="btn mt-3.5 bg-sage-800 px-4 py-[9px] text-bg hover:bg-sage-900"
          >
            <Play size={15} fill="currentColor" />
            Hear it · {duration(report.durationS)}
          </Link>
        </div>

        <div className="mt-4 flex gap-[9px] px-5 md:mx-0 md:px-0">
          <StatPill
            label="Portfolio"
            value={inrCompact(portfolio.marketValue)}
            delta={pct(portfolio.dayChangePct)}
            tone={direction(portfolio.dayChange)}
            fill="surface"
          />
          <StatPill
            label="Today"
            value={signedInr(portfolio.dayChange)}
            tone={direction(portfolio.dayChange)}
            fill="surface"
          />
          <StatPill
            label="Unrealised"
            value={signedInr(portfolio.unrealisedPnl)}
            tone={direction(portfolio.unrealisedPnl)}
            fill="surface"
          />
        </div>

        <div className="mt-6 flex items-baseline justify-between px-6 md:px-0">
          <h4 className="text-[17px]">What moved</h4>
          <span className="text-muted text-[11.5px]">today</span>
        </div>
        <div className="mx-6 mt-3 flex flex-col gap-[13px] md:mx-0">
          {portfolio.holdings.map((h) => {
            const dir = direction(h.dayChange);
            const width = Math.max(6, (Math.abs(h.dayChange) / maxAbs) * 100);
            return (
              <div key={h.instrumentId}>
                <div className="mb-[5px] flex justify-between text-[13px] font-semibold">
                  <span>{h.symbol}</span>
                  <span>
                    {signedInr(h.dayChange)}{' '}
                    <span
                      className={
                        dir === 'gain'
                          ? 'font-semibold text-sage-700'
                          : 'font-semibold text-accent-700'
                      }
                    >
                      {pct(h.dayChangePct)}
                    </span>
                  </span>
                </div>
                <div className="h-[11px] rounded-pill bg-neutral-200">
                  <div
                    className={`h-full rounded-pill ${dir === 'gain' ? 'bg-sage-500' : 'bg-accent-400'}`}
                    style={{ width: `${width}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </main>
    );
  }

  // ── real path: where the money goes, and whether the data behind it holds up ──
  const sp = await searchParams;
  const range = resolveRange(sp);
  const supabase = await createClient();

  // Paginated: PostgREST caps a response at max_rows (1000) and this account set is
  // already past it — the same trap that had /cards understating every figure.
  async function pageAll(scoped: boolean): Promise<TxnRow[]> {
    const PAGE = 1000;
    const out: TxnRow[] = [];
    for (let offset = 0; ; offset += PAGE) {
      let q = supabase
        .from('transactions')
        .select(TXN_SELECT)
        .eq('excluded', false)
        .order('txn_at', { ascending: false })
        .range(offset, offset + PAGE - 1);
      if (scoped && range) {
        const toExclusive = new Date(range.to);
        toExclusive.setDate(toExclusive.getDate() + 1);
        q = q.gte('txn_at', range.from).lt('txn_at', toExclusive.toISOString().slice(0, 10));
      }
      const { data, error } = await q;
      if (error) {
        console.error('[report] failed to page transactions:', error);
        break;
      }
      const batch = (data as unknown as TxnRow[]) ?? [];
      out.push(...batch);
      if (batch.length < PAGE) break;
    }
    return out;
  }

  const all = mapTxnRows(await pageAll(false));
  const txns = range ? mapTxnRows(await pageAll(true)) : all;

  const slices = categoryBreakdown(txns);
  const months = monthlySpend(txns);
  const spendTotal = slices.reduce((s, c) => s + c.total, 0);
  const spendCount = slices.reduce((s, c) => s + c.count, 0);
  const moved = txns
    .filter(
      (t) =>
        t.direction === 'debit' && (isTransferChannel(t.channel) || t.category === 'Transfers'),
    )
    .reduce((s, t) => s + Math.abs(t.amount), 0);
  const periodQuery = range ? `?from=${range.from}&to=${range.to}` : '';

  // ── data health, always over the whole history ────────────────────────────
  // Scoping this to the chosen period would defeat it: a missing month is only
  // recognisable against the months either side of it.
  const monthKeys = [...new Set(all.map((t) => t.txnAt.slice(0, 7)))].sort();
  const byAccount = new Map<string, Record<string, number>>();
  for (const t of all) {
    const name = t.account ?? 'Unlinked';
    const row = byAccount.get(name) ?? {};
    const m = t.txnAt.slice(0, 7);
    row[m] = (row[m] ?? 0) + 1;
    byAccount.set(name, row);
  }
  const coverage: AccountCoverage[] = [...byAccount.entries()]
    .map(([name, m]) => ({ name, months: m, firstMonth: Object.keys(m).sort()[0] ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // Both shapes count: no category at all, and the seeded category literally named
  // "Uncategorised". Checking only for null had this tile reading 0 while the bars
  // beside it showed a total — the exact kind of disagreement this page exists to expose.
  const uncategorised = all.filter(
    (t) => t.direction === 'debit' && (!t.category || t.category === 'Uncategorised'),
  );
  const needsReview = all.filter((t) => t.needsReview);
  // Same account, day, direction and amount. A cheap signal, not a verdict — the
  // worker's reconciler owns the real test; this only says "worth a look".
  const seen = new Map<string, number>();
  for (const t of all) {
    seen.set(
      `${t.account}|${t.txnAt.slice(0, 10)}|${t.direction}|${Math.abs(t.amount)}`,
      (seen.get(`${t.account}|${t.txnAt.slice(0, 10)}|${t.direction}|${Math.abs(t.amount)}`) ?? 0) +
        1,
    );
  }
  const dupExtra = [...seen.values()].filter((n) => n > 1).reduce((s, n) => s + n - 1, 0);

  const signals: HealthSignal[] = [
    {
      label: 'Uncategorised',
      count: uncategorised.length,
      amount: uncategorised.reduce((s, t) => s + Math.abs(t.amount), 0),
      detail: 'Spend we could not bin. Recategorise one in Activity and it stops being a guess.',
      href: '/spend',
      tone: uncategorised.length > 0 ? 'attention' : 'ok',
    },
    {
      label: 'Needs review',
      count: needsReview.length,
      detail: 'Flagged as ambiguous during reconciliation rather than decided silently.',
      href: '/spend',
      tone: needsReview.length > 0 ? 'attention' : 'ok',
    },
    {
      label: 'Possible duplicates',
      count: dupExtra,
      detail:
        'Rows sharing an account, day, direction and amount. Some are genuine repeats — worth checking before trusting a total.',
      href: '/spend',
      tone: dupExtra > 0 ? 'attention' : 'ok',
    },
    {
      label: 'Transactions',
      count: all.length,
      detail: `Across ${coverage.length} accounts and ${monthKeys.length} months.`,
      tone: 'ok',
    },
  ];

  return (
    <main className="lg:mx-auto lg:max-w-[1080px]">
      <ScreenHeader kicker="Reports" title={range ? range.label : 'Where your money goes'} />

      <div className="px-5 pt-3 md:px-0">
        <PeriodPicker
          month={sp.month}
          from={sp.from}
          to={sp.to}
          // Reports aggregates rather than listing rows, so the whole history is
          // cheap to show and is the default here — unlike Activity.
          all={sp.all ?? (range ? undefined : '1')}
          basePath="/report"
          loaded={txns.length}
        />
      </div>

      <section className="panel mx-5 mt-4 md:mx-0 lg:p-[22px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="kicker">Spent{range ? '' : ' (all recorded)'}</div>
            <div className="mt-1 font-heading text-[34px] leading-none tabular-nums lg:text-[40px]">
              {inrWhole(spendTotal)}
            </div>
            <p className="text-muted mt-1 text-[11.5px] font-semibold">
              {spendCount} transactions across {slices.length} categories
            </p>
          </div>
          {moved > 0 && (
            <div className="max-w-[260px] sm:text-right">
              <div className="kicker">Moved, not spent</div>
              <div className="mt-1 font-heading text-[20px] leading-none tabular-nums">
                {inrWhole(moved)}
              </div>
              <p className="text-muted mt-1 text-[11px] font-semibold leading-[1.45]">
                Transfers between accounts and person-to-person UPI, kept out of the totals above so
                they cannot masquerade as spending.
              </p>
            </div>
          )}
        </div>

        <div className="mt-6 lg:flex lg:gap-8">
          <div className="lg:w-[46%] lg:flex-none">
            <h4 className="text-[15px]">By category</h4>
            <div className="mt-2">
              <CategoryBars slices={slices} periodQuery={periodQuery} />
            </div>
          </div>
          <div className="mt-7 min-w-0 lg:mt-0 lg:flex-1">
            <h4 className="text-[15px]">Month by month</h4>
            <div className="mt-3">
              <MonthColumns points={months} />
            </div>
          </div>
        </div>
      </section>

      <section className="panel mx-5 mt-5 md:mx-0 lg:p-[22px]">
        <h4 className="text-[15px]">Data health</h4>
        <p className="text-muted mt-1 max-w-[70ch] text-[12px]">
          Every figure here is only as good as what we managed to read out of your email. This shows
          what was actually recorded, so a gap stays visible instead of being quietly averaged away.
        </p>
        <div className="mt-4">
          <DataHealth months={monthKeys} coverage={coverage} signals={signals} />
        </div>
      </section>
    </main>
  );
}

/** Minimal **bold** → <strong> for the demo narrative; the real pipeline emits body_md through a proper renderer. */
function mdBold(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}
