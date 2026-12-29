import type { DemoTransaction } from '@/lib/demo/db';
import { inrWhole, relativeTxnTime } from '@/lib/format';
import { cn } from '@/lib/utils';

const TINT_CLASSES = [
  'bg-accent-200 text-accent-800',
  'bg-sage-200 text-sage-900',
  'bg-neutral-300 text-neutral-900',
] as const;

function tintFor(seed: string): (typeof TINT_CLASSES)[number] {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return TINT_CLASSES[hash % TINT_CLASSES.length];
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? parts[0]?.[1] ?? '')).toUpperCase();
}

export function TransactionRow({
  txn,
  onClick,
  highlighted,
  ledger = false,
}: {
  txn: DemoTransaction;
  onClick?: () => void;
  highlighted?: boolean;
  /**
   * 2a desktop: at ≥1024 the row becomes a five-column ledger line
   * (avatar · merchant · category · account · amount) separated by rules
   * instead of the phone's two-line card. No effect below that.
   */
  ledger?: boolean;
}) {
  const income = txn.direction === 'credit';
  const Comp = onClick ? 'button' : 'div';

  return (
    <Comp
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-[13px] rounded-[24px] px-3 py-[11px] text-left transition-colors',
        onClick && 'cursor-pointer hover:bg-neutral-200',
        highlighted && 'bg-accent-100 shadow-[inset_0_0_0_1.5px_var(--color-accent)]',
        ledger &&
          'lg:gap-[14px] lg:rounded-none lg:border-b lg:border-divider lg:px-1 lg:last:border-b-0',
      )}
    >
      <div
        className={cn(
          'grid h-[38px] w-[38px] flex-none place-items-center rounded-pill text-[13px] font-bold',
          tintFor(txn.merchant),
          ledger && 'lg:h-8 lg:w-8 lg:text-[11px]',
        )}
      >
        {initials(txn.merchant)}
      </div>

      <div className={cn('min-w-0 flex-1', ledger && 'lg:flex lg:items-center lg:gap-[14px]')}>
        <div className={cn('min-w-0', ledger && 'lg:flex-[1.4]')}>
          <div className="flex items-center gap-1.5 text-sm font-semibold lg:text-[13.5px]">
            <span className="truncate">{txn.merchant}</span>
            {txn.channel && txn.channel !== 'credit_card' && (
              <span className="flex-none rounded-pill bg-neutral-300 px-1.5 py-[1px] text-[9.5px] font-bold uppercase tracking-wide text-neutral-700">
                {txn.channel}
              </span>
            )}
            {txn.needsReview && <span className="h-[7px] w-[7px] flex-none rounded-pill bg-accent" />}
          </div>
          {/* The stacked subtitle is the phone layout; the ledger splits it into columns. */}
          <div className={cn('text-muted truncate text-[11.5px]', ledger && 'lg:hidden')}>
            {txn.category ?? 'Uncategorised'}
            {txn.recurring ? ' · recurring' : ''} · {relativeTxnTime(txn.txnAt)}
          </div>
        </div>

        {ledger && (
          <>
            <div
              className={cn(
                'hidden truncate text-[12.5px] font-semibold lg:block lg:flex-1',
                txn.needsReview ? 'text-accent-700' : 'text-muted',
              )}
            >
              {txn.needsReview ? 'Needs a category' : (txn.category ?? 'Uncategorised')}
              {txn.recurring && !txn.needsReview ? ' · recurring' : ''}
            </div>
            <div className="text-muted hidden truncate text-[12.5px] font-semibold lg:block lg:flex-[.9]">
              {txn.account ?? relativeTxnTime(txn.txnAt)}
            </div>
          </>
        )}
      </div>

      <div
        className={cn(
          'text-[14.5px] font-semibold tabular-nums',
          income && 'text-sage-700',
          ledger && 'lg:w-[110px] lg:flex-none lg:text-right lg:text-[14px]',
        )}
      >
        {income ? '+' : '−'}
        {inrWhole(Math.abs(txn.amount))}
      </div>
    </Comp>
  );
}
