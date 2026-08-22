/**
 * The icon set, drawn for this product.
 *
 * Mixing Lucide with emoji is the icon-set tell; shipping pure Lucide is the
 * "no decision" tell. These are 24-grid, 1.6 stroke, **square caps and miter
 * joins** — the shape rhyme with the chamfer and the signal rail. They inherit
 * `currentColor` and carry no colour of their own.
 */
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };

function S({ size = 18, children, ...rest }: P) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

/* ── navigation ─────────────────────────────────────────────────────────── */

/** Panels — stacked plates seen edge-on. */
export const IconPanels = (p: P) => (
  <S {...p}>
    <path d="M3 7.5 12 3l9 4.5-9 4.5-9-4.5Z" />
    <path d="M3 12.5 12 17l9-4.5" />
    <path d="M3 17 12 21.5 21 17" opacity={0.45} />
  </S>
);

/** Node — a machine with a status lamp. */
export const IconNode = (p: P) => (
  <S {...p}>
    <rect x="3" y="4" width="18" height="7" />
    <rect x="3" y="13" width="18" height="7" />
    <path d="M6.5 7.5h.01M6.5 16.5h.01" strokeWidth={2.4} strokeLinecap="round" />
  </S>
);

/** Settings — a patch bay of sliders. */
export const IconSettings = (p: P) => (
  <S {...p}>
    <path d="M5 3v7M5 14v7M12 3v4M12 11v10M19 3v11M19 18v3" />
    <path d="M2.5 10h5M9.5 7h5M16.5 14h5" />
  </S>
);

/* ── actions ────────────────────────────────────────────────────────────── */

export const IconPlus = (p: P) => (
  <S {...p}>
    <path d="M12 4.5v15M4.5 12h15" />
  </S>
);

export const IconChevron = (p: P) => (
  <S {...p}>
    <path d="m9 5 7 7-7 7" />
  </S>
);

export const IconBack = (p: P) => (
  <S {...p}>
    <path d="m14 5-7 7 7 7" />
  </S>
);

export const IconClose = (p: P) => (
  <S {...p}>
    <path d="m5 5 14 14M19 5 5 19" />
  </S>
);

export const IconCheck = (p: P) => (
  <S {...p}>
    <path d="m4.5 12.5 5 5 10-11" />
  </S>
);

/** Sync — reconcile two sides. */
export const IconSync = (p: P) => (
  <S {...p}>
    <path d="M20 11a8 8 0 0 0-13.7-5.3M4 13a8 8 0 0 0 13.7 5.3" />
    <path d="M20 4.5V11h-6.5M4 19.5V13h6.5" />
  </S>
);

/** Install — current through a wire. */
export const IconBolt = (p: P) => (
  <S {...p} strokeLinejoin="miter">
    <path d="M13 2.5 4.5 13.5H11l-1 8 8.5-11H12l1-8Z" />
  </S>
);

export const IconKey = (p: P) => (
  <S {...p}>
    <circle cx="8" cy="8" r="4" />
    <path d="m11 11 8.5 8.5M16 16l2.5-2.5M18.5 18.5 21 16" />
  </S>
);

export const IconTerminal = (p: P) => (
  <S {...p}>
    <rect x="2.5" y="4" width="19" height="16" />
    <path d="m6.5 9 3 3-3 3M13 15h4.5" />
  </S>
);

export const IconTrash = (p: P) => (
  <S {...p}>
    <path d="M4 6.5h16M9.5 6.5V4h5v2.5" />
    <path d="M6.5 6.5 7.5 20h9l1-13.5" />
    <path d="M10.5 10v6M13.5 10v6" opacity={0.5} />
  </S>
);

export const IconMore = (p: P) => (
  <S {...p} strokeWidth={2.4} strokeLinecap="round">
    <path d="M12 5.5h.01M12 12h.01M12 18.5h.01" />
  </S>
);

export const IconCopy = (p: P) => (
  <S {...p}>
    <rect x="8" y="8" width="12" height="12" />
    <path d="M16 5.5H4v12" opacity={0.6} />
  </S>
);

export const IconRefresh = (p: P) => (
  <S {...p}>
    <path d="M20 12a8 8 0 1 1-2.3-5.6" />
    <path d="M20 3.5V9h-5.5" />
  </S>
);

export const IconDownload = (p: P) => (
  <S {...p}>
    <path d="M12 3.5v12M7 11l5 4.5 5-4.5" />
    <path d="M4 20h16" />
  </S>
);

export const IconLink = (p: P) => (
  <S {...p}>
    <path d="M14 4.5h5.5V10" />
    <path d="M19.5 4.5 11 13" />
    <path d="M18 14v5.5H4.5V6H10" />
  </S>
);

export const IconAlert = (p: P) => (
  <S {...p}>
    <path d="M12 3.5 22 20H2L12 3.5Z" />
    <path d="M12 10v4.5M12 17.5h.01" strokeLinecap="round" />
  </S>
);

export const IconSignOut = (p: P) => (
  <S {...p}>
    <path d="M10 4.5H4.5v15H10" />
    <path d="M14 8.5 17.5 12 14 15.5M17.5 12H8" />
  </S>
);

/* ── theme ──────────────────────────────────────────────────────────────── */

export const IconSun = (p: P) => (
  <S {...p} strokeLinecap="round">
    <circle cx="12" cy="12" r="4.2" />
    <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6" />
  </S>
);

export const IconMoon = (p: P) => (
  <S {...p} strokeLinejoin="round">
    <path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a6.7 6.7 0 0 0 10.7 10.7Z" />
  </S>
);

/* ── brand ──────────────────────────────────────────────────────────────── */

/** The wordmark glyph: a patch point with three wires leaving it. */
export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <span className="brandmark" aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
        <rect
          x="1"
          y="1"
          width="30"
          height="30"
          rx="7"
          fill="var(--brand-3)"
          stroke="var(--brand-8)"
        />
        <circle cx="16" cy="16" r="3.4" stroke="var(--brand-9)" strokeWidth="1.8" />
        <path
          d="M16 6.2v6.4M16 19.4v6.4M6.2 16h6.4M19.4 16h6.4"
          stroke="var(--brand-9)"
          strokeWidth="1.8"
          strokeLinecap="square"
        />
      </svg>
    </span>
  );
}
