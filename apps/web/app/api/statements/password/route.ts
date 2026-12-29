import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';

/**
 * Save a bank's e-statement PDF password. The browser never talks to the worker
 * directly (the shared secret and the encryption happen server-side); this route
 * authenticates the user, then forwards the password to the worker, which stores
 * it encrypted (AES-256-GCM). The password is not persisted anywhere in the web tier.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'not signed in' }, { status: 401 });

  const { vendor, password } = (await request.json().catch(() => ({}))) as {
    vendor?: string;
    password?: string;
  };
  if (!vendor || !password) {
    return NextResponse.json({ error: 'vendor and password are required' }, { status: 400 });
  }

  const workerUrl = process.env.WORKER_BASE_URL;
  const workerSecret = process.env.WORKER_SHARED_SECRET;
  if (!workerUrl || !workerSecret) {
    return NextResponse.json({ error: 'worker not configured' }, { status: 503 });
  }

  try {
    const res = await fetch(`${workerUrl}/actions/statement/set-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Worker-Secret': workerSecret },
      body: JSON.stringify({ user_id: user.id, vendor, password }),
      cache: 'no-store',
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json({ error: body.detail ?? 'save failed' }, { status: res.status });
    }
    return NextResponse.json(body);
  } catch (err) {
    console.error('[api/statements/password] worker unreachable:', err);
    return NextResponse.json({ error: 'worker unreachable' }, { status: 502 });
  }
}
