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

function PaletteIcon({ children }: { children: ReactNode }) {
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

const POINTER_PATH =
  'M1.8 2.3a.5.5 0 0 1 .65-.65l12.6 5.1a.5.5 0 0 1-.06.94l-4.8 1.24a1.6 1.6 0 0 0-1.14 1.14l-1.24 4.8a.5.5 0 0 1-.94.06z';

const ICONS: Record<string, () => ReactNode> = {
  pointer: () => (
    <PaletteIcon>
      <path d={POINTER_PATH} />
    </PaletteIcon>
  ),
  select: () => (
    <PaletteIcon>
      <path d={POINTER_PATH} />
    </PaletteIcon>
  ),
  time: () => (
    <PaletteIcon>
      <path d="M3.5 1.5v13M12.5 1.5v13M3.5 8.5h9" />
    </PaletteIcon>
  ),
  pencil: () => (
    <PaletteIcon>
      <path d="M11.8 1.5a1.9 1.9 0 1 1 2.7 2.7L4.8 13.9 1 15l1.1-3.8z" />
      <path d="M10.3 3l2.7 2.7" />
    </PaletteIcon>
  ),
  paint: () => (
    <PaletteIcon>
      <path d="M6.5 0.5v2M9.5 0.5v3.5" />
      <path d="M11.5 0.5a1 1 0 0 1 1 1v6h-9v-6a1 1 0 0 1 1-1z" />
      <path d="M3.5 7.5a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1h2a1 1 0 0 1 1 1v2.5a1.5 1.5 0 0 0 3 0v-2.5a1 1 0 0 1 1-1h2a1 1 0 0 0 1-1v-1a1 1 0 0 0-1-1" />
    </PaletteIcon>
  ),
  knife: () => (
    <PaletteIcon>
      <circle cx="3.5" cy="3.5" r="2.25" />
      <circle cx="3.5" cy="12.5" r="2.25" />
      <path d="M5.1 5.1L8 8M15 1.5L5.1 10.9M10 10l5 4.5" />
    </PaletteIcon>
  ),
  eraser: () => (
    <PaletteIcon>
      <path d="M15.5 14.5H5.5a1.5 1.5 0 0 1-1.06-.44L1.44 11.06a1.5 1.5 0 0 1 0-2.12l7.1-7.1a1.5 1.5 0 0 1 2.12 0l4.4 4.4a1.5 1.5 0 0 1 0 2.12L8.92 14.5" />
      <path d="M3.4 7.1l6.1 6.1" />
    </PaletteIcon>
  ),
  chords: () => (
    <PaletteIcon>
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
    <PaletteIcon>
      <circle cx="8" cy="8" r="6.5" />
      <circle cx="8" cy="8" r="1.25" fill="currentColor" stroke="none" />
      <path d="M8 1.5v5.25" />
    </PaletteIcon>
  ),
  delete: () => <TrashGlyph />,
  louder: () => (
    <PaletteIcon>
      <path d="M2.5 10.5L8 5l5.5 5.5" />
      <path d="M2.5 13.5h11" />
    </PaletteIcon>
  ),
  softer: () => (
    <PaletteIcon>
      <path d="M2.5 5.5L8 11l5.5-5.5" />
      <path d="M2.5 2.5h11" />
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
