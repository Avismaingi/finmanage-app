import { NextResponse, type NextRequest } from 'next/server';

import { createClient } from '@/lib/supabase/server';

/**
 * Google redirects here after the Gmail consent screen with ?code=...&state=...
 * (this exact URL is registered as an authorized redirect URI in the Google
 * Cloud console). Same shape as the Kite callback: the web app knows the
 * logged-in user, hands the one-time code to the worker, which owns the
 * client_secret and credential encryption. gmail.readonly only — see PROJECT_PLAN §3.3.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const error = searchParams.get('error');

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(`${origin}/login?next=%2Fsettings`);

  if (error || !code) {
    return NextResponse.redirect(`${origin}/settings?email_error=${error ?? 'no_code'}`);
  }

  const workerUrl = process.env.WORKER_BASE_URL;
  const workerSecret = process.env.WORKER_SHARED_SECRET;
  if (!workerUrl || !workerSecret) {
    return NextResponse.redirect(`${origin}/settings?email_error=not_configured`);
  }

  try {
    const res = await fetch(`${workerUrl}/actions/google/exchange-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Worker-Secret': workerSecret },
      body: JSON.stringify({ user_id: user.id, code }),
      cache: 'no-store',
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('[google/callback] worker exchange failed:', res.status, detail);
      return NextResponse.redirect(`${origin}/settings?email_error=exchange_failed`);
    }
  } catch (err) {
    console.error('[google/callback] worker unreachable:', err);
    return NextResponse.redirect(`${origin}/settings?email_error=worker_unreachable`);
  }

  return NextResponse.redirect(`${origin}/settings?connected=email`);
}
