import { ActivityList } from '@/components/ds/activity-list';
import { PeriodPicker } from '@/components/ds/period-picker';
import { ScreenHeader } from '@/components/ds/screen-header';
import { StatPill } from '@/components/ds/stat-pill';
import { getTransactions } from '@/lib/demo/db';
import { isDemoMode } from '@/lib/demo/mode';
import { inrCompact } from '@/lib/format';
import {
  activityRangeLabel,
  DEFAULT_WINDOW_DAYS,
  isCardSpend,
  mapTxnRows,
  spentThisMonth,
  totalSpend,
  TXN_SELECT,
  type TxnRow,
} from '@/lib/spend';
import { createClient } from '@/lib/supabase/server';

/**
 * Resolve the requested window to an inclusive [from, to], or null for everything.
 *
 * With nothing specified this returns a recent window rather than the whole
 * history. Loading every transaction ever is what made this page slow — and the
 * history only grows — so the default is bounded and widening it is one click in
 * the PeriodPicker. `?all=1` is the explicit opt-out; nothing is unreachable.
 */
function resolveRange(sp: {
  month?: string;
  from?: string;
  to?: string;
  all?: string;
}): { from: string; to: string; label: string; isDefault?: boolean } | null {
  if (sp.all === '1') return null;
  if (sp.month && /^\d{4}-\d{2}$/.test(sp.month)) {
    const [y, m] = sp.month.split('-').map(Number);
    const from = `${sp.month}-01`;
    const to = new Date(y, m, 0).toISOString().slice(0, 10); // last day of month
    const label = new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
    });
    return { from, to, label };
  }
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (sp.from && sp.to && iso.test(sp.from) && iso.test(sp.to)) {
    return { from: sp.from, to: sp.to, label: `${sp.from} → ${sp.to}` };
  }
  const start = new Date();
  start.setDate(start.getDate() - DEFAULT_WINDOW_DAYS);
  return {
    from: start.toISOString().slice(0, 10),
    to: new Date().toISOString().slice(0, 10),
    label: `Last ${DEFAULT_WINDOW_DAYS} days`,
    isDefault: true,
  };
}

export default async function SpendPage({
  searchParams,
}: {
  searchParams: Promise<{
    month?: string;
    from?: string;
    to?: string;
    category?: string;
    all?: string;
  }>;
}) {
  const demo = isDemoMode();
  const monthLabel = new Intl.DateTimeFormat('en-IN', { month: 'long' }).format(new Date());

  if (demo) {
    const transactions = getTransactions();
    return (
      <main className="md:mx-auto md:max-w-[820px]">
        <ScreenHeader kicker="Activity" title={monthLabel} />
        <ActivityList transactions={transactions} />
      </main>
    );
  }

  // ── real (non-demo) path ──────────────────────────────────────────────────
  const sp = await searchParams;
  const range = resolveRange(sp);

  const supabase = await createClient();

  const { data: catRows } = await supabase.from('categories').select('id, name').order('name');
  const categories = (catRows as Array<{ id: string; name: string }>) ?? [];

  // Filter by category id rather than by the joined name: the join is a LEFT join
  // (a row with no category must still appear), and PostgREST can only filter on
  // an embedded table by making it INNER, which would silently drop exactly those
  // rows. "Uncategorised" means either — no category at all, or the seeded
  // category of that name.
  const activeCategory = sp.category?.trim() || null;
  const activeCategoryId = activeCategory
    ? (categories.find((c) => c.name === activeCategory)?.id ?? null)
    : null;
  const categoryUnknown = activeCategory !== null && activeCategoryId === null;

  // Paged: PostgREST caps a response at max_rows (1000) and this history is past
  // it, so a bare .limit(1000) was dropping the oldest rows from every total.
  const PAGE = 1000;
  const rows: TxnRow[] = [];
  if (!categoryUnknown) {
    for (let offset = 0; ; offset += PAGE) {
      let query = supabase
        .from('transactions')
        .select(TXN_SELECT)
        .eq('excluded', false)
        .order('txn_at', { ascending: false })
        .range(offset, offset + PAGE - 1);
      if (range) {
        // to + 1 day so the end date is inclusive of the whole day.
        const toExclusive = new Date(range.to);
        toExclusive.setDate(toExclusive.getDate() + 1);
        query = query
          .gte('txn_at', range.from)
          .lt('txn_at', toExclusive.toISOString().slice(0, 10));
      }
      if (activeCategory === 'Uncategorised') {
        query = activeCategoryId
          ? query.or(`category_id.is.null,category_id.eq.${activeCategoryId}`)
          : query.is('category_id', null);
      } else if (activeCategoryId) {
        query = query.eq('category_id', activeCategoryId);
      }
      const { data, error } = await query;
      if (error) {
        console.error('[spend] failed to page transactions:', error);
        break;
      }
      const batch = (data as unknown as TxnRow[]) ?? [];
      rows.push(...batch);
      if (batch.length < PAGE) break;
    }
  }

  const transactions = mapTxnRows(rows);

  // Which categories to offer inline on a row that needs one. Computed over recent
  // history rather than the visible rows: filtering to "Uncategorised" leaves
  // nothing categorised to learn from, which is exactly when the offer matters.
  const { data: usageRows } = await supabase
    .from('transactions')
    .select('categories(name)')
    .eq('excluded', false)
    .not('category_id', 'is', null)
    .order('txn_at', { ascending: false })
    .limit(500);
  const usage = new Map<string, number>();
  for (const r of (usageRows as unknown as Array<{ categories: { name: string } | null }>) ?? []) {
    const name = r.categories?.name;
    if (!name || name === 'Transfers' || name === 'Uncategorised') continue;
    usage.set(name, (usage.get(name) ?? 0) + 1);
  }
  const suggestedCategories = [...usage.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => categories.find((c) => c.name === name))
    .filter((c): c is { id: string; name: string } => c !== undefined)
    .slice(0, 2);

  const thisMonth = spentThisMonth(transactions);
  // For a chosen window, "spend" is the window's card spend; otherwise fall back to
  // this-month, then to total (for a historical backfill with nothing this month).
  const showThisMonth = !range && thisMonth > 0;
  const headline = range || !showThisMonth ? totalSpend(transactions) : thisMonth;
  const title = range ? range.label : activityRangeLabel(transactions);

  const transfersTotal = transactions
    .filter((t) => t.direction === 'debit' && !isCardSpend(t))
    .reduce((s, t) => s + Math.abs(t.amount), 0);

  return (
    <main className="md:mx-auto md:max-w-[820px]">
      <ScreenHeader kicker={activeCategory ?? 'Activity'} title={title} />
      {range?.isDefault && (
        <p className="text-muted px-6 pt-1 text-[11.5px] md:px-0">
          Showing the last {DEFAULT_WINDOW_DAYS} days by default, so the page stays quick. Widen it
          above — everything on record is still there.
        </p>
      )}
      <div className="px-5 pt-3 md:px-0">
        <PeriodPicker
          month={sp.month}
          from={sp.from}
          to={sp.to}
          all={sp.all}
          loaded={transactions.length}
        />
      </div>

      {transactions.length === 0 ? (
        <div className="mx-5 mt-4 rounded-[24px] border border-dashed border-divider px-5 py-6 md:mx-0">
          <p className="text-muted text-[12.5px]">
            {activeCategory
              ? `Nothing in ${activeCategory}${range ? ' for this period' : ''}.`
              : range
                ? 'No transactions in this period.'
                : "No transactions yet. Connect email in Settings and run a sync — we'll pull your card & bank activity in here."}
          </p>
        </div>
      ) : (
        <>
          <div className="mt-3 flex gap-[10px] overflow-x-auto px-5 md:mx-0 md:px-0">
            <StatPill
              label={showThisMonth ? 'Spent this month' : range ? 'Card spend (period)' : 'Card spend'}
              value={inrCompact(headline)}
            />
            {transfersTotal > 0 && (
              <StatPill label="Transfers" value={inrCompact(transfersTotal)} />
            )}
            <StatPill label="Transactions" value={String(transactions.length)} />
          </div>
          <ActivityList
            transactions={transactions}
            persist
            categories={categories}
            suggestedCategories={suggestedCategories}
            activeCategory={activeCategory}
          />
        </>
      )}
    </main>
  );
}
