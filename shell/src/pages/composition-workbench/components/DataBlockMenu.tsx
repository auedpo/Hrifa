import { useState, type ReactNode } from 'react';
import { Popover } from '@mantine/core';
import { Button, CheckGlyph, ChevronDownGlyph, TextInput } from '../../../ui';
import { useCompositionSettingsSelector } from '../compositionSettings';
import type { PacketBlock } from '../dataBlock';
import { useDataBlockProject } from '../dataBlockOps';
import { useDataBlockDefaults } from '../dataBlockPreferences';
import type { InputSpec } from '../dataBlocks/acceptance';
import {
  dataBlockMenuModel,
  FAMILY_MARK,
  type MenuModel,
  type MenuRow,
} from '../dataBlocks/dataBlockMenuModel';
import { dataBlockUserCount } from '../dataBlocks/dataBlockRefs';
import { isPacketBlock, type DataBlockFamily, type StoredDataBlock } from '../dataBlocks/registry';
import { barsLength, creatableDataBlockTypes } from '../dataBlockTypes';
import { useDeskActions, useDeskSelector, useDeskStatus } from '../desk';
import { DataBlockPreview } from './DataBlockPreview';
import classes from './DataBlockMenu.module.css';

const FAMILY_ICON_PATHS: Record<DataBlockFamily, ReactNode> = {
  time: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      {/* Hands on half pixels so the 1px strokes render crisp (UI-RULES pixel rule). */}
      <path d="M8.5 3V8.5H13" />
    </>
  ),
  pitch: (
    <>
      <path d="M8.5 11.5V2.5" />
      <path d="M8.5 1.8L13.5 4.6V7L8.5 4.2Z" fill="currentColor" stroke="none" />
      <ellipse
        cx="6.2"
        cy="12"
        rx="2.7"
        ry="1.8"
        transform="rotate(-18 6.2 12)"
        fill="currentColor"
        stroke="none"
      />
    </>
  ),
  placed: (
    <>
      <rect x="1.5" y="2.5" width="13" height="10" />
      <path d="M10 5.5h4.5M6 7.5h4M1.5 9.5h8.5" />
    </>
  ),
  generic: <path d="M2.5 4.5h.01M2.5 8.5h.01M2.5 12.5h.01M5.5 4.5h8M5.5 8.5h8M5.5 12.5h8" />,
  composite: (
    <>
      <path d="M8 2.5L14.5 6 8 9.5 1.5 6Z" />
      <path d="M1.5 10L8 13.5 14.5 10" />
    </>
  ),
};

/** Pixel-exact 16×16 icon representing a data-block family. */
export function DataBlockFamilyIcon({ family }: { family: DataBlockFamily }) {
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
      style={{ display: 'block', flex: 'none' }}
    >
      {FAMILY_ICON_PATHS[family]}
    </svg>
  );
}

export interface DataBlockMenuProps {
  /** What the control takes: exact types first, then the conversions it allows as "Reinterpret as". */
  spec: InputSpec;
  /** The trigger button's text. */
  label: ReactNode;
  ariaLabel: string;
  /** Hover text of the trigger. */
  info?: string;
  /** The row marked as current. */
  selectedId?: string | null;
  /** A row was picked (the menu has closed). A reinterpret row carries its conversion. */
  onPick(row: MenuRow, options?: { altKey?: boolean }): void;
  /**
   * Adds the "New data-block" row (only types with an editor start blank, the desk's existing flow).
   * Absent: the select-only variant.
   */
  onNew?(dataBlock: PacketBlock): void;
  /** Ids left out of the list. */
  exclude?: readonly string[];
  /** Per-row refusal (shown as the row's hover text, the row disabled). */
  refuse?(block: StoredDataBlock): string | null;
  disabledReason?: string | null;
  size?: 'compact-xs' | 'compact-sm';
}

/**
 * The shared data-block menu (B2, W-65): a popover listing desk data-blocks with the type's mark,
 * name, user count and a thumbnail, a search field, filtered by an `InputSpec` through `pickerFor`.
 * Its size is fixed. The pure list logic is dataBlockMenuModel.ts.
 */
export function DataBlockMenu({
  spec,
  label,
  ariaLabel,
  info,
  selectedId,
  onPick,
  onNew,
  exclude,
  refuse,
  disabledReason,
  size = 'compact-xs',
}: DataBlockMenuProps) {
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState('');

  function close() {
    setOpened(false);
    setQuery('');
  }

  return (
    <Popover
      opened={opened}
      onChange={(next) => (next ? setOpened(true) : close())}
      position="bottom-start"
      withinPortal={false}
      transitionProps={{ duration: 0 }}
      trapFocus
      returnFocus
    >
      <Popover.Target>
        <Button
          size={size}
          variant="default"
          aria-label={ariaLabel}
          disabled={disabledReason != null}
          data-info={disabledReason ?? info}
          rightSection={<ChevronDownGlyph size={12} />}
          onClick={() => (opened ? close() : setOpened(true))}
        >
          {label}
        </Button>
      </Popover.Target>
      <Popover.Dropdown p={0} aria-label={ariaLabel}>
        <MenuPanel
          spec={spec}
          selectedId={selectedId}
          exclude={exclude}
          refuse={refuse}
          query={query}
          setQuery={setQuery}
          onPick={onPick}
          onNew={onNew}
          close={close}
        />
      </Popover.Dropdown>
    </Popover>
  );
}

interface MenuPanelProps {
  spec: DataBlockMenuProps['spec'];
  selectedId: string | null | undefined;
  exclude: DataBlockMenuProps['exclude'];
  refuse: DataBlockMenuProps['refuse'];
  query: string;
  setQuery(query: string): void;
  onPick: DataBlockMenuProps['onPick'];
  onNew: DataBlockMenuProps['onNew'];
  close(): void;
}

/**
 * The open menu's list. It is its own component, mounted only while the popover is open, so the desk
 * list and the project (a scan per row for the user count) are read, and redraw it, only while open:
 * a closed menu shows just its button and never follows a desk change (fixes arc M4c and M4d).
 */
function MenuPanel({
  spec,
  selectedId,
  exclude,
  refuse,
  query,
  setQuery,
  onPick,
  onNew,
  close,
}: MenuPanelProps) {
  const dataBlocks = useDeskSelector((snapshot) => snapshot.dataBlocks);
  const project = useDataBlockProject();
  const model: MenuModel = dataBlockMenuModel({
    spec,
    blocks: dataBlocks,
    query,
    usersOf: (id) => dataBlockUserCount(project, id),
    refuse,
    exclude,
  });

  function renderRow(row: MenuRow) {
    const mark = FAMILY_MARK[row.family];
    const color = mark.hue ? `var(--mark-${mark.hue})` : 'var(--icon-neutral)';
    const key = `${row.block.id}:${row.conversion?.id ?? ''}`;
    return (
      <button
        type="button"
        key={key}
        className={classes.row}
        disabled={row.refusal !== null}
        data-info={row.refusal ?? row.conversion?.describe ?? `Choose ${row.block.name}.`}
        onClick={(event) => {
          close();
          onPick(row, { altKey: event.altKey });
        }}
      >
        <span className={classes.glyph} style={{ color }} aria-hidden>
          <DataBlockFamilyIcon family={row.family} />
        </span>
        <span className={classes.text}>
          <span className={classes.name}>{row.block.name}</span>
          <span className={classes.sub}>
            {row.conversion
              ? `${row.conversion.label}: ${row.conversion.describe}`
              : `${row.typeLabel} · ${row.users === 0 ? 'not used' : `used by ${row.users}`}`}
          </span>
        </span>
        <span className={classes.thumb}>
          {isPacketBlock(row.block) && <DataBlockPreview packet={row.block.payload.packet} />}
        </span>
        <span className={classes.check} aria-hidden>
          {row.block.id === selectedId && !row.conversion && <CheckGlyph size={12} />}
        </span>
      </button>
    );
  }

  const nothing = model.exact.length === 0 && model.reinterpret.length === 0;
  return (
    <div className={classes.dropdown}>
      <TextInput
        aria-label="Search data-blocks"
        placeholder="Search"
        value={query}
        data-autofocus
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      <div className={classes.list}>
        {model.exact.map(renderRow)}
        {model.reinterpret.length > 0 && (
          <>
            <div className={classes.heading}>Reinterpret as ...</div>
            {model.reinterpret.map(renderRow)}
          </>
        )}
        {nothing && (
          <div className={classes.empty}>
            {query.trim() === '' ? 'Nothing on the desk fits.' : 'No data-block matches.'}
          </div>
        )}
      </div>
      <div className={classes.footer}>
        {onNew && (
          <NewBlankButton
            onCreated={(created) => {
              close();
              onNew(created);
            }}
          />
        )}
      </div>
    </div>
  );
}

/**
 * The "New data-block" row: the desk's existing blank flow (default type and length). It is its own
 * component so the settings it reads are only needed while the menu is open.
 */
function NewBlankButton({ onCreated }: { onCreated(dataBlock: PacketBlock): void }) {
  const { addBlankDataBlock } = useDeskActions();
  const { loading, locked } = useDeskStatus();
  const meter = useCompositionSettingsSelector((settings) => settings.transport.meter);
  const subdivision = useCompositionSettingsSelector(
    (settings) => settings.transport.subdivision ?? null
  );
  const [defaults] = useDataBlockDefaults();
  // Only types with an editor start blank: a data-block nobody can edit is not a start.
  const types = creatableDataBlockTypes();
  const typeId = types.some((type) => type.id === defaults.typeId) ? defaults.typeId : types[0]?.id;
  if (typeId === undefined || loading || locked) {
    return null;
  }
  return (
    <Button
      variant="default"
      data-info="Add an empty data-block of the default type and length to the desk and use it."
      onClick={() => {
        const created = addBlankDataBlock(typeId, barsLength(meter, defaults.bars), {
          timeSignature: meter,
          subdivision,
        });
        if (created) {
          onCreated(created);
        }
      }}
    >
      New data-block
    </Button>
  );
}
