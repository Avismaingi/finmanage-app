import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';

/**
 * "Sync spend" — pull recent card/bank alert emails and ingest them. Same
 * secret-stays-server-side pattern as /api/sync; forwards to the worker.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'not signed in' }, { status: 401 });

  const workerUrl = process.env.WORKER_BASE_URL;
  const workerSecret = process.env.WORKER_SHARED_SECRET;
  if (!workerUrl || !workerSecret) {
    return NextResponse.json({ error: 'worker not configured' }, { status: 503 });
  }

  try {
    const res = await fetch(`${workerUrl}/actions/ingest-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Worker-Secret': workerSecret },
      body: JSON.stringify({ user_id: user.id }),
      cache: 'no-store',
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: body.detail ?? 'sync failed', needsReconnect: res.status === 409 },
        { status: res.status },
      );
    }
    return NextResponse.json(body);
  } catch (err) {
    console.error('[api/spend/sync] worker unreachable:', err);
    return NextResponse.json({ error: 'worker unreachable' }, { status: 502 });
  }
}
