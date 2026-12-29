'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  CalendarDays,
  CheckCheck,
  ChevronRight,
  EyeOff,
  Flag,
  Inbox,
  Repeat,
  Tag,
  X,
} from 'lucide-react';

import type { DemoTransaction } from '@/lib/demo/db';
import { inrWhole, istShortY } from '@/lib/format';
import { cn } from '@/lib/utils';

import { EmptyState } from './empty-state';
import { TransactionRow } from './transaction-row';

type Filter = 'all' | 'card' | 'transfers' | 'review' | 'recurring';
type GroupBy = 'date' | 'category';

/**
 * Rows rendered before "Show more" takes over, and rows rendered inside one
 * expanded category.
 *
 * Totals and group subtotals are always computed over *every* row in the window —
 * only the DOM is capped. Trimming the data instead would make the figures lie,
 * which is the opposite of the point.
 */
const PAGE_ROWS = 150;
const ROWS_PER_CATEGORY = 40;

export interface CategoryOption {
  id: string;
  name: string;
}

const isTransfer = (t: DemoTransaction) => !!t.channel && t.channel !== 'credit_card';

export function ActivityList({
  transactions,
  persist = false,
  categories = [],
  suggestedCategories = [],
  activeCategory = null,
}: {
  transactions: DemoTransaction[];
  /** When true, the detail-sheet actions write to the DB; otherwise they just toast (demo). */
  persist?: boolean;
  categories?: CategoryOption[];
  /** Offered inline on rows that need a category; computed server-side over all
   *  history, since a view filtered to "Uncategorised" has nothing to learn from. */
  suggestedCategories?: CategoryOption[];
  /** Category the server filtered by, shown as a removable chip. */
  activeCategory?: string | null;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [filter, setFilter] = useState<Filter>('all');
  // A view preference, not a filter — it changes how the same rows are arranged,
  // so it stays client-side rather than in the URL alongside the real filters.
  const [groupBy, setGroupBy] = useState<GroupBy>('date');
  const [shown, setShown] = useState(PAGE_ROWS);
  const [selected, setSelected] = useState<DemoTransaction | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const toastTimer = useRef<number | undefined>(undefined);
  const firstActionRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!selected) return;
    firstActionRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  useEffect(() => {
    // Reset transient sheet state whenever a different txn is opened.
    setPicking(false);
  }, [selected]);

  useEffect(() => {
    setShown(PAGE_ROWS);
  }, [filter, groupBy, transactions]);

  const reviewCount = useMemo(() => transactions.filter((t) => t.needsReview).length, [transactions]);

  const suggestions = suggestedCategories;

  /** Apply a category straight from a row, without opening the sheet. */
  async function categorise(txn: DemoTransaction, category: CategoryOption) {
    if (!persist) {
      showToast(`Moved to ${category.name}`);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/transactions/${txn.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category_id: category.id, needs_review: false }),
      });
      if (!res.ok) throw new Error();
      const { alsoUpdated = 0 } = (await res.json().catch(() => ({}))) as { alsoUpdated?: number };
      showToast(
        alsoUpdated > 0
          ? `Moved to ${category.name} · ${alsoUpdated} more like it updated`
          : `Moved to ${category.name}`,
      );
      router.refresh();
    } catch {
      showToast('Could not save — try again.');
    } finally {
      setBusy(false);
    }
  }
  const hasTransfers = useMemo(() => transactions.some(isTransfer), [transactions]);

  const filtered = useMemo(() => {
    if (filter === 'card') return transactions.filter((t) => !isTransfer(t));
    if (filter === 'transfers') return transactions.filter(isTransfer);
    if (filter === 'review') return transactions.filter((t) => t.needsReview);
    if (filter === 'recurring') return transactions.filter((t) => t.recurring);
    return transactions;
  }, [transactions, filter]);

  function showToast(label: string) {
    setToast(label);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }

  /** Apply a change to the selected txn: persist via the API in real mode, else toast. */
  async function act(patch: Record<string, unknown>, label: string) {
    const txn = selected;
    if (!txn) return;
    if (!persist) {
      setSelected(null);
      showToast(label);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/transactions/${txn.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error();
      // A category change teaches a rule and back-applies it, so say how far the
      // correction reached — silently rewriting hundreds of rows would be worse than not
      // doing it at all.
      const { alsoUpdated = 0 } = (await res.json().catch(() => ({}))) as {
        alsoUpdated?: number;
      };
      setSelected(null);
      showToast(
        alsoUpdated > 0
          ? `${label} · ${alsoUpdated} more like it updated, and future ones will match`
          : label,
      );
      router.refresh();
    } catch {
      showToast('Could not save — try again.');
    } finally {
      setBusy(false);
    }
  }

  /**
   * Day buckets (Today / Yesterday / "D Mon") — 1a — or category buckets.
   *
   * Date grouping can rely on the rows already being newest-first and just break
   * when the label changes. Category grouping cannot: a category recurs all
   * through the list, so it collects into a map and then orders the groups by
   * total, largest first, which is the order the Reports breakdown uses.
   */
  const groups = useMemo(() => {
    if (groupBy === 'category') {
      const buckets = new Map<string, DemoTransaction[]>();
      for (const t of filtered) {
        const name = t.category ?? 'Uncategorised';
        buckets.set(name, [...(buckets.get(name) ?? []), t]);
      }
      return [...buckets.entries()]
        .map(([label, items]) => ({
          label,
          items,
          subtotal: items
            .filter((t) => t.direction === 'debit')
            .reduce((s, t) => s + Math.abs(t.amount), 0),
        }))
        .sort((a, b) => b.subtotal - a.subtotal);
    }

    const todayKey = new Date().toDateString();
    const yesterdayKey = new Date(Date.now() - 86_400_000).toDateString();
    const out: Array<{ label: string; items: DemoTransaction[]; subtotal?: number }> = [];
    for (const t of filtered.slice(0, shown)) {
      const k = new Date(t.txnAt).toDateString();
      const label =
        k === todayKey ? 'Today' : k === yesterdayKey ? 'Yesterday' : istShortY(t.txnAt);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(t);
      else out.push({ label, items: [t] });
    }
    return out;
  }, [filtered, groupBy, shown]);

  /** Drop ?category= but keep whatever period is in the URL. */
  function clearCategory() {
    const next = new URLSearchParams(searchParams?.toString() ?? '');
    next.delete('category');
    const q = next.toString();
    router.push((q ? `/spend?${q}` : '/spend') as Parameters<typeof router.push>[0]);
  }

  const filters: Array<[Filter, string]> = [
    ['all', 'All'],
    ...(hasTransfers ? ([['card', 'Card'], ['transfers', 'Transfers']] as Array<[Filter, string]>) : []),
    ['review', `Needs review · ${reviewCount}`],
    ['recurring', 'Recurring'],
  ];

  return (
    <div className="relative">
      <div className="flex flex-wrap items-center gap-[7px] px-6 pt-4">
        {activeCategory && (
          <button
            onClick={clearCategory}
            className="tag tag-lg tag-accent"
            aria-label={`Clear the ${activeCategory} filter`}
          >
            {activeCategory}
            <X size={13} strokeWidth={2.75} aria-hidden />
          </button>
        )}
        {filters.map(([key, label]) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            aria-pressed={filter === key}
            className={cn(
              'tag tag-lg',
              filter === key ? (key === 'review' ? 'tag-accent' : 'tag-solid') : 'tag-neutral',
            )}
          >
            {label}
          </button>
        ))}
        {/* A segmented control, not a toggle. The toggle showed only the *current*
            mode ("By date"), which reads as a label and gave no hint that grouping
            by category existed at all. Both options are now visible. */}
        <div
          role="group"
          aria-label="Group transactions by"
          className="ml-auto flex items-center gap-1 rounded-pill bg-surface p-[3px]"
        >
          <span className="text-muted px-2 text-[10.5px] font-bold uppercase tracking-[0.08em]">
            Group
          </span>
          {(['date', 'category'] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => setGroupBy(mode)}
              aria-pressed={groupBy === mode}
              className={cn(
                'tag',
                groupBy === mode ? 'tag-solid' : 'bg-transparent text-text',
              )}
            >
              {mode === 'date' ? (
                <CalendarDays size={12.5} strokeWidth={2.75} aria-hidden />
              ) : (
                <Tag size={12.5} strokeWidth={2.75} aria-hidden />
              )}
              {mode === 'date' ? 'Date' : 'Category'}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-3 mt-3 flex flex-col">
        {filtered.length === 0 ? (
          <EmptyState
            icon={filter === 'review' ? CheckCheck : Inbox}
            title={filter === 'review' ? 'Nothing to review' : 'Nothing here'}
            body={
              filter === 'review'
                ? 'Every transaction in this window was categorised with enough confidence to decide. Anything ambiguous would be waiting here instead of being guessed at.'
                : 'No transactions match these filters. Widen the period above, or clear a filter.'
            }
          />
        ) : (
          groups.map((g) => {
            const capped = g.subtotal === undefined ? g.items : g.items.slice(0, ROWS_PER_CATEGORY);
            const hidden = g.items.length - capped.length;
            const rows = capped.map((t) => {
              // 1a: a row that could not be categorised asks inline, rather than
              // making you open a sheet to answer a one-tap question.
              const asking =
                persist &&
                suggestions.length > 0 &&
                (t.needsReview || !t.category || t.category === 'Uncategorised');
              return (
                <div key={t.id} className={asking ? 'rounded-[22px] bg-accent-100/70' : undefined}>
                  <TransactionRow
                    txn={t}
                    ledger
                    highlighted={selected?.id === t.id}
                    onClick={() => setSelected(t)}
                  />
                  {asking && (
                    <div className="flex flex-wrap items-center gap-[6px] px-4 pb-3 pt-0.5">
                      <span className="text-[11.5px] font-semibold text-accent-700">
                        File this as
                      </span>
                      {suggestions.map((c) => (
                        <button
                          key={c.id}
                          disabled={busy}
                          onClick={() => categorise(t, c)}
                          className="tag bg-card text-accent-700"
                        >
                          {c.name}
                        </button>
                      ))}
                      <button
                        disabled={busy}
                        onClick={() => {
                          setSelected(t);
                          setPicking(true);
                        }}
                        className="tag tag-outline border-accent-400 text-accent-700"
                      >
                        Other…
                      </button>
                    </div>
                  )}
                </div>
              );
            });

            // Date groups are a handful of rows each and stay open. Category groups
            // are not — "Transfers" alone can be hundreds of rows, which would bury every
            // other category below a scroll. Collapsed, the headers become the
            // summary and you open the one you actually want.
            if (g.subtotal === undefined) {
              return (
                <div key={g.label} className="flex flex-col gap-0.5">
                  <div className="text-muted px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-[0.09em]">
                    {g.label}
                  </div>
                  {rows}
                </div>
              );
            }

            return (
              <details key={g.label} className="group/cat flex flex-col gap-0.5">
                <summary className="flex cursor-pointer list-none items-baseline justify-between gap-3 rounded-[14px] px-3 py-2 hover:bg-neutral-200">
                  <span className="flex items-baseline gap-2">
                    <ChevronRight
                      size={13}
                      strokeWidth={3}
                      aria-hidden
                      className="self-center transition-transform group-open/cat:rotate-90"
                    />
                    <span className="text-[11px] font-bold uppercase tracking-[0.09em]">
                      {g.label}
                    </span>
                  </span>
                  <span className="text-muted text-[11.5px] font-semibold tabular-nums">
                    {inrWhole(g.subtotal)} · {g.items.length}
                  </span>
                </summary>
                <div className="flex flex-col gap-0.5 pb-2">
                  {rows}
                  {hidden > 0 && (
                    <a
                      href={`/spend?category=${encodeURIComponent(g.label)}`}
                      className="text-muted px-3 py-2 text-[11.5px] font-semibold hover:text-accent-700"
                    >
                      {hidden.toLocaleString('en-IN')} more in {g.label} — open the full list →
                    </a>
                  )}
                </div>
              </details>
            );
          })
        )}

        {groupBy === 'date' && filtered.length > shown && (
          <button
            onClick={() => setShown((n) => n + PAGE_ROWS)}
            className="btn btn-secondary mx-3 mt-3"
          >
            Show {Math.min(PAGE_ROWS, filtered.length - shown)} more
            <span className="text-muted ml-1 font-semibold">
              ({shown.toLocaleString('en-IN')} of {filtered.length.toLocaleString('en-IN')})
            </span>
          </button>
        )}
      </div>

      {selected && (
        <div
          /* 2a: a bottom sheet on the phone, a docked right pane from 1024.
             The backdrop stops dimming at lg — the point of docking is that the
             feed stays readable and in place behind it, so you can categorise
             several rows without losing your position. */
          className="dialog-backdrop fixed inset-0 z-30 lg:bg-transparent"
          onClick={() => setSelected(null)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="txn-sheet-title"
            className="dialog absolute inset-x-4 bottom-24 w-auto md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:w-[360px] md:-translate-x-1/2 md:-translate-y-1/2 lg:bottom-6 lg:left-auto lg:right-6 lg:top-6 lg:w-[340px] lg:translate-x-0 lg:translate-y-0 lg:overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div id="txn-sheet-title" className="dialog-title text-[15px]">
                {selected.merchant}
              </div>
              <div className="text-muted text-[11px]">
                {selected.category ?? 'Uncategorised'} · {inrWhole(Math.abs(selected.amount))}
                {selected.account ? ` · ${selected.account}` : ''}
              </div>
            </div>
            <div className="hr" />

            {picking ? (
              <div className="flex max-h-[240px] flex-col gap-0.5 overflow-y-auto">
                {categories.map((c) => (
                  <button
                    key={c.id}
                    disabled={busy}
                    className={cn(
                      'rounded-pill px-3 py-2 text-left text-[13.5px] font-semibold hover:bg-neutral-200',
                      c.id === selected.categoryId && 'bg-accent-100 text-accent-800',
                    )}
                    onClick={() => act({ category_id: c.id }, `Moved to ${c.name}`)}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            ) : (
              <>
                {persist && categories.length > 0 && (
                  <button
                    ref={firstActionRef}
                    disabled={busy}
                    className="flex items-center gap-3 rounded-pill px-3 py-2 text-left text-[13.5px] font-semibold hover:bg-neutral-200"
                    onClick={() => setPicking(true)}
                  >
                    <Tag size={17} strokeWidth={2.4} className="opacity-75" /> Change category
                  </button>
                )}
                <button
                  ref={persist && categories.length > 0 ? undefined : firstActionRef}
                  disabled={busy}
                  className="flex items-center gap-3 rounded-pill px-3 py-2 text-left text-[13.5px] font-semibold hover:bg-neutral-200"
                  onClick={() =>
                    act(
                      { recurring: !selected.recurring },
                      selected.recurring
                        ? `${selected.merchant} no longer recurring`
                        : `${selected.merchant} marked recurring`,
                    )
                  }
                >
                  <Repeat size={17} strokeWidth={2.4} className="opacity-75" />{' '}
                  {selected.recurring ? 'Unmark recurring' : 'Mark as recurring'}
                </button>
                <button
                  disabled={busy}
                  className="flex items-center gap-3 rounded-pill px-3 py-2 text-left text-[13.5px] font-semibold hover:bg-neutral-200"
                  onClick={() =>
                    act(
                      { needs_review: !selected.needsReview },
                      selected.needsReview
                        ? `${selected.merchant} review cleared`
                        : `${selected.merchant} flagged for review`,
                    )
                  }
                >
                  <Flag size={17} strokeWidth={2.4} className="opacity-75" />{' '}
                  {selected.needsReview ? 'Clear review flag' : 'Flag for review'}
                </button>
                <button
                  disabled={busy}
                  className="flex items-center gap-3 rounded-pill px-3 py-2 text-left text-[13.5px] font-semibold text-accent-700 hover:bg-accent-100"
                  onClick={() => act({ excluded: true }, `${selected.merchant} excluded from budget`)}
                >
                  <EyeOff size={17} strokeWidth={2.4} className="opacity-75" /> Exclude from budget
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {toast && (
        <div className="pointer-events-none fixed inset-x-5 bottom-24 z-40 flex justify-center md:bottom-6">
          <div className="rounded-[24px] bg-neutral-900 px-5 py-[14px] text-[13px] font-semibold text-neutral-100 shadow-lg">
            {toast}
          </div>
        </div>
      )}
    </div>
  );
}
