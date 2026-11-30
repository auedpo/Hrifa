import type { CSSProperties, SVGProps } from 'react';

const ICON_STYLE: CSSProperties = { display: 'block', flex: 'none' };

type IconSvgProps = Omit<SVGProps<SVGSVGElement>, 'width' | 'height' | 'viewBox'>;

/**
 * Shared pixel-exact 1:1 UI icons (UI-RULES.md §6):
 * - Standard 16×16 (full-bleed 0.5..15.5 for 1px strokes, 0..16 for fills)
 * - Small 12×12 (full-bleed 0.5..11.5; optical inset on [×] and disclosure chevrons)
 * - 1px rectilinear strokes on .5 coords; 1.25px optical bump on purely diagonal micro-glyphs.
 *
 * Lucide-derived glyphs (ISC License, Copyright (c) Lucide Icons and Contributors) are ported
 * verbatim in silhouette onto 1:1 16×16 / 12×12 pixel grids.
 */
export function CloseGlyph({ size = 12, style, ...rest }: IconSvgProps & { size?: 12 | 16 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style ? { ...ICON_STYLE, ...style } : ICON_STYLE}
      {...rest}
    >
      {size === 12 ? <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" /> : <path d="M3 3l10 10M13 3L3 13" />}
    </svg>
  );
}

export function ChevronDownGlyph({ size = 12, style, ...rest }: IconSvgProps & { size?: 12 | 16 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style ? { ...ICON_STYLE, ...style } : ICON_STYLE}
      {...rest}
    >
      {size === 12 ? <path d="M2.5 4.5L6 8l3.5-3.5" /> : <path d="M3 6l5 5 5-5" />}
    </svg>
  );
}

export function CheckGlyph({ size = 12, style, ...rest }: IconSvgProps & { size?: 12 | 16 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style ? { ...ICON_STYLE, ...style } : ICON_STYLE}
      {...rest}
    >
      {size === 12 ? <path d="M1.5 6.5l3 3 6-6.5" /> : <path d="M2 8.5l4 4 8-8.5" />}
    </svg>
  );
}

/** Lucide `copy-plus` ported 1:1 onto 16×16 (every straight edge & plus arm on .5 coords). */
export function CopyPlusGlyph({ style, ...rest }: IconSvgProps) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style ? { ...ICON_STYLE, ...style } : ICON_STYLE}
      {...rest}
    >
      <rect x="5.5" y="5.5" width="10" height="10" rx="1.5" />
      <path d="M3.5 10.5h-2a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v2" />
      <path d="M10.5 8v5M8 10.5h5" />
    </svg>
  );
}

/** Lucide `copy` ported 1:1 onto 16×16 (all card edges on .5 coords). */
export function CopyGlyph({ style, ...rest }: IconSvgProps) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style ? { ...ICON_STYLE, ...style } : ICON_STYLE}
      {...rest}
    >
      <rect x="5.5" y="5.5" width="10" height="10" rx="1.5" />
      <path d="M3.5 10.5h-2a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v2" />
    </svg>
  );
}

/** Lucide `unlink` ported 1:1 onto 16×16 (all 4 break ticks on .5 coords). */
export function UnlinkGlyph({ style, ...rest }: IconSvgProps) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style ? { ...ICON_STYLE, ...style } : ICON_STYLE}
      {...rest}
    >
      <path d="M12.25 8.25l1.75-1.75a3.5 3.5 0 0 0-4.95-4.95L7.3 3.3" />
      <path d="M3.75 7.75L2 9.5a3.5 3.5 0 0 0 4.95 4.95L8.7 12.7" />
      <path d="M5.5 0.5v2M0.5 5.5h2M10.5 13.5v2M13.5 10.5h2" />
    </svg>
  );
}

/** Lucide `settings` gear ported 1:1 onto 16×16 full-bleed. */
export function GearGlyph({ style, ...rest }: IconSvgProps) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style ? { ...ICON_STYLE, ...style } : ICON_STYLE}
      {...rest}
    >
      <path d="M6.25 2.1a1.75 1.75 0 0 1 3.5 0 1.75 1.75 0 0 0 2.49 1.44 1.75 1.75 0 0 1 1.75 3.02 1.75 1.75 0 0 0 0 2.88 1.75 1.75 0 0 1-1.75 3.02 1.75 1.75 0 0 0-2.49 1.44 1.75 1.75 0 0 1-3.5 0 1.75 1.75 0 0 0-2.49-1.44 1.75 1.75 0 0 1-1.75-3.02 1.75 1.75 0 0 0 0-2.88 1.75 1.75 0 0 1 1.75-3.02 1.75 1.75 0 0 0 2.49-1.44z" />
      <circle cx="8" cy="8" r="2.25" />
    </svg>
  );
}

/** Lucide `trash-2` ported 1:1 onto 16×16 full-bleed (rectilinear lines on .5 coords). */
export function TrashGlyph({ style, ...rest }: IconSvgProps) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style ? { ...ICON_STYLE, ...style } : ICON_STYLE}
      {...rest}
    >
      <path d="M1.5 3.5h13M5.5 3.5v-2a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M2.5 3.5l.8 11a1 1 0 0 0 1 1h7.4a1 1 0 0 0 1-1l.8-11M6.5 6.5v5M9.5 6.5v5" />
    </svg>
  );
}
