# PATCH BAY — the PasarGuard Manager design system

The single source of truth for the interface. Written before the redesign, and
binding on it.

---

## 1. Concept

**A network operations console, not a SaaS dashboard.** This product watches
machines. The interface is an instrument: cool graphite chassis, hairline rules,
monospace as the voice of the product, and *colour that only ever means machine
state*. It should feel closer to a patch bay or a mixing desk than to a
marketing site — dense, honest, and legible at a glance from across a room.

### The governing law

> **Chroma means machine state. Nothing is coloured for decoration.**
> Mint = connected. Amber = working / needs attention. Red = failed.
> Cyan = *you* (focus, selection, links, the thing you can click).
> There is no fifth reason for colour to exist in this product.

That law is what makes the design un-sloppable: every decorative gradient,
tinted hero and coloured icon-tile becomes illegal by construction, and the rule
is motivated by the actual job (watching servers), not by taste.

### Three signature elements

| # | Element | What it is |
| --- | --- | --- |
| **S1** | **Signal rail** | Every node row and panel card carries a 2px vertical channel on its inline-start edge, coloured by live status. It is a *wire*. When a node is provisioning the wire animates as flowing current; when disabled it is hatched. This is the one element that could only exist for a node manager. |
| **S2** | **Spec strip** | Machine facts are typography, not chips: one monospace line under the name, hairline pipes between fields, 10px uppercase micro-labels above 13px tabular values. Dense aligned data is what reads as *engineering*. |
| **S3** | **Chamfer** | Plate surfaces (panel card, sheet, terminal, wizard canvas) have their top-inline-end corner cut at 45°. Buttons, inputs, pills and rows never do. One corner, one surface class — a shape language nobody in this category has. |

---

## 2. Principles

1. **Colour is state.** See the governing law. The accent is for interaction only and never means "healthy".
2. **Depth is a surface ladder, not a shadow.** On dark, elevation is *lighter*. Drop shadows exist only on genuinely overlaid layers (sheet, popover, toast).
3. **Weights cap at 500.** No 600, no 700. Hierarchy comes from size, colour and space.
4. **Mono carries the product's voice.** Headings, data, status, logs. Never running prose.
5. **Density is respect.** Show the real ports and versions. Don't hide machine facts behind "View details".
6. **One expressive moment per screen.** The install timeline is allowed to be rich; nothing else is.
7. **Mobile is a different app shell, not a narrower page.**
8. **Never colour-only.** Every state carries a shape or a word as well, for colour-blind operators.

---

## 3. Colour

OKLCH, verified in-gamut sRGB, with measured contrast against `--bg`. Neutrals
are hue 250 at very low chroma — cool, never dead grey, never `#000`/`#fff`.

### Dark (primary)

```
--canvas        oklch(.145 .006 250)   page behind everything, terminal ground
--bg            oklch(.165 .008 250)   app background                (reference)
--surface-1     oklch(.202 .009 250)   cards, list rows
--surface-2     oklch(.238 .010 250)   raised: sheet, popover
--surface-3     oklch(.276 .011 250)   hover, input field
--border-subtle oklch(.290 .012 250)   row dividers
--border        oklch(.335 .014 250)   card & input borders
--border-strong oklch(.420 .016 250)   hover border
--text-faint    oklch(.520 .016 250)   disabled            3.50:1
--text-muted    oklch(.640 .018 250)   meta, placeholders  5.74:1
--text-2        oklch(.760 .016 250)   labels, secondary   8.99:1
--text          oklch(.930 .008 250)   body & headings    15.69:1
```

Semantic ramps — each has `-3` (tint bg), `-6` (subtle border), `-8`
(interactive border), `-9` (solid), `-11` (text on tint):

| Role | Hue | Solid (`-9`) | Meaning |
| --- | --- | --- | --- |
| brand | 195 cyan-teal | `#07caca` | interactive only — focus, links, selection |
| ok | 165 mint | `#23daa1` | connected / healthy |
| warn | 78 amber | — | provisioning / degraded / needs attention |
| err | 25 red | — | failed / unreachable |
| idle | 250 neutral | — | unknown / disabled |

**Why cyan-teal 195:** it reads as instrumentation rather than brand-deck, it is
far from the AI-indigo (235–275) that every generated UI wears, and it separates
cleanly from the mint success hue under protanopia and deuteranopia.

Light theme mirrors the ramp with L inverted and chroma slightly raised; the
anchor hue never changes between themes.

---

## 4. Type

```
UI      Geist Variable        @fontsource-variable/geist
Mono    Geist Mono Variable   @fontsource-variable/geist-mono
```

Both bundled as latin-subset woff2 — zero network at runtime (the panel runs on
air-gapped servers). Bricolage Grotesque is **dropped**: it is the 2024–25
"quirky free display face" that every generated UI reaches for. Our display
voice is the mono instead, which is both rarer and true to the product.

| Token | Face | Size / LH | Weight | Tracking |
| --- | --- | --- | --- | --- |
| `page-title` | mono | 26 / 1.15 | 500 | −0.03em |
| `section` | mono | 15 / 1.3 | 500 | −0.01em |
| `row-name` | mono | 14 / 1.35 | 500 | −0.005em |
| `data` | mono | 13 / 1.45 | 400 | 0 |
| `micro` | mono | 10 / 1.2 | 500 | +0.08em, uppercase |
| `body` | ui | 14 / 1.55 | 400 | 0 |
| `log` | mono | 12.5 / 1.5 | 400 | 0 |

`font-variant-numeric: tabular-nums slashed-zero` globally. This product shows
IP addresses, ports and hashes: `0` vs `O` is a correctness issue, and columns
of digits must align.

---

## 5. Space, shape, depth

- **Space:** 4px base — 4 / 8 / 12 / 16 / 20 / 24 / 32 / 48.
- **Radius ladder:** `3` chips · `6` buttons, inputs · `10` cards, rows · `14` sheets. Pills (999px) only for status. Squared-off is the instrument register; 16px-round-everything is the template register.
- **Depth:**
  - `--edge` — 1px inset hairline ring (every surface)
  - `--bezel` — inset top highlight + bottom shade, so a surface faces a direction
  - `--lift` — real drop shadow, **overlays only** (sheet, popover, toast)
- **Grain:** one `feTurbulence` data-URI over the canvas at 3.8% opacity, to dither the flat graphite. If you can see it, it is too strong.
- **Grid:** no centred 1120px column. Desktop is a fixed 240px rail + fluid canvas capped at 1440px.

---

## 6. Motion

```
--ease-out-quart   cubic-bezier(.165,.84,.44,1)    entry, the default
--ease-out-quint   cubic-bezier(.23,1,.32,1)       modals, toasts
--ease-in-out-quart cubic-bezier(.77,0,.175,1)     things that morph in place
--ease-drawer      cubic-bezier(.32,.72,0,1)       bottom sheets only
```

| Interaction | Duration | Easing |
| --- | --- | --- |
| hover colour | 150ms | `ease` (gated behind `hover:hover`) |
| press | 100ms | `--ease-out-quart` |
| focus ring | instant | never transitioned |
| segmented indicator | 250ms | `--ease-in-out-quart` |
| modal in / out | 320 / 200ms | `--ease-out-quint` |
| bottom sheet in / out | 420 / 300ms | `--ease-drawer` |
| toast in / out | 400 / 200ms | `--ease-out-quint` |
| list stagger | 250ms, 40ms apart, first mount only, cap 6 | `--ease-out-quart` |
| route push (mobile) | 350ms | `cubic-bezier(.32,.72,0,1)` |

Never `transition: all`. No `scale(1.05)` hovers, no bouncy overshoot on chrome.
Status dots animate **only** in transitional states and must not restart on each
poll tick. Everything collapses under `prefers-reduced-motion`.

---

## 7. Desktop shell (≥ 960px)

```
┌────────────┬──────────────────────────────────────┐
│ 240px rail │  canvas, fluid, max 1440px           │
│  wordmark  │  ┌ page header ──────────────────┐   │
│  ────────  │  │ title · status · actions      │   │
│  PANELS    │  └───────────────────────────────┘   │
│   ▍node-a  │  content                             │
│   ▍node-b  │                                      │
│  ────────  │                                      │
│  settings  │                                      │
│  user·ver  │                                      │
└────────────┴──────────────────────────────────────┘
```

The panel list **is** the navigation — each entry carries its own signal rail and
node count. A top nav bar with links and a CTA is the generated-UI fingerprint;
this shape is the tool's.

---

## 8. Mobile shell (< 960px) — a different app

- **Bottom tab bar**, 3 destinations: **Panels · Nodes · Settings**. 56px + `env(safe-area-inset-bottom)`, hairline top, backdrop blur. Active tab marked by a 2px accent bar *above* the icon. `:active` feedback, never `:hover`.
- **"Nodes"** is a mobile-first aggregate view of every node across every panel — the thing you actually want on a phone.
- **Sheets for decisions, full-screen routes for tasks.** Add panel, connect node, credentials, delete, sync → bottom sheet. Install wizard, panel detail, settings section → pushed route with a back affordance.
- **Sheets:** 14px top corners, 36×4 grab handle, `max-height: 88dvh`, `overscroll-behavior: contain`, drag-to-dismiss, safe-area padding, sticky footer action bar.
- **Rows become two lines:** signal rail full height, name + status on line 1, truncated spec strip on line 2, chevron. Row actions live in a `⋯` sheet — never hover-only.
- **Native details:** `100svh` shell that never scrolls, single scrolling region with `overscroll-behavior: contain`, `-webkit-tap-highlight-color: transparent`, `touch-action: manipulation`, `user-select: none` on chrome but `text` on data, all targets ≥ 44px, inputs at **16px** (below that iOS zooms and never zooms back).
- **Keyboards:** `inputmode="numeric"` for ports (never `type="number"`), `autocapitalize="none" autocorrect="off" spellcheck="false"` on every host, address and key field.
- **Route transitions:** View Transitions API, iOS push curve, outgoing view parallaxes to −30% while the new one slides in. Tab bar excluded from the transition.

---

## 9. Screens

| Screen | Desktop | Mobile |
| --- | --- | --- |
| **Auth** | Centred plate, chamfered, mono heading, one accent action | Full-bleed, same plate, keyboard-aware |
| **Panels** | Fleet strip (total / connected / errored in 32px mono tabular numerals) then a card grid, each card rail-coloured by status | Inset-grouped list, one row per panel, rail + name + node count + chevron |
| **Panel detail** | Header plate (name, URL, status, actions) + dense node list with rails and spec strips | Pushed route; sticky compact header; two-line node rows; actions in a `⋯` sheet |
| **Nodes (aggregate)** | — (rail navigation covers it) | Tab; grouped by panel; same two-line rows |
| **Install wizard** | Split: 38% sticky phase timeline / 62% terminal bleeding to the viewport edge | Full-screen route; timeline collapses to a one-line `3/6 · installing core` strip with a 2px progress hairline; terminal fills the rest |
| **Sync** | Two columns, ADD / REMOVE, separated by a hairline | Sheet, two snap points, sectioned list |
| **Settings** | Left index (sticky 180px) + one scrolling document with anchored sections — tabs hide state, a document lets you scan the whole configuration | Drill-down: a list of sections → pushed route per section |
| **Update** | Sheet/dialog: version, notes, one action, live log while applying | Sheet |
| **Terminal** | `.plate`, 28px header strip (`install.log · node-04` left, `1,284 lines · 12:04:31` right), timestamp gutter, level glyph column (`·` `!` `×`) so severity survives colour-blindness, floating "stick to bottom" pill when scrolled up | Same, full width, smaller gutter |

---

## 10. Anti-slop checklist

Banned, reviewable: purple/indigo accents (hue 235–275) · gradient text ·
gradient card backgrounds · aurora blobs · glassmorphism (one capped exception:
mobile sticky header + sheet scrim) · `#000` / `#fff` · zero-chroma greys ·
emoji as icons · mixed icon libraries · fake browser/terminal traffic lights ·
icon-in-coloured-square cards · font weights > 500 · uppercase eyebrows on
non-ordinal sections · centred everything · `transition: all` ·
`hover:scale-105` · animate-on-scroll · celebratory toasts · hover-only
affordances · numbers without `tabular-nums` · any colour literal that is not a
token.
