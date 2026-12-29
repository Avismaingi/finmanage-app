# FinManage

A personal finance app that brings investments, bank accounts and credit cards into one place. Built for Indian banks and Zerodha, and run locally with Docker.

![Dashboard with demo data](docs/screenshots/dashboard.png)

![Activity with demo data](docs/screenshots/activity.png)

*The screenshots show demo data. All account numbers, names and amounts in this repository are placeholders.*

## What it does

- **Portfolio:** syncs stocks, ETFs, mutual funds, SIPs and cash from Zerodha through the free Kite Connect Personal tier.
- **Spending:** reads transaction alerts from Gmail and PDF statements from five banks (HDFC, ICICI, SBI, Axis, Bank of Baroda).
- **Reconciliation:** matches an email alert to the same payment on a statement, so it is not counted twice.
- **Reports:** spending by category, plus a data health view that shows which months are missing.
- **News:** matches market news and NSE filings to your holdings, and shows why each item matched.

**Planned:** a daily written report with an audio briefing, and explainers based on your own portfolio. The briefing works in demo mode as a script only, with no audio. See [the roadmap](docs/ROADMAP.md).

## Try it with demo data

No accounts, keys or database needed. You need Node 22.13 or later and pnpm 9.

```bash
npm i -g pnpm@9
pnpm install
pnpm --filter @finmanage/web dev:demo    # http://localhost:3000
```

## Architecture

```
Next.js web app  <->  Supabase (Postgres, Auth)  <->  Python worker (FastAPI, APScheduler)
                                                          |
                                      Zerodha · Gmail · bank PDFs · news feeds
```

| Path | Contents |
|---|---|
| `apps/web/` | Next.js 15, TypeScript, Tailwind |
| `apps/worker/` | Python 3.12, FastAPI: sync jobs, parsers, reconciliation, news matching |
| `packages/shared-types/` | Shared TypeScript types |
| `supabase/` | Postgres migrations and seed data |
| `docs/` | Plan, roadmap and design system |

## Design choices

- **Balances over columns.** Bank PDFs lose their column alignment, so the parsers read each amount and direction from the change in running balance.
- **Alerts are provisional, statements win.** Alerts arrive first, and a matching statement line then confirms them.
- **No fuzzy matching for news.** Any threshold loose enough for "Tata Steel Ltd" also links Tata Motors to Tata Steel. Matching is exact, over normalised names.
- **Numbers are computed, never generated.** An LLM may write the prose, but it never supplies a figure.

## Security

- Broker and email credentials are encrypted with AES-256-GCM. The key stays in the worker's environment.
- Every table uses Postgres Row Level Security, with a test that checks one user cannot read another's data.
- Gmail access is read-only.

## Run it with your own data

You also need Python 3.12 with [uv](https://docs.astral.sh/uv/), the Supabase CLI and Docker.

```bash
cp .env.example .env          # then fill it in; the file explains each value

supabase start
supabase db reset             # applies migrations and seed data

docker compose up             # worker on :8000
pnpm dev                      # web on :3000
```

## Tests

```bash
pnpm lint && pnpm typecheck && pnpm test
cd apps/worker && uv run ruff check . && uv run mypy src && uv run pytest
```

## About

Built by [Avneet Singh Maingi](https://www.linkedin.com/in/avneet-maingi/) with [Claude Code](https://claude.com/claude-code), for personal and family use. Not affiliated with Zerodha or any bank, and not financial advice.
