import type { ButtonHTMLAttributes, HTMLAttributes } from 'react';
import classes from './actionGlyphs.module.css';

/**
 * Boxed `[×]` remove/delete icon button matching `MuteButton`/`SoloButton`'s `1.125rem` square
 * grammar, with a larger crisp 11 px SVG cross and `--mark-red` hover. Strictly for removing or
 * deleting items (FX slots, Modifiers, nodes) — use `UnlinkIcon` when unlinking a data-block.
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
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

/**
 * Shared 8-dot Blender-style drag grabber (`4×2` horizontal dots for vertical top-down reorder in
 * Properties/Modifiers/Insert FX; `axis="horizontal"` rotates the exact same SVG 90° to `2×4`
 * vertical dots for left-to-right cards in the Device Chain panel).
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
      <svg viewBox="0 0 17 10" fill="none">
        <circle cx="2.5" cy="2.5" r="1.2" fill="currentColor" />
        <circle cx="6.5" cy="2.5" r="1.2" fill="currentColor" />
        <circle cx="10.5" cy="2.5" r="1.2" fill="currentColor" />
        <circle cx="14.5" cy="2.5" r="1.2" fill="currentColor" />
        <circle cx="2.5" cy="7.5" r="1.2" fill="currentColor" />
        <circle cx="6.5" cy="7.5" r="1.2" fill="currentColor" />
        <circle cx="10.5" cy="7.5" r="1.2" fill="currentColor" />
        <circle cx="14.5" cy="7.5" r="1.2" fill="currentColor" />
      </svg>
    </span>
  );
}

/** Lucide `CopyPlus` icon for "Duplicate this data-block and use the copy here". */
export function DuplicateCopyIcon({ size = 13 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="15" x2="15" y1="12" y2="18" />
      <line x1="12" x2="18" y1="15" y2="15" />
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  );
}

/** Lucide `Unlink` icon for "Unlink data-block (object becomes Empty; data-block stays on Desk)". */
export function UnlinkIcon({ size = 13 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71" />
      <path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71" />
      <line x1="8" x2="8" y1="2" y2="5" />
      <line x1="2" x2="5" y1="8" y2="8" />
      <line x1="16" x2="16" y1="19" y2="22" />
      <line x1="19" x2="22" y1="16" y2="16" />
    </svg>
  );
}
