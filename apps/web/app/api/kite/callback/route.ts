import { NextResponse, type NextRequest } from 'next/server';

import { createClient } from '@/lib/supabase/server';

/**
 * Zerodha redirects here after login with ?request_token=...&action=login&status=success
 * (this exact URL is registered as the app's redirect URL in the Kite developer console).
 *
 * The web app never touches the Kite api_secret or does the token exchange itself — it
 * only knows the currently logged-in FinManage user (via the Supabase session cookie) and
 * hands the request_token to the worker, which owns credential encryption and storage.
 * See docs/IMPLEMENTATION_PLAN.md §3 ("the worker is the only writer of financial data").
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const status = searchParams.get('status');
  const requestToken = searchParams.get('request_token');

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.redirect(`${origin}/login?next=%2Fdashboard`);
  }

  if (status !== 'success' || !requestToken) {
    return NextResponse.redirect(`${origin}/settings?kite_error=login_failed`);
  }

  const workerUrl = process.env.WORKER_BASE_URL;
  const workerSecret = process.env.WORKER_SHARED_SECRET;
  if (!workerUrl || !workerSecret) {
    console.error('[kite/callback] WORKER_BASE_URL / WORKER_SHARED_SECRET not configured');
    return NextResponse.redirect(`${origin}/settings?kite_error=not_configured`);
  }

  try {
    const res = await fetch(`${workerUrl}/actions/kite/exchange-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Worker-Secret': workerSecret,
      },
      body: JSON.stringify({ user_id: user.id, request_token: requestToken }),
      // Kite tokens are one-shot; never let a stale cache serve this twice.
      cache: 'no-store',
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('[kite/callback] worker exchange failed:', res.status, detail);
      return NextResponse.redirect(`${origin}/settings?kite_error=exchange_failed`);
    }
  } catch (err) {
    console.error('[kite/callback] worker unreachable:', err);
    return NextResponse.redirect(`${origin}/settings?kite_error=worker_unreachable`);
  }

  return NextResponse.redirect(`${origin}/dashboard?connected=zerodha`);
}
