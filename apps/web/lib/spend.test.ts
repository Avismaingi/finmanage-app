import { describe, expect, it } from 'vitest';

import type { DemoTransaction } from '@/lib/demo/db';

import {
  categoryBreakdown,
  closingBalance,
  monthlyBalance,
  monthlySpend,
  splitDebits,
  type BalanceRow,
} from './spend';

const row = (
  running_balance: number,
  amount: number,
  direction: 'debit' | 'credit',
  txn_at = '2026-08-28',
): BalanceRow => ({ running_balance, amount, direction, txn_at });

describe('closingBalance', () => {
  it('returns the only row when there is no tie', () => {
    expect(closingBalance([row(120000, 30000, 'debit')])).toBe(120000);
  });

  it('resolves a same-day tie by chaining the balances', () => {
    // Salary lands first, the transfer goes out after it. Taking "the first row"
    // showed 1,50,000 — a 30k overstatement that also flowed into net worth.
    const rows = [row(150000, 50000, 'credit'), row(120000, 30000, 'debit')];
    expect(closingBalance(rows)).toBe(120000);
    expect(closingBalance([...rows].reverse())).toBe(120000); // order-independent
  });

  it('ignores older days entirely', () => {
    const rows = [row(500, 100, 'debit'), row(9999, 50, 'debit', '2026-08-01')];
    expect(closingBalance(rows)).toBe(500);
  });

  it('falls back to the first row when the chain is ambiguous', () => {
    // A gapped ledger leaves several terminal candidates — guessing would be worse.
    const rows = [row(1000, 55, 'debit'), row(955, 45, 'debit'), row(668, 132, 'debit')];
    expect(closingBalance(rows)).toBe(1000);
  });

  it('returns null with no rows', () => {
    expect(closingBalance([])).toBeNull();
  });
});

describe('closingBalance with a ledger sequence', () => {
  const seq = (
    running_balance: number,
    amount: number,
    direction: 'debit' | 'credit',
    ledger_seq: number,
  ): BalanceRow => ({ running_balance, amount, direction, txn_at: '2026-08-28', ledger_seq });

  it('takes the highest ledger_seq of the day — the statement order is authoritative', () => {
    const rows = [seq(150000, 50000, 'credit', 7), seq(120000, 30000, 'debit', 8)];
    expect(closingBalance(rows)).toBe(120000);
    expect(closingBalance([...rows].reverse())).toBe(120000);
  });

  it('resolves what the balance chain cannot', () => {
    // The gapped SBI day: chaining gives two candidates, the sequence gives one.
    const rows = [seq(1000, 55, 'debit', 3), seq(955, 45, 'debit', 4), seq(668, 132, 'debit', 5)];
    expect(closingBalance(rows)).toBe(668);
  });
})

describe('splitDebits', () => {
  const d = (amount: number, channel: string | null, merchant = 'X') => ({
    direction: 'debit',
    amount,
    channel,
    merchant,
  });

  it('keeps third-party spend apart from transfers', () => {
    const split = splitDebits([d(500, 'upi'), d(100000, 'imps'), d(300, null)]);
    expect(split.spent).toBe(800);
    expect(split.transfersOut).toBe(100000);
  });

  it('names transfers that land in the user\'s own account', () => {
    // Every debit here is to the holder's own second account — calling that
    // "debited" would make it look like spending.
    const rows = [d(100000, 'imps', 'Account Holder'), d(2000, 'imps', 'IMPS to ··2222')];
    const split = splitDebits(rows, ['account holder', '2222']);
    expect(split.transfersOut).toBe(102000);
    expect(split.selfTransfers).toBe(102000);
    expect(split.spent).toBe(0);
  });

  it('does not count an unrelated payee as a self-transfer', () => {
    const split = splitDebits([d(5000, 'imps', 'Ramesh Kumar')], ['account holder', '2222']);
    expect(split.selfTransfers).toBe(0);
    expect(split.transfersOut).toBe(5000);
  });

  it('ignores credits entirely', () => {
    const split = splitDebits([{ direction: 'credit', amount: 9999, channel: 'imps', merchant: 'X' }]);
    expect(split).toEqual({ spent: 0, transfersOut: 0, selfTransfers: 0 });
  });
});

describe('categoryBreakdown', () => {
  const t = (
    amount: number,
    category: string | null,
    channel: string | null = null,
    txnAt = '2026-08-10T00:00:00Z',
  ) =>
    ({
      id: Math.random().toString(),
      txnAt,
      amount: -amount,
      direction: 'debit' as const,
      merchant: 'M',
      category,
      categoryIcon: null,
      needsReview: false,
      recurring: false,
      channel,
    }) as DemoTransaction;

  it('ranks categories by total and computes share', () => {
    const out = categoryBreakdown([t(300, 'Food & Dining'), t(700, 'Shopping'), t(200, 'Food & Dining')]);
    expect(out.map((c) => c.name)).toEqual(['Shopping', 'Food & Dining']);
    expect(out[0].total).toBe(700);
    expect(out[1].count).toBe(2);
    expect(out[0].share).toBeCloseTo(0.583, 2);
  });

  it('excludes money that only moved', () => {
    // P2P UPI payments are filed as "Transfers" and can be most of the raw debit
    // total. Counting them as spend dwarfs every real category.
    const out = categoryBreakdown([
      t(1000, 'Food & Dining'),
      t(500000, 'Transfers', 'upi'),
      t(90000, 'Shopping', 'imps'),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ name: 'Food & Dining', total: 1000, share: 1 });
  });

  it('can include transfers when asked', () => {
    const out = categoryBreakdown([t(1000, 'Food & Dining'), t(4000, 'Transfers', 'upi')], {
      transfersAsSpend: true,
    });
    expect(out.map((c) => c.name)).toEqual(['Transfers', 'Food & Dining']);
  });

  it('buckets a missing category rather than dropping the row', () => {
    expect(categoryBreakdown([t(100, null)])[0].name).toBe('Uncategorised');
  });

  it('ignores credits', () => {
    const credit = { ...t(500, 'Food & Dining'), direction: 'credit' as const, amount: 500 };
    expect(categoryBreakdown([credit])).toEqual([]);
  });
});

describe('monthlySpend', () => {
  const t = (amount: number, txnAt: string, category: string | null = 'Food & Dining') =>
    ({
      id: Math.random().toString(),
      txnAt,
      amount: -amount,
      direction: 'debit' as const,
      merchant: 'M',
      category,
      categoryIcon: null,
      needsReview: false,
      recurring: false,
      channel: null,
    }) as DemoTransaction;

  it('totals per month, oldest first', () => {
    const out = monthlySpend([t(100, '2026-07-03'), t(50, '2026-07-20'), t(400, '2026-08-01')]);
    expect(out).toEqual([
      { month: '2026-07', total: 150, count: 2 },
      { month: '2026-08', total: 400, count: 1 },
    ]);
  });

  it('keeps an empty month in the series', () => {
    // A zero between two busy months means ingestion missed it — dropping the
    // month would hide the very failure this chart exists to show.
    const out = monthlySpend([t(100, '2026-06-03'), t(400, '2026-08-01')]);
    expect(out.map((p) => p.month)).toEqual(['2026-06', '2026-07', '2026-08']);
    expect(out[1]).toEqual({ month: '2026-07', total: 0, count: 0 });
  });

  it('spans a year boundary', () => {
    const out = monthlySpend([t(10, '2025-11-30'), t(20, '2026-01-02')]);
    expect(out.map((p) => p.month)).toEqual(['2025-11', '2025-12', '2026-01']);
  });

  it('returns nothing for no spend', () => {
    expect(monthlySpend([])).toEqual([]);
  });
});

describe('monthlyBalance', () => {
  const r = (account_id: string, txn_at: string, running_balance: number, ledger_seq?: number) =>
    ({ account_id, txn_at, running_balance, amount: 0, direction: 'debit', ledger_seq }) as
      BalanceRow & { account_id: string };

  it('takes each account\'s closing balance per month and sums them', () => {
    const out = monthlyBalance([
      r('a', '2026-07-02', 1000, 0),
      r('a', '2026-07-28', 800, 1),
      r('b', '2026-07-10', 500, 0),
    ]);
    expect(out).toEqual([{ month: '2026-07', total: 1300 }]);
  });

  it('carries a quiet account forward instead of dropping it to zero', () => {
    // Account b has no August activity; it still holds ₹500.
    const out = monthlyBalance([
      r('a', '2026-07-02', 1000, 0),
      r('b', '2026-07-10', 500, 0),
      r('a', '2026-08-05', 1200, 0),
    ]);
    expect(out).toEqual([
      { month: '2026-07', total: 1500 },
      { month: '2026-08', total: 1700 },
    ]);
  });

  it('ignores rows with no balance', () => {
    expect(monthlyBalance([{ ...r('a', '2026-07-02', 0), running_balance: null } as never])).toEqual(
      [],
    );
  });
});
