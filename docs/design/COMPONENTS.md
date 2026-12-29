# Component inventory — "Organic" system

From `docs/design/raw/organic-styles.css` (the component layer) and the phone mockups in
`Finance Manager standalone.src.html`. Web implementations live in
`apps/web/components/ds/`.

## Primitives (from styles.css)

| Class | Component | Variants / parts | Notes |
|---|---|---|---|
| `.btn` | Button | `.btn-primary` (solid accent), `.btn-secondary` (divider border), `.btn-ghost` (accent text), `.btn-icon` (36×36), `.btn-block` | Heading font, 14px, pill. Primary text is `--color-bg` on accent fill. |
| `.tag` | Tag / pill label | `.tag-accent`, `.tag-accent-2`, `.tag-neutral`, `.tag-outline` | 11px, tinted from the 100/800 ramp steps. |
| `.field` + `label` + `.input` | Text field | `textarea.input` (min 90px, resize-y) | Pill, `--color-surface` fill, accent caret, 36px min-height. |
| `.radio` + `.dot` | Radio | checked = accent dot with `inset 0 0 0 4px var(--color-bg)` | Native input visually hidden. |
| `.seg` + `.seg-opt` | Segmented control | `:has(input:checked)` → accent fill | Pure CSS, no JS. |
| `.card` | Content card | `.card-kicker`, `.card-title`, `.card-body`, `.card-meta` | Column flex, `--color-surface`, ~32px radius. |
| `.elev-sm/-md/-lg` | Elevation utility | — | |
| `.nav` + `.nav-brand` | Top header bar | `a[aria-current='page']` → accent | Borderless. |
| `.table` | Data table | themed `th` (uppercase 11px), row hover tint | For portfolio holdings, ledger. |
| `.dialog-backdrop` + `.dialog` | Modal | `.dialog-title`, `.dialog-body`, `.dialog-actions` | Backdrop = neutral-900 @ 50%. |
| `.washed` | Image wrapper | — | `saturate(.6) contrast(.85) brightness(1.1) opacity(.94)` |
| `.hr` | Rule | — | Present but discouraged — prefer whitespace. |

## App-level patterns (from the mockups — not in styles.css, build these)

| Pattern | Where seen | Spec |
|---|---|---|
| **Bottom tab bar** | every screen | 4 tabs, `--color-bg` fill, `box-shadow: 0 -1px 0 rgba(32,30,29,.08)`, active tab = accent + weight 700 icon label, Lucide icons at 23px. Our tabs: **Home / Reports / Briefing / Activity**. |
| **Status bar** | every screen | 54px, 9:41 + signal/battery glyphs. Web app omits this (browser chrome). |
| **Screen header** | all | uppercase accent-700 kicker + 23–25px Caprasimo title, optional round icon button on the right. |
| **Hero balance / value block** | 1a | `--color-surface` card, ~32px radius, label + 44px Caprasimo number (decimal at 26px opacity .45) + delta tag + inline sparkline SVG (stroke `#c67139` 2.75, 10% fill under). |
| **Stat pills row** | 1a, 1b, 1d | 2–3 equal-width mini cards, neutral-100 or surface fill, ~24px radius, label + 19–21px Caprasimo value + colored delta line. |
| **"Written for you" narrative card** | 1d | `--color-accent-2-200` fill, sparkle icon + "WRITTEN FOR YOU" kicker, 14.5px/1.6 body in `--color-accent-2-900`, "Hear it · 3:38" play button (`--color-accent-2-800` fill). This is the report's centrepiece. |
| **Audio player card** | 1b, 1e | accent or accent-800 fill, big round play/pause button (54–60px), animated waveform bar row, time labels, topic tags. |
| **Episode feed row** | 1e | surface fill pill row (~26px), round play icon, title + "date · duration · played", mini static waveform SVG on the right. |
| **"Three things today" list** | 1b | numbered accent-200 circle + title + subtext, neutral-100 pill rows. |
| **Budget "seed" circles** | 1c | absolutely-positioned overlapping circles sized by amount, accent / accent-2 / neutral fills, label + Caprasimo amount + "% spent"; dashed `+N` circle for overflow. |
| **Category breakdown bars** | 1d | label + amount + delta, 11px track (`neutral-200`) with filled portion (accent ramp step per category). |
| **Transaction row** | 1a, 1f | 38px initials avatar (tinted by category), name (+ optional accent flag dot), "category · time", right-aligned amount (sage for income, text for spend). |
| **Filter chip row** | 1f | horizontal `.tag` row, active = `.tag-accent` weight 600, e.g. "All", "Needs review · 2", "Recurring". |
| **Context menu** | 1f | right-click / long-press on a txn row → 236px neutral-100 rounded (26px) menu, `--shadow-lg`, header (name + amount·category), grouped items with Lucide icons + optional kbd hint, danger items in accent-700. Items: Add note or receipt (N), Mark as recurring (R), Flag for review (F), Recategorise…, Split transaction, Exclude from budget. |
| **Report options menu** | 1d | kebab button → 224px menu: Share report, Export as PDF, Change period…, Regenerate narrative. |
| **Toast** | 1f | bottom, `neutral-900` fill, `neutral-100` text, 24px radius, auto-dismiss ~2.4s. |
| **Upsell / tune strip** | 1e | dashed 1.5px border pill, text + secondary button ("Want it shorter? Set your brief to 90 seconds. [Tune]"). |

## Our screen mapping

| Mockup | Our screen | Route |
|---|---|---|
| 1a/1b/1c dashboard | **Home** — portfolio value hero, spend stat pills, today's briefing card, recent activity | `/dashboard` |
| 1d monthly report | **Reports** — daily/weekly financial report, narrative card + numbers + "Where it went" / "What moved" | `/report`, `/report/[date]` |
| 1e briefing feed | **Briefing** — podcast episode feed, today's player, earlier episodes, tune strip | `/report` (Briefing tab) → dedicated `/briefing` |
| 1f activity | **Activity** — transactions, filter chips, context menu, review queue | `/spend`, `/spend/[txnId]` |

Portfolio-specific screens (holdings table, instrument detail) reuse `.table`, `.card`,
stat pills, and the sparkline pattern — no new primitives needed.
