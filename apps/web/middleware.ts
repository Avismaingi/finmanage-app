import { NextResponse, type NextRequest } from 'next/server';

import { isDemoMode } from '@/lib/demo/mode';
import { updateSession } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  // Demo mode has no Supabase project to authenticate against — let everything
  // through. See lib/demo/mode.ts.
  if (isDemoMode()) return NextResponse.next();
  return updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Everything except Next internals and static assets. Auth gating and the
     * public /feed carve-out live in updateSession().
     */
    '/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|icons/).*)',
  ],
};
