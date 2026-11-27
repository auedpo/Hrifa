import type { ReactNode } from 'react';
import { Menu, Tooltip, UnstyledButton } from '@mantine/core';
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
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const ICONS: Record<string, () => ReactNode> = {
  pointer: () => (
    <PaletteIcon>
      <path d="M5 3l14 9-6.5 1.8L9 20z" />
    </PaletteIcon>
  ),
  select: () => (
    <PaletteIcon>
      <path d="M5 3l14 9-6.5 1.8L9 20z" />
    </PaletteIcon>
  ),
  time: () => (
    <PaletteIcon>
      <path d="M7 5v14M17 5v14M7 12h10" />
    </PaletteIcon>
  ),
  pencil: () => (
    <PaletteIcon>
      <path d="M4 20l1.5-5L16.5 4a2.1 2.1 0 0 1 3 3L8.5 18z" />
      <path d="M14 6.5l3.5 3.5" />
    </PaletteIcon>
  ),
  paint: () => (
    <PaletteIcon>
      <path d="M18 4l2 2-8.5 8.5a2.5 2.5 0 0 1-3.5 0l-1.5-1.5a2.5 2.5 0 0 1 0-3.5z" />
      <path d="M5 17c-1 1.3-1.5 2.3-1.5 3a2 2 0 0 0 4 0c0-.7-.5-1.7-1.5-3z" />
    </PaletteIcon>
  ),
  knife: () => (
    <PaletteIcon>
      <path d="M4 20L17 3l3 3-8 12z" />
      <path d="M12 18l6-4" />
    </PaletteIcon>
  ),
  eraser: () => (
    <PaletteIcon>
      <path d="M5 15l8-8 6 6-5 5H8z" />
      <path d="M9 11l6 6" />
      <path d="M7 19h12" />
    </PaletteIcon>
  ),
  chords: () => (
    <PaletteIcon>
      <path d="M4 6h16M4 12h16M4 18h16" />
      <path d="M7 5v2M11 11v2M15 17v2" />
    </PaletteIcon>
  ),
  ratio: () => (
    <PaletteIcon>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
      <path d="M12 4v6.5" />
    </PaletteIcon>
  ),
  delete: () => (
    <PaletteIcon>
      <path d="M5 7h14M9 7V4h6v3M8 7l1 13h6l1-13" />
    </PaletteIcon>
  ),
  louder: () => (
    <PaletteIcon>
      <path d="M6 15l6-6 6 6" />
      <path d="M6 19h12" />
    </PaletteIcon>
  ),
  softer: () => (
    <PaletteIcon>
      <path d="M6 9l6 6 6-6" />
      <path d="M6 5h12" />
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
