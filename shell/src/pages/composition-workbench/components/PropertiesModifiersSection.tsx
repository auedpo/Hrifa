import { useMemo, useState } from 'react';
import { Menu } from '@mantine/core';
import { Button, ChevronDownGlyph, CloseIconButton, DragGrip, MuteButton, Row } from '../../../ui';
import { useCompositionSettingsSelector } from '../compositionSettings';
import type { AuditionContext, StoredDataBlock } from '../dataBlocks/registry';
import { transportRhythmContext } from '../rhythmRealization';
import { modifierProblems } from '../scene/evaluateScene';
import { getModifierDef, modifierDefs } from '../scene/modifiers';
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
import { deepEqualData } from '../scene/sceneViews';
import { layerSound } from '../sounds';
import { DataBlockMenu } from './DataBlockMenu';
import { ModifierControlField, effectiveControlValue } from './ModifierControlField';
import { newSceneEnv } from './SceneEditorContext';
import classes from './ScenePanels.module.css';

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
  // The pulse length is the only transport field the stack's checks read (the tempo is not).
  const pulseUnit = useCompositionSettingsSelector(
    (settings) => transportRhythmContext(settings.transport).pulseUnit,
    deepEqualData
  );
  const rhythm = useCompositionSettingsSelector((settings) => settings.sounds.rhythm);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ index: number; side: 'before' | 'after' } | null>(
    null
  );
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
  const defaults = def.defaults();
  const setParam = (key: string, value: unknown, coalesceKey?: string) =>
    apply((list) => setModifierParam(list, objectId, id, key, value), coalesceKey);

  const applyReason =
    index > 0 ? APPLY_BELOW : modifier.mute ? 'Turn the modifier on to apply it.' : null;
  const upReason = index === 0 ? 'It is already at the top.' : null;
  const downReason = last ? 'It is already at the bottom.' : null;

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
          <ChevronDownGlyph size={12} className={classes.cardChevron} />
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
        {def.controls
          .filter((control) => {
            if (!control.showWhen) {
              return true;
            }
            const controlling = def.controls.find((entry) => entry.key === control.showWhen?.key);
            const current = controlling
              ? effectiveControlValue(controlling, params, defaults)
              : (params[control.showWhen.key] ?? defaults[control.showWhen.key]);
            return current === control.showWhen.equals;
          })
          .map((control) => (
            <ModifierControlField
              key={control.key}
              control={control}
              modifierLabel={def.label}
              objectId={objectId}
              modifierId={id}
              params={params}
              defaults={defaults}
              deskReason={deskReason}
              setParam={setParam}
            />
          ))}
        <div className={classes.line} title={problem}>
          {problem}
        </div>
      </div>
    </div>
  );
}
