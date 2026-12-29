# FinManage — Roadmap

**Single source of truth for phase scope and status.** Supersedes the phase breakdown
that was in `IMPLEMENTATION_PLAN.md` §7. The other
docs keep their roles: `PROJECT_PLAN.md` = what/why + hard constraints, `IMPLEMENTATION_PLAN.md`
= schema/service design/reconciliation algorithm, `docs/design/` = the design system.

Refined 2026-09-13 after Phase 0 completion and a real Zerodha connection that overturned a
core assumption — see the "What changed and why" note at the bottom. Phase 3 updated
2026-09-14 after a full data-correctness audit.

Legend: ✅ done · 🟡 in progress · ⬜ not started · ❌ cut/deferred

Estimates: one part-time developer, "d" = working day.

---

## Status at a glance

| Phase | Scope | Status |
|---|---|---|
| 0 | Foundation | ✅ **done** |
| 1 | Zerodha portfolio (equity + MF + SIPs + cash) | ✅ **done** |
| 2 | Analytics (allocation, concentration, instrument detail) | 🟡 **core done**, charts/XIRR → 2b |
| 3 | Spend / CRED layer (email) — largest, riskiest | 🟢 **complete & live**; polish items below |
| 4 | News | ✅ **done** |
| 5 | Report & podcast | ⬜ **next** (de-risked — Gemini + podcast script proven in demo) |
| 6 | Learn | ⬜ |
| 7 | Expand (multi-broker, React Native) | ⬜ |
| 8 | AI agent | ❌ deferred |

---

## Phase 0 — Foundation ✅ DONE

Monorepo, schema, RLS, auth shell, CI, design system, credential encryption — all built,
all verified against live infrastructure (not just written).

- Web (Next.js 15 PWA) + worker (FastAPI) + `packages/shared-types` monorepo; `pnpm` + `uv`
- 20-table Postgres schema, 6 migrations, seed data — applied via `supabase db reset`, verified in `psql`
- RLS on every table + a real cross-user isolation test (`apps/worker/tests/test_rls.py`, 5 tests) wired into CI
- AES-256-GCM credential envelope with key versioning (`crypto.py`, 10 tests)
- Supabase Auth: `/login` → real session → RLS-scoped queries, verified end-to-end
- "Organic" design system extracted from the Claude Design export → `globals.css` + Tailwind
- CI green on GitHub (web / worker / migrations+RLS jobs)
- **Demo mode** (`lib/demo/`, SQLite): the whole UI is previewable with mock data and
  auto-disables the moment real Supabase env vars are present — dev convenience, not a phase
- **Deferred, needs a Sentry account (you):** P0-9 error tracking. Env slots exist; not blocking.

---

## Phase 1 — Zerodha portfolio ✅ DONE

All remaining items below shipped 2026-09-13: scheduled daily sync (APScheduler in the
worker lifespan), reconnect banner + Settings→Accounts with working Sync-now, hero
day-change, SIPs card, cash + real account name. Verified against a live account. `fetch_orders`→trades backfill is the one piece left as a
thin follow-up (not needed for the portfolio view; matters for XIRR in 2b).

### Original remaining list (now done) 🟡→✅

**Reshaped by reality:** the free Personal tier returns far more than the plan assumed
(live prices, MF, SIPs, cash — see bottom note). So Phase 1 now owns the *complete*
portfolio picture, not just demat equity.

### Done ✅
| ID | Task |
|---|---|
| P1-1 | `BrokerAdapter` protocol + registry (`adapters/broker/`) |
| P1-2 | `ZerodhaAdapter`: `login_url`, `exchange_token` — verified against Kite's live endpoint |
| P1-3 | Kite callback route (`/api/kite/callback`) → worker token exchange (secret never leaves worker) |
| P1-4 | `fetch_holdings` (equity/ETF/SGB) → instrument upsert by ISIN → `holdings_snapshots` |
| P1-4b | `fetch_mf_holdings` — **mutual funds** (missing from the first version) |
| P1-5 | ✅ **VERIFIED:** Personal tier populates `last_price` + `close_price`. Valuation & day-change need no external price source. |
| P1-8a | Dashboard: real holdings grouped by asset kind, allocation split, fund names, sorted by value |
| P1-10 | `/actions/sync-holdings` — re-sync without reconnecting; stale-token path marks account, keeps last snapshot |
| — | `day_change`/`close_price` columns (migration `20260913000001`); PWA icons |

### Remaining 🟡
| ID | Task | Acceptance | Est |
|---|---|---|---|
| P1-6 | Scheduled daily `sync_holdings` job (APScheduler cron, 09:15–15:30 IST) | Runs unattended; stale token no-ops, no error spam | 0.5d |
| P1-7 | **Reconnect UX** — stale-account banner + one-tap relogin on dashboard/settings | Token expiry → visible prompt → reconnect in <20s | 0.5d |
| P1-8b | Hero day-change (data now captured, needs display) + "as of \<date\>" honesty line | Day change matches Kite to the rupee after a fresh sync | 0.5d |
| P1-11 | **SIPs** → `mf_sips` capture + "Upcoming investments" card (monthly total, next dates) | Active SIPs + next-instalment dates shown | 1d |
| P1-12 | **Cash balance** (`margins`) + real account name (`profile`, replaces the client-ID label) | Cash shown; account labelled by real name | 0.5d |
| P1-9 | `fetch_orders` → `trades` backfill (idempotent) | Duplicate runs insert nothing new | 1d |
| P1-13 | Settings → Accounts: connection status, last-synced, manual "Sync now", disconnect | All four work against the real account | 0.5d |

**Gate:** full portfolio (equity + MF + SIPs + cash) on screen, reconciling to Kite to the
rupee, surviving a token expiry with a clean reconnect — no manual DB work.

---

## Phase 2 — Analytics 🟡 (core done; historical charts + XIRR deferred to 2b, with reason)

Scoped hard to **what's correct with the data we can actually get free**. A key constraint
surfaced during the build: a true portfolio-value-over-time chart needs *historical
holdings* (what you held on each past date). Kite's free tier gives current holdings +
today's orders only — not a dated position history from inception — so a real multi-year
portfolio curve is **not reconstructable** from free data, and XIRR (which needs
cash-flow-dated trades) is likewise not reliable. Rather than fake either in a finance app,
Phase 2 ships the correct analytics and defers the rest to 2b behind honest labels.

### Done ✅
| ID | Task |
|---|---|
| P2-6 | Allocation analytics: asset-class split (dashboard pills) + **concentration flags** (holding ≥20% of book) + absolute return % over cost basis — all pure, unit-tested |
| P2-7 | **Instrument detail page** (`/portfolio/[id]`): position economics — qty/units, avg cost, LTP, invested, market value, day-change, absolute return; value-since-connected trend from our own snapshots. Holdings rows link into it. |

### Deferred to Phase 2b (needs paid data or fragile scrapers — documented, not hidden)
| ID | Task | Why deferred |
|---|---|---|
| P2-4 | Portfolio value chart over 1M/6M/1Y | Needs historical *holdings*, which free Kite doesn't provide. Our daily-snapshot series is the honest substitute and grows over time. |
| P2-5 | XIRR / CAGR | Needs cash-flow-dated trade history from account inception; free tier gives only today's orders. Absolute return (shipped) is the correct figure available now. |
| P2-2/3 | External price-history pipeline (AMFI history via mfapi.in, Yahoo, NSE bhavcopy) → per-instrument multi-month charts | Fragile external scrapers + ISIN→scheme-code mapping; real infra. Best built with the worker's `prices_daily` + cron, alongside Phase 5's report pipeline which also needs prices. |

**Note:** intraday/historical `historical_data` is the one genuinely paid Kite endpoint.

---

## Phase 3 — Spend / CRED layer 🟢 (complete & live — card spend, transfers, statements, dues, categories, all five banks; polish items remain)

The other half of the app and the hardest part. Strategy: build the correctness-critical
core first, in isolation, fully tested — *then* wire the fragile I/O (Gmail, bank templates)
onto it. Now running end-to-end against a live Gmail inbox.

### Done ✅
| ID | Task |
|---|---|
| P3-1 | Gmail OAuth (Testing mode; 7-day token expiry accepted until deployed) + credential storage (reuses the AES-GCM cipher) |
| P3-2 | `gmail_client.py` fetch (txn-keyword-filtered query, 365-day backfill) + `ingest_email` job (manual trigger; scheduled TODO) |
| P3-3 | `EmailParser` protocol + registry + dispatch (`adapters/email/`) — unknown sender → `(None, [])`, never crashes |
| P3-4 | **HDFC card, HDFC account (UPI/IMPS/NEFT), ICICI card parsers — tuned to REAL redacted alert formats.** Card gated on "Credit Card <NNNN>"; account gated on "A/c … debited"; e-mandate notices skipped. Golden tests from real samples. |
| P3-5 | Merchant normalisation (`merchant_key`) — "AMAZON RETAIL BLR" → "amazon retail" |
| P3-8 | **Reconciliation engine** (`spend/reconcile.py`) — date-inclusive `dedupe_hash` vs date-free `match_key`; alert→statement upgrade, ±2-day auth/settlement drift, refund linking, never nets/deletes. **17 adversarial unit tests.** |
| P3-8b | **Persist bridge** (`spend/persist.py`) — parse → reconcile → `transactions` table, incl. `resolve_account`, candidate/refund lookup, literal-dup guard via `unique(account_id, dedupe_hash)`. |
| P3-10 | **Spend UI wired to real `transactions`** — interactive `ActivityList` (Card/Transfers/Review filters), dashboard recent activity, historical-backfill-aware headers, channel chips. |
| — | **Channel differentiation** (`channel` col: credit_card/upi/imps/neft/pos/atm) + **running-balance capture** ("Available balance" from bank alerts). Transfers kept separate from card-spend totals. |
| — | Schema: `transactions.reverses_id`, `last4`, `channel`, `running_balance`; migrations applied |

**Verified end-to-end (2026-09-13)** against live Gmail with 0 misparsed rows.

### Done ✅ (this pass)
| ID | Task |
|---|---|
| P3-2b | **Scheduled spend sync** — `sync_spend:run` cron (08:15/14:15/21:15 IST) runs email + statement ingestion for every user with a connected inbox. Manual "Sync now" buttons remain for on-demand. |
| P3-6 | **Categorisation (rules)** — `spend/categorize.py` maps merchant/channel → system category; applied at persist + backfilled. Most transactions auto-binned (Food/Groceries/Transport/Shopping/Subscriptions/Bills/Health/Transfers/Interest/Fees). User-override + learned rules layer on later. |
| P3-7 | Statement PDF ingestion — **Bank of Baroda DONE**. SBI parser pending a real SBI e-statement sample. |
| — | **Settings cards** — statement-password entry (encrypted) + one-click Sync spend / Sync statements. |

### Done ✅ (second pass)
| ID | Task |
|---|---|
| P3-6b | **Category override** — the transaction sheet has a "Change category" picker; writes `category_id` via `/api/transactions/[id]` (RLS-scoped). Learned merchant_rules still to come. |
| P3-9 | **Review-queue + sheet actions persisted** — Mark/unmark recurring, flag/clear review, exclude-from-budget now write to the DB (real mode); demo stays toast-only. Excluded rows drop out of spend. |
| P3-11 | **Cards & accounts view** (`/cards`) — per-account tracked spend, txn count, last activity, and latest balance (bank). *Dues/due-dates/reminders* still need credit-card statement PDFs (see below). |

### Done ✅ (third pass — statements + card features)
| ID | Task |
|---|---|
| P3-7 | Statement parsers complete: **BoB, SBI, HDFC savings/combined, HDFC Regalia Gold CC, ICICI Amazon Pay CC** (all decrypt via stored per-bank passwords; balance-delta ledgers or CC line parsing). |
| P3-11b | **Card dues/due-date/reminders** — CC statements populate `card_statements` (total/min due, due date, period); Cards page shows dues + a reminder badge + statement history. |
| P3-16 | **Monthly + custom date-range views** — PeriodPicker on Spend filters server-side by month or from/to. |
| — | `merchant_key` strips glued city suffixes so statement rows reconcile with alerts. Salary → Income; Personal Care category. |

### Done ✅ (fourth pass — correctness audit, 2026-09-14)
| ID | Task |
|---|---|
| Axis | **Axis Vistara CC parser** (`axis_cc.py`) — live. Its summary regex originally matched only zero-due statements (non-zero amounts carry a `Dr`/`Cr` suffix), so months with a balance due were being dropped; fixed with a golden test. |
| — | **`.bank.in` sender migration.** Indian banks re-tokenised their mail domains in 2026; TLD-pinned filters silently dropped several months of SBI, ICICI and Axis statements, in both the fetch lists and the parsers' `matches()`. Fixed in both, with regression tests. Gmail `from:` matches whole tokens, so each bank lists pre- and post-migration spellings. |
| — | **Duplicate elimination.** `merchant_key` now squashes before stripping a glued city ("ZOMATO" vs "ZOMATONEW DELHI"); the reconciler matches merchants by prefix (statement truncation) and pairs rows by identical running balance (alert names the rail, statement names the payee). Double-counted movements removed via `scripts/dedupe_transactions.py`. |
| — | **`transactions.ledger_seq`** (migration `20260914000001`) — position within the source statement ledger, so a day's closing balance is unambiguous rather than an unstable sort. |
| — | **UI correctness:** `/cards` paginated past PostgREST's 1000-row cap (every per-account figure had been understated); year-aware dates + explicit staleness labels; dues total excludes stale statements; nearest-due was computing the *maximum* due date. |

### Done ✅ (fifth pass — Reports: category breakdown + data health, 2026-09-14)
| ID | Task |
|---|---|
| P3-17 | **Spend by category** (`/report`) — ranked breakdown for a month or custom range, plus a month-by-month series. Transfers and person-to-person UPI are held out of the totals and reported separately ("moved, not spent"), because they otherwise make every real category look negligible. |
| P3-19 | **Category drill-down + grouping** — `/spend?category=` filters server-side (by `category_id`, so the LEFT join survives and uncategorised rows are reachable), shown as a removable chip; the Reports bars link into it. A by-date / by-category toggle regroups the list, with category groups collapsed and carrying a subtotal — "Transfers" alone would otherwise bury every other category below a scroll. |
| P3-18 | **Data health** (`/report`) — a per-account × per-month coverage grid where a month with no rows is drawn hollow rather than pale, so a hole in ingestion is legible; plus uncategorised, needs-review and possible-duplicate counts, each linking into Activity. |

**Charts follow `dataviz`:** category bars are nominal, so they take one hue and get
their identity from labels — the validator rates this system's two hues
(`#c67139` / `#7a8a5e`) at ΔE 4.8 under protanopia and 12.8 for normal vision, a
hard fail as adjacent categorical series. Never seat them side by side as two
series. The coverage grid is sequential (one hue, darker = busier).

**What the new views exposed, still open:** EMIs and one-off recurring charges filed
under `Subscriptions`, and rows left `Uncategorised`. Both are categoriser work
(P3-6/P3-6c), now measurable rather than invisible.

### Done ✅ (sixth pass — Phase 3 closed out, 2026-09-14)
| ID | Task |
|---|---|
| P3-6c | **Learned merchant rules.** A category correction writes a `merchant_rules` row keyed on `merchant_normalized`, back-applies it to that merchant's history, and the worker consults it ahead of the keyword categoriser. |
| P3-2c | **Incremental email via `historyId`** (`accounts.gmail_history_id`). Asks Gmail what arrived since the cursor instead of re-listing a rolling window. Measured: a no-change run fetches 0 messages in ~1s. Gmail expires history after about a week and 404s a stale cursor — treated as "fall back to a dated scan", never an error, because this token is Testing-mode and reconnected about that often. |
| — | **Investment balances → net worth** (`manual_assets`). PPF, EPF, FDs, gold and property, entered by hand in Settings and counted in net worth and the allocation bar. Each row keeps its own as-of date and shows its age, since a typed balance goes stale silently. |

**Phase 3 is complete.** Remaining spend work is categoriser quality, which is now
*measurable* on `/report` rather than invisible. Rows are fixable one correction at a
time, and the correction sticks.

**Bank coverage (verified against a live mailbox):** HDFC ✅ (card alerts + A/c alerts +
CC statement w/ dues + combined savings statement), ICICI ✅ (card alerts + CC statement w/ dues),
Bank of Baroda ✅ (e-statement), SBI ✅ (e-statement), **Axis ✅ (Vistara CC statement)**.

**Duplicate counting is a recurring hazard, not a solved problem.** Re-run
`apps/worker/scripts/dedupe_transactions.py` (dry run) after any ingestion change;
anything that alters `merchant_key` additionally requires `--apply` to backfill
`dedupe_hash` and `merchant_normalized` *before* the next ingest.

**Gate:** one full month of card spend, correct to the rupee, zero duplicates. — met.

---

## Phase 4 — News ✅ (complete 2026-09-14)

### Done ✅
| ID | Task |
|---|---|
| P4-1 | **RSS ingestion** — ET Markets, Livemint, Business Standard, Moneycontrol, RBI. Dedup on `raw_hash` = sha256(canonical url + title); the URL's query string is stripped first, or per-fetch `utm_*` tracking makes every poll look like new articles. **Reuters India is not included**: they retired public RSS and the endpoint no longer resolves. |
| P4-2 | **NSE corporate announcements** — board meetings, results, press releases for held tickers. Each record carries the exact NSE symbol, so these match by *identity*, not inference. Needs a session-cookie bootstrap (a bare request is refused outright); every failure path returns empty and logs, so the most fragile source in the app can never take the news run down. |
| P4-3 | RBI press releases **and the US Fed's monetary-policy feed**. Fed releases reach the US equity/tech funds; Indian rate keywords ("repo rate", "mpc") and US ones ("fomc", "federal reserve") are kept in separate themes so neither fires the other's holdings. |
| — | **Scheduled** hourly 07:05–22:05 IST alongside `sync_spend`. |
| — | **UI beyond the feed**: "In the news" on the Home attention rail, and per-holding news on `/portfolio/[id]` — both showing the match reason. |
| P4-4 | **Matcher** (`news/`) — equity by name/ticker, funds by theme. Deterministic string containment over a normalised alias index; no fuzzy matching and no LLM (see below). 21 golden tests incl. a labelled precision/recall set. |
| P4-5 | **News feed UI** (`/news`), filterable to "only my holdings", each item showing *why* it matched. |

### Design decisions worth not relitigating
* **No fuzzy matching.** Any edit-distance threshold loose enough to match "Tata Steel Ltd" to "TATA STEEL" also matches "Tata Motors" to "Tata Steel" — one token of two, so the lexical distance is comparable and the difference is semantic. And a score cannot explain itself; `matched "tata steel"` can. Variation (case, punctuation, Ltd/Limited, & vs and) is handled explicitly in `news/normalise.py`.
* **No LLM in matching.** Retrieval with a ground truth needs reproducibility (a golden test that fails 1 run in 20 is worse than none), falsifiability, and zero cost per run. The LLM's place is Phase 5, *writing* the briefing once the facts are settled. `news_items.sentiment` stays null until then rather than being guessed from keywords.
* **Funds match by theme, not look-through.** Underlying holdings are not obtainable free: Kite's MF endpoints return only your units, AMFI publishes NAVs, and the AMCs' monthly disclosure emails are announcements linking to a landing page — verified, they carry no attachment. Scraping eight AMC sites was judged too fragile. Theme matching (`smallcap`, `gold`, `us_tech`, …) derived from the fund's own name covers every fund held, and is labelled `kind='theme'` so the claim stays honest.
* **Themes match the TITLE only; names may match the body.** Tried both ways against the live feeds: a daily market wrap names gold, crude, bond yields and the Nasdaq in one paragraph, so body-matching lit up four unrelated holdings on one article. Measured effect of the fix: 61 matches → 35, with no true positives lost.

### Deliberately not built ❌
* **Forward macro calendar (upcoming Fed/MPC dates).** No free feed publishes future
  meeting dates — the Fed's RSS carries past releases only. The alternative is a
  hardcoded annual list, which goes stale silently and is exactly the failure mode
  this codebase spent days removing. Fed and RBI *releases* are ingested instead.
* **Crude and USDINR levels.** Those are prices, not news; they belong to the
  `prices_daily` pipeline deferred with Phase 2b, not to a news feed.

**Gate:** news correctly attributed to holdings on a labelled sample — met (precision 1.0, recall ≥ 0.9 on the fixture; live run 134 articles → 26 matched, audited by hand).

---

## Phase 5 — Report & podcast ⬜ (~8d, partially de-risked)

The demo already proved the two risky pieces — Gemini writes grounded narrative and a
two-host podcast script, both with graceful fallback. Phase 5 moves that into the worker
on a schedule with **real** data and adds real audio.

| ID | Task |
|---|---|
| P5-1 | Move report generation web → **worker** (`report/`), write to `reports` table (the row IS the daily cache) |
| P5-2 | Section composer + `speech.py` (₹ → spoken words, tickers → names) — numbers never model-generated |
| P5-3 | Kokoro TTS in the worker image (or evaluate Google's `gemini-2.5-flash-preview-tts` — one provider for text+voice) |
| P5-4 | `TTSProvider` interface + config switch |
| P5-5 | Audio → Supabase Storage, signed URLs |
| P5-6 | Podcast RSS 2.0 at a private rotatable token URL; subscribable in Pocket Casts |
| P5-7 | In-app player: scrub, speed, collapsible transcript (transcript UI already built in demo) |
| P5-8 | Web Push at 07:15 IST; graceful "as of \<date\>" on stale holdings |
| P5-9 | Weekly episode variant (week-over-week allocation drift) |

**Gate:** an episode lands in a podcast app at 07:00 IST for seven consecutive days unattended.
**Carried from demo:** two-host conversational format, user-selectable length (short/standard/long), Gemini grounding rule, static fallback.

---

## Phase 6 — Learn ⬜ (~5d)

| ID | Task |
|---|---|
| P6-1 | ~40 levelled concepts with prerequisites (5 seeded already) |
| P6-2 | Glossary tooltips across the app |
| P6-3 | Portfolio explainers grounded in real holdings ("why is my portfolio down?") |
| P6-4 | Concept track + progress state |
| P6-5 | Concept-of-the-day into the daily report |

---

## Phase 7 — Expand ⬜ (~8d)

Second broker adapter (Upstox/Angel One), `CsvImportAdapter`, React Native client over the
same Supabase + worker. **Acceptance: a second broker needs zero core changes, only a new
adapter module.** The `BrokerAdapter` protocol is already built to make this true.

---

## Phase 8 — AI agent ❌ deferred (by design)

Read-only tool-calling agent over your own data (`query_holdings`, `query_transactions`,
`query_news`, `compute_metric`, `explain_concept`). Deferred until 1–6 are stable — its
value depends entirely on the data underneath being correct. Likely built on Gemini
(already integrated) or Claude.

---

## What changed and why (2026-09-13 refinement)

1. **Kite Personal (free) tier is far richer than the plan assumed.** Verified live:
   `holdings` (with `last_price` **and** `close_price`), `mf_holdings`, `mf_sips`,
   `margins`, `profile`, `positions`, `orders`, `trades` all work. Only `historical_data`
   (intraday candles) is paid. → **Phase 2 shrank** (valuation is free; only charts/history
   need external sources) and **Phase 1 grew** to own MF + SIPs + cash.
2. **Mutual funds matter as much as equities.** MF handling moved from a
   Phase-3 afterthought (CAS import) to Phase 1 core. CAS import (CAMS/KFintech, for funds
   held outside Zerodha) drops to a Phase 7 "expand" item if ever needed.
3. **Phase 5 is partially de-risked** — the LLM narrative + podcast-script generation and
   the transcript UI already exist and work in demo mode; Phase 5 is now mostly "move to
   worker + real audio + RSS" rather than greenfield.
4. **Gmail stays in Testing mode** for now (publishing needs a homepage + privacy-policy
   URL that don't exist pre-deploy). The 7-day token expiry is an accepted limitation for a
   single local user until the app is deployed.
5. **Sentry (P0-9)** is the only Phase 0 item still open and it needs an account from you —
   not a blocker for any later phase.
