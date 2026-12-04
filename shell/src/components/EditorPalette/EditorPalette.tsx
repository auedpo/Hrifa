import type { ReactNode } from 'react';
import { Menu, Tooltip, UnstyledButton } from '@mantine/core';
import { TrashGlyph } from '../../ui';
import {
  actionEnabled,
  type EditorAction,
  type EditorActionContext,
  type EditorTool,
} from './types';
import classes from './EditorPalette.module.css';

interface EditorPaletteProps {
  tools?: EditorTool[];
  activeTool?: string;
  onToolChange?(id: string): void;
  actions?: EditorAction[];
  context: EditorActionContext;
}

function hint(label: string, shortcut?: string) {
  return shortcut ? `${label} (${shortcut.toUpperCase()})` : label;
}

function PaletteIcon({
  children,
  strokeWidth = 1.4,
}: {
  children: ReactNode;
  strokeWidth?: number;
}) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: 'block', flex: 'none' }}
    >
      {children}
    </svg>
  );
}

const POINTER_PATH = 'M2.5 1.8l11.6 5.2-4.7 1.4-1.4 4.7z';

const ICONS: Record<string, () => ReactNode> = {
  pointer: () => (
    <PaletteIcon strokeWidth={1}>
      <path d={POINTER_PATH} fill="currentColor" />
    </PaletteIcon>
  ),
  select: () => (
    <PaletteIcon strokeWidth={1}>
      <path d={POINTER_PATH} fill="currentColor" />
    </PaletteIcon>
  ),
  time: () => (
    <PaletteIcon strokeWidth={1.5}>
      <rect
        x="3.5"
        y="3"
        width="9"
        height="10"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="none"
      />
      <path d="M3 2v12M13 2v12M5.2 8h5.6" />
    </PaletteIcon>
  ),
  pencil: () => (
    <PaletteIcon strokeWidth={1}>
      <path
        d="M11.5 1.6a1.7 1.7 0 0 1 2.4 0l.5.5a1.7 1.7 0 0 1 0 2.4L13 5.9 10.1 3z"
        fill="currentColor"
        fillOpacity="0.62"
        stroke="none"
      />
      <path d="M9.4 3.7L12.3 6.6L5.5 13.4L2.6 10.5Z" fill="currentColor" stroke="none" />
      <path d="M2.2 11.2L4.8 13.8L1.4 14.6Z" fill="currentColor" fillOpacity="0.82" stroke="none" />
    </PaletteIcon>
  ),
  paint: () => (
    <PaletteIcon strokeWidth={1}>
      <rect
        x="3"
        y="1"
        width="10"
        height="5.5"
        rx="1"
        fill="currentColor"
        fillOpacity="0.68"
        stroke="none"
      />
      <rect x="2.5" y="7.4" width="11" height="2.4" rx="0.8" fill="currentColor" stroke="none" />
      <path d="M6.3 9.8h3.4v3.4a1.7 1.7 0 0 1-3.4 0z" fill="currentColor" stroke="none" />
    </PaletteIcon>
  ),
  knife: () => (
    <PaletteIcon strokeWidth={1.4}>
      <circle cx="3.6" cy="3.6" r="2.1" />
      <circle cx="3.6" cy="12.4" r="2.1" />
      <path d="M5.3 5.2L14.5 13.8M5.3 10.8L14.5 2.2" />
    </PaletteIcon>
  ),
  eraser: () => (
    <PaletteIcon strokeWidth={1.4}>
      <path
        d="M8.8 2.2a1.3 1.3 0 0 1 1.8 0l3.2 3.2a1.3 1.3 0 0 1 0 1.8l-3.6 3.6-5-5z"
        fill="currentColor"
        stroke="none"
      />
      <path
        d="M4.8 6.2l5 5-2.1 2.1H5.2l-3-3a1.3 1.3 0 0 1 0-1.8z"
        fill="currentColor"
        fillOpacity="0.48"
        stroke="none"
      />
      <path d="M2 14.2h12" />
    </PaletteIcon>
  ),
  chords: () => (
    <PaletteIcon strokeWidth={1.1}>
      <path d="M5.5 1.5v12.5M13.5 0.5v13.5" />
      <ellipse
        cx="3.6"
        cy="14"
        rx="2.1"
        ry="1.25"
        transform="rotate(-18 3.6 14)"
        fill="currentColor"
        stroke="none"
      />
      <ellipse
        cx="3.6"
        cy="10.8"
        rx="2.1"
        ry="1.25"
        transform="rotate(-18 3.6 10.8)"
        fill="currentColor"
        stroke="none"
      />
      <ellipse
        cx="3.6"
        cy="7.6"
        rx="2.1"
        ry="1.25"
        transform="rotate(-18 3.6 7.6)"
        fill="currentColor"
        stroke="none"
      />
      <ellipse
        cx="11.6"
        cy="14"
        rx="2.1"
        ry="1.25"
        transform="rotate(-18 11.6 14)"
        fill="currentColor"
        stroke="none"
      />
      <ellipse
        cx="11.6"
        cy="8.6"
        rx="2.1"
        ry="1.25"
        transform="rotate(-18 11.6 8.6)"
        fill="currentColor"
        stroke="none"
      />
      <ellipse
        cx="11.6"
        cy="5.4"
        rx="2.1"
        ry="1.25"
        transform="rotate(-18 11.6 5.4)"
        fill="currentColor"
        stroke="none"
      />
    </PaletteIcon>
  ),
  ratio: () => (
    <PaletteIcon strokeWidth={1.45}>
      <circle cx="8" cy="8" r="6" fill="currentColor" fillOpacity="0.16" />
      <circle cx="8" cy="8" r="1.7" fill="currentColor" stroke="none" />
      <path d="M8 2.2v4.3" />
    </PaletteIcon>
  ),
  delete: () => <TrashGlyph />,
  louder: () => (
    <PaletteIcon strokeWidth={1}>
      <rect
        x="2"
        y="10"
        width="3"
        height="4"
        rx="0.6"
        fill="currentColor"
        fillOpacity="0.52"
        stroke="none"
      />
      <rect
        x="6.5"
        y="6.5"
        width="3"
        height="7.5"
        rx="0.6"
        fill="currentColor"
        fillOpacity="0.76"
        stroke="none"
      />
      <rect x="11" y="2.5" width="3" height="11.5" rx="0.6" fill="currentColor" stroke="none" />
    </PaletteIcon>
  ),
  softer: () => (
    <PaletteIcon strokeWidth={1}>
      <rect x="2" y="2.5" width="3" height="11.5" rx="0.6" fill="currentColor" stroke="none" />
      <rect
        x="6.5"
        y="6.5"
        width="3"
        height="7.5"
        rx="0.6"
        fill="currentColor"
        fillOpacity="0.76"
        stroke="none"
      />
      <rect
        x="11"
        y="10"
        width="3"
        height="4"
        rx="0.6"
        fill="currentColor"
        fillOpacity="0.52"
        stroke="none"
      />
    </PaletteIcon>
  ),
};

function iconFor(id: string, label: string): ReactNode {
  const match = ICONS[id.toLowerCase()] ?? ICONS[label.toLowerCase()];
  return match ? match() : <span className={classes.fallbackLabel}>{label}</span>;
}

/** A vertical strip at an editor's edge: tools above, one-shot actions below. */
export function EditorPalette({
  tools = [],
  activeTool,
  onToolChange,
  actions = [],
  context,
}: EditorPaletteProps) {
  if (!tools.length && !actions.length) {
    return null;
  }
  return (
    <div
      className={classes.palette}
      role="toolbar"
      aria-orientation="vertical"
      aria-label="Editor tools"
    >
      {tools.length > 0 && (
        <div className={classes.group} role="radiogroup" aria-label="Tool">
          {tools.map((tool) => (
            <Tooltip
              key={tool.id}
              label={hint(tool.label, tool.shortcut)}
              position="left"
              withArrow={false}
            >
              <UnstyledButton
                className={classes.tool}
                role="radio"
                aria-label={tool.label}
                aria-checked={tool.id === activeTool}
                data-active={tool.id === activeTool || undefined}
                onClick={() => onToolChange?.(tool.id)}
              >
                {iconFor(tool.id, tool.label)}
              </UnstyledButton>
            </Tooltip>
          ))}
        </div>
      )}
      {actions.length > 0 && (
        <div className={classes.group}>
          {actions.map((action) => (
            <Tooltip
              key={action.id}
              label={hint(action.label, action.shortcut)}
              position="left"
              withArrow={false}
            >
              <UnstyledButton
                className={classes.action}
                aria-label={action.label}
                disabled={!actionEnabled(action, context)}
                onClick={() => action.run(context)}
              >
                {iconFor(action.id, action.label)}
              </UnstyledButton>
            </Tooltip>
          ))}
        </div>
      )}
    </div>
  );
}

interface EditorContextMenuProps {
  /** Where the menu opens, in viewport pixels; null is closed. */
  at: { x: number; y: number } | null;
  onClose(): void;
  actions: EditorAction[];
  context: EditorActionContext;
}

/** The right-click menu: the same actions as the palette, disabled when they do not apply. */
export function EditorContextMenu({ at, onClose, actions, context }: EditorContextMenuProps) {
  return (
    <Menu opened={at !== null} onClose={onClose} position="bottom-start" offset={0} withinPortal>
      <Menu.Target>
        <span
          aria-hidden="true"
          style={{ position: 'fixed', left: at?.x ?? 0, top: at?.y ?? 0, width: 0, height: 0 }}
        />
      </Menu.Target>
      <Menu.Dropdown>
        {actions.map((action) => (
          <Menu.Item
            key={action.id}
            disabled={!actionEnabled(action, context)}
            rightSection={action.shortcut ? action.shortcut.toUpperCase() : undefined}
            onClick={() => action.run(context)}
          >
            {action.label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}
