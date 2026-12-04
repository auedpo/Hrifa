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

/** Semi-filled 16×16 hardware `copy-plus` glyph. */
export function CopyPlusGlyph({ style, ...rest }: IconSvgProps) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style ? { ...ICON_STYLE, ...style } : ICON_STYLE}
      {...rest}
    >
      <rect
        x="5.2"
        y="5.2"
        width="9.5"
        height="9.5"
        rx="1.4"
        fill="currentColor"
        fillOpacity="0.22"
      />
      <path d="M3.4 10.2H2.2a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v1.2" />
      <path d="M10 7.7v4.6M7.7 10h4.6" />
    </svg>
  );
}

/** Semi-filled 16×16 hardware `copy` glyph. */
export function CopyGlyph({ style, ...rest }: IconSvgProps) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style ? { ...ICON_STYLE, ...style } : ICON_STYLE}
      {...rest}
    >
      <rect
        x="5.2"
        y="5.2"
        width="9.5"
        height="9.5"
        rx="1.4"
        fill="currentColor"
        fillOpacity="0.22"
      />
      <path d="M3.4 10.2H2.2a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v1.2" />
    </svg>
  );
}

/** Crisp 1.5px 16×16 `unlink` glyph. */
export function UnlinkGlyph({ style, ...rest }: IconSvgProps) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style ? { ...ICON_STYLE, ...style } : ICON_STYLE}
      {...rest}
    >
      <path d="M12 8.2l1.6-1.6a3.2 3.2 0 0 0-4.5-4.5L7.5 3.7" />
      <path d="M4 7.8L2.4 9.4a3.2 3.2 0 0 0 4.5 4.5l1.6-1.6" />
      <path d="M5.4 1.2v1.8M1.2 5.4H3M10.6 13v1.8M13 10.6h1.8" />
    </svg>
  );
}

/** Solid 16×16 hardware `settings` gear glyph. */
export function GearGlyph({ style, ...rest }: IconSvgProps) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      style={style ? { ...ICON_STYLE, ...style } : ICON_STYLE}
      {...rest}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M6.5 1.6h3l.4 1.7c.5.2.9.4 1.3.8l1.6-.6 1.5 2.6-1.2 1.2c.1.5.1 1 0 1.4l1.2 1.2-1.5 2.6-1.6-.6c-.4.3-.8.6-1.3.8l-.4 1.7h-3l-.4-1.7c-.5-.2-.9-.4-1.3-.8l-1.6.6-1.5-2.6 1.2-1.2a4.6 4.6 0 0 1 0-1.4L1.7 6.1l1.5-2.6 1.6.6c.4-.3.8-.6 1.3-.8zM8 5.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8z"
      />
    </svg>
  );
}

/** Solid-lid / semi-filled 16×16 hardware `trash` glyph. */
export function TrashGlyph({ style, ...rest }: IconSvgProps) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.35}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style ? { ...ICON_STYLE, ...style } : ICON_STYLE}
      {...rest}
    >
      <rect x="2" y="3" width="12" height="1.8" rx="0.6" fill="currentColor" stroke="none" />
      <path d="M5.6 3V1.8a.8.8 0 0 1 .8-.8h3.2a.8.8 0 0 1 .8.8V3" />
      <path
        d="M3.2 5.4h9.6l-.7 8.4a1 1 0 0 1-1 .9H4.9a1 1 0 0 1-1-.9z"
        fill="currentColor"
        fillOpacity="0.28"
      />
      <path d="M6.5 7.5v4.5M9.5 7.5v4.5" />
    </svg>
  );
}
