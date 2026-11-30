import { useMemo, useState } from 'react';
import { Menu } from '@mantine/core';
import {
  Button,
  CloseIconButton,
  DragGrip,
  MuteButton,
  Row,
  ScrubNumber,
  Select,
  Switch,
} from '../../../ui';
import { useCompositionSettings } from '../compositionSettings';
import type { AuditionContext, StoredDataBlock } from '../dataBlocks/registry';
import { transportRhythmContext } from '../rhythmRealization';
import { modifierProblems } from '../scene/evaluateScene';
import { HARMONIZE_ID, MELODICIZE_ID, getModifierDef, modifierDefs } from '../scene/modifiers';
import {
  addModifier,
  applyAll,
  applyModifier,
  moveModifier,
  removeModifier,
  setModifierMute,
  setModifierParam,
  setModifierRef,
  type SceneOpResult,
} from '../scene/sceneOps';
import type { ModifierInstance } from '../scene/sceneTypes';
import { layerSound } from '../sounds';
import { DataBlockMenu } from './DataBlockMenu';
import { newSceneEnv } from './SceneEditorContext';
import classes from './ScenePanels.module.css';

const ALLOCATION_OPTIONS = [
  { value: 'cycle', label: 'Cycle' },
  { value: 'cycle-rhythm', label: 'Cycle Rhythm' },
  { value: 'zip', label: 'Zip' },
  { value: 'cartesian', label: 'Cartesian' },
];

const APPLY_BELOW = 'Apply the modifiers above it first.';

function reorderModifierInList(
  blocks: readonly StoredDataBlock[],
  objectId: string,
  modifierId: string,
  fromIndex: number,
  toIndex: number
): SceneOpResult {
  if (fromIndex === toIndex) {
    return { ok: true, blocks: [...blocks], created: [] };
  }
  const direction = toIndex < fromIndex ? 'up' : 'down';
  const steps = Math.abs(toIndex - fromIndex);
  let cur: readonly StoredDataBlock[] = blocks;
  for (let i = 0; i < steps; i += 1) {
    const res = moveModifier(cur, objectId, modifierId, direction);
    if (!res.ok) {
      return res;
    }
    cur = res.blocks;
  }
  return { ok: true, blocks: [...cur], created: [] };
}

/**
 * The modifier stack of the selected object (O3-ii + M6 Blender-style collapsible cards, vertical
 * drag-to-reorder grabber, boxed `[×]` remove, and `ScrubNumber` numeric parameters).
 */
export function ModifiersSection({
  objectId,
  modifiers,
  blocks,
  deskReason,
  apply,
}: {
  objectId: string;
  modifiers: ModifierInstance[];
  blocks: readonly StoredDataBlock[];
  deskReason: string | null;
  apply(
    run: (list: readonly StoredDataBlock[]) => SceneOpResult,
    coalesceKey?: string
  ): string | null;
}) {
  const { settings } = useCompositionSettings();
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ index: number; side: 'before' | 'after' } | null>(
    null
  );
  const pulseUnit = transportRhythmContext(settings.transport).pulseUnit;
  const rhythm = settings.sounds.rhythm;
  const context = useMemo(
    () => ({ pulseUnit, rhythmSound: layerSound(rhythm, 0) }),
    [pulseUnit, rhythm]
  );
  const problems = useMemo(
    () => modifierProblems(blocks, objectId, context),
    [blocks, objectId, context]
  );

  return (
    <div className={classes.modifiers}>
      <div className={classes.bar}>
        <span className={classes.heading}>Modifiers</span>
        <Menu position="bottom-end" withinPortal={false} transitionProps={{ duration: 0 }}>
          <Menu.Target>
            <Button
              variant="default"
              disabled={deskReason !== null}
              data-info={deskReason ?? 'Add a modifier at the bottom of the stack. It runs last.'}
            >
              Add Modifier <span aria-hidden>▾</span>
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {modifierDefs().map((def) => (
              <Menu.Item
                key={def.id}
                onClick={() => apply((list) => addModifier(list, newSceneEnv(), objectId, def.id))}
              >
                {def.label}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
        <Button
          variant="default"
          disabled={deskReason !== null || modifiers.length === 0}
          data-info={
            deskReason ??
            (modifiers.length === 0
              ? 'There are no modifiers to apply.'
              : 'Bake the whole stack into a new Notes data-block and clear the stack.')
          }
          onClick={() => apply((list) => applyAll(list, newSceneEnv(), objectId, context))}
        >
          Apply All
        </Button>
      </div>
      <div className={classes.cards}>
        {modifiers.map((modifier, index) => (
          <ModifierCard
            key={modifier.id}
            objectId={objectId}
            modifier={modifier}
            index={index}
            last={index === modifiers.length - 1}
            deskReason={deskReason}
            problem={problems.find((entry) => entry.modifierId === modifier.id)?.text ?? ''}
            context={context}
            blocks={blocks}
            dropSide={dropTarget?.index === index ? dropTarget.side : undefined}
            onDragStart={() => setDragIndex(index)}
            onDragOver={(side) => {
              if (dragIndex !== null && dragIndex !== index) {
                setDropTarget({ index, side });
              }
            }}
            onDrop={() => {
              if (dragIndex !== null && dropTarget) {
                const dragged = modifiers[dragIndex];
                let to = dropTarget.side === 'after' ? dropTarget.index + 1 : dropTarget.index;
                if (dragIndex < to) {
                  to -= 1;
                }
                if (dragged && dragIndex !== to) {
                  apply((list) => reorderModifierInList(list, objectId, dragged.id, dragIndex, to));
                }
              }
              setDragIndex(null);
              setDropTarget(null);
            }}
            onDragEnd={() => {
              setDragIndex(null);
              setDropTarget(null);
            }}
            apply={apply}
          />
        ))}
      </div>
    </div>
  );
}

function ModifierCard({
  objectId,
  modifier,
  index,
  last,
  deskReason,
  problem,
  context,
  blocks,
  dropSide,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  apply,
}: {
  objectId: string;
  modifier: ModifierInstance;
  blocks: readonly StoredDataBlock[];
  index: number;
  last: boolean;
  deskReason: string | null;
  problem: string;
  context: AuditionContext;
  dropSide?: 'before' | 'after';
  onDragStart: () => void;
  onDragOver: (side: 'before' | 'after') => void;
  onDrop: () => void;
  onDragEnd: () => void;
  apply(
    run: (list: readonly StoredDataBlock[]) => SceneOpResult,
    coalesceKey?: string
  ): string | null;
}) {
  const [open, setOpen] = useState(true);
  const def = getModifierDef(modifier.type);
  if (!def) {
    return null;
  }
  const id = modifier.id;
  const params = modifier.params;
  const setParam = (key: string, value: unknown, coalesceKey?: string) =>
    apply((list) => setModifierParam(list, objectId, id, key, value), coalesceKey);

  const scrubField = (
    key: string,
    label: string,
    info: string,
    opts: { step: number; defaultValue: number; suffix?: string }
  ) => {
    const raw = Number(params[key]);
    const numeric = Number.isFinite(raw) ? raw : opts.defaultValue;
    return (
      <Row name={label}>
        <div className={classes.grow} data-info={deskReason ?? info}>
          <ScrubNumber
            aria-label={`${label} of ${def.label}`}
            value={numeric}
            step={opts.step}
            defaultValue={opts.defaultValue}
            suffix={opts.suffix}
            disabled={deskReason !== null}
            onChange={(value) => setParam(key, value, `${objectId}:mod:${id}:${key}`)}
          />
        </div>
      </Row>
    );
  };

  const applyReason =
    index > 0 ? APPLY_BELOW : modifier.mute ? 'Turn the modifier on to apply it.' : null;
  const upReason = index === 0 ? 'It is already at the top.' : null;
  const downReason = last ? 'It is already at the bottom.' : null;
  const hasPeriod = 'period' in params;

  return (
    <div
      className={`${classes.card} ${modifier.mute ? classes.cardMuted : ''}`}
      data-open={String(open)}
      data-drop-side={dropSide}
      onDragOver={(event) => {
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        onDragOver(event.clientY > rect.top + rect.height / 2 ? 'after' : 'before');
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
    >
      <div
        className={classes.cardHead}
        draggable={deskReason === null}
        onDragStart={(event) => {
          event.dataTransfer?.setData('text/plain', `mod:${index}:${id}`);
          onDragStart();
        }}
        onDragEnd={onDragEnd}
      >
        <button
          type="button"
          className={classes.cardToggle}
          aria-expanded={open}
          onClick={() => setOpen((cur) => !cur)}
        >
          <svg
            className={classes.cardChevron}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
          <span className={classes.cardName} title={def.label}>
            {def.label}
          </span>
        </button>
        <MuteButton
          label={`Mute ${def.label}`}
          pressed={modifier.mute}
          disabled={deskReason !== null}
          info={deskReason ?? 'Skip this modifier. Muted skips it.'}
          onToggle={(next) => apply((list) => setModifierMute(list, objectId, id, next))}
        />
        <Button
          size="compact-xs"
          variant="subtle"
          aria-label={`Move ${def.label} Up`}
          disabled={deskReason !== null || upReason !== null}
          data-info={deskReason ?? upReason ?? 'Move this modifier up. It runs earlier.'}
          onClick={() => apply((list) => moveModifier(list, objectId, id, 'up'))}
        >
          ↑
        </Button>
        <Button
          size="compact-xs"
          variant="subtle"
          aria-label={`Move ${def.label} Down`}
          disabled={deskReason !== null || downReason !== null}
          data-info={deskReason ?? downReason ?? 'Move this modifier down. It runs later.'}
          onClick={() => apply((list) => moveModifier(list, objectId, id, 'down'))}
        >
          ↓
        </Button>
        <Button
          size="compact-xs"
          variant="default"
          aria-label={`Apply ${def.label}`}
          disabled={deskReason !== null || index > 0}
          data-info={
            deskReason ??
            applyReason ??
            'Bake this modifier into a new Notes data-block and remove it from the stack.'
          }
          onClick={() => apply((list) => applyModifier(list, newSceneEnv(), objectId, id, context))}
        >
          Apply
        </Button>
        <CloseIconButton
          label={`Remove ${def.label}`}
          disabled={deskReason !== null}
          data-info={deskReason ?? 'Remove this modifier from the stack.'}
          onClick={() => apply((list) => removeModifier(list, objectId, id))}
        />
        <DragGrip axis="vertical" />
      </div>
      <div className={classes.cardBody}>
        {def.refSlots.map((slot) => {
          const target = modifier.refs[slot.slot]
            ? blocks.find((block) => block.id === modifier.refs[slot.slot]?.id)
            : undefined;
          return (
            <Row key={slot.slot} name={slot.label}>
              <DataBlockMenu
                spec={{ accepts: [...slot.accepts] }}
                label={target?.name ?? 'None'}
                ariaLabel={`${slot.label} of ${def.label}`}
                info="The pitches this modifier works with. A Pitch set gives exact cents."
                selectedId={target?.id ?? null}
                disabledReason={deskReason}
                onPick={(row) =>
                  apply((list) => setModifierRef(list, objectId, id, slot.slot, row.block.id))
                }
              />
              <Button
                variant="default"
                disabled={deskReason !== null || !modifier.refs[slot.slot]}
                data-info={
                  deskReason ?? 'Clear the pitch set. The object is silent until one is chosen.'
                }
                onClick={() => apply((list) => setModifierRef(list, objectId, id, slot.slot, null))}
              >
                None
              </Button>
            </Row>
          );
        })}
        {modifier.type === MELODICIZE_ID && (
          <>
            <Row name="Allocation">
              <Select
                className={classes.grow}
                aria-label={`Allocation of ${def.label}`}
                allowDeselect={false}
                disabled={deskReason !== null}
                data-info={deskReason ?? 'How the pitches are given to the rhythm attacks.'}
                data={ALLOCATION_OPTIONS}
                value={String(params.allocation)}
                onChange={(value) => value !== null && setParam('allocation', value)}
                comboboxProps={{ transitionProps: { duration: 0 } }}
              />
            </Row>
            {scrubField(
              'articulationPercent',
              'Length %',
              'Note length as a percent of the time to the next attack, from 1 to 200.',
              { step: 5, defaultValue: 100 }
            )}
          </>
        )}
        {modifier.type === HARMONIZE_ID && (
          <>
            {scrubField('voices', 'Voices', 'Pitches per note, from 2 to 8.', {
              step: 1,
              defaultValue: 3,
            })}
            {scrubField('step', 'Step', 'Members skipped between added pitches, from 1 to 4.', {
              step: 1,
              defaultValue: 2,
            })}
          </>
        )}
        {hasPeriod && (
          <>
            <Row name="Repeat">
              <Switch
                aria-label={`Repeat Every Octave of ${def.label}`}
                checked={params.repeat === true}
                disabled={deskReason !== null}
                data-info={
                  deskReason ??
                  'Repeat the pitch set every period. Off keeps only the listed pitches.'
                }
                onChange={(event) => setParam('repeat', event.currentTarget.checked)}
              />
            </Row>
            {scrubField(
              'period',
              'Period',
              'Cents after which the pitch set repeats. Applies to a Pitch set only: a Pitch classes input always repeats at 1200.',
              { step: 10, defaultValue: 1200 }
            )}
          </>
        )}
        <div className={classes.line} title={problem}>
          {problem}
        </div>
      </div>
    </div>
  );
}
