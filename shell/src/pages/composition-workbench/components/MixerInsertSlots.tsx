import { Menu } from '@mantine/core';
import { createInsertFxSlot, type InsertFxSlot } from '../audio/audioSchema';
import { INSERT_FX_REGISTRY } from '../audio/insertFxRegistry';
import { newDataBlockId } from '../desk';
import classes from './MixerPanel.module.css';

const ALL_INSERT_DEFS = Object.values(INSERT_FX_REGISTRY);

/**
 * A return or master strip's Insert FX slots (click = bypass) and its "+ Insert" menu.
 * Clicks stop at the slots so they never select the strip underneath.
 */
export function MixerInsertSlots({
  inserts,
  writable,
  kind,
  ownerName,
  onChange,
}: {
  inserts: readonly InsertFxSlot[];
  writable: boolean;
  kind: 'return' | 'master';
  ownerName: string;
  onChange: (update: (cur: InsertFxSlot[]) => InsertFxSlot[]) => void;
}) {
  return (
    <>
      {inserts.map((fx) => (
        <button
          key={fx.id}
          type="button"
          className={classes.fxSlot}
          data-enabled={String(fx.enabled)}
          disabled={!writable}
          title={`Toggle ${kind} insert bypass`}
          onClick={(e) => {
            e.stopPropagation();
            onChange((cur) => cur.map((s) => (s.id === fx.id ? { ...s, enabled: !s.enabled } : s)));
          }}
        >
          <span className={classes.fxSlotName}>
            {INSERT_FX_REGISTRY[fx.type]?.label ?? fx.type}
          </span>
          <span className={classes.fxDot} />
        </button>
      ))}
      <Menu withinPortal position="bottom-start">
        <Menu.Target>
          <button
            type="button"
            className={classes.fxAdd}
            disabled={!writable}
            aria-label={`Add insert to ${ownerName}`}
            onClick={(e) => e.stopPropagation()}
          >
            + Insert
          </button>
        </Menu.Target>
        <Menu.Dropdown>
          {ALL_INSERT_DEFS.map((def) => (
            <Menu.Item
              key={def.id}
              onClick={() => {
                const slot = createInsertFxSlot(newDataBlockId(), def.id);
                onChange((cur) => [...cur, slot]);
              }}
            >
              {def.label}
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
    </>
  );
}
