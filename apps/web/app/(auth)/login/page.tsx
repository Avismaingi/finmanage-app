'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

import { createClient } from '@/lib/supabase/client';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next') ?? '/dashboard';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'password' | 'magic'>('password');
  const [status, setStatus] = useState<'idle' | 'busy' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState('');

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus('busy');
    setMessage('');
    const supabase = createClient();

    if (mode === 'magic') {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
      });
      if (error) {
        setStatus('error');
        setMessage(error.message);
        return;
      }
      setStatus('sent');
      return;
    }

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setStatus('error');
      setMessage(error.message);
      return;
    }
    router.replace(next as Parameters<typeof router.replace>[0]);
    router.refresh();
  }

  return (
    <main className="relative flex min-h-dvh overflow-hidden">
      {/* Decorative organic blobs — the one bit of brand warmth this otherwise
          quiet, functional screen gets (see docs/design/TOKENS.md: "over-round,
          use circles/blobs as decoration"). Clipped to the viewport, inert. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-24 -top-28 h-72 w-72 rounded-full bg-accent-300 opacity-40 blur-3xl" />
        <div className="absolute -bottom-32 left-10 h-80 w-80 rounded-full bg-sage-300 opacity-40 blur-3xl md:left-[28%]" />
      </div>

      <div className="relative z-10 flex w-full flex-col justify-center px-6 py-12 md:w-[46%] md:min-w-[380px] md:px-16 lg:px-20">
        <p className="kicker">FinManage</p>
        <h1 className="mb-1 text-[36px]">Welcome back</h1>
        <p className="text-muted mb-6 text-sm">
          Your money, portfolio and morning brief in one place.
        </p>

        {status === 'sent' ? (
          <div className="card elev-sm">
            <p className="text-sm">
              Check <strong>{email}</strong> for a sign-in link.
            </p>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-3">
            <label className="field">
              Email
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input"
              />
            </label>

            {mode === 'password' && (
              <label className="field">
                Password
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input"
                />
              </label>
            )}

            <button
              type="submit"
              disabled={status === 'busy'}
              className="btn btn-primary btn-block mt-1"
            >
              {status === 'busy' ? 'One moment…' : mode === 'magic' ? 'Send sign-in link' : 'Sign in'}
            </button>

            <button
              type="button"
              className="btn btn-ghost self-start"
              onClick={() => setMode(mode === 'password' ? 'magic' : 'password')}
            >
              {mode === 'password' ? 'Email me a link instead' : 'Use a password'}
            </button>

            {status === 'error' && <p className="text-sm text-accent-700">{message}</p>}
          </form>
        )}
      </div>

      {/* Brand panel — desktop only, mirrors the sidebar's warm fill so sign-in
          feels like the same product rather than a bolted-on auth form. */}
      <div className="on-accent relative z-10 hidden flex-1 items-end bg-accent-800 p-14 md:flex">
        <div aria-hidden className="absolute right-16 top-16 h-40 w-40 rounded-full bg-white/10" />
        <div aria-hidden className="absolute bottom-24 right-32 h-24 w-24 rounded-full bg-sage-300/25" />
        <div className="relative max-w-[380px]">
          <p className="kicker">Every morning</p>
          <p className="mt-2 font-heading text-[32px] leading-tight">Your money, out loud.</p>
          <p className="mt-3 text-[14px] leading-relaxed opacity-80">
            Portfolio, spend and a short audio briefing — read the day&apos;s numbers, or hear
            them on the way out the door.
          </p>
        </div>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
