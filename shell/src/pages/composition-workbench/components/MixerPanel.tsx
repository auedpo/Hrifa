import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Menu } from '@mantine/core';
import { Button, MuteButton, SoloButton } from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import {
  createInsertFxSlot,
  dbToLinearGain,
  formatGainDb,
  GAIN_DB_MAX,
  GAIN_DB_MIN,
  linearGainToDb,
} from '../audio/audioSchema';
import { INSERT_FX_REGISTRY, type InsertFxTypeId } from '../audio/insertFxRegistry';
import { EnsureDataBlockOps } from '../dataBlockOps';
import { newDataBlockId } from '../desk';
import {
  buildSceneMixerSnapshot,
  type MixerStripItem,
  type SendBusDefinition,
} from '../scene/mixerModel';
import {
  addReturnBus,
  setBusInserts,
  setBusSends,
  setGainDb,
  setMasterGainDb,
  setMasterMute,
  setMute,
  setPan,
  setSolo,
  updateReturnBus,
} from '../scene/sceneOps';
import { useSceneAudioSync } from '../scene/useSceneAudioSync';
import { RETURN_SELECTION_PREFIX } from './DeviceChainPanel';
import { useSceneEditor } from './ScenePanels';
import classes from './MixerPanel.module.css';

const DB_SPAN = GAIN_DB_MAX - GAIN_DB_MIN;
const ALL_INSERT_DEFS = Object.values(INSERT_FX_REGISTRY);

function gainPct(db: number | null): number {
  if (db === null || !Number.isFinite(db) || db <= GAIN_DB_MIN) {
    return 0;
  }
  return Math.max(0, Math.min(100, ((db - GAIN_DB_MIN) / DB_SPAN) * 100));
}

function formatPan(pan: number): string {
  if (Math.abs(pan) < 0.02) {
    return 'center';
  }
  const pct = Math.round(Math.abs(pan) * 100);
  return pan < 0 ? `${pct}% L` : `${pct}% R`;
}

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

  const [fxOpen, setFxOpen] = useState(true);
  const [sendsOpen, setSendsOpen] = useState(true);
  const [foldedIds, setFoldedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [hoveredZeroSend, setHoveredZeroSend] = useState<string | null>(null);

  const snapshot = useMemo(
    () => buildSceneMixerSnapshot(blocks, scene?.id ?? null, foldedIds),
    [blocks, scene?.id, foldedIds]
  );

  const meterRefs = useRef(
    new Map<
      string,
      {
        fillL: HTMLDivElement | null;
        fillR: HTMLDivElement | null;
        peakL: HTMLDivElement | null;
        peakR: HTMLDivElement | null;
        vuL: number;
        vuR: number;
        peakValL: number;
        peakValR: number;
      }
    >()
  );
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
    const readChannel = engine.getChannelMeterDb;
    const readMaster = engine.getMasterMeterDb;
    if (
      (typeof readChannel !== 'function' && typeof readMaster !== 'function') ||
      typeof requestAnimationFrame !== 'function'
    ) {
      return undefined;
    }
    let rafId = 0;
    const step = () => {
      meterRefs.current.forEach((entry, id) => {
        const isAudible = audibleMap.get(id) ?? true;
        const db = !isAudible
          ? Number.NEGATIVE_INFINITY
          : id === 'master'
            ? (readMaster?.call(engine) ?? Number.NEGATIVE_INFINITY)
            : (readChannel?.call(engine, id) ?? Number.NEGATIVE_INFINITY);
        if (id === 'master' && limiterBadgeRef.current) {
          limiterBadgeRef.current.dataset.limiting = String(db > -1.0);
        }
        const pct = gainPct(db);
        entry.vuL = pct > entry.vuL ? pct : Math.max(0, entry.vuL * 0.87);
        entry.vuR = pct > entry.vuR ? pct * 0.98 : Math.max(0, entry.vuR * 0.87);
        entry.peakValL =
          entry.vuL > entry.peakValL ? entry.vuL : Math.max(0, entry.peakValL - 0.16);
        entry.peakValR =
          entry.vuR > entry.peakValR ? entry.vuR : Math.max(0, entry.peakValR - 0.16);

        if (entry.fillL) {
          entry.fillL.style.height = `${entry.vuL.toFixed(1)}%`;
        }
        if (entry.fillR) {
          entry.fillR.style.height = `${entry.vuR.toFixed(1)}%`;
        }
        if (entry.peakL) {
          entry.peakL.style.bottom = `${entry.peakValL.toFixed(1)}%`;
          entry.peakL.style.opacity = entry.peakValL > 2 ? '0.85' : '0';
        }
        if (entry.peakR) {
          entry.peakR.style.bottom = `${entry.peakValR.toFixed(1)}%`;
          entry.peakR.style.opacity = entry.peakValR > 2 ? '0.85' : '0';
        }
      });
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [engine, audibleMap]);

  function ensureMeterEntry(id: string) {
    let entry = meterRefs.current.get(id);
    if (!entry) {
      entry = {
        fillL: null,
        fillR: null,
        peakL: null,
        peakR: null,
        vuL: 0,
        vuR: 0,
        peakValL: 0,
        peakValR: 0,
      };
      meterRefs.current.set(id, entry);
    }
    return entry;
  }

  function startVerticalGainDrag(
    event: ReactPointerEvent<HTMLElement>,
    id: string,
    startGainDb: number | null,
    onGain: (next: number | null) => void
  ) {
    if (!writable || event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget;
    target.setPointerCapture?.(event.pointerId);
    setDraggingId(id);
    const startY = event.clientY;
    const startVal = startGainDb === null ? GAIN_DB_MIN - 0.5 : startGainDb;

    const onMove = (ev: PointerEvent) => {
      const dy = startY - ev.clientY;
      const rate = ev.shiftKey ? 0.08 : 0.3;
      const candidate = startVal + dy * rate;
      if (candidate < GAIN_DB_MIN) {
        onGain(null);
        return;
      }
      onGain(Math.max(GAIN_DB_MIN, Math.min(GAIN_DB_MAX, Math.round(candidate * 20) / 20)));
    };
    const cleanup = () => {
      setDraggingId(null);
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', cleanup);
      target.removeEventListener('pointercancel', cleanup);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', cleanup);
    target.addEventListener('pointercancel', cleanup);
  }

  function startHorizontalScrub(
    event: ReactPointerEvent<HTMLElement>,
    min: number,
    max: number,
    initial: number,
    onChange: (next: number) => void
  ) {
    if (!writable || event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget;
    target.setPointerCapture?.(event.pointerId);
    const startX = event.clientX;
    const span = max - min;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const next = Math.max(min, Math.min(max, initial + (dx / 70) * span));
      onChange(next);
    };
    const cleanup = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', cleanup);
      target.removeEventListener('pointercancel', cleanup);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', cleanup);
    target.addEventListener('pointercancel', cleanup);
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
    const next = strip.inserts.map((s) => (s.id === slotId ? { ...s, enabled: !s.enabled } : s));
    commit((list) => setBusInserts(list, strip.id, next));
  }

  function addInsert(strip: MixerStripItem, type: InsertFxTypeId) {
    if (!writable) {
      return;
    }
    const slot = createInsertFxSlot(newDataBlockId(), type);
    commit((list) => setBusInserts(list, strip.id, [...strip.inserts, slot]));
  }

  function setStripSendPct(strip: MixerStripItem, sendBus: SendBusDefinition, pct: number) {
    const rounded = Math.max(0, Math.min(100, Math.round(pct)));
    const nextDb = pctToSendGainDb(rounded);
    commit((list) => {
      const existing = strip.sends.find((s) => s.targetBusId === sendBus.id);
      const nextSends = existing
        ? strip.sends.map((s) => (s.targetBusId === sendBus.id ? { ...s, gainDb: nextDb } : s))
        : [...strip.sends, { id: `send-${sendBus.id}`, targetBusId: sendBus.id, gainDb: nextDb }];
      return setBusSends(list, strip.id, nextSends);
    }, `${strip.id}:send:${sendBus.id}`);
  }

  function clearAllSolos() {
    if (!scene || !writable) {
      return;
    }
    commit((list) => {
      let cur = list;
      for (const s of snapshot.strips) {
        if (s.solo) {
          const res = setSolo(cur, scene.id, s.id, false);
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
            const pct = gainPct(strip.gainDb);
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
                data-dragging={draggingId === strip.id ? 'true' : undefined}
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
                      const hoverKey = `${strip.id}:${sdef.id}`;
                      const showZero = hoveredZeroSend === hoverKey;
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
                          onMouseEnter={() => sendPct === 0 && setHoveredZeroSend(hoverKey)}
                          onMouseLeave={() => setHoveredZeroSend(null)}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            if (writable) {
                              setStripSendPct(strip, sdef, 0);
                            }
                          }}
                          onPointerDown={(e) =>
                            startHorizontalScrub(e, 0, 100, sendPct, (next) =>
                              setStripSendPct(strip, sdef, next)
                            )
                          }
                        >
                          <div className={classes.sendFill} style={{ width: `${sendPct}%` }} />
                          <span className={classes.sendName}>{sdef.label}</span>
                          <span className={classes.sendVal}>
                            {sendPct > 0 ? `${sendPct}%` : showZero ? '0%' : '—'}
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
                      startHorizontalScrub(e, -1, 1, strip.pan, (next) => {
                        const snapped = Math.abs(next) < 0.03 ? 0 : Math.round(next * 100) / 100;
                        commit((list) => setPan(list, strip.id, snapped), `${strip.id}:pan`);
                      })
                    }
                  >
                    <div className={classes.panCenter} />
                    <div
                      className={classes.panBar}
                      style={{
                        left: panPct >= 0 ? '50%' : `${50 + panPct}%`,
                        width: `${Math.abs(panPct)}%`,
                      }}
                    />
                  </div>
                  <div className={classes.panLabel}>{formatPan(strip.pan)}</div>
                </div>

                {/* Band 4: Stacked S/M + dB Scale + Skinny Direct-Drag Stereo VU */}
                <div className={classes.meterSection}>
                  <div className={classes.smStack}>
                    <SoloButton
                      tabIndex={-1}
                      disabled={!writable}
                      pressed={strip.solo}
                      inherited={strip.inheritedSolo || strip.passThroughSolo}
                      label={`Solo ${strip.name}`}
                      onToggle={(_next, ev) => {
                        const exclusive = ev.ctrlKey || ev.metaKey;
                        commit((list) =>
                          setSolo(list, scene.id, strip.id, exclusive ? true : !strip.solo, {
                            exclusive,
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

                  <div
                    className={classes.vuPair}
                    role="slider"
                    tabIndex={writable ? 0 : -1}
                    aria-label={`VU meter gain ${strip.name}`}
                    aria-valuemin={GAIN_DB_MIN}
                    aria-valuemax={GAIN_DB_MAX}
                    aria-valuenow={strip.gainDb ?? GAIN_DB_MIN}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (writable) {
                        updateStripGain(strip.id, 0);
                      }
                    }}
                    onPointerDown={(e) =>
                      startVerticalGainDrag(e, strip.id, strip.gainDb, (next) =>
                        updateStripGain(strip.id, next)
                      )
                    }
                  >
                    <div className={classes.unityRule} />
                    <div className={classes.meterCol}>
                      <div
                        ref={(el) => {
                          entry.fillL = el;
                        }}
                        className={classes.meterFill}
                      />
                      <div
                        ref={(el) => {
                          entry.peakL = el;
                        }}
                        className={classes.meterPeak}
                      />
                    </div>
                    <div className={classes.meterCol}>
                      <div
                        ref={(el) => {
                          entry.fillR = el;
                        }}
                        className={classes.meterFill}
                      />
                      <div
                        ref={(el) => {
                          entry.peakR = el;
                        }}
                        className={classes.meterPeak}
                      />
                    </div>
                    <div
                      className={classes.gainTick}
                      data-inf={strip.gainDb === null ? 'true' : undefined}
                      style={{ bottom: `${pct}%` }}
                    >
                      <div className={classes.gainTickLine} />
                    </div>
                  </div>
                </div>

                {/* Band 5: REAPER-style 2-row Footer */}
                <div className={classes.reaperFooter}>
                  <div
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
                      startVerticalGainDrag(e, strip.id, strip.gainDb, (next) =>
                        updateStripGain(strip.id, next)
                      )
                    }
                  >
                    <div className={classes.dbFooterFill} style={{ width: `${pct}%` }} />
                    <span className={classes.trackNum}>{strip.num}</span>
                    <span className={classes.dbReadout}>{formatGainDb(strip.gainDb)}</span>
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
              const rPct = gainPct(rGainDb);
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
                  data-dragging={draggingId === rb.id ? 'true' : undefined}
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
                            const next = rInserts.map((s) =>
                              s.id === fx.id ? { ...s, enabled: !s.enabled } : s
                            );
                            commit((list) =>
                              updateReturnBus(list, scene.id, rb.id, { inserts: next })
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
                                  updateReturnBus(list, scene.id, rb.id, {
                                    inserts: [...rInserts, slot],
                                  })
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
                        startHorizontalScrub(e, -1, 1, rPan, (next) => {
                          const snapped = Math.abs(next) < 0.03 ? 0 : Math.round(next * 100) / 100;
                          commit(
                            (list) => updateReturnBus(list, scene.id, rb.id, { pan: snapped }),
                            `${rb.id}:pan`
                          );
                        })
                      }
                    >
                      <div className={classes.panCenter} />
                      <div
                        className={classes.panBar}
                        style={{
                          left: rPanPct >= 0 ? '50%' : `${50 + rPanPct}%`,
                          width: `${Math.abs(rPanPct)}%`,
                        }}
                      />
                    </div>
                    <div className={classes.panLabel}>{formatPan(rPan)}</div>
                  </div>

                  <div className={classes.meterSection}>
                    <div className={classes.smStack}>
                      <SoloButton
                        tabIndex={-1}
                        disabled={!writable}
                        pressed={Boolean(rb.solo)}
                        label={`Solo ${rb.name}`}
                        onToggle={(_next, ev) => {
                          const exclusive = ev.ctrlKey || ev.metaKey;
                          commit((list) => {
                            let cur = list;
                            if (exclusive) {
                              for (const other of snapshot.returnBuses) {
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
                            return updateReturnBus(cur, scene.id, rb.id, {
                              solo: exclusive ? true : !rb.solo,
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

                    <div
                      className={classes.vuPair}
                      role="slider"
                      tabIndex={writable ? 0 : -1}
                      aria-label={`VU meter gain ${rb.name}`}
                      aria-valuemin={GAIN_DB_MIN}
                      aria-valuemax={GAIN_DB_MAX}
                      aria-valuenow={rGainDb ?? GAIN_DB_MIN}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        if (writable) {
                          commit((list) => updateReturnBus(list, scene.id, rb.id, { gainDb: 0 }));
                        }
                      }}
                      onPointerDown={(e) =>
                        startVerticalGainDrag(e, rb.id, rGainDb, (next) =>
                          commit(
                            (list) => updateReturnBus(list, scene.id, rb.id, { gainDb: next }),
                            `${rb.id}:gain`
                          )
                        )
                      }
                    >
                      <div className={classes.unityRule} />
                      <div className={classes.meterCol}>
                        <div
                          ref={(el) => {
                            rEntry.fillL = el;
                          }}
                          className={classes.meterFill}
                        />
                        <div
                          ref={(el) => {
                            rEntry.peakL = el;
                          }}
                          className={classes.meterPeak}
                        />
                      </div>
                      <div className={classes.meterCol}>
                        <div
                          ref={(el) => {
                            rEntry.fillR = el;
                          }}
                          className={classes.meterFill}
                        />
                        <div
                          ref={(el) => {
                            rEntry.peakR = el;
                          }}
                          className={classes.meterPeak}
                        />
                      </div>
                      <div
                        className={classes.gainTick}
                        data-inf={rGainDb === null ? 'true' : undefined}
                        style={{ bottom: `${rPct}%` }}
                      >
                        <div className={classes.gainTickLine} />
                      </div>
                    </div>
                  </div>

                  <div className={classes.reaperFooter}>
                    <div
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
                        startVerticalGainDrag(e, rb.id, rGainDb, (next) =>
                          commit(
                            (list) => updateReturnBus(list, scene.id, rb.id, { gainDb: next }),
                            `${rb.id}:gain`
                          )
                        )
                      }
                    >
                      <div className={classes.dbFooterFill} style={{ width: `${rPct}%` }} />
                      <span className={classes.trackNum}>{letter}</span>
                      <span className={classes.dbReadout}>{formatGainDb(rGainDb)}</span>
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
              const mPct = gainPct(snapshot.masterGainDb);
              const mBoost = snapshot.masterGainDb !== null && snapshot.masterGainDb > 0.005;
              return (
                <div
                  className={classes.strip}
                  data-kind="master"
                  data-audible={String(!snapshot.masterMute)}
                  data-dragging={draggingId === 'master' ? 'true' : undefined}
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
                    <div
                      className={classes.vuPair}
                      role="slider"
                      tabIndex={writable ? 0 : -1}
                      aria-label="VU meter gain Master"
                      aria-valuemin={GAIN_DB_MIN}
                      aria-valuemax={GAIN_DB_MAX}
                      aria-valuenow={snapshot.masterGainDb ?? GAIN_DB_MIN}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        if (writable) {
                          updateMasterGain(0);
                        }
                      }}
                      onPointerDown={(e) =>
                        startVerticalGainDrag(e, 'master', snapshot.masterGainDb, updateMasterGain)
                      }
                    >
                      <div className={classes.unityRule} />
                      <div className={classes.meterCol}>
                        <div
                          ref={(el) => {
                            masterEntry.fillL = el;
                          }}
                          className={classes.meterFill}
                        />
                        <div
                          ref={(el) => {
                            masterEntry.peakL = el;
                          }}
                          className={classes.meterPeak}
                        />
                      </div>
                      <div className={classes.meterCol}>
                        <div
                          ref={(el) => {
                            masterEntry.fillR = el;
                          }}
                          className={classes.meterFill}
                        />
                        <div
                          ref={(el) => {
                            masterEntry.peakR = el;
                          }}
                          className={classes.meterPeak}
                        />
                      </div>
                      <div
                        className={classes.gainTick}
                        data-inf={snapshot.masterGainDb === null ? 'true' : undefined}
                        style={{ bottom: `${mPct}%` }}
                      >
                        <div className={classes.gainTickLine} />
                      </div>
                    </div>
                  </div>

                  <div className={classes.reaperFooter}>
                    <div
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
                        startVerticalGainDrag(e, 'master', snapshot.masterGainDb, updateMasterGain)
                      }
                    >
                      <div className={classes.dbFooterFill} style={{ width: `${mPct}%` }} />
                      <span className={classes.trackNum}>MST</span>
                      <span className={classes.dbReadout}>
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
