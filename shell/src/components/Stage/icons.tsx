/** Pixel-exact 16×16 1:1 stroked icons for dock headers and workspace menus (UI-RULES.md §6). */
import type { ReactNode } from 'react';
import { ChevronDownGlyph, CloseGlyph } from '../../ui';

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: 'block', flex: 'none' }}
    >
      {children}
    </svg>
  );
}

export const DownIcon = () => <ChevronDownGlyph size={16} />;

/** The docker menu: three lines, so it cannot be mistaken for the tab menu's chevron (U4). */
export const MenuIcon = () => (
  <Icon>
    <path d="M1.5 2.5h13M1.5 7.5h13M1.5 12.5h13" />
  </Icon>
);

/** Maximize a docker: four sharp 90° corner brackets at full 16×16 live bounds. */
export const MaximizeIcon = () => (
  <Icon>
    <path d="M0.5 5.5v-5h5M15.5 5.5v-5h-5M0.5 10.5v5h5M15.5 10.5v5h-5" />
  </Icon>
);

/** Restore a maximized docker: four sharp 90° corner brackets pointing inward. */
export const RestoreIcon = () => (
  <Icon>
    <path d="M5.5 0.5v5h-5M10.5 0.5v5h5M5.5 15.5v-5h-5M10.5 15.5v-5h5" />
  </Icon>
);

export const CloseIcon = () => <CloseGlyph size={16} />;
