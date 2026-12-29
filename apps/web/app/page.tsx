import { redirect } from 'next/navigation';

export default function Index() {
  // Auth gating happens in middleware; unauthenticated users hitting "/" are
  // sent to /login from there, authenticated users land on the dashboard.
  redirect('/dashboard');
}
