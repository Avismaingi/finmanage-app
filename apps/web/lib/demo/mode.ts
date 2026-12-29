/**
 * Demo mode — lets the app run and look real with zero external services
 * (no Supabase project, no Docker, no worker). Backed by a local SQLite file
 * seeded with realistic mock data; see lib/demo/db.ts.
 *
 * Auto-enables whenever Supabase isn't configured, so it falls away on its own
 * the moment real env vars land — no flag to remember to unset. Force it
 * explicitly either way with NEXT_PUBLIC_DEMO_MODE=true|false.
 */
export function isDemoMode(): boolean {
  const override = process.env.NEXT_PUBLIC_DEMO_MODE;
  if (override === 'true') return true;
  if (override === 'false') return false;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return !url || url.includes('YOUR_PROJECT');
}

export const DEMO_USER = {
  id: '00000000-0000-0000-0000-000000000demo',
  name: 'Ana',
  email: 'demo@finmanage.local',
};
