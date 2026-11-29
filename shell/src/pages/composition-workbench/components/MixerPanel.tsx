import { useRef, useState, useEffect, useMemo, type CSSProperties } from 'react';
import { Menu } from '@mantine/core';
import { subscribeFrame } from '../../../lib/core';
import { Button, MuteButton, SoloButton } from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import {
  createInsertFxSlot,
  dbToLinearGain,
  formatGainDb,
  GAIN_DB_MIN,
  linearGainToDb,
} from '../audio/audioSchema';
import { INSERT_FX_REGISTRY, type InsertFxTypeId } from '../audio/insertFxRegistry';
import { useCompositionSettings } from '../compositionSettings';
import { EnsureDataBlockOps } from '../dataBlockOps';
import { newDataBlockId } from '../desk';
import {
  buildSceneMixerSnapshot,
  type MixerStripItem,
  type SendBusDefinition,
} from '../scene/mixerModel';
import {
  addReturnBus,
  effectiveReturnBuses,
  setGainDb,
  setMasterGainDb,
  setMasterMute,
  setMute,
  setPan,
  setSolo,
  toggleSceneSolo,
  updateReturnBus,
} from '../scene/sceneOps';
import { collectionDataOf, sceneDataOf, trackDataOf } from '../scene/sceneTypes';
import { useSceneAudioSync } from '../scene/useSceneAudioSync';
import {
  updateBusInsertsInList,
  updateBusSendsInList,
  updateReturnInsertsInList,
} from './busCommitHelpers';
import { RETURN_SELECTION_PREFIX } from './DeviceChainPanel';
import { createMeterChannelState, readStereoMeterDb, stepMeterChannel } from './meterBallistics';
import {
  formatMixerPan,
  mixerGainPct,
  startMixerGainDrag,
  startMixerPanDrag,
  startMixerSendDrag,
} from './mixerDrag';
import { MixerVuMeter, type MixerMeterEntry } from './MixerVuMeter';
import { useSceneEditor } from './ScenePanels';
import classes from './MixerPanel.module.css';

const ALL_INSERT_DEFS = Object.values(INSERT_FX_REGISTRY);

function sendGainDbToPct(gainDb: number | null): number {
  if (gainDb === null || !Number.isFinite(gainDb) || gainDb <= GAIN_DB_MIN) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(dbToLinearGain(Math.min(0, gainDb)) * 100)));
}

function pctToSendGainDb(pct: number): number | null {
  if (pct <= 0) {
    return null;
  }
  return linearGainToDb(Math.max(0.01, Math.min(1, pct / 100)));
}

function pctToSendLinear(pct: number): number {
  return pct <= 0 ? 0 : Math.max(0.01, Math.min(1, pct / 100));
}

/**
 * Dedicated DockStage Mixer console (`id: mixer`, `home: Bottom`), entirely separate from legacy
 * `MixerNode.tsx` / `mixer.ts`. Uses pull-based `rAF` VU metering directly into DOM refs.
 */
export function MixerPanel() {
  return (
    <EnsureDataBlockOps>
      <MixerBody />
    </EnsureDataBlockOps>
  );
}

function MixerBody() {
  const editor = useSceneEditor();
  const { blocks, scene, writable, session, updateSession, commit } = editor;
  useSceneAudioSync(blocks, scene?.id ?? null);
  const engine = useAudioEngine();
  const { settings, updateSettings } = useCompositionSettings();

  const [fxOpen, setFxOpen] = useState(true);
  const [sendsOpen, setSendsOpen] = useState(true);
  const [foldedIds, setFoldedIds] = useState<ReadonlySet<string>>(() => new Set());

  const snapshot = useMemo(
    () => buildSceneMixerSnapshot(blocks, scene?.id ?? null, foldedIds),
    [blocks, scene?.id, foldedIds]
  );

  const meterRefs = useRef(new Map<string, MixerMeterEntry>());
  const limiterBadgeRef = useRef<HTMLSpanElement>(null);

  const audibleMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const s of snapshot.strips) {
      map.set(s.id, s.audible);
    }
    const anyReturnSolo = snapshot.returnBuses.some((rb) => rb.solo);
    for (const rb of snapshot.returnBuses) {
      map.set(rb.id, !snapshot.masterMute && !rb.mute && (!anyReturnSolo || !!rb.solo));
    }
    map.set('master', !snapshot.masterMute);
    return map;
  }, [snapshot]);

  useEffect(() => {
    if (
      typeof engine.getChannelMeterStereoDb !== 'function' &&
      typeof engine.getMasterMeterStereoDb !== 'function' &&
      typeof engine.getChannelMeterDb !== 'function' &&
      typeof engine.getMasterMeterDb !== 'function'
    ) {
      return undefined;
    }
    let lastNow: number | null = null;
    const sub = subscribeFrame((nowMs) => {
      const dtMs = lastNow === null ? 16.67 : nowMs - lastNow;
      lastNow = nowMs;
      meterRefs.current.forEach((entry, id) => {
        const isAudible = audibleMap.get(id) ?? true;
        const [lDb, rDb] = readStereoMeterDb(engine, id, isAudible);
        if (id === 'master' && limiterBadgeRef.current) {
          limiterBadgeRef.current.dataset.limiting = String(Math.max(lDb, rDb) > -1.0);
        }
        const changedL = stepMeterChannel(entry.l, mixerGainPct(lDb), dtMs, lDb);
        const changedR = stepMeterChannel(entry.r, mixerGainPct(rDb), dtMs, rDb);
        if (!changedL && !changedR) {
          return;
        }
        if (entry.fillL) {
          entry.fillL.style.clipPath = `inset(${(100 - entry.l.level).toFixed(1)}% 0 0 0)`;
        }
        if (entry.fillR) {
          entry.fillR.style.clipPath = `inset(${(100 - entry.r.level).toFixed(1)}% 0 0 0)`;
        }
        if (entry.peakL) {
          entry.peakL.style.bottom = `${entry.l.peak.toFixed(1)}%`;
          entry.peakL.style.opacity = entry.l.peak > 2 ? '0.85' : '0';
        }
        if (entry.peakR) {
          entry.peakR.style.bottom = `${entry.r.peak.toFixed(1)}%`;
          entry.peakR.style.opacity = entry.r.peak > 2 ? '0.85' : '0';
        }
        if (entry.clipEl) {
          entry.clipEl.dataset.clipped = String(entry.l.clipped || entry.r.clipped);
        }
      });
    });
    return () => sub.terminate();
  }, [engine, audibleMap]);

  function ensureMeterEntry(id: string): MixerMeterEntry {
    let entry = meterRefs.current.get(id);
    if (!entry) {
      entry = {
        fillL: null,
        fillR: null,
        peakL: null,
        peakR: null,
        clipEl: null,
        l: createMeterChannelState(),
        r: createMeterChannelState(),
      };
      meterRefs.current.set(id, entry);
    }
    return entry;
  }

  function updateStripGain(id: string, gainDb: number | null) {
    commit((list) => setGainDb(list, id, gainDb), `${id}:gain`);
  }

  function updateMasterGain(gainDb: number | null) {
    if (!scene) {
      return;
    }
    commit((list) => setMasterGainDb(list, scene.id, gainDb), 'master:gain');
  }

  function toggleFold(id: string) {
    setFoldedIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }

  function toggleInsertBypass(strip: MixerStripItem, slotId: string) {
    if (!writable) {
      return;
    }
    commit((list) =>
      updateBusInsertsInList(list, strip.id, (cur) =>
        cur.map((s) => (s.id === slotId ? { ...s, enabled: !s.enabled } : s))
      )
    );
  }

  function addInsert(strip: MixerStripItem, type: InsertFxTypeId) {
    if (!writable) {
      return;
    }
    const slot = createInsertFxSlot(newDataBlockId(), type);
    commit((list) => updateBusInsertsInList(list, strip.id, (cur) => [...cur, slot]));
  }

  function setStripSendPct(strip: MixerStripItem, sendBus: SendBusDefinition, pct: number) {
    const rounded = Math.max(0, Math.min(100, Math.round(pct)));
    const nextDb = pctToSendGainDb(rounded);
    commit(
      (list) =>
        updateBusSendsInList(list, strip.id, (cur) => {
          const existing = cur.find((s) => s.targetBusId === sendBus.id);
          return existing
            ? cur.map((s) => (s.targetBusId === sendBus.id ? { ...s, gainDb: nextDb } : s))
            : [...cur, { id: `send-${sendBus.id}`, targetBusId: sendBus.id, gainDb: nextDb }];
        }),
      `${strip.id}:send:${sendBus.id}`
    );
  }

  function clearAllSolos() {
    if (!scene || !writable) {
      return;
    }
    commit((list) => {
      let cur = list;
      for (const block of list) {
        const soloed = trackDataOf(block)?.solo || collectionDataOf(block)?.solo;
        if (soloed) {
          const res = setSolo(cur, scene.id, block.id, false);
          if (res.ok) {
            cur = res.blocks;
          }
        }
      }
      return { ok: true, blocks: [...cur], created: [] };
    });
  }

  if (!scene) {
    return <p className={classes.empty}>Create or choose a scene to open its Mixer.</p>;
  }

  const anyFolded = foldedIds.size > 0;
  const anySolo = snapshot.strips.some((s) => s.solo);

  return (
    <section
      className={classes.panel}
      aria-label="Mixer"
      data-fx-open={String(fxOpen)}
      data-sends-open={String(sendsOpen)}
    >
      <div className={classes.bar}>
        <div className={classes.barGroup}>
          <Button
            size="compact-xs"
            variant={fxOpen ? 'light' : 'default'}
            aria-pressed={fxOpen}
            onClick={() => setFxOpen((v) => !v)}
          >
            FX Slots
          </Button>
          <Button
            size="compact-xs"
            variant={sendsOpen ? 'light' : 'default'}
            aria-pressed={sendsOpen}
            onClick={() => setSendsOpen((v) => !v)}
          >
            Sends
          </Button>
          <Button
            size="compact-xs"
            variant="default"
            disabled={!anyFolded}
            onClick={() => setFoldedIds(new Set())}
          >
            Unfold All
          </Button>
          <Button
            size="compact-xs"
            variant="default"
            disabled={!writable || !anySolo}
            onClick={clearAllSolos}
          >
            Clear Solos
          </Button>
          <Button
            size="compact-xs"
            variant="default"
            disabled={!writable}
            onClick={() =>
              commit((list) =>
                addReturnBus(
                  list,
                  { newId: newDataBlockId, now: new Date().toISOString() },
                  scene.id
                )
              )
            }
          >
            + Return
          </Button>
        </div>
        <span ref={limiterBadgeRef} className={classes.limiterBadge} data-limiting="false">
          <span className={classes.limiterLed} />
          <span>Master Limiter -1.0 dB</span>
        </span>
      </div>

      <div className={classes.viewport}>
        <div className={classes.stripsRow}>
          {snapshot.strips.map((strip) => {
            const stripColor = strip.color ? `var(--mark-${strip.color})` : undefined;
            const entry = ensureMeterEntry(strip.id);
            const pct = mixerGainPct(strip.gainDb);
            const isBoost = strip.gainDb !== null && strip.gainDb > 0.005;
            const panPct = strip.pan * 50;

            return (
              <div
                key={strip.id}
                className={classes.strip}
                data-kind={strip.kind}
                data-depth={strip.depth > 0 ? '1' : '0'}
                data-audible={String(strip.audible)}
                data-selected={String(session.selectedId === strip.id)}
                style={stripColor ? ({ '--strip-color': stripColor } as CSSProperties) : undefined}
                onClick={() => updateSession({ selectedId: strip.id })}
              >
                {/* Band 1: Insert FX */}
                <div className={classes.insertsBox}>
                  <div className={classes.insertsInner}>
                    {strip.inserts.map((fx) => (
                      <button
                        key={fx.id}
                        type="button"
                        className={classes.fxSlot}
                        data-enabled={String(fx.enabled)}
                        disabled={!writable}
                        title="Toggle insert bypass"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleInsertBypass(strip, fx.id);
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
                          aria-label={`Add insert to ${strip.name}`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          + Insert
                        </button>
                      </Menu.Target>
                      <Menu.Dropdown>
                        {ALL_INSERT_DEFS.map((def) => (
                          <Menu.Item key={def.id} onClick={() => addInsert(strip, def.id)}>
                            {def.label}
                          </Menu.Item>
                        ))}
                      </Menu.Dropdown>
                    </Menu>
                  </div>
                </div>

                {/* Band 2: Parallel Send FX Scrubbers */}
                <div className={classes.sendsBox}>
                  <div className={classes.sendsInner}>
                    {snapshot.sendBuses.map((sdef) => {
                      const send = strip.sends.find((s) => s.targetBusId === sdef.id);
                      const sendPct = send ? sendGainDbToPct(send.gainDb) : 0;
                      return (
                        <div
                          key={sdef.id}
                          className={classes.sendBar}
                          role="slider"
                          tabIndex={writable ? 0 : -1}
                          aria-label={`${sdef.label} send for ${strip.name}`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={sendPct}
                          data-active={String(sendPct > 0)}
                          style={
                            { '--send-color': `var(--mark-${sdef.colorHue})` } as CSSProperties
                          }
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            if (writable) {
                              setStripSendPct(strip, sdef, 0);
                            }
                          }}
                          onPointerDown={(e) =>
                            startMixerSendDrag(e, {
                              writable,
                              initialPct: sendPct,
                              onPreview: (nextPct) =>
                                engine.setChannelParam?.(
                                  strip.id,
                                  `send:${sdef.id}`,
                                  pctToSendLinear(nextPct)
                                ),
                              onCommit: (nextPct) => setStripSendPct(strip, sdef, nextPct),
                            })
                          }
                        >
                          <div
                            data-role="send-fill"
                            className={classes.sendFill}
                            style={{ width: `${sendPct}%` }}
                          />
                          <span className={classes.sendName}>{sdef.label}</span>
                          <span data-role="send-val" className={classes.sendVal}>
                            {sendPct > 0 ? (
                              `${sendPct}%`
                            ) : (
                              <>
                                <span className={classes.sendZeroIdle}>—</span>
                                <span data-role="send-live" className={classes.sendZeroHover}>
                                  0%
                                </span>
                              </>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Band 3: Pan Bar */}
                <div className={classes.panRow}>
                  <div
                    className={classes.panTrack}
                    role="slider"
                    tabIndex={writable ? 0 : -1}
                    aria-label={`Pan ${strip.name}`}
                    aria-valuemin={-1}
                    aria-valuemax={1}
                    aria-valuenow={strip.pan}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (writable) {
                        commit((list) => setPan(list, strip.id, 0));
                      }
                    }}
                    onPointerDown={(e) =>
                      startMixerPanDrag(e, {
                        writable,
                        initialPan: strip.pan,
                        onPreview: (nextPan) => engine.setChannelParam?.(strip.id, 'pan', nextPan),
                        onCommit: (nextPan) =>
                          commit((list) => setPan(list, strip.id, nextPan), `${strip.id}:pan`),
                      })
                    }
                  >
                    <div className={classes.panCenter} />
                    <div
                      data-role="pan-bar"
                      className={classes.panBar}
                      style={{
                        left: panPct >= 0 ? '50%' : `${50 + panPct}%`,
                        width: `${Math.abs(panPct)}%`,
                      }}
                    />
                  </div>
                  <div data-role="pan-label" className={classes.panLabel}>
                    {formatMixerPan(strip.pan)}
                  </div>
                </div>

                {/* Band 4: Stacked S/M + dB Scale + Skinny Direct-Drag Stereo VU */}
                <div className={classes.meterSection}>
                  <div className={classes.smStack}>
                    <SoloButton
                      tabIndex={-1}
                      disabled={!writable}
                      pressed={strip.solo}
                      inherited={strip.inheritedSolo || strip.passThroughSolo}
                      soloInFront={settings.soloInFront}
                      label={`Solo ${strip.name}`}
                      onToggle={(_next, ev) => {
                        if (ev.altKey) {
                          const nextSif = !settings.soloInFront;
                          updateSettings({ soloInFront: nextSif });
                          if (nextSif && !strip.solo) {
                            commit((list) =>
                              toggleSceneSolo(list, scene.id, strip.id, { additive: false })
                            );
                          }
                          return;
                        }
                        commit((list) =>
                          toggleSceneSolo(list, scene.id, strip.id, {
                            additive: ev.ctrlKey || ev.metaKey,
                          })
                        );
                      }}
                    />
                    <MuteButton
                      tabIndex={-1}
                      disabled={!writable}
                      pressed={strip.mute}
                      inherited={strip.inheritedMute}
                      label={`Mute ${strip.name}`}
                      onToggle={(next) => commit((list) => setMute(list, strip.id, next))}
                    />
                  </div>

                  <div className={classes.dbScale}>
                    <span>+6</span>
                    <span className={classes.dbUnity}>0</span>
                    <span>-12</span>
                    <span>-24</span>
                    <span>-48</span>
                    <span>-∞</span>
                  </div>

                  <MixerVuMeter
                    entry={entry}
                    ariaLabel={`VU meter gain ${strip.name}`}
                    writable={writable}
                    gainDb={strip.gainDb}
                    gainPct={pct}
                    onResetGain={() => updateStripGain(strip.id, 0)}
                    onPointerDown={(e) =>
                      startMixerGainDrag(e, {
                        writable,
                        startGainDb: strip.gainDb,
                        onPreview: (db) =>
                          engine.setChannelParam?.(strip.id, 'gain', dbToLinearGain(db)),
                        onCommit: (db) => updateStripGain(strip.id, db),
                      })
                    }
                  />
                </div>

                {/* Band 5: REAPER-style 2-row Footer */}
                <div className={classes.reaperFooter}>
                  <div
                    data-role="db-footer-row"
                    className={classes.dbFooterRow}
                    data-boost={isBoost ? 'true' : undefined}
                    data-inf={strip.gainDb === null ? 'true' : undefined}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (writable) {
                        updateStripGain(strip.id, 0);
                      }
                    }}
                    onPointerDown={(e) =>
                      startMixerGainDrag(e, {
                        writable,
                        startGainDb: strip.gainDb,
                        onPreview: (db) =>
                          engine.setChannelParam?.(strip.id, 'gain', dbToLinearGain(db)),
                        onCommit: (db) => updateStripGain(strip.id, db),
                      })
                    }
                  >
                    <div
                      data-role="db-footer-fill"
                      className={classes.dbFooterFill}
                      style={{ width: `${pct}%` }}
                    />
                    <span className={classes.trackNum}>{strip.num}</span>
                    <span data-role="db-readout" className={classes.dbReadout}>
                      {formatGainDb(strip.gainDb)}
                    </span>
                  </div>

                  <div className={classes.titleFooterWell}>
                    <div
                      className={classes.titleFooterRow}
                      data-group-open={strip.groupOpen ? 'true' : undefined}
                      data-group-end={strip.closingGroups.length > 0 ? 'true' : undefined}
                      data-group-end-multi={strip.closingGroups.length > 1 ? 'true' : undefined}
                      style={
                        strip.closingGroups.length > 1 &&
                        strip.closingGroups[strip.closingGroups.length - 1]?.color
                          ? ({
                              '--outer-group-color': `var(--mark-${strip.closingGroups[strip.closingGroups.length - 1].color})`,
                            } as CSSProperties)
                          : undefined
                      }
                    >
                      {strip.kind === 'group' ? (
                        <button
                          type="button"
                          className={classes.groupToggleBtn}
                          aria-label={`${strip.folded ? 'Unfold' : 'Fold'} ${strip.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFold(strip.id);
                          }}
                        >
                          <span className={classes.foldArrow}>{strip.folded ? '▸' : '▾'}</span>
                          <span className={classes.titleName}>{strip.name}</span>
                          {strip.folded && strip.descendantCount > 0 && (
                            <span className={classes.foldBadge}>+{strip.descendantCount}</span>
                          )}
                        </button>
                      ) : (
                        <span className={classes.titleName}>{strip.name}</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Sticky Right-Aligned Return Tracks & Master */}
        <div className={classes.rightDock}>
          <div className={classes.returnDock} data-testid="return-dock">
            {snapshot.returnBuses.map((rb, idx) => {
              const rColor = rb.color ? `var(--mark-${rb.color})` : undefined;
              const rGainDb = rb.gainDb === undefined ? 0 : rb.gainDb;
              const rPan = rb.pan ?? 0;
              const rEntry = ensureMeterEntry(rb.id);
              const rPct = mixerGainPct(rGainDb);
              const rBoost = rGainDb !== null && rGainDb > 0.005;
              const rPanPct = rPan * 50;
              const rAudible = audibleMap.get(rb.id) ?? true;
              const selKey = `${RETURN_SELECTION_PREFIX}${rb.id}`;
              const rInserts = rb.inserts ?? [];
              const letter = String.fromCharCode(65 + idx);

              return (
                <div
                  key={rb.id}
                  className={classes.strip}
                  data-kind="return"
                  data-audible={String(rAudible)}
                  data-selected={String(session.selectedId === selKey)}
                  style={rColor ? ({ '--strip-color': rColor } as CSSProperties) : undefined}
                  onClick={() => updateSession({ selectedId: selKey })}
                >
                  <div className={classes.insertsBox}>
                    <div className={classes.insertsInner}>
                      {rInserts.map((fx) => (
                        <button
                          key={fx.id}
                          type="button"
                          className={classes.fxSlot}
                          data-enabled={String(fx.enabled)}
                          disabled={!writable}
                          title="Toggle return insert bypass"
                          onClick={(e) => {
                            e.stopPropagation();
                            commit((list) =>
                              updateReturnInsertsInList(list, scene.id, rb.id, (cur) =>
                                cur.map((s) => (s.id === fx.id ? { ...s, enabled: !s.enabled } : s))
                              )
                            );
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
                            aria-label={`Add insert to ${rb.name}`}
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
                                commit((list) =>
                                  updateReturnInsertsInList(list, scene.id, rb.id, (cur) => [
                                    ...cur,
                                    slot,
                                  ])
                                );
                              }}
                            >
                              {def.label}
                            </Menu.Item>
                          ))}
                        </Menu.Dropdown>
                      </Menu>
                    </div>
                  </div>

                  <div className={classes.sendsBox}>
                    <div className={classes.returnBadge}>Return → Mst</div>
                  </div>

                  <div className={classes.panRow}>
                    <div
                      className={classes.panTrack}
                      role="slider"
                      tabIndex={writable ? 0 : -1}
                      aria-label={`Pan ${rb.name}`}
                      aria-valuemin={-1}
                      aria-valuemax={1}
                      aria-valuenow={rPan}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        if (writable) {
                          commit((list) => updateReturnBus(list, scene.id, rb.id, { pan: 0 }));
                        }
                      }}
                      onPointerDown={(e) =>
                        startMixerPanDrag(e, {
                          writable,
                          initialPan: rPan,
                          onPreview: (nextPan) => engine.setChannelParam?.(rb.id, 'pan', nextPan),
                          onCommit: (nextPan) =>
                            commit(
                              (list) => updateReturnBus(list, scene.id, rb.id, { pan: nextPan }),
                              `${rb.id}:pan`
                            ),
                        })
                      }
                    >
                      <div className={classes.panCenter} />
                      <div
                        data-role="pan-bar"
                        className={classes.panBar}
                        style={{
                          left: rPanPct >= 0 ? '50%' : `${50 + rPanPct}%`,
                          width: `${Math.abs(rPanPct)}%`,
                        }}
                      />
                    </div>
                    <div data-role="pan-label" className={classes.panLabel}>
                      {formatMixerPan(rPan)}
                    </div>
                  </div>

                  <div className={classes.meterSection}>
                    <div className={classes.smStack}>
                      <SoloButton
                        tabIndex={-1}
                        disabled={!writable}
                        pressed={Boolean(rb.solo)}
                        soloInFront={settings.soloInFront}
                        label={`Solo ${rb.name}`}
                        onToggle={(_next, ev) => {
                          if (ev.altKey) {
                            const nextSif = !settings.soloInFront;
                            updateSettings({ soloInFront: nextSif });
                            if (nextSif && !rb.solo) {
                              commit((list) =>
                                updateReturnBus(list, scene.id, rb.id, { solo: true })
                              );
                            }
                            return;
                          }
                          const additive = ev.ctrlKey || ev.metaKey;
                          commit((list) => {
                            let cur = list;
                            const sceneBlock = list.find((b) => b.id === scene.id);
                            const returns = sceneBlock
                              ? effectiveReturnBuses(sceneDataOf(sceneBlock))
                              : snapshot.returnBuses;
                            const currentReturn = returns.find((r) => r.id === rb.id);
                            const otherSoloed = returns.some((r) => r.id !== rb.id && r.solo);
                            if (!additive) {
                              for (const other of returns) {
                                if (other.id !== rb.id && other.solo) {
                                  const r = updateReturnBus(cur, scene.id, other.id, {
                                    solo: false,
                                  });
                                  if (r.ok) {
                                    cur = r.blocks;
                                  }
                                }
                              }
                            }
                            const nextSolo = additive
                              ? !currentReturn?.solo
                              : !(currentReturn?.solo && !otherSoloed);
                            return updateReturnBus(cur, scene.id, rb.id, {
                              solo: nextSolo,
                            });
                          });
                        }}
                      />
                      <MuteButton
                        tabIndex={-1}
                        disabled={!writable}
                        pressed={Boolean(rb.mute)}
                        label={`Mute ${rb.name}`}
                        onToggle={(next) =>
                          commit((list) => updateReturnBus(list, scene.id, rb.id, { mute: next }))
                        }
                      />
                    </div>

                    <div className={classes.dbScale}>
                      <span>+6</span>
                      <span className={classes.dbUnity}>0</span>
                      <span>-12</span>
                      <span>-24</span>
                      <span>-48</span>
                      <span>-∞</span>
                    </div>

                    <MixerVuMeter
                      entry={rEntry}
                      ariaLabel={`VU meter gain ${rb.name}`}
                      writable={writable}
                      gainDb={rGainDb}
                      gainPct={rPct}
                      onResetGain={() =>
                        commit((list) => updateReturnBus(list, scene.id, rb.id, { gainDb: 0 }))
                      }
                      onPointerDown={(e) =>
                        startMixerGainDrag(e, {
                          writable,
                          startGainDb: rGainDb,
                          onPreview: (db) =>
                            engine.setChannelParam?.(rb.id, 'gain', dbToLinearGain(db)),
                          onCommit: (db) =>
                            commit(
                              (list) => updateReturnBus(list, scene.id, rb.id, { gainDb: db }),
                              `${rb.id}:gain`
                            ),
                        })
                      }
                    />
                  </div>

                  <div className={classes.reaperFooter}>
                    <div
                      data-role="db-footer-row"
                      className={classes.dbFooterRow}
                      data-boost={rBoost ? 'true' : undefined}
                      data-inf={rGainDb === null ? 'true' : undefined}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        if (writable) {
                          commit((list) => updateReturnBus(list, scene.id, rb.id, { gainDb: 0 }));
                        }
                      }}
                      onPointerDown={(e) =>
                        startMixerGainDrag(e, {
                          writable,
                          startGainDb: rGainDb,
                          onPreview: (db) =>
                            engine.setChannelParam?.(rb.id, 'gain', dbToLinearGain(db)),
                          onCommit: (db) =>
                            commit(
                              (list) => updateReturnBus(list, scene.id, rb.id, { gainDb: db }),
                              `${rb.id}:gain`
                            ),
                        })
                      }
                    >
                      <div
                        data-role="db-footer-fill"
                        className={classes.dbFooterFill}
                        style={{ width: `${rPct}%` }}
                      />
                      <span className={classes.trackNum}>{letter}</span>
                      <span data-role="db-readout" className={classes.dbReadout}>
                        {formatGainDb(rGainDb)}
                      </span>
                    </div>

                    <div className={classes.titleFooterWell}>
                      <div className={classes.titleFooterRow}>
                        <span className={classes.titleName}>{rb.name}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className={classes.masterDock}>
            {(() => {
              const masterEntry = ensureMeterEntry('master');
              const mPct = mixerGainPct(snapshot.masterGainDb);
              const mBoost = snapshot.masterGainDb !== null && snapshot.masterGainDb > 0.005;
              return (
                <div
                  className={classes.strip}
                  data-kind="master"
                  data-audible={String(!snapshot.masterMute)}
                >
                  <div className={classes.insertsBox}>
                    <div className={classes.insertsInner}>
                      <div
                        className={`${classes.fxSlot} ${classes.fxSlotStatic}`}
                        data-enabled="true"
                      >
                        <span className={classes.fxSlotName}>Limiter (-1)</span>
                        <span className={classes.fxDot} />
                      </div>
                      <div
                        className={`${classes.fxSlot} ${classes.fxSlotStatic}`}
                        data-enabled="true"
                      >
                        <span className={classes.fxSlotName}>
                          {snapshot.returnBuses.length} Returns
                        </span>
                        <span className={classes.fxDot} />
                      </div>
                    </div>
                  </div>

                  <div className={classes.sendsBox}>
                    <div className={classes.returnBadge}>Main Out 1/2</div>
                  </div>

                  <div className={classes.panRow}>
                    <div className={classes.panLabel}>Stereo Bus</div>
                  </div>

                  <div className={classes.meterSection}>
                    <div className={classes.smStack}>
                      <MuteButton
                        tabIndex={-1}
                        disabled={!writable}
                        pressed={snapshot.masterMute}
                        label="Mute Master"
                        onToggle={(next) => commit((list) => setMasterMute(list, scene.id, next))}
                      />
                    </div>
                    <div className={classes.dbScale}>
                      <span>+6</span>
                      <span className={classes.dbUnity}>0</span>
                      <span>-12</span>
                      <span>-24</span>
                      <span>-48</span>
                      <span>-∞</span>
                    </div>
                    <MixerVuMeter
                      entry={masterEntry}
                      ariaLabel="VU meter gain Master"
                      writable={writable}
                      gainDb={snapshot.masterGainDb}
                      gainPct={mPct}
                      onResetGain={() => updateMasterGain(0)}
                      onPointerDown={(e) =>
                        startMixerGainDrag(e, {
                          writable,
                          startGainDb: snapshot.masterGainDb,
                          onPreview: (db) => engine.setMasterGainDb?.(db),
                          onCommit: (db) => updateMasterGain(db),
                        })
                      }
                    />
                  </div>

                  <div className={classes.reaperFooter}>
                    <div
                      data-role="db-footer-row"
                      className={classes.dbFooterRow}
                      data-boost={mBoost ? 'true' : undefined}
                      data-inf={snapshot.masterGainDb === null ? 'true' : undefined}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        if (writable) {
                          updateMasterGain(0);
                        }
                      }}
                      onPointerDown={(e) =>
                        startMixerGainDrag(e, {
                          writable,
                          startGainDb: snapshot.masterGainDb,
                          onPreview: (db) => engine.setMasterGainDb?.(db),
                          onCommit: (db) => updateMasterGain(db),
                        })
                      }
                    >
                      <div
                        data-role="db-footer-fill"
                        className={classes.dbFooterFill}
                        style={{ width: `${mPct}%` }}
                      />
                      <span className={classes.trackNum}>MST</span>
                      <span data-role="db-readout" className={classes.dbReadout}>
                        {formatGainDb(snapshot.masterGainDb)}
                      </span>
                    </div>
                    <div className={classes.titleFooterWell}>
                      <div className={classes.titleFooterRow}>
                        <span className={classes.titleName}>Master</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    </section>
  );
}
