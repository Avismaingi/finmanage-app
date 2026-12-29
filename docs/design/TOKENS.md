# Design tokens — "Organic" system

Extracted from `Finance Manager App Design/` (the `claude.ai/design` export). Raw source is
in `docs/design/raw/`. This is the source of truth for `apps/web/app/globals.css` and
`apps/web/tailwind.config.ts` — those two files must stay in step with this document.

The design's own name for the product is **"Sprout"**; ours is **FinManage**. We take the
*visual language* — warm, rounded, narrative-forward, audio-first — and apply it to our
feature set (portfolio, INR, Zerodha, credit-card expenses, daily podcast).

---

## Character

Warm cream-and-sand ground, terracotta primary accent, sage secondary. Caprasimo display
headings over Figtree body. 16px base radius that grows into pills (999px) and full
circles. Left-aligned, asymmetric layouts — content hugs the left, whitespace on the right.
Photography always washed (desaturated, low-contrast, lifted) so it sits *into* the page.

Do: over-round, use circles/blobs as decoration, treat sage as a real second voice.
Don't: sharp corners, hairline-only geometry, greyed-out palette, condensed display faces,
crowded layouts.

---

## Color

### Roles

| Token | Hex | Use |
|---|---|---|
| `--color-bg` | `#f5ead8` | Page ground |
| `--color-surface` | `#ebddc5` | Cards, inputs, raised fills |
| `--color-text` | `#201e1d` | Body text, headings |
| `--color-accent` | `#c67139` | Primary accent (terracotta) — chrome, CTAs, large text |
| `--color-accent-2` | `#7a8a5e` | Secondary accent (sage) — gains, positive deltas, second voice |
| `--color-divider` | `color-mix(in srgb, #201e1d 16%, transparent)` | Rules, borders |

### Ramps (100 → 900, OKLCH, shared perceptual lightness)

Neutral: `#f9f4ed #eee7db #dcd3c4 #c0b6a5 #a19786 #82796a #645c50 #474238 #2e2b25`
Accent: `#fff2eb #ffe1d0 #ffc6a5 #f6a06b #d67f48 #b2622d #8c491a #643312 #402310`
Accent-2: `#f0fae1 #e1eecc #ccdbb2 #aebf92 #8fa073 #728157 #56633f #3d472b #272e1b`

Rules:
- 100–300 → tinted fills, hovers, subtle borders
- 500 → the role's base
- 700–900 → text on tinted fills, pressed states
- Body-size text in accent must use `--color-accent-700` on this ground (the base accent is
  only 3:1 against the ground — fine for icons/large text/chrome, not paragraphs)
- Prefer ramp steps over ad-hoc `color-mix()`

### Semantic mapping for finance (our addition — not in the source)

| Meaning | Token |
|---|---|
| Positive / gain / credit / under-budget | `--color-accent-2-700` (text), `--color-accent-2-*` fills |
| Negative / loss / debit / over-budget | `--color-accent-700` (text), `--color-accent-*` fills |
| Neutral / flat | `text-muted` (`color-mix(text 55%, transparent)`) |

Note: the source uses terracotta for the *primary* brand accent AND for "spend/negative".
That is intentional and fine — warmth is the point; red/green is avoided. Keep it.

---

## Type

| Token | Value |
|---|---|
| `--font-heading` | `"Caprasimo", system-ui, sans-serif` (weight 400 only) |
| `--font-body` | `"Figtree", system-ui, sans-serif` (400, 600, 700) |

Loaded from Google Fonts. In `apps/web` use `next/font/google` for both instead of the
`@import`, to self-host and avoid the CSP/latency cost.

Scale (from `styles.css`):

| El | Size | Notes |
|---|---|---|
| h1 | 42px | line-height 1.12, letter-spacing -0.015em |
| h2 | 32px | |
| h3 | 25px | |
| h4 | 20px | |
| h5 | 16px | |
| h6 | 13px | uppercase, letter-spacing 0.08em |
| body | 15px | line-height 1.55, weight 400 |
| figcaption | 11px | text 55% |

The phone mockups use tighter display sizes inline (23–26px for screen titles, 44px for the
hero balance number) — treat those as component-level, not scale changes.

---

## Spacing

Density 1.10× is baked in. Use the variables, never raw px.

| Token | Value |
|---|---|
| `--space-1` | 4.4px |
| `--space-2` | 8.8px |
| `--space-3` | 13.2px |
| `--space-4` | 17.6px |
| `--space-6` | 26.4px |
| `--space-8` | 35.2px |

## Radius

| Token | Value | Use |
|---|---|---|
| `--radius-sm` | 8px | inner chips, tiny elements |
| `--radius-md` | 16px | default |
| `--radius-lg` | 28px | containers |
| — | 999px | buttons, tags, inputs, segmented control (always pill) |
| — | 50% | avatars, icon buttons, budget "seed" circles, play buttons |

Cards and dialogs actually render at `calc(var(--radius-lg) * 1.15)` ≈ 32px. Phone screen
cards in the mockups use 24–38px directly.

## Elevation

| Token | Value |
|---|---|
| `--shadow-sm` | `0 1px 2px color-mix(in srgb, #2e2b25 14%, transparent)` |
| `--shadow-md` | `0 3px 10px color-mix(in srgb, #2e2b25 16%, transparent)` |
| `--shadow-lg` | `0 12px 32px color-mix(in srgb, #2e2b25 22%, transparent)` |

Utility classes `.elev-sm / .elev-md / .elev-lg`.

## Motion

- Waveform bars: `@keyframes wv` — `scaleY(.35)` ↔ `scaleY(1)`, 1.05s ease-in-out infinite,
  staggered `animationDelay` per bar, `animationPlayState` tied to playing state.
- Row hover/press transitions ~120ms.
- Respect `prefers-reduced-motion` — freeze the waveform to a static bar set.

## Icons

Lucide (`lucide-react` in the web app), **stroke-width 2.75** globally for the rounder,
heavier look. Menu/detail icons in the source drop to 2.4.

## Interaction states (themed, never browser default)

- `:focus-visible` → `outline: 2px solid var(--color-accent); outline-offset: 2px`
- `::selection` → `color-mix(in srgb, var(--color-accent) 30%, transparent)`
- Hover → accent-tinted (`color-mix` for ghost/outline, one ramp step for solid)
- Pressed → one step past base (`--color-accent-600` light ground, `-700` deeper)
- Disabled → 45% opacity, `cursor: not-allowed`
