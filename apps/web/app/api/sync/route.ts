import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';

/**
 * "Sync now" — the browser can't call the worker directly (the shared secret must
 * stay server-side), so this route authenticates the user via their Supabase
 * session, then forwards to the worker with the secret attached.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'not signed in' }, { status: 401 });
  }

  const workerUrl = process.env.WORKER_BASE_URL;
  const workerSecret = process.env.WORKER_SHARED_SECRET;
  if (!workerUrl || !workerSecret) {
    return NextResponse.json({ error: 'worker not configured' }, { status: 503 });
  }

  try {
    const res = await fetch(`${workerUrl}/actions/sync-holdings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Worker-Secret': workerSecret },
      body: JSON.stringify({ user_id: user.id }),
      cache: 'no-store',
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      // 409 = token expired (reconnect needed) — pass the status through so the UI
      // can show the right message rather than a generic failure.
      return NextResponse.json(
        { error: body.detail ?? 'sync failed', needsReconnect: res.status === 409 },
        { status: res.status },
      );
    }
    return NextResponse.json(body);
  } catch (err) {
    console.error('[api/sync] worker unreachable:', err);
    return NextResponse.json({ error: 'worker unreachable' }, { status: 502 });
  }
}
