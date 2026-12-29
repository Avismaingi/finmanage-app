/**
 * Shared TS types. `database.ts` is generated from the live schema — regenerate
 * with `pnpm --filter @finmanage/shared-types gen` (requires `supabase start`)
 * whenever a migration changes, so it never silently drifts from Postgres.
 */

export type { Database, Json } from './database';

/** Hand-maintained domain types used by the UI before the generated types land. */
export type AccountKind = 'broker' | 'credit_card' | 'bank' | 'mf_registrar';
export type AccountStatus = 'connected' | 'stale' | 'disconnected' | 'error';

export interface HoldingRow {
  instrumentId: string;
  symbol: string;
  name: string;
  qty: number;
  avgPrice: number;
  ltp: number | null;
  marketValue: number | null;
  unrealisedPnl: number | null;
}

export interface ReportSummary {
  reportDate: string;
  headline: string | null;
  durationS: number | null;
  audioRef: string | null;
  holdingsAsOf: string | null;
  status: 'pending' | 'composed' | 'synthesized' | 'published' | 'failed';
}
