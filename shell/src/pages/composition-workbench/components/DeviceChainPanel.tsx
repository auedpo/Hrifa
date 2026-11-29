import { useMemo, useState, Fragment } from 'react';
import { Menu } from '@mantine/core';
import { Button, MuteButton, ScrubNumber } from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { createInsertFxSlot, type InsertFxSlot, type SynthPatch } from '../audio/audioSchema';
import { INSERT_FX_REGISTRY, type InsertFxTypeId } from '../audio/insertFxRegistry';
import { EnsureDataBlockOps } from '../dataBlockOps';
import { newDataBlockId } from '../desk';
import { effectiveReturnBuses } from '../scene/sceneOps';
import { collectionDataOf, sceneDataOf, trackDataOf } from '../scene/sceneTypes';
import { useSceneAudioSync } from '../scene/useSceneAudioSync';
import {
  updateBusInsertsInList,
  updateReturnInsertsInList,
  updateTrackSynthPatchInList,
} from './busCommitHelpers';
import { useSceneEditor } from './ScenePanels';
import { defaultPatchForKind, SynthPatchControls } from './SynthPatchControls';
import classes from './DeviceChainPanel.module.css';

const ALL_INSERT_DEFS = Object.values(INSERT_FX_REGISTRY);

export const RETURN_SELECTION_PREFIX = 'return:';

/**
 * Ableton/Bitwig-style horizontal Device Chain dock panel: displays the selected Track, Group Bus,
 * or Return Track's Synth and Insert FX chain left-to-right with drag-to-reorder cards.
 */
export function DeviceChainPanel() {
  return (
    <EnsureDataBlockOps>
      <DeviceChainBody />
    </EnsureDataBlockOps>
  );
}

function DeviceChainBody() {
  const editor = useSceneEditor();
  const { blocks, scene, writable, session, commit } = editor;
  useSceneAudioSync(blocks, scene?.id ?? null);
  const engine = useAudioEngine();

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ index: number; side: 'before' | 'after' } | null>(
    null
  );

  const target = useMemo(() => {
    const sel = session.selectedId;
    if (!scene || !sel) {
      return null;
    }
    if (sel.startsWith(RETURN_SELECTION_PREFIX)) {
      const retId = sel.slice(RETURN_SELECTION_PREFIX.length);
      const rb = effectiveReturnBuses(sceneDataOf(scene)).find((r) => r.id === retId);
      if (!rb) {
        return null;
      }
      return {
        kind: 'return' as const,
        id: rb.id,
        name: rb.name,
        inserts: rb.inserts ?? [],
      };
    }
    const block = blocks.find((b) => b.id === sel);
    if (!block) {
      return null;
    }
    const track = trackDataOf(block);
    if (track) {
      return {
        kind: 'track' as const,
        id: block.id,
        name: block.name,
        track,
        inserts: track.inserts ?? [],
      };
    }
    const col = collectionDataOf(block);
    if (col) {
      return {
        kind: 'group' as const,
        id: block.id,
        name: block.name,
        inserts: col.inserts ?? [],
      };
    }
    return null;
  }, [blocks, scene, session.selectedId]);

  if (!scene) {
    return <p className={classes.empty}>Create or choose a scene first.</p>;
  }

  if (!target) {
    return (
      <section className={classes.panel} aria-label="Device Chain">
        <div className={classes.bar}>
          <span className={classes.targetName}>Device Chain</span>
        </div>
        <p className={classes.empty}>
          Select a Track, Collection, or Return Track to edit its Synth and Insert FX chain.
        </p>
      </section>
    );
  }

  const commitInsertsUpdate = (
    updater: (current: InsertFxSlot[]) => InsertFxSlot[],
    coalesceKey?: string
  ) => {
    if (!writable) {
      return;
    }
    if (target.kind === 'return') {
      commit((list) => updateReturnInsertsInList(list, scene.id, target.id, updater), coalesceKey);
    } else {
      commit((list) => updateBusInsertsInList(list, target.id, updater), coalesceKey);
    }
  };

  function addInsert(type: InsertFxTypeId) {
    const slot = createInsertFxSlot(newDataBlockId(), type);
    commitInsertsUpdate((cur) => [...cur, slot]);
  }

  function reorderInsert(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) {
      return;
    }
    commitInsertsUpdate((cur) => {
      if (fromIndex >= cur.length || toIndex >= cur.length) {
        return cur;
      }
      const next = [...cur];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }

  const defaultPreset = defaultPatchForKind('preset');
  const patch: SynthPatch | null =
    target.kind === 'track' ? (target.track.synthPatch ?? defaultPreset) : null;

  return (
    <section className={classes.panel} aria-label="Device Chain">
      <div className={classes.bar}>
        <div className={classes.targetInfo}>
          <span className={classes.kindTag}>
            {target.kind === 'track' ? 'Track' : target.kind === 'group' ? 'Group' : 'Return'}
          </span>
          <span className={classes.targetName}>{target.name}</span>
        </div>
        <Menu withinPortal position="bottom-end">
          <Menu.Target>
            <Button size="compact-xs" variant="default" disabled={!writable}>
              + Insert FX
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {ALL_INSERT_DEFS.map((def) => (
              <Menu.Item key={def.id} onClick={() => addInsert(def.id)}>
                {def.label}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      </div>

      <div className={classes.chainScroll}>
        {patch && target.kind === 'track' && (
          <>
            <div className={classes.card} data-testid="device-synth">
              <div className={classes.cardHead}>
                <div className={classes.cardTitleWrap}>
                  <span className={classes.cardTitle}>Synth</span>
                </div>
              </div>
              <div className={classes.cardBody}>
                <SynthPatchControls
                  busId={target.id}
                  patch={patch}
                  disabled={!writable}
                  engine={engine}
                  compact
                  coalescePrefix={`${target.id}:chain`}
                  renderRow={(label, control) => (
                    <div className={classes.paramRow}>
                      <span className={classes.paramLabel}>{label}</span>
                      <div className={classes.paramControl}>{control}</div>
                    </div>
                  )}
                  onCommitPatch={(updater, coalesceKey) =>
                    commit(
                      (list) =>
                        updateTrackSynthPatchInList(list, target.id, defaultPreset, updater),
                      coalesceKey
                    )
                  }
                />
              </div>
            </div>
            {target.inserts.length > 0 && <span className={classes.arrowConnector}>→</span>}
          </>
        )}

        {target.inserts.map((slot, index) => {
          const desc = INSERT_FX_REGISTRY[slot.type];
          const label = desc?.label ?? slot.type;
          const side = dropTarget?.index === index ? dropTarget.side : undefined;

          return (
            <Fragment key={slot.id}>
              <div
                className={classes.card}
                data-testid={`chain-device-${slot.id}`}
                data-enabled={String(slot.enabled)}
                data-drop-side={side}
                onDragOver={(e) => {
                  if (dragIndex === null || dragIndex === index) {
                    return;
                  }
                  e.preventDefault();
                  const box = e.currentTarget.getBoundingClientRect();
                  const isAfter = e.clientX > box.left + box.width / 2;
                  setDropTarget({ index, side: isAfter ? 'after' : 'before' });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIndex !== null && dropTarget) {
                    let to = dropTarget.side === 'after' ? dropTarget.index + 1 : dropTarget.index;
                    if (dragIndex < to) {
                      to -= 1;
                    }
                    reorderInsert(dragIndex, to);
                  }
                  setDragIndex(null);
                  setDropTarget(null);
                }}
              >
                <div
                  className={classes.cardHead}
                  draggable={writable}
                  onDragStart={(e) => {
                    e.dataTransfer?.setData('text/plain', slot.id);
                    setDragIndex(index);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDropTarget(null);
                  }}
                >
                  <div className={classes.cardTitleWrap}>
                    <span className={classes.dragGrip} title="Drag horizontally to reorder">
                      ⋮⋮
                    </span>
                    <span className={classes.cardTitle}>{label}</span>
                  </div>
                  <div className={classes.cardTools}>
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      disabled={!writable || index === 0}
                      aria-label={`Move ${label} left`}
                      onClick={() => reorderInsert(index, index - 1)}
                    >
                      ‹
                    </Button>
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      disabled={!writable || index === target.inserts.length - 1}
                      aria-label={`Move ${label} right`}
                      onClick={() => reorderInsert(index, index + 1)}
                    >
                      ›
                    </Button>
                    <MuteButton
                      label={`Bypass ${label}`}
                      pressed={!slot.enabled}
                      disabled={!writable}
                      onToggle={(muted) =>
                        commitInsertsUpdate((cur) =>
                          cur.map((s) => (s.id === slot.id ? { ...s, enabled: !muted } : s))
                        )
                      }
                    />
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      disabled={!writable}
                      aria-label={`Remove ${label}`}
                      onClick={() =>
                        commitInsertsUpdate((cur) => cur.filter((s) => s.id !== slot.id))
                      }
                    >
                      ×
                    </Button>
                  </div>
                </div>
                <div className={classes.cardBody}>
                  {desc?.params.map((spec) => (
                    <div key={spec.key} className={classes.paramRow}>
                      <span className={classes.paramLabel}>{spec.label}</span>
                      <div className={classes.paramControl}>
                        <ScrubNumber
                          aria-label={`${label} ${spec.label}`}
                          value={slot.params[spec.key] ?? spec.default}
                          range={[spec.min, spec.max]}
                          step={spec.step ?? (spec.max - spec.min) / 100}
                          defaultValue={spec.default}
                          scale={spec.curve === 'exp' ? 'log' : 'linear'}
                          format={spec.format}
                          suffix={spec.format ? '' : spec.unit ? ` ${spec.unit}` : ''}
                          disabled={!writable}
                          onPreview={(value) =>
                            engine.setChannelParam?.(
                              target.id,
                              `insert:${slot.id}:${spec.key}`,
                              value
                            )
                          }
                          onChange={(value) =>
                            commitInsertsUpdate(
                              (cur) =>
                                cur.map((s) =>
                                  s.id === slot.id
                                    ? { ...s, params: { ...s.params, [spec.key]: value } }
                                    : s
                                ),
                              `${target.id}:chain:${slot.id}:${spec.key}`
                            )
                          }
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              {index < target.inserts.length - 1 && (
                <span className={classes.arrowConnector}>→</span>
              )}
            </Fragment>
          );
        })}

        {target.inserts.length === 0 && (
          <div className={classes.hintCard}>Use + Insert FX to build a signal chain.</div>
        )}
      </div>
    </section>
  );
}
