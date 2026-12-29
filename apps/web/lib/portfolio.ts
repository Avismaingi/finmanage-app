export interface RealHolding {
  instrumentId: string;
  symbol: string;
  name: string;
  kind: string;
  qty: number;
  avgPrice: number;
  ltp: number | null;
  marketValue: number | null;
  unrealisedPnl: number | null;
}

export interface HoldingGroup {
  kind: string;
  label: string;
  holdings: RealHolding[];
  marketValue: number;
}

export interface RealPortfolioSummary {
  holdings: RealHolding[];
  groups: HoldingGroup[];
  marketValue: number;
  unrealisedPnl: number;
  dayChange: number;
  dayChangeKnown: boolean; // false when no holding reported a close price (MF-only days)
  asOfDate: string | null;
}

const KIND_LABELS: Record<string, string> = {
  mf: 'Mutual funds',
  equity: 'Stocks & ETFs',
  etf: 'ETFs',
  bond: 'Bonds',
  gold: 'Gold',
  cash: 'Cash',
};

/** Concentration risk — a single position dominating the book is the one allocation
 * signal that's both computable from current data alone and genuinely worth flagging. */
export interface ConcentrationFlag {
  symbol: string;
  name: string;
  weightPct: number;
}

const CONCENTRATION_THRESHOLD = 20; // a single holding above 20% of the book

export function concentrationFlags(summary: RealPortfolioSummary): ConcentrationFlag[] {
  if (summary.marketValue <= 0) return [];
  return summary.holdings
    .map((h) => ({
      symbol: h.symbol,
      name: h.name,
      weightPct: ((h.marketValue ?? 0) / summary.marketValue) * 100,
    }))
    .filter((h) => h.weightPct >= CONCENTRATION_THRESHOLD)
    .sort((a, b) => b.weightPct - a.weightPct);
}

/** Absolute return over cost basis — the one return figure that's correct without a
 * cash-flow-dated trade history (which XIRR needs and the free tier doesn't give). */
export function absoluteReturnPct(summary: RealPortfolioSummary): number {
  const cost = summary.marketValue - summary.unrealisedPnl;
  return cost > 0 ? (summary.unrealisedPnl / cost) * 100 : 0;
}

/** Raw shape of one holdings_snapshots row as returned by the embedded-select
 * query in dashboard/page.tsx — kept here as the one place both sides agree on
 * the shape, without fighting Supabase-JS's embedded-select type inference by
 * trying to type the client itself in a standalone function signature. */
export interface RawHoldingRow {
  instrument_id: string;
  qty: number;
  avg_price: number;
  ltp: number | null;
  market_value: number | null;
  unrealised_pnl: number | null;
  day_change: number | null;
  instruments: { symbol: string; name: string; kind: string } | null;
}

/** Pure — no Supabase dependency, so it's trivially unit-testable. */
export function summarizeHoldings(
  rows: RawHoldingRow[],
  asOfDate: string | null,
): RealPortfolioSummary {
  const holdings: RealHolding[] = rows
    .map((row) => ({
      instrumentId: row.instrument_id,
      symbol: row.instruments?.symbol ?? '—',
      name: row.instruments?.name ?? row.instruments?.symbol ?? '—',
      kind: row.instruments?.kind ?? 'equity',
      qty: Number(row.qty),
      avgPrice: Number(row.avg_price),
      ltp: row.ltp === null ? null : Number(row.ltp),
      marketValue: row.market_value === null ? null : Number(row.market_value),
      unrealisedPnl: row.unrealised_pnl === null ? null : Number(row.unrealised_pnl),
    }))
    .sort((a, b) => (b.marketValue ?? 0) - (a.marketValue ?? 0));

  // Grouped by asset kind, biggest bucket first — a flat 20-row list reads as
  // noise when it's really two different kinds of thing.
  const byKind = new Map<string, RealHolding[]>();
  for (const h of holdings) {
    const existing = byKind.get(h.kind);
    if (existing) existing.push(h);
    else byKind.set(h.kind, [h]);
  }

  const groups: HoldingGroup[] = [...byKind.entries()]
    .map(([kind, items]) => ({
      kind,
      label: KIND_LABELS[kind] ?? kind,
      holdings: items,
      marketValue: items.reduce((sum, h) => sum + (h.marketValue ?? 0), 0),
    }))
    .sort((a, b) => b.marketValue - a.marketValue);

  const dayChangeRows = rows.filter((r) => r.day_change !== null);

  return {
    holdings,
    groups,
    marketValue: holdings.reduce((sum, h) => sum + (h.marketValue ?? 0), 0),
    unrealisedPnl: holdings.reduce((sum, h) => sum + (h.unrealisedPnl ?? 0), 0),
    dayChange: dayChangeRows.reduce((sum, r) => sum + Number(r.day_change), 0),
    dayChangeKnown: dayChangeRows.length > 0,
    asOfDate,
  };
}
