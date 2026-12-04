import { memo, Profiler, type CSSProperties } from 'react';
import { Menu } from '@mantine/core';
import { MuteButton, SoloButton } from '../../../ui';
import {
  createInsertFxSlot,
  dbToLinearGain,
  formatGainDb,
  GAIN_DB_MIN,
  linearGainToDb,
} from '../audio/audioSchema';
import { INSERT_FX_REGISTRY, type InsertFxTypeId } from '../audio/insertFxRegistry';
import type { AudioEngine } from '../audio/types';
import { newDataBlockId } from '../desk';
import { noteSectionCommit } from '../layout/panelProbe';
import { updateMasterInsertsInList } from '../scene/masterOps';
import type { MixerStripItem, SceneMixerSnapshot, SendBusDefinition } from '../scene/mixerModel';
import { returnBusesOf, updateReturnBus } from '../scene/returnTrackOps';
import {
  setGainDb,
  setMasterGainDb,
  setMasterMute,
  setMute,
  setPan,
  toggleSceneSolo,
} from '../scene/sceneOps';
import { trackColorCss } from '../scene/sceneTypes';
import { selectWithTab } from '../scene/selectWithTab';
import {
  updateBusInsertsInList,
  updateBusSendsInList,
  updateReturnInsertsInList,
} from './busCommitHelpers';
import { useGainPreview } from './gainPreviewStore';
import {
  formatMixerPan,
  mixerGainPct,
  startMixerGainDrag,
  startMixerPanDrag,
  startMixerSendDrag,
} from './mixerDrag';
import { MixerInsertSlots } from './MixerInsertSlots';
import { MixerVuMeter, type MixerMeterEntry } from './MixerVuMeter';
import type { useSceneActions } from './ScenePanels';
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

type SceneActions = ReturnType<typeof useSceneActions>;

/**
 * What the strips call. One object that never changes identity (the Mixer keeps the live values in a ref), so a
 * strip's props change only when the data that strip shows changes (M4d: each panel draws only its own data).
 */
export interface MixerStripApi {
  commit: SceneActions['commit'];
  updateSession: SceneActions['updateSession'];
  updateSettings: (patch: { soloInFront: boolean }) => void;
  engine: () => AudioEngine;
  ensureMeterEntry: (id: string) => MixerMeterEntry;
  toggleFold: (id: string) => void;
}

type ReturnBusItem = SceneMixerSnapshot['returnBuses'][number];

/** Deep equality of plain data (the strip items are rebuilt on every snapshot, so identity cannot be used). */
function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) {
    return false;
  }
  const rb = b as Record<string, unknown>;
  const ra = a as Record<string, unknown>;
  return ka.every((k) => Object.hasOwn(rb, k) && sameData(ra[k], rb[k]));
}

function sameProps<P extends object>(prev: P, next: P): boolean {
  const keys = Object.keys(next) as (keyof P)[];
  return keys.every((k) => sameData(prev[k], next[k]));
}

interface CommonStripProps {
  api: MixerStripApi;
  sceneId: string;
  writable: boolean;
  selected: boolean;
}

export const MixerTrackStrip = memo(function MixerTrackStrip({
  strip,
  sendBuses,
  soloInFront,
  api,
  sceneId,
  writable,
  selected,
}: CommonStripProps & {
  strip: MixerStripItem;
  sendBuses: readonly SendBusDefinition[];
  soloInFront: boolean;
}) {
  const stripColor = trackColorCss(strip.color);
  const entry = api.ensureMeterEntry(strip.id);
  // Live Properties drag preview (small per-bus subscription), else the committed gain.
  const previewGainDb = useGainPreview(strip.id);
  const shownGainDb = previewGainDb !== undefined ? previewGainDb : strip.gainDb;
  const pct = mixerGainPct(shownGainDb);
  const isBoost = shownGainDb !== null && shownGainDb > 0.005;
  const panPct = strip.pan * 50;

  function updateStripGain(id: string, gainDb: number | null) {
    api.commit((list) => setGainDb(list, id, gainDb), `${id}:gain`);
  }

  function toggleInsertBypass(target: MixerStripItem, slotId: string) {
    if (!writable) {
      return;
    }
    api.commit((list) =>
      updateBusInsertsInList(list, target.id, (cur) =>
        cur.map((s) => (s.id === slotId ? { ...s, enabled: !s.enabled } : s))
      )
    );
  }

  function addInsert(target: MixerStripItem, type: InsertFxTypeId) {
    if (!writable) {
      return;
    }
    const slot = createInsertFxSlot(newDataBlockId(), type);
    api.commit((list) => updateBusInsertsInList(list, target.id, (cur) => [...cur, slot]));
  }

  function setStripSendPct(target: MixerStripItem, sendBus: SendBusDefinition, pctValue: number) {
    const rounded = Math.max(0, Math.min(100, Math.round(pctValue)));
    const nextDb = pctToSendGainDb(rounded);
    api.commit(
      (list) =>
        updateBusSendsInList(list, target.id, (cur) => {
          const existing = cur.find((s) => s.targetBusId === sendBus.id);
          return existing
            ? cur.map((s) => (s.targetBusId === sendBus.id ? { ...s, gainDb: nextDb } : s))
            : [...cur, { id: `send-${sendBus.id}`, targetBusId: sendBus.id, gainDb: nextDb }];
        }),
      `${target.id}:send:${sendBus.id}`
    );
  }

  return (
    <Profiler
      id={`mixer-strip:${strip.id}`}
      onRender={() => noteSectionCommit(`mixer-strip:${strip.id}`)}
    >
      <div
        className={classes.strip}
        data-kind={strip.kind}
        data-depth={strip.depth > 0 ? '1' : '0'}
        data-audible={String(strip.audible)}
        data-selected={String(selected)}
        style={stripColor ? ({ '--strip-color': stripColor } as CSSProperties) : undefined}
        onClick={() =>
          api.updateSession(
            selectWithTab(strip.id, strip.kind === 'group' ? 'collection' : 'track')
          )
        }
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
            {sendBuses.map((sdef) => {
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
                  style={{ '--send-color': `var(--mark-${sdef.colorHue})` } as CSSProperties}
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
                        api
                          .engine()
                          .setChannelParam?.(strip.id, `send:${sdef.id}`, pctToSendLinear(nextPct)),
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
                api.commit((list) => setPan(list, strip.id, 0));
              }
            }}
            onPointerDown={(e) =>
              startMixerPanDrag(e, {
                writable,
                initialPan: strip.pan,
                onPreview: (nextPan) => api.engine().setChannelParam?.(strip.id, 'pan', nextPan),
                onCommit: (nextPan) =>
                  api.commit((list) => setPan(list, strip.id, nextPan), `${strip.id}:pan`),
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
              soloInFront={soloInFront}
              label={`Solo ${strip.name}`}
              onToggle={(_next, ev) => {
                if (ev.altKey) {
                  const nextSif = !soloInFront;
                  api.updateSettings({ soloInFront: nextSif });
                  if (nextSif && !strip.solo) {
                    api.commit((list) =>
                      toggleSceneSolo(list, sceneId, strip.id, { additive: false })
                    );
                  }
                  return;
                }
                api.commit((list) =>
                  toggleSceneSolo(list, sceneId, strip.id, {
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
              onToggle={(next) => api.commit((list) => setMute(list, strip.id, next))}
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
            gainDb={shownGainDb}
            gainPct={pct}
            onResetGain={() => updateStripGain(strip.id, 0)}
            onPointerDown={(e) =>
              startMixerGainDrag(e, {
                writable,
                startGainDb: strip.gainDb,
                onPreview: (db) =>
                  api.engine().setChannelParam?.(strip.id, 'gain', dbToLinearGain(db)),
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
            data-inf={shownGainDb === null ? 'true' : undefined}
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
                  api.engine().setChannelParam?.(strip.id, 'gain', dbToLinearGain(db)),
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
              {formatGainDb(shownGainDb)}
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
                      '--outer-group-color': trackColorCss(
                        strip.closingGroups[strip.closingGroups.length - 1].color
                      ),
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
                    api.toggleFold(strip.id);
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
    </Profiler>
  );
}, sameProps);

export const MixerReturnStrip = memo(function MixerReturnStrip({
  rb,
  letter,
  audible,
  soloInFront,
  api,
  sceneId,
  writable,
  selected,
}: CommonStripProps & {
  rb: ReturnBusItem;
  letter: string;
  audible: boolean;
  soloInFront: boolean;
}) {
  const rColor = trackColorCss(rb.color);
  const rGainDb = rb.gainDb === undefined ? 0 : rb.gainDb;
  const rPan = rb.pan ?? 0;
  const rEntry = api.ensureMeterEntry(rb.id);
  const rPct = mixerGainPct(rGainDb);
  const rBoost = rGainDb !== null && rGainDb > 0.005;
  const rPanPct = rPan * 50;
  const selKey = rb.id;
  const rInserts = rb.inserts ?? [];

  return (
    <Profiler
      id={`mixer-strip:${rb.id}`}
      onRender={() => noteSectionCommit(`mixer-strip:${rb.id}`)}
    >
      <div
        className={classes.strip}
        data-kind="return"
        data-audible={String(audible)}
        data-selected={String(selected)}
        style={rColor ? ({ '--strip-color': rColor } as CSSProperties) : undefined}
        onClick={() => api.updateSession(selectWithTab(selKey, 'track'))}
      >
        <div className={classes.insertsBox}>
          <div className={classes.insertsInner}>
            <MixerInsertSlots
              inserts={rInserts}
              writable={writable}
              kind="return"
              ownerName={rb.name}
              onChange={(update) =>
                api.commit((list) => updateReturnInsertsInList(list, sceneId, rb.id, update))
              }
            />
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
                api.commit((list) => updateReturnBus(list, sceneId, rb.id, { pan: 0 }));
              }
            }}
            onPointerDown={(e) =>
              startMixerPanDrag(e, {
                writable,
                initialPan: rPan,
                onPreview: (nextPan) => api.engine().setChannelParam?.(rb.id, 'pan', nextPan),
                onCommit: (nextPan) =>
                  api.commit(
                    (list) => updateReturnBus(list, sceneId, rb.id, { pan: nextPan }),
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
              soloInFront={soloInFront}
              label={`Solo ${rb.name}`}
              onToggle={(_next, ev) => {
                if (ev.altKey) {
                  const nextSif = !soloInFront;
                  api.updateSettings({ soloInFront: nextSif });
                  if (nextSif && !rb.solo) {
                    api.commit((list) => updateReturnBus(list, sceneId, rb.id, { solo: true }));
                  }
                  return;
                }
                const additive = ev.ctrlKey || ev.metaKey;
                api.commit((list) => {
                  let cur = list;
                  const returns = returnBusesOf(list, sceneId);
                  const currentReturn = returns.find((r) => r.id === rb.id);
                  const otherSoloed = returns.some((r) => r.id !== rb.id && r.solo);
                  if (!additive) {
                    for (const other of returns) {
                      if (other.id !== rb.id && other.solo) {
                        const r = updateReturnBus(cur, sceneId, other.id, {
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
                  return updateReturnBus(cur, sceneId, rb.id, {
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
                api.commit((list) => updateReturnBus(list, sceneId, rb.id, { mute: next }))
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
              api.commit((list) => updateReturnBus(list, sceneId, rb.id, { gainDb: 0 }))
            }
            onPointerDown={(e) =>
              startMixerGainDrag(e, {
                writable,
                startGainDb: rGainDb,
                onPreview: (db) =>
                  api.engine().setChannelParam?.(rb.id, 'gain', dbToLinearGain(db)),
                onCommit: (db) =>
                  api.commit(
                    (list) => updateReturnBus(list, sceneId, rb.id, { gainDb: db }),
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
                api.commit((list) => updateReturnBus(list, sceneId, rb.id, { gainDb: 0 }));
              }
            }}
            onPointerDown={(e) =>
              startMixerGainDrag(e, {
                writable,
                startGainDb: rGainDb,
                onPreview: (db) =>
                  api.engine().setChannelParam?.(rb.id, 'gain', dbToLinearGain(db)),
                onCommit: (db) =>
                  api.commit(
                    (list) => updateReturnBus(list, sceneId, rb.id, { gainDb: db }),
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
    </Profiler>
  );
}, sameProps);

export const MixerMasterStrip = memo(function MixerMasterStrip({
  masterGainDb,
  masterMute,
  masterInserts,
  returnCount,
  api,
  sceneId,
  writable,
  selected,
}: CommonStripProps & {
  masterGainDb: number | null;
  masterMute: boolean;
  masterInserts: Parameters<typeof MixerInsertSlots>[0]['inserts'];
  returnCount: number;
}) {
  const m = { masterGainDb, masterMute };
  const masterEntry = api.ensureMeterEntry('master');
  const mPct = mixerGainPct(m.masterGainDb);
  const mBoost = m.masterGainDb !== null && m.masterGainDb > 0.005;

  function updateMasterGain(gainDb: number | null) {
    api.commit((list) => setMasterGainDb(list, sceneId, gainDb), 'master:gain');
  }

  return (
    <Profiler id="mixer-strip:master" onRender={() => noteSectionCommit('mixer-strip:master')}>
      <div
        className={classes.strip}
        data-kind="master"
        data-audible={String(!m.masterMute)}
        data-selected={String(selected)}
        onClick={() => api.updateSession(selectWithTab('master', 'master'))}
      >
        <div className={classes.insertsBox}>
          <div className={classes.insertsInner}>
            <MixerInsertSlots
              inserts={masterInserts}
              writable={writable}
              kind="master"
              ownerName="Master"
              onChange={(update) =>
                api.commit((list) => updateMasterInsertsInList(list, sceneId, update))
              }
            />
            <div className={`${classes.fxSlot} ${classes.fxSlotStatic}`} data-enabled="true">
              <span className={classes.fxSlotName}>Limiter (-1)</span>
              <span className={classes.fxDot} />
            </div>
            <div className={`${classes.fxSlot} ${classes.fxSlotStatic}`} data-enabled="true">
              <span className={classes.fxSlotName}>{returnCount} Returns</span>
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
              pressed={m.masterMute}
              label="Mute Master"
              onToggle={(next) => api.commit((list) => setMasterMute(list, sceneId, next))}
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
            gainDb={m.masterGainDb}
            gainPct={mPct}
            onResetGain={() => updateMasterGain(0)}
            onPointerDown={(e) =>
              startMixerGainDrag(e, {
                writable,
                startGainDb: m.masterGainDb,
                onPreview: (db) => api.engine().setMasterGainDb?.(db),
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
            data-inf={m.masterGainDb === null ? 'true' : undefined}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (writable) {
                updateMasterGain(0);
              }
            }}
            onPointerDown={(e) =>
              startMixerGainDrag(e, {
                writable,
                startGainDb: m.masterGainDb,
                onPreview: (db) => api.engine().setMasterGainDb?.(db),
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
              {formatGainDb(m.masterGainDb)}
            </span>
          </div>
          <div className={classes.titleFooterWell}>
            <div className={classes.titleFooterRow}>
              <span className={classes.titleName}>Master</span>
            </div>
          </div>
        </div>
      </div>
    </Profiler>
  );
}, sameProps);
