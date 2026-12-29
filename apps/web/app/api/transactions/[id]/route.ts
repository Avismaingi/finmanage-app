import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';

/**
 * Update one transaction's user-editable fields (recurring / needs_review /
 * excluded / category). No worker hop needed — RLS scopes the update to rows the
 * signed-in user owns (owner_via_account policy on `transactions`).
 *
 * A category change additionally *teaches*: it records a `merchant_rules` row
 * keyed on the transaction's `merchant_normalized`, applies it to every other
 * transaction of the same merchant, and the worker consults it on future
 * ingests. Correcting one Zomato charge therefore fixes all of them, and keeps
 * them fixed — without it, the categoriser silently re-guessed the same wrong
 * answer every sync.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'not signed in' }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as {
    recurring?: boolean;
    needs_review?: boolean;
    excluded?: boolean;
    category_id?: string | null;
    /** Opt out of teaching, for a one-off correction that shouldn't generalise. */
    learn?: boolean;
  };

  // Whitelist — never let arbitrary columns through.
  const patch: Record<string, unknown> = {};
  if (typeof body.recurring === 'boolean') patch.recurring = body.recurring;
  if (typeof body.needs_review === 'boolean') patch.needs_review = body.needs_review;
  if (typeof body.excluded === 'boolean') patch.excluded = body.excluded;
  if ('category_id' in body) patch.category_id = body.category_id;
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: 'no updatable fields' }, { status: 400 });
  }

  // `as never`: the generated Supabase update type doesn't flow through here (a known
  // @supabase/ssr inference edge); the payload is whitelisted above, and RLS scopes
  // the row. Same pragmatic cast pattern the read paths use.
  const { error } = await supabase
    .from('transactions')
    .update(patch as never)
    .eq('id', id);
  if (error) {
    console.error('[api/transactions] update failed:', error);
    return NextResponse.json({ error: 'update failed' }, { status: 500 });
  }

  let alsoUpdated = 0;
  const teaching = 'category_id' in body && body.category_id && body.learn !== false;
  if (teaching) {
    const { data: rowRaw } = await supabase
      .from('transactions')
      .select('merchant_raw, merchant_normalized')
      .eq('id', id)
      .maybeSingle();
    const row = rowRaw as { merchant_raw: string | null; merchant_normalized: string | null } | null;
    const key = row?.merchant_normalized;

    // No key means nothing to generalise from — record nothing rather than write a
    // rule that would match every uncategorisable row.
    if (key) {
      // The unique index on (user_id, merchant_key) makes this last-correction-wins.
      const { error: ruleError } = await supabase.from('merchant_rules').upsert(
        {
          user_id: user.id,
          merchant_key: key,
          merchant: row?.merchant_raw ?? key,
          category_id: body.category_id,
        } as never,
        { onConflict: 'user_id,merchant_key' },
      );
      if (ruleError) console.error('[api/transactions] rule upsert failed:', ruleError);

      // Apply to the rest of this merchant's history. Excludes the row just
      // updated so the count reported back is "others", not "others + itself".
      const { data: applied, error: applyError } = await supabase
        .from('transactions')
        .update({ category_id: body.category_id } as never)
        .eq('merchant_normalized', key)
        .neq('id', id)
        .neq('category_id', body.category_id)
        .select('id');
      if (applyError) console.error('[api/transactions] rule backfill failed:', applyError);
      alsoUpdated = (applied as Array<{ id: string }> | null)?.length ?? 0;
    }
  }

  return NextResponse.json({ status: 'ok', alsoUpdated });
}
