# PasarGuard Manager — design system

Modelled on the Tunnel-Panel dashboard language.

## Concept

A clean, dark operations dashboard. Near-black zinc ground; the content sits on
a slightly raised, rounded panel beside a sidebar that carries the resource
tree — the panel list IS the navigation, each entry with a status lamp and its
node count, and the settings sections hang under Settings the same way. Cards
separate with hairline borders, not shadows. One indigo accent. Monospace only
for machine values: numbers, addresses, ports, versions, logs.

## Tokens

| | Dark | Light |
| --- | --- | --- |
| page / sidebar | `#0b0d12` | `#f3f4f8` |
| content panel | `#12151c` | `#ffffff` |
| card | `#171b23` | `#ffffff` + border |
| border | `white/8%` | `#12182e/10%` |
| accent | `#6d78f6` | `#585cf0` |
| ok / warn / err / busy | `#4ade80` `#fbbf24` `#f87171` `#c084fc` | darkened equivalents |

Radii 7 / 10 / 12 / 16. Page titles 24px semibold sans; metric figures mono.
Depth = hairline borders; real shadow only on modals, sheets and toasts.

## Shapes

- **Status pills**: soft tinted, rounded-full, a check icon for healthy and a
  dot otherwise — the word always carries the state.
- **Tables** are the desktop list shape: quiet headers, hairline rows, mono
  values so digits align; notes (errors, failed installs) sit under the name.
- **Header chips** at the content panel's top-right: "All N up" / "K down",
  a Live indicator on polling screens, theme toggle, and the version pill.
- **Mobile (< 960px)** is a different shell: solid top bar with a back
  affordance, bottom tab bar, cards instead of tables, sheets for decisions
  and pushed routes for tasks. 16px inputs, safe-area insets, hover gated
  behind a real pointer.

## Never

Monospace headings · fake terminal chrome · glassmorphism and gradient washes ·
glyph-only status · brown chassis · emoji as icons · `transition: all` ·
hover-only affordances.
