import { Fragment, useMemo, useState } from 'react';
import { Menu } from '@mantine/core';
import { Button, MuteButton, ScrubNumber, Select } from '../../../ui';
import { createInsertFxSlot, type InsertFxSlot, type SynthPatch } from '../audio/audioSchema';
import { INSERT_FX_REGISTRY, type InsertFxTypeId } from '../audio/insertFxRegistry';
import type { StaticInstrumentId } from '../audio/types';
import { EnsureDataBlockOps } from '../dataBlockOps';
import { newDataBlockId } from '../desk';
import {
  effectiveReturnBuses,
  setBusInserts,
  setTrackSynthPatch,
  updateReturnBus,
} from '../scene/sceneOps';
import { collectionDataOf, sceneDataOf, trackDataOf } from '../scene/sceneTypes';
import { useSceneAudioSync } from '../scene/useSceneAudioSync';
import { useSceneEditor } from './ScenePanels';
import classes from './DeviceChainPanel.module.css';

const ALL_INSERT_DEFS = Object.values(INSERT_FX_REGISTRY);

const SYNTH_KIND_OPTIONS = [
  { value: 'preset', label: 'Preset' },
  { value: 'subtractive', label: 'Subtractive' },
  { value: 'fm', label: 'FM (JI)' },
  { value: 'am', label: 'AM Synth' },
  { value: 'pluck', label: 'Pluck' },
  { value: 'additive', label: 'Additive' },
  { value: 'sampler', label: 'Sampler' },
];

const PRESET_OPTIONS: { value: StaticInstrumentId; label: string }[] = [
  { value: 'sound.tone', label: 'Tone' },
  { value: 'sound.pluck', label: 'Pluck' },
  { value: 'sound.woodblock', label: 'Woodblock' },
  { value: 'sound.drum', label: 'Drum' },
  { value: 'gm.piano', label: 'GM Piano' },
  { value: 'gm.harp', label: 'GM Harp' },
  { value: 'gm.marimba', label: 'GM Marimba' },
  { value: 'gm.flute', label: 'GM Flute' },
];

function defaultPatchForKind(kind: SynthPatch['kind']): SynthPatch {
  const envelope = { attack: 0.015, decay: 0.18, sustain: 0.65, release: 0.35 };
  switch (kind) {
    case 'preset':
      return { kind: 'preset', instrumentId: 'sound.tone' };
    case 'subtractive':
      return {
        kind: 'subtractive',
        oscillator: 'sawtooth',
        detuneCents: 0,
        subLevel: 0.25,
        filterCutoffHz: 2400,
        filterQ: 1.5,
        filterType: 'lowpass',
        envelope,
      };
    case 'fm':
      return {
        kind: 'fm',
        harmonicity: 1.5,
        modulationIndex: 4,
        carrierType: 'sine',
        modulatorType: 'triangle',
        envelope,
      };
    case 'am':
      return {
        kind: 'am',
        harmonicity: 2,
        carrierType: 'sine',
        modulatorType: 'sine',
        envelope,
      };
    case 'pluck':
      return { kind: 'pluck', attackNoise: 1, dampeningHz: 4200, resonance: 0.9 };
    case 'additive':
      return { kind: 'additive', partials: [1, 0.5, 0.25, 0.125], envelope };
    case 'sampler':
      return { kind: 'sampler', sampleUrls: {}, envelope };
  }
}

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

  const commitInserts = (next: InsertFxSlot[], coalesceKey?: string) => {
    if (!writable) {
      return;
    }
    if (target.kind === 'return') {
      commit((list) => updateReturnBus(list, scene.id, target.id, { inserts: next }), coalesceKey);
    } else {
      commit((list) => setBusInserts(list, target.id, next), coalesceKey);
    }
  };

  function addInsert(type: InsertFxTypeId) {
    const slot = createInsertFxSlot(newDataBlockId(), type);
    commitInserts([...target!.inserts, slot]);
  }

  function reorderInsert(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) {
      return;
    }
    const list = [...target!.inserts];
    if (fromIndex >= list.length || toIndex >= list.length) {
      return;
    }
    const [moved] = list.splice(fromIndex, 1);
    list.splice(toIndex, 0, moved);
    commitInserts(list);
  }

  const patch: SynthPatch | null =
    target.kind === 'track' ? (target.track.synthPatch ?? defaultPatchForKind('preset')) : null;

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
                <div className={classes.paramRow}>
                  <span className={classes.paramLabel}>Engine</span>
                  <div className={classes.paramControl}>
                    <Select
                      aria-label="Chain synth engine"
                      size="xs"
                      allowDeselect={false}
                      disabled={!writable}
                      data={SYNTH_KIND_OPTIONS}
                      value={patch.kind}
                      onChange={(value) => {
                        if (value) {
                          commit((list) =>
                            setTrackSynthPatch(
                              list,
                              target.id,
                              defaultPatchForKind(value as SynthPatch['kind'])
                            )
                          );
                        }
                      }}
                    />
                  </div>
                </div>
                {patch.kind === 'preset' && (
                  <div className={classes.paramRow}>
                    <span className={classes.paramLabel}>Preset</span>
                    <div className={classes.paramControl}>
                      <Select
                        aria-label="Chain synth preset"
                        size="xs"
                        allowDeselect={false}
                        disabled={!writable}
                        data={PRESET_OPTIONS}
                        value={patch.instrumentId}
                        onChange={(value) => {
                          if (value) {
                            commit((list) =>
                              setTrackSynthPatch(list, target.id, {
                                kind: 'preset',
                                instrumentId: value as StaticInstrumentId,
                              })
                            );
                          }
                        }}
                      />
                    </div>
                  </div>
                )}
                {patch.kind === 'subtractive' && (
                  <>
                    <div className={classes.paramRow}>
                      <span className={classes.paramLabel}>Cutoff</span>
                      <div className={classes.paramControl}>
                        <ScrubNumber
                          aria-label="Chain cutoff Hz"
                          value={patch.filterCutoffHz}
                          range={[40, 18000]}
                          step={50}
                          defaultValue={2400}
                          suffix=" Hz"
                          disabled={!writable}
                          onChange={(value) =>
                            commit(
                              (list) =>
                                setTrackSynthPatch(list, target.id, {
                                  ...patch,
                                  filterCutoffHz: value,
                                }),
                              `${target.id}:chain:cutoff`
                            )
                          }
                        />
                      </div>
                    </div>
                    <div className={classes.paramRow}>
                      <span className={classes.paramLabel}>Resonance</span>
                      <div className={classes.paramControl}>
                        <ScrubNumber
                          aria-label="Chain filter Q"
                          value={patch.filterQ}
                          range={[0.1, 18]}
                          step={0.1}
                          defaultValue={1.5}
                          disabled={!writable}
                          onChange={(value) =>
                            commit(
                              (list) =>
                                setTrackSynthPatch(list, target.id, { ...patch, filterQ: value }),
                              `${target.id}:chain:q`
                            )
                          }
                        />
                      </div>
                    </div>
                  </>
                )}
                {(patch.kind === 'fm' || patch.kind === 'am') && (
                  <div className={classes.paramRow}>
                    <span className={classes.paramLabel}>Harmonicity</span>
                    <div className={classes.paramControl}>
                      <ScrubNumber
                        aria-label="Chain harmonicity"
                        value={patch.harmonicity}
                        range={[0.25, 16]}
                        step={0.05}
                        defaultValue={1.5}
                        disabled={!writable}
                        onChange={(value) =>
                          commit(
                            (list) =>
                              setTrackSynthPatch(list, target.id, {
                                ...patch,
                                harmonicity: value,
                              }),
                            `${target.id}:chain:harm`
                          )
                        }
                      />
                    </div>
                  </div>
                )}
                {patch.kind === 'fm' && (
                  <div className={classes.paramRow}>
                    <span className={classes.paramLabel}>Mod Index</span>
                    <div className={classes.paramControl}>
                      <ScrubNumber
                        aria-label="Chain mod index"
                        value={patch.modulationIndex}
                        range={[0, 40]}
                        step={0.25}
                        defaultValue={4}
                        disabled={!writable}
                        onChange={(value) =>
                          commit(
                            (list) =>
                              setTrackSynthPatch(list, target.id, {
                                ...patch,
                                modulationIndex: value,
                              }),
                            `${target.id}:chain:mod`
                          )
                        }
                      />
                    </div>
                  </div>
                )}
                {patch.kind === 'pluck' && (
                  <div className={classes.paramRow}>
                    <span className={classes.paramLabel}>Damping</span>
                    <div className={classes.paramControl}>
                      <ScrubNumber
                        aria-label="Chain pluck damping"
                        value={patch.dampeningHz}
                        range={[200, 12000]}
                        step={100}
                        defaultValue={4200}
                        suffix=" Hz"
                        disabled={!writable}
                        onChange={(value) =>
                          commit(
                            (list) =>
                              setTrackSynthPatch(list, target.id, { ...patch, dampeningHz: value }),
                            `${target.id}:chain:damp`
                          )
                        }
                      />
                    </div>
                  </div>
                )}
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
                      onToggle={(muted) => {
                        const next = target.inserts.map((s) =>
                          s.id === slot.id ? { ...s, enabled: !muted } : s
                        );
                        commitInserts(next);
                      }}
                    />
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      disabled={!writable}
                      aria-label={`Remove ${label}`}
                      onClick={() => {
                        const next = target.inserts.filter((s) => s.id !== slot.id);
                        commitInserts(next);
                      }}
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
                          suffix={spec.unit ? ` ${spec.unit}` : ''}
                          disabled={!writable}
                          onChange={(value) => {
                            const next = target.inserts.map((s) =>
                              s.id === slot.id
                                ? { ...s, params: { ...s.params, [spec.key]: value } }
                                : s
                            );
                            commitInserts(next, `${target.id}:chain:${slot.id}:${spec.key}`);
                          }}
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
