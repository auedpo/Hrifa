import type { ButtonHTMLAttributes, HTMLAttributes } from 'react';
import { CloseGlyph, CopyPlusGlyph, UnlinkGlyph } from './Icons';
import classes from './actionGlyphs.module.css';

/**
 * Boxed `[×]` remove/delete icon button matching `MuteButton`/`SoloButton`'s `1.125rem` (18 px)
 * square grammar, with a pixel-exact 12×12 `CloseGlyph` and `--mark-red` hover. Strictly for
 * removing or deleting items (FX slots, Modifiers, nodes) — use `UnlinkIcon` when unlinking.
 */
export function CloseIconButton({
  label,
  className,
  ...rest
}: {
  label: string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'type'>) {
  return (
    <button
      type="button"
      className={className ? `${classes.closeBtn} ${className}` : classes.closeBtn}
      aria-label={label}
      title={rest.title ?? label}
      {...rest}
    >
      <CloseGlyph size={12} />
    </button>
  );
}

/**
 * Shared 8-dot Blender-style drag grabber (`4×2` horizontal 2×2 pixel dots on a 16×16 1:1 grid
 * for vertical top-down reorder in Properties/Modifiers/Insert FX; `axis="horizontal"` rotates
 * the exact same SVG 90° to `2×4` vertical dots for left-to-right cards in the Device Chain).
 */
export function DragGrip({
  axis = 'vertical',
  title = axis === 'horizontal' ? 'Drag horizontally to reorder' : 'Drag vertically to reorder',
  className,
  ...rest
}: {
  axis?: 'vertical' | 'horizontal';
} & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={className ? `${classes.grip} ${className}` : classes.grip}
      data-axis={axis}
      title={title}
      aria-hidden="true"
      {...rest}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <rect x="1" y="5" width="2" height="2" rx="0.75" fill="currentColor" />
        <rect x="5" y="5" width="2" height="2" rx="0.75" fill="currentColor" />
        <rect x="9" y="5" width="2" height="2" rx="0.75" fill="currentColor" />
        <rect x="13" y="5" width="2" height="2" rx="0.75" fill="currentColor" />
        <rect x="1" y="9" width="2" height="2" rx="0.75" fill="currentColor" />
        <rect x="5" y="9" width="2" height="2" rx="0.75" fill="currentColor" />
        <rect x="9" y="9" width="2" height="2" rx="0.75" fill="currentColor" />
        <rect x="13" y="9" width="2" height="2" rx="0.75" fill="currentColor" />
      </svg>
    </span>
  );
}

/** Pixel-exact 16×16 Lucide `copy-plus` icon for "Duplicate this data-block and use the copy here". */
export function DuplicateCopyIcon() {
  return <CopyPlusGlyph />;
}

/** Pixel-exact 16×16 Lucide `unlink` icon for "Unlink data-block (object becomes Empty)". */
export function UnlinkIcon() {
  return <UnlinkGlyph />;
}
