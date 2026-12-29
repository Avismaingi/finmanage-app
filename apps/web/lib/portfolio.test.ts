import { describe, expect, it } from 'vitest';

import { absoluteReturnPct, concentrationFlags, summarizeHoldings, type RawHoldingRow } from './portfolio';

function row(overrides: Partial<RawHoldingRow>): RawHoldingRow {
  return {
    instrument_id: 'i1',
    qty: 10,
    avg_price: 100,
    ltp: 110,
    market_value: 1100,
    unrealised_pnl: 100,
    day_change: 20,
    instruments: { symbol: 'TEST', name: 'Test Co', kind: 'equity' },
    ...overrides,
  };
}

describe('summarizeHoldings', () => {
  it('sums market value and unrealised P&L across holdings', () => {
    const result = summarizeHoldings(
      [
        row({ instrument_id: 'a', market_value: 1000, unrealised_pnl: 50 }),
        row({ instrument_id: 'b', market_value: 2000, unrealised_pnl: -30 }),
      ],
      '2026-09-12',
    );
    expect(result.marketValue).toBe(3000);
    expect(result.unrealisedPnl).toBe(20);
    expect(result.asOfDate).toBe('2026-09-12');
    expect(result.holdings).toHaveLength(2);
  });

  it('treats a null market_value/unrealised_pnl as zero in the totals, not NaN', () => {
    const result = summarizeHoldings(
      [row({ market_value: null, unrealised_pnl: null })],
      '2026-09-12',
    );
    expect(result.marketValue).toBe(0);
    expect(result.unrealisedPnl).toBe(0);
    expect(result.holdings[0].marketValue).toBeNull();
  });

  it('falls back to an em dash for a missing joined instrument', () => {
    const result = summarizeHoldings([row({ instruments: null })], '2026-09-12');
    expect(result.holdings[0].symbol).toBe('—');
    expect(result.holdings[0].name).toBe('—');
  });

  it('returns an empty, zeroed summary for no holdings', () => {
    const result = summarizeHoldings([], null);
    expect(result).toEqual({
      holdings: [],
      groups: [],
      marketValue: 0,
      unrealisedPnl: 0,
      dayChange: 0,
      dayChangeKnown: false,
      asOfDate: null,
    });
  });

  it('sums day_change only over rows that report it', () => {
    const result = summarizeHoldings(
      [
        row({ instrument_id: 'a', day_change: 100 }),
        row({ instrument_id: 'b', day_change: null }), // MF, no intraday close
      ],
      '2026-09-13',
    );
    expect(result.dayChange).toBe(100);
    expect(result.dayChangeKnown).toBe(true);
  });

  it('groups by asset kind, biggest bucket first', () => {
    const result = summarizeHoldings(
      [
        row({
          instrument_id: 'eq',
          market_value: 100,
          instruments: { symbol: 'RELIANCE', name: 'Reliance', kind: 'equity' },
        }),
        row({
          instrument_id: 'mf1',
          market_value: 900,
          instruments: { symbol: 'INF1', name: 'Some Fund', kind: 'mf' },
        }),
        row({
          instrument_id: 'mf2',
          market_value: 500,
          instruments: { symbol: 'INF2', name: 'Other Fund', kind: 'mf' },
        }),
      ],
      '2026-09-13',
    );

    expect(result.groups.map((g) => g.kind)).toEqual(['mf', 'equity']);
    expect(result.groups[0].label).toBe('Mutual funds');
    expect(result.groups[0].marketValue).toBe(1400);
    expect(result.groups[0].holdings).toHaveLength(2);
    expect(result.groups[1].label).toBe('Stocks & ETFs');
  });

  it('sorts holdings by market value, largest first', () => {
    const result = summarizeHoldings(
      [
        row({ instrument_id: 'small', market_value: 10 }),
        row({ instrument_id: 'big', market_value: 1000 }),
      ],
      null,
    );
    expect(result.holdings.map((h) => h.instrumentId)).toEqual(['big', 'small']);
  });
});

describe('concentrationFlags', () => {
  it('flags holdings at or above 20% of the book, largest first', () => {
    const summary = summarizeHoldings(
      [
        row({ instrument_id: 'big', market_value: 6000, instruments: { symbol: 'BIG', name: 'Big Co', kind: 'equity' } }),
        row({ instrument_id: 'mid', market_value: 3000, instruments: { symbol: 'MID', name: 'Mid Co', kind: 'equity' } }),
        row({ instrument_id: 'small', market_value: 1000, instruments: { symbol: 'SML', name: 'Small Co', kind: 'equity' } }),
      ],
      '2026-09-13',
    );
    const flags = concentrationFlags(summary);
    expect(flags.map((f) => f.symbol)).toEqual(['BIG', 'MID']); // 60%, 30%; 10% not flagged
    expect(Math.round(flags[0].weightPct)).toBe(60);
  });

  it('returns nothing for an empty portfolio', () => {
    expect(concentrationFlags(summarizeHoldings([], null))).toEqual([]);
  });
});

describe('absoluteReturnPct', () => {
  it('computes return over cost basis', () => {
    // market 1100, pnl 100 => cost 1000 => 10%
    const summary = summarizeHoldings([row({ market_value: 1100, unrealised_pnl: 100 })], '2026-09-13');
    expect(absoluteReturnPct(summary)).toBeCloseTo(10, 5);
  });
});
