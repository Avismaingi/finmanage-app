# FinManage — Project Plan

Personal finance operating system: portfolio tracking (Zerodha first, multi-vendor later),
credit-card & bank expense intelligence (CRED-inspired, email-sourced), a daily financial
report, and a generated audio podcast of that report.

Owner: Avneet Singh Maingi · Started: 2026-09-10 · Status: in progress, see [`ROADMAP.md`](./ROADMAP.md)

**Build plan:** see [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md) — repo layout,
schema DDL, job schedule, API contracts, and the phase-by-phase ticket breakdown.

---

## 1. Product summary

One app, five surfaces:

| Surface | What it does |
|---|---|
| **Portfolio** | Live holdings, P&L, XIRR, allocation, per-instrument history. Zerodha now; vendor-agnostic adapters. |
| **Spend** | Credit-card and bank transactions parsed from email. Categorised, merchant-normalised, bill due dates. |
| **Report** | A daily written report: market wrap, what moved *your* holdings and why, spend check, one concept. |
| **Podcast** | That report, spoken. In-app player **and** a private podcast RSS feed you can subscribe to in any podcast app. |
| **Learn** | Explainers grounded in your own portfolio, tappable glossary, a progressive concept track. |

---

## 2. Decisions locked

| Decision | Choice | Why |
|---|---|---|
| Form factor | Web-first PWA, React Native later | Ship faster; API layer built vendor- and client-agnostic from day one |
| Hosting | Managed cloud (Supabase + Vercel + Railway) | Always-on cron for the daily report; no home machine dependency |
| Broker data | **Kite Connect Personal (free)** | Holdings/positions/orders/funds at zero cost |
| Market data | **Not** from Kite — NSE bhavcopy + AMFI + Yahoo | Kite Personal excludes market data; free sources cover it fully |
| Report prose | Templated now, LLM later | Deterministic, no hallucinated numbers; LLM slots in behind an interface |
| TTS | Kokoro (local model, in our container) | Free, private, decent quality; provider is pluggable |
| News scope | India + global macro | Fed / crude / USDINR move Indian markets |
| Expense sources | CC alerts + statement PDFs + bank/UPI alerts + CAS | Alerts are real-time, statements are authoritative |

---

## 3. Hard constraints discovered (read this before building)

### 3.1 Kite Connect Personal has no market data

Personal (free) gives `holdings`, `positions`, `orders`, `margins`, `funds`.
It does **not** give quotes, historical candles, or the WebSocket tick stream — those
remain on the ₹500/mo Connect plan.

**Consequence:** price and history come from elsewhere. Price source stack:

| Need | Source | Cost | Official? |
|---|---|---|---|
| Equity/ETF EOD OHLCV | NSE daily bhavcopy CSV (archives) | Free | Yes |
| Equity history / near-live LTP | Yahoo Finance (`RELIANCE.NS`) | Free | No — unofficial |
| Mutual fund NAV | AMFI `NAVAll.txt`, daily | Free | Yes |
| Indices & global macro | Yahoo (`^NSEI`, `^BSESN`, `^GSPC`, `USDINR=X`, `CL=F`) | Free | No |

Wrap all of these behind one `PriceSource` interface with a fallback chain, so an
unofficial source breaking degrades rather than breaks.

### 3.1a VERIFIED 2026-09-13 against a live Personal-tier account — this was wrong

The "no market data" line on Zerodha's pricing page describes the *market-data
endpoints* (`quote`, `ltp`, `ohlc`, `historical_data`). It does **not** mean the
portfolio endpoints come back priceless. Confirmed live on the free tier:

| Endpoint | Free tier | What it gives |
|---|---|---|
| `holdings()` | ✅ works | `last_price` **and** `close_price` populated → current value *and* day-change, no external source needed |
| `mf_holdings()` | ✅ works | Coin mutual funds, with `average_price` cost basis (`pnl`/`xirr` come back 0 — compute them ourselves) |
| `mf_sips()` | ✅ works | Active SIPs with `next_instalment` + amount → upcoming-debit forecasting |
| `margins()` | ✅ works | Cash balance per segment |
| `profile()` | ✅ works | Real user name/email |
| `positions()`, `orders()`, `trades()` | ✅ work | Intraday/F&O, order and trade history |
| `historical_data()` | ❌ paid | The only genuinely missing piece — still needs bhavcopy/Yahoo, and only for **charts**, not valuation |

**Consequence for Phase 2:** valuation, day-change and allocation need *no* price
pipeline at all. The `PriceSource` chain above is now only required for historical
series (charts, XIRR over time) — a much smaller, later job than originally scoped.

**Consequence for Phase 1:** `mf_holdings()` is not optional. A portfolio that's
mostly Coin looks ~80% empty without it.

### 3.2 The Kite access token dies every morning — this is the #1 operational risk

Kite access tokens are invalidated daily (~06:00 IST) and regenerating one requires an
interactive browser login. There is no refresh token. Automating around it violates ToS.

**Therefore the daily report must never block on Zerodha.** Architecture rule:

- Holdings are **snapshotted daily into our own DB**. The report reads the snapshot.
- Prices come from sources that need no auth.
- A push notification at 08:00 IST deep-links to a one-tap "Reconnect Zerodha" flow (~15s).
- If the token is stale, the report still generates and is marked
  `holdings_as_of: <date>` in the UI and read aloud as "as of Tuesday's close".

This single rule is what makes the product reliable. Do not compromise it.

### 3.3 Gmail: OAuth only, and the app must be published

- App Passwords / IMAP basic auth are being phased out through 2026 — **do not build on IMAP.**
- `gmail.readonly` is a *restricted* scope.
- An OAuth app in **Testing** status issues refresh tokens that **expire after 7 days** —
  which would silently kill expense ingestion every week.
- **Fix:** set the consent screen to **Production**. Unverified + Production still works for
  personal use (an "unverified app" warning screen once, 100-user cap) and refresh tokens
  no longer expire under the 7-day rule.

**Fallback if restricted-scope friction is unacceptable (Option B):** create a Gmail filter
that auto-forwards bank/card alerts to a dedicated ingest address handled by an
inbound-email webhook (Postmark / Cloudflare Email Routing). No Google scopes at all.
Keep the parser layer identical so either front end works.

### 3.4 Local TTS needs a container, not serverless

Kokoro will not run on Vercel functions (size and duration limits). It lives in the Python
worker on Railway/Fly, which is also where cron, PDF parsing and ingestion run.

---

## 4. Architecture

```
                    ┌──────────────────────────────┐
                    │  Next.js PWA  (Vercel)       │
                    │  dashboard · spend · player  │
                    └──────────────┬───────────────┘
                                   │ REST + Supabase client
                    ┌──────────────┴───────────────┐
                    │  Supabase                    │
                    │  Postgres · Auth · Storage   │
                    │  RLS on every table          │
                    └──────────────┬───────────────┘
                                   │
                    ┌──────────────┴───────────────┐
                    │  Python worker (Railway)     │
                    │  FastAPI + APScheduler       │
                    ├──────────────────────────────┤
                    │ adapters/  broker · email    │
                    │ prices/    bhavcopy·amfi·yf  │
                    │ news/      rss · nse · rbi   │
                    │ report/    compose → script  │
                    │ tts/       kokoro → mp3      │
                    │ feed/      podcast rss       │
                    └──────────────────────────────┘
```

**Stack:** Next.js 15 (App Router) · TypeScript · Tailwind · shadcn/ui · Framer Motion ·
TanStack Query · Recharts. Worker: Python 3.12 · FastAPI · SQLAlchemy · pydantic ·
`kiteconnect` · `pdfplumber` · `feedparser` · `kokoro-onnx`.

**Why polyglot:** PDF statement parsing, the official Kite SDK, and Kokoro are all
materially better in Python. The alternative (all-TypeScript) is simpler to operate but
means fighting three libraries. Recommendation: accept the split — the boundary is just
HTTP + Postgres.

### 4.1 The abstraction that matters most

Everything vendor-specific hides behind two registries:

```python
class BrokerAdapter(Protocol):
    def auth_url(self, state: str) -> str: ...
    def exchange_token(self, request_token: str) -> Credentials: ...
    def fetch_holdings(self) -> list[Holding]: ...
    def fetch_positions(self) -> list[Position]: ...
    def fetch_orders(self, since: date) -> list[Trade]: ...
    def fetch_ledger(self, since: date) -> list[LedgerEntry]: ...

class EmailParser(Protocol):
    matches: SenderPattern          # (from_domain, subject_regex)
    def parse(self, msg: Email) -> list[RawTransaction]: ...
```

- `ZerodhaAdapter` first. `UpstoxAdapter`, `GrowwAdapter`, `AngelOneAdapter` are then
  purely additive — no core changes.
- `CsvImportAdapter` is the universal escape hatch for any broker without an API.
- Each bank is one small parser module + a fixture file of real (redacted) emails + a test.
  Adding HDFC support should be a 40-line PR.

---

## 5. Data model

```
users
accounts            id, user_id, vendor, kind(broker|credit_card|bank|mf_registrar),
                    display_name, external_id, credentials_ref, status, last_synced_at
instruments         id, isin, symbol, exchange, name, kind(equity|etf|mf|bond),
                    sector, yahoo_ticker, amfi_code
holdings_snapshots  account_id, instrument_id, as_of_date, qty, avg_price, ltp,
                    market_value, unrealised_pnl        -- daily rows = free time series
trades              account_id, instrument_id, side, qty, price, fees, executed_at,
                    external_order_id
prices_daily        instrument_id, date, open, high, low, close, volume, source
transactions        account_id, txn_at, amount, direction, merchant_raw,
                    merchant_normalized, category_id, source(email_alert|statement|manual),
                    source_ref, dedupe_hash, confidence
categories          name, parent_id, icon, is_system
card_statements     account_id, period_start, period_end, total_due, min_due, due_date,
                    pdf_ref, paid_at
news_items          source, url, title, summary, published_at, tickers[], topics[],
                    sentiment, raw_hash
reports             report_date, kind(daily|weekly|event), headline, body_md, script_text,
                    audio_ref, duration_s, holdings_as_of, status
report_impacts      report_id, news_item_id, instrument_id, direction, note
concepts            slug, title, body_md, level, prerequisites[]
user_concept_state  user_id, concept_id, status, seen_at, quiz_score
ingestion_runs      source, started_at, finished_at, status, items_in, items_new, error
```

**Reconciliation rule (the subtle part):** a real-time card alert and the same line on the
monthly statement are the *same* transaction. Dedupe on
`hash(account, amount, last4, date ±2d, normalized_merchant)`. Alerts are provisional;
when a statement lands it **wins** and upgrades the row to `confidence: high`. Get this
right early, or spend numbers will quietly double-count.

---

## 6. Daily report & podcast pipeline

Cron, 07:00 IST (after AMFI NAV publishes and US markets close):

1. **Refresh prices** — bhavcopy + AMFI NAV + Yahoo for indices/global
2. **Snapshot portfolio** — value, day change, XIRR, allocation drift, top movers
3. **Ingest news** — RSS (ET Markets, Mint, Business Standard, Reuters India, Moneycontrol),
   NSE corporate announcements, RBI press releases; global macro calendar
4. **Match news → holdings** — ticker aliases, company-name fuzzy match, sector mapping
5. **Compose script** — deterministic sections; numbers are never model-generated
6. **Synthesise** — Kokoro → mp3 → Supabase Storage
7. **Publish** — `reports` row + append to podcast RSS + push notification

### Episode structure (~5 min)

```
Cold open          "Good morning. Your portfolio is up 0.8% — ₹12,400 — as of Tuesday's close."
Market wrap        Nifty, Sensex, Bank Nifty, USDINR, crude, S&P overnight
Your movers        Top 3 up / down, each with the news item that explains it
What touches you   2–3 news items mapped to specific holdings, with an impact note
Spend check        Yesterday vs 30-day average; next card due date and amount
Concept of the day 60 seconds on one idea, drawn from your own portfolio
Sign-off
```

**Podcast delivery:** generate a real RSS 2.0 feed at a private, unguessable, rotatable
token URL. That makes the whole thing subscribable in Apple Podcasts / Pocket Casts /
Spotify — you get native background playback, download and playback speed for free
instead of building a player. The in-app player is then a convenience, not the only path.

---

## 7. Phases

| Phase | Scope | Exit criterion |
|---|---|---|
| **0 — Foundation** | Monorepo, Docker Compose, Supabase project, schema + migrations, CI, design tokens from the reference UI | `docker compose up` runs web + worker + db locally |
| **1 — Zerodha** | Kite OAuth flow, reconnect UX, holdings sync, daily snapshot job, portfolio dashboard | Real holdings render; token expiry degrades gracefully |
| **2 — Prices & analytics** | `PriceSource` chain, `prices_daily` backfill, charts, XIRR, allocation, instrument detail | Portfolio history chart over 1Y |
| **3 — Spend (CRED layer)** | Gmail OAuth (Production), alert parsers, statement PDF parsing, dedupe/reconcile, categorisation, spend UI, bill reminders | A month of card spend, correctly categorised, no duplicates |
| **4 — News** | RSS + NSE + RBI ingestion, dedupe, holdings matching, news feed UI | News items correctly attributed to holdings |
| **5 — Report & podcast** | Script composer, Kokoro TTS, storage, RSS feed, in-app player, push notification | An episode lands in a podcast app at 07:00 daily |
| **6 — Learn** | Portfolio explainers, glossary tooltips, concept track + progress | Concept-of-the-day appears in the report |
| **7 — Expand** | Second broker adapter, CSV import, React Native client | A non-Zerodha account works with zero core changes |
| **8 — AI agent** *(future)* | Tool-calling agent over your own data: "why did I lose money in March?", "am I overexposed to banks?" | — |

Phases 1–2 prove the whole thing works. Phase 3 is the largest and riskiest.

---

## 8. Security

- **Encrypt credentials at rest** — app-level AES-GCM, key in env (Doppler / Vercel env),
  never stored in the DB alongside the ciphertext.
- **RLS on every table**, keyed to `user_id`. No service-role key ever reaches the browser.
- **Gmail:** `gmail.readonly` only. Do **not** persist full message bodies — extract, store
  fields + `message_id`, discard the body.
- **Kite has no granular scopes** — the same key that reads holdings can place orders.
  Mitigation: never write an order-placement code path; keep the key server-side only.
- **Podcast feed token:** ≥32 bytes random, rotatable from settings. Assume the URL leaks
  eventually — it should expose only report audio, nothing else.
- No secrets in the repo; `.env.example` only.

---

## 9. Risk register

| Risk | Severity | Mitigation |
|---|---|---|
| Kite daily token expiry | High | Snapshot-first architecture (§3.2); report never blocks on broker |
| Yahoo Finance is unofficial and may break | Medium | `PriceSource` fallback chain; NSE bhavcopy (official) primary for equities |
| Gmail restricted-scope verification friction | Medium | Publish unverified to Production; email-forwarding fallback (§3.3 Option B) |
| Bank email templates change silently | Medium | Fixture-based parser tests; alert when parse-failure rate crosses a threshold |
| Duplicate transactions (alert vs statement) | Medium | Dedupe hash + statement-wins reconciliation, built in Phase 3 not retrofitted |
| Kokoro sounds too synthetic to enjoy | Low | `TTSProvider` interface; swapping to a paid voice is a config change |
| Scope creep | High | Phase gates; Phase 8 (agent) explicitly deferred |

---

## 10. Cost

| Item | Monthly |
|---|---|
| Kite Connect Personal | ₹0 |
| Supabase free tier | ₹0 (Pro ~$25 if outgrown) |
| Vercel hobby | ₹0 |
| Railway worker (always-on, ~1 GB for Kokoro) | ~$5 |
| Price / news data | ₹0 |
| TTS | ₹0 |
| **Total** | **~$5/mo** |

Adding Claude for report prose later: roughly $1–3/mo at one report a day.

---

## 11. Open items

1. ~~Design reference inaccessible~~ — **resolved.** The export landed at
   `Finance Manager App Design/`; extracted to `docs/design/` and ported into the web app
   (the "Organic" system: warm cream/terracotta/sage, Caprasimo + Figtree, over-rounded,
   audio-first). Note the source design is a USD consumer-spending app ("Sprout"); we took
   its visual language and applied it to our feature set.
2. Which banks/cards specifically? Each needs its own email parser + fixtures. **Still open** —
   sizes Phase 3.
3. Confirm whether Kite Personal populates `last_price` on `holdings` (Phase 1, ~10 minutes).
4. Podcast voice preference — Kokoro ships several; pick one during Phase 5.
5. Stable public domain for the Kite redirect URL — needed before Phase 1.

Build status: [`ROADMAP.md`](./ROADMAP.md).
