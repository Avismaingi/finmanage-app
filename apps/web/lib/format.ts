/**
 * Display formatting for the web app. Indian conventions: ₹, the lakh/crore
 * grouping, IST dates. A separate speech layer (worker `speech.py`) handles the
 * spoken-word forms for the podcast.
 */

const INR = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

const INR_WHOLE = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

/** ₹1,24,300.50 — full precision. */
export function inr(amount: number): string {
  return INR.format(amount);
}

/** ₹1,24,300 — no paise, for headline figures. */
export function inrWhole(amount: number): string {
  return INR_WHOLE.format(Math.round(amount));
}

/**
 * Compact Indian form: ₹1.24 Cr, ₹3.4 L, ₹8,200. Used in dense stat pills.
 */
export function inrCompact(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_00_00_000) return `${sign}₹${round(abs / 1_00_00_000)} Cr`;
  if (abs >= 1_00_000) return `${sign}₹${round(abs / 1_00_000)} L`;
  if (abs >= 1_000) return `${sign}₹${round(abs / 1_000)}k`;
  return `${sign}₹${Math.round(abs)}`;
}

function round(n: number): string {
  return (Math.round(n * 100) / 100).toString();
}

/** +0.8% / −1.2% with an explicit sign and one decimal. */
export function pct(fraction: number, digits = 1): string {
  const sign = fraction > 0 ? '+' : fraction < 0 ? '−' : '';
  return `${sign}${Math.abs(fraction * 100).toFixed(digits)}%`;
}

/** Signed absolute delta, e.g. "+₹12,400" / "−₹3,100". */
export function signedInr(amount: number): string {
  const sign = amount > 0 ? '+' : amount < 0 ? '−' : '';
  return `${sign}${inrWhole(Math.abs(amount))}`;
}

/** 'gain' | 'loss' | 'flat' — drives the sage/terracotta/muted colour choice. */
export function direction(value: number): 'gain' | 'loss' | 'flat' {
  if (value > 0) return 'gain';
  if (value < 0) return 'loss';
  return 'flat';
}

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;
const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * The date's parts as seen in Asia/Kolkata. Assembled by hand rather than
 * relying on `month: 'short'`, whose abbreviation ("Sep" vs "Sept") shifts with
 * the runtime's ICU version — bad for a report that gets snapshot-tested and
 * read aloud.
 */
function istParts(d: Date | string): {
  weekday: string;
  day: number;
  month: string;
  year: number;
} {
  const date = typeof d === 'string' ? new Date(d) : d;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  // Re-derive the weekday from a stable table via a UTC anchor of the IST calendar date.
  const y = Number(get('year'));
  const m = Number(get('month'));
  const day = Number(get('day'));
  const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
  return { weekday: WEEKDAYS[dow], day, month: MONTHS_SHORT[m - 1], year: y };
}

/** "Tuesday, 9 Sep" — the dashboard kicker. */
export function istDate(d: Date | string): string {
  const { weekday, day, month } = istParts(d);
  return `${weekday}, ${day} ${month}`;
}

/** "9 Sep" — compact. Only safe where the year is implicit (e.g. "this month"). */
export function istShort(d: Date | string): string {
  const { day, month } = istParts(d);
  return `${day} ${month}`;
}

/**
 * "9 Sep" within the current year, "9 Sep 2025" outside it. Use this for anything
 * that can be historical — statement due dates, last-activity, balance as-of. A
 * bare "30 Mar" next to a bare "2 Sep" reads as a near date when it is in fact
 * six months old, which is how stale dues went unnoticed on the Cards screen.
 */
export function istShortY(d: Date | string, now: Date | string = new Date()): string {
  const { day, month, year } = istParts(d);
  return year === istParts(now).year ? `${day} ${month}` : `${day} ${month} ${year}`;
}

/**
 * Whole days between two IST calendar dates; positive when `d` is in the past.
 * Calendar-based (not elapsed ms) so "yesterday" is 1 regardless of clock time.
 */
export function daysAgo(d: Date | string, now: Date | string = new Date()): number {
  const a = istParts(d);
  const b = istParts(now);
  const toUtc = (p: { day: number; month: string; year: number }) =>
    Date.UTC(p.year, (MONTHS_SHORT as readonly string[]).indexOf(p.month), p.day);
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

/**
 * How out-of-date a figure is, in words, or null when it is current enough to
 * need no caveat. Keeps "as of" lines honest for balances and statements that
 * stopped arriving months ago.
 */
export function stalenessLabel(
  d: Date | string,
  now: Date | string = new Date(),
  thresholdDays = 45,
): string | null {
  const days = daysAgo(d, now);
  if (days < thresholdDays) return null;
  const months = Math.round(days / 30.44);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} old`;
  const years = Math.floor(months / 12);
  return `over ${years} year${years === 1 ? '' : 's'} old`;
}

/** "as of Tuesday's close" — honesty string for stale holdings. */
export function asOfClose(d: Date | string): string {
  return `as of ${istParts(d).weekday}'s close`;
}

const IST_TIME = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});

/** "8:12 am" / "Yesterday" / "3 Sep" — transaction-list style relative time. */
export function relativeTxnTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const diffDays = Math.round(
    (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) -
      Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) /
      86_400_000,
  );
  if (diffDays <= 0) return IST_TIME.format(d).toLowerCase();
  if (diffDays === 1) return 'Yesterday';
  return istShortY(iso, now);
}

/**
 * Tidy a raw bank-alert merchant for display. Card networks send SHOUTING,
 * truncated names ("ZOMATO", "AMAZON PAY IN E COMMERCE"); title-case those. Names
 * that already carry their own casing or punctuation ("PYU*ZOMATO", "am.Nord*VPNcom")
 * are left untouched — reshaping them does more harm than good.
 */
export function prettyMerchant(raw: string): string {
  const s = raw.trim();
  if (!s) return 'Unknown';
  const looksShouted = s === s.toUpperCase() && /[A-Z]/.test(s) && !/[*.]/.test(s);
  if (!looksShouted) return s;
  return s
    .toLowerCase()
    .replace(/\b([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** mm:ss for audio durations. */
export function duration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
