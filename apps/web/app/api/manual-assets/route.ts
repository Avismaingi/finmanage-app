import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';

const KINDS = ['ppf', 'epf', 'fd', 'gold', 'property', 'other'] as const;
type Kind = (typeof KINDS)[number];

/**
 * Manually-tracked assets (PPF, FDs, gold) that feed net worth.
 *
 * No worker hop: RLS scopes every row to the signed-in user (owner_all on
 * manual_assets). These are typed by hand, so validation here is the only
 * validation there is.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'not signed in' }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as {
    id?: string;
    label?: string;
    kind?: string;
    amount?: number | string;
    as_of_date?: string;
    delete?: boolean;
  };

  if (body.delete) {
    if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 });
    const { error } = await supabase.from('manual_assets').delete().eq('id', body.id);
    if (error) {
      console.error('[api/manual-assets] delete failed:', error);
      return NextResponse.json({ error: 'delete failed' }, { status: 500 });
    }
    return NextResponse.json({ status: 'ok' });
  }

  const label = body.label?.trim();
  const amount = Number(body.amount);
  if (!label) return NextResponse.json({ error: 'label required' }, { status: 400 });
  // A negative or non-finite balance would flow straight into net worth.
  if (!Number.isFinite(amount) || amount < 0) {
    return NextResponse.json({ error: 'amount must be a positive number' }, { status: 400 });
  }
  const kind: Kind = (KINDS as readonly string[]).includes(body.kind ?? '')
    ? (body.kind as Kind)
    : 'other';
  const asOf =
    body.as_of_date && /^\d{4}-\d{2}-\d{2}$/.test(body.as_of_date)
      ? body.as_of_date
      : new Date().toISOString().slice(0, 10);

  const row = { user_id: user.id, label, kind, amount, as_of_date: asOf };
  const { error } = body.id
    ? await supabase.from('manual_assets').update(row as never).eq('id', body.id)
    : await supabase.from('manual_assets').insert(row as never);
  if (error) {
    console.error('[api/manual-assets] save failed:', error);
    return NextResponse.json({ error: 'save failed' }, { status: 500 });
  }
  return NextResponse.json({ status: 'ok' });
}
