# AURORA — the PasarGuard Manager design system

## Concept

**Frosted glass over a live colour mesh.** The app sits on a deep indigo ground
lit by four slow-drifting colour fields — violet, fuchsia, cyan, indigo. Every
surface above it is translucent and blurred, so the colour beneath shows
through and the whole product reads as one lit space rather than a stack of
boxes. Shapes are generously rounded, depth is real (blur, a lit top edge, a
soft drop), and the accent is an electric violet-to-pink gradient that glows.

Monospace appears only where it is literally true — addresses, ports, keys, log
output. Never in headings. Headings are a real sans, large and confident.

## Tokens

| | Dark | Light |
| --- | --- | --- |
| ground | `#07060f` | `#eef0fb` |
| mesh | violet `#7c3aed` · fuchsia `#db2777` · cyan `#0891b2` · indigo `#4338ca` | pastel equivalents |
| glass | `rgb(255 255 255 / .055)` + `blur(22px) saturate(150%)` | `rgb(255 255 255 / .62)` |
| accent | `#a78bfa` → `#f472b6` | `#7c3aed` → `#db2777` |
| ok / warn / err / busy | `#34d399` `#fbbf24` `#fb7185` `#c084fc` | darkened equivalents |

Radii `10 / 14 / 20 / 26`. Type scale peaks at 36px headings; body 15px.
Depth = `--edge` (hairline) + `--sheen` (lit top edge) + `--drop` (soft shadow),
with `--glow` reserved for the accent.

## Rules

1. Glass is for containers and chrome, never for text runs.
2. The accent gradient appears on the primary action, the active tab, and
   progress — nowhere else.
3. Status colour is always paired with a word; the dot glows, it does not
   replace the label.
4. Monospace only for machine values.
5. Blur is capped and falls back: `prefers-reduced-transparency` turns every
   surface opaque, because `backdrop-filter` is expensive on cheap Android.
6. Motion is spring-eased and short; only transitional states animate.

## Shells

**Desktop (>= 960px)** — a floating glass navigation rail (248px) whose middle
section is the panel list, each entry carrying a lit status wire. The canvas is
a rounded scroll region beside it.

**Mobile (< 960px)** — a different shape: a glass top bar, one scrolling
region, and a **floating glass tab bar** inset from the edges with a gradient
pill marking the active destination. Sheets for decisions, pushed routes for
tasks. 16px inputs, safe-area insets, hover gated behind a real pointer.

## Never

Monospace headings · terminal window chrome or traffic lights · glyph-only
status · hairline-everything · brown or grey chassis · icon-in-a-square ·
emoji as icons · `transition: all` · hover-only affordances.
