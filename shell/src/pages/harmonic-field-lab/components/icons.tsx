/**
 * Pixel-exact 16×16 1:1 stroke icons (UI-RULES.md §6): 1px strokes on .5 rectilinear coordinates
 * (1.25px optical bump on purely diagonal micro-glyphs), display: block, flex: none.
 *
 * Most shapes are ported from Lucide icons (https://lucide.dev), ISC License, Copyright (c) Lucide
 * Icons and Contributors: permission to use, copy, modify, and/or distribute them for any purpose
 * with or without fee is granted provided this notice appears in all copies. Shared cross-app
 * primitives re-export from `../../../ui`.
 */
import type { SVGProps } from 'react';
import {
  CheckGlyph,
  ChevronDownGlyph,
  CloseGlyph,
  CopyPlusGlyph,
  GearGlyph,
  TrashGlyph,
} from '../../../ui';

function Icon({ children, style, ...props }: SVGProps<SVGSVGElement>) {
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
      style={
        style ? { display: 'block', flex: 'none', ...style } : { display: 'block', flex: 'none' }
      }
      {...props}
    >
      {children}
    </svg>
  );
}

export const CheckIcon = () => <CheckGlyph size={16} />;

export const ChevronDownIcon = () => <ChevronDownGlyph size={16} />;

export const ExpandIcon = () => (
  <Icon>
    <path d="M10.5 0.5h5v5" />
    <path d="M15.5 0.5l-5.5 5.5" />
    <path d="M0.5 15.5l5.5-5.5" />
    <path d="M5.5 15.5h-5v-5" />
  </Icon>
);

export const BookIcon = () => (
  <Icon>
    <path d="M8 2.5v12.5" />
    <path d="M14.5 13.5a1 1 0 0 0 1-1v-10a1 1 0 0 0-1-1H11.5A3.5 3.5 0 0 0 8 3a3.5 3.5 0 0 0-3.5-1.5H1.5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3A3.5 3.5 0 0 1 8 15a3.5 3.5 0 0 1 3.5-1.5z" />
  </Icon>
);

export const SearchIcon = () => (
  <Icon>
    <path d="M15 15l-3.8-3.8" />
    <circle cx="6.75" cy="6.75" r="5.75" />
  </Icon>
);

export const KeyboardIcon = () => (
  <Icon>
    <path d="M3.5 5.5h.01M6.5 5.5h.01M9.5 5.5h.01M12.5 5.5h.01" />
    <path d="M5 8.5h.01M8 8.5h.01M11 8.5h.01" />
    <path d="M4.5 11.5h7" />
    <rect x="0.5" y="2.5" width="15" height="11" rx="1.5" />
  </Icon>
);

export const PlusIcon = () => (
  <Icon>
    <path d="M8 1.5v13M1.5 8h13" />
  </Icon>
);

export const ArrowUpIcon = () => (
  <Icon>
    <path d="M8 14.5v-13M2.5 7L8 1.5 13.5 7" />
  </Icon>
);

export const ArrowDownIcon = () => (
  <Icon>
    <path d="M8 1.5v13M13.5 9L8 14.5 2.5 9" />
  </Icon>
);

export const TrashIcon = () => <TrashGlyph />;

export const HomeIcon = () => (
  <Icon>
    <path d="M5.5 15.5v-5.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v5.5" />
    <path d="M1.5 7.2L8 1l6.5 6.2v7.3a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" />
  </Icon>
);

export const PlayIcon = () => (
  <Icon>
    <path d="M3.5 1.5l10.5 6.5-10.5 6.5z" />
  </Icon>
);

export const StopIcon = () => (
  <Icon>
    <rect x="2.5" y="2.5" width="11" height="11" rx="1" />
  </Icon>
);

export const GearIcon = () => <GearGlyph />;

export const SaveIcon = () => (
  <Icon>
    <path d="M11 0.5l4.5 4.5v9.5a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1z" />
    <path d="M12.5 15.5v-5a1 1 0 0 0-1-1h-7a1 1 0 0 0-1 1v5" />
    <path d="M3.5 0.5v4a1 1 0 0 0 1 1h6" />
  </Icon>
);

export const DownloadIcon = () => (
  <Icon>
    <path d="M8 1.5v9.5" />
    <path d="M1.5 10.5v4a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-4" />
    <path d="M4 7.5L8 11.5l4-4" />
  </Icon>
);

export const MinusIcon = () => (
  <Icon>
    <path d="M1.5 8h13" />
  </Icon>
);

export const SoundIcon = () => (
  <Icon>
    <path d="M7.5 2.2L4 5.5H1.5a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1H4l3.5 3.3z" />
    <path d="M10.5 5.5a3.5 3.5 0 0 1 0 5" />
    <path d="M13 3a7 7 0 0 1 0 10" />
  </Icon>
);

export const TableIcon = () => (
  <Icon>
    <path d="M8 0.5v15" />
    <rect x="0.5" y="0.5" width="15" height="15" rx="1.5" />
    <path d="M0.5 5.5h15" />
    <path d="M0.5 10.5h15" />
  </Icon>
);

export const PinIcon = () => (
  <Icon>
    <path d="M8 11.5v4" />
    <path d="M5.5 7.5a1.5 1.5 0 0 1-.8 1.3l-1.5.7a1 1 0 0 0-.7.9v1.1h11v-1.1a1 1 0 0 0-.7-.9l-1.5-.7a1.5 1.5 0 0 1-.8-1.3v-3a1 1 0 0 1 1-1 1.5 1.5 0 0 0 0-3h-7a1.5 1.5 0 0 0 0 3 1 1 0 0 1 1 1z" />
  </Icon>
);

export const ArrowLeftIcon = () => (
  <Icon>
    <path d="M14.5 8h-13M7 2.5L1.5 8 7 13.5" />
  </Icon>
);

export const ArrowRightIcon = () => (
  <Icon>
    <path d="M1.5 8h13M9 2.5L14.5 8 9 13.5" />
  </Icon>
);

export const CloseIcon = () => <CloseGlyph size={16} />;

export const StackIcon = () => (
  <Icon>
    <rect x="1.5" y="1.5" width="13" height="5" rx="1" />
    <rect x="1.5" y="9.5" width="13" height="5" rx="1" />
  </Icon>
);

export const UnstackIcon = () => (
  <Icon>
    <rect x="1.5" y="1.5" width="13" height="5" rx="1" />
    <path d="M1.5 9.5h13M1.5 14.5h13" />
  </Icon>
);

/** A notepad (a sheet with binding marks and pen); `filled` tints the sheet: the card has a description. */
export const NotepadIcon = ({ filled }: { filled?: boolean }) => (
  <Icon>
    <path
      fill={filled ? 'currentColor' : 'none'}
      fillOpacity={filled ? 0.25 : undefined}
      d="M9.5 0.5H3.5a1.5 1.5 0 0 0-1.5 1.5v12a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V8.5"
    />
    <path d="M0.5 3.5h2.5M0.5 6.5h2.5M0.5 9.5h2.5M0.5 12.5h2.5" />
    <path d="M15.1 3.1a1.1 1.1 0 0 0-1.6-1.6L8.3 6.7l-.8 2.4 2.4-.8z" />
  </Icon>
);

export const CopyIcon = () => <CopyPlusGlyph />;
