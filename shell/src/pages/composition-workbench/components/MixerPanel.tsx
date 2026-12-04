import { useRef, useState, useEffect, useMemo } from 'react';
import { subscribeFrame } from '../../../lib/core';
import { Button } from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import type { InsertFxSlot } from '../audio/audioSchema';
import { useCompositionSettingsActions, useSoloInFront } from '../compositionSettings';
import { EnsureDataBlockOps } from '../dataBlockOps';
import { newDataBlockId } from '../desk';
import { buildSceneMixerSnapshot } from '../scene/mixerModel';
import { addReturnBus } from '../scene/returnTrackOps';
import { setSolo } from '../scene/sceneOps';
import { MASTER_SELECTION_ID } from '../scene/sceneSession';
import { collectionDataOf, sceneDataOf, trackDataOf } from '../scene/sceneTypes';
import {
  createMeterChannelState,
  formatMeterDb,
  readStereoMeterDb,
  stepMeterChannel,
} from './meterBallistics';
import { mixerGainPct } from './mixerDrag';
import {
  MixerMasterStrip,
  MixerReturnStrip,
  MixerTrackStrip,
  type MixerStripApi,
} from './MixerStrips';
import { type MixerMeterEntry } from './MixerVuMeter';
import { useMixerView, useSceneActions, useSceneWritable } from './ScenePanels';
import classes from './MixerPanel.module.css';

const NO_INSERTS: readonly InsertFxSlot[] = [];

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
  const { blocks, scene, selectedId } = useMixerView();
  const writable = useSceneWritable();
  const { commit, updateSession } = useSceneActions();
  const engine = useAudioEngine();
  const { updateSettings } = useCompositionSettingsActions();
  const soloInFront = useSoloInFront();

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
    meterRefs.current.forEach((_entry, id) => {
      if (!audibleMap.has(id)) {
        meterRefs.current.delete(id);
      }
    });
  }, [audibleMap]);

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
        if (!changedL && !changedR && !entry.hovered) {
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
          entry.peakL.style.opacity = entry.l.peak > 2 ? '1' : '0';
        }
        if (entry.peakR) {
          entry.peakR.style.bottom = `${entry.r.peak.toFixed(1)}%`;
          entry.peakR.style.opacity = entry.r.peak > 2 ? '1' : '0';
        }
        const holdDb = Math.max(entry.l.peakHoldDb, entry.r.peakHoldDb);
        if (entry.clipEl) {
          const clippedStr = String(entry.l.clipped || entry.r.clipped);
          if (entry.clipEl.dataset.clipped !== clippedStr) {
            entry.clipEl.dataset.clipped = clippedStr;
          }
          const nextHoldText = formatMeterDb(holdDb, true);
          if (entry.clipEl.textContent !== nextHoldText) {
            entry.clipEl.textContent = nextHoldText;
          }
        }
        if (entry.hovered) {
          if (entry.hoverPeakLEl) {
            entry.hoverPeakLEl.textContent = formatMeterDb(entry.l.peakDb, true);
          }
          if (entry.hoverPeakREl) {
            entry.hoverPeakREl.textContent = formatMeterDb(entry.r.peakDb, true);
          }
          if (entry.hoverRmsLEl) {
            entry.hoverRmsLEl.textContent = formatMeterDb(entry.l.rmsDb, true);
          }
          if (entry.hoverRmsREl) {
            entry.hoverRmsREl.textContent = formatMeterDb(entry.r.rmsDb, true);
          }
          if (entry.hoverHoldEl) {
            entry.hoverHoldEl.textContent = formatMeterDb(holdDb, true);
          }
        }
      });
    });
    return () => sub.terminate();
  }, [engine, audibleMap]);

  const live = useRef({ commit, updateSession, updateSettings, engine });
  live.current = { commit, updateSession, updateSettings, engine };
  const api = useMemo<MixerStripApi>(
    () => ({
      commit: (run, key) => live.current.commit(run, key),
      updateSession: (patch) => live.current.updateSession(patch),
      updateSettings: (patch) => live.current.updateSettings(patch),
      engine: () => live.current.engine,
      ensureMeterEntry,
      toggleFold,
    }),
    // The callbacks read the live values through the ref and the setters never change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  function ensureMeterEntry(id: string): MixerMeterEntry {
    let entry = meterRefs.current.get(id);
    if (!entry) {
      entry = {
        fillL: null,
        fillR: null,
        peakL: null,
        peakR: null,
        clipEl: null,
        hovered: false,
        hoverPeakLEl: null,
        hoverPeakREl: null,
        hoverRmsLEl: null,
        hoverRmsREl: null,
        hoverHoldEl: null,
        l: createMeterChannelState(),
        r: createMeterChannelState(),
      };
      meterRefs.current.set(id, entry);
    }
    return entry;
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
          {snapshot.strips.map((strip) => (
            <MixerTrackStrip
              key={strip.id}
              strip={strip}
              sendBuses={snapshot.sendBuses}
              soloInFront={soloInFront}
              api={api}
              sceneId={scene.id}
              writable={writable}
              selected={selectedId === strip.id}
            />
          ))}
        </div>

        {/* Sticky Right-Aligned Return Tracks & Master */}
        <div className={classes.rightDock}>
          <div className={classes.returnDock} data-testid="return-dock">
            {snapshot.returnBuses.map((rb, idx) => (
              <MixerReturnStrip
                key={rb.id}
                rb={rb}
                letter={String.fromCharCode(65 + idx)}
                audible={audibleMap.get(rb.id) ?? true}
                soloInFront={soloInFront}
                api={api}
                sceneId={scene.id}
                writable={writable}
                selected={selectedId === rb.id}
              />
            ))}
          </div>

          <div className={classes.masterDock}>
            <MixerMasterStrip
              masterGainDb={snapshot.masterGainDb}
              masterMute={snapshot.masterMute}
              masterInserts={sceneDataOf(scene)?.masterInserts ?? NO_INSERTS}
              returnCount={snapshot.returnBuses.length}
              api={api}
              sceneId={scene.id}
              writable={writable}
              selected={selectedId === MASTER_SELECTION_ID}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
