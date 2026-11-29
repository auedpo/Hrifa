/**
 * Unified Offline WAV Bounce engine (`W-119`).
 *
 * Rebuilds the active Scene's exact `PersistentAudioGraph` (Master, Return Buses, nested Group
 * Buses, Inserts — both Tone and AudioWorklet — Sends, Mute/Solo/Solo-in-Front, and Curve
 * automation) on a temporary `Tone.OfflineContext` (`OfflineAudioContext`), pre-renders any
 * `sf2:` SoundFont tracks via `renderSoundfont`, schedules all Tone and Worklet synths, and
 * encodes the resulting stereo PCM to a 16-bit or 24-bit `.wav` `ArrayBuffer`.
 */
import {
  connectWorkletToDestination,
  encodeWavPcm,
  ensureWorkletModule,
  getWorkletFxSpec,
  getWorkletSynthSpec,
  isSoundfontVoice,
  renderSoundfont,
  resolveRawAudioContext,
  soundfontVoice,
  supportsAudioWorklet,
  withOfflineToneContext,
  type InsertFxSlot,
  type SoundfontNote,
  type WavBitDepth,
} from '../../../lib/audio';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { rationalToNumber } from '../musicalTime';
import { sceneDataOf, trackDataOf } from '../scene/sceneTypes';
import { syncSceneToAudioEngine } from '../scene/useSceneAudioSync';
import { clampGain, PersistentAudioGraph } from './audioGraph';
import {
  beginAudioLoad,
  recordAudioTelemetryEvent,
  updateAudioLoadProgress,
} from './audioTelemetryStore';
import { createPatchSynthVoice, createPolySynthVoice, type Voice } from './channelVoiceFactory';
import { collectAutomationRamps, type AutomationLane } from './curveAutomation';
import { eventFrequencyHz } from './eventFrequency';
import { instrumentDefinition } from './instrumentRegistry';
import { quartersToSeconds } from './rollingScheduler';
import type {
  AudioEngine,
  ChannelConfig,
  ChannelParamPath,
  GroupBusConfig,
  MusicalPerformanceEvent,
  MusicalPerformancePlan,
} from './types';

type ToneModule = typeof import('tone');

export interface OfflineBounceOptions {
  plan: MusicalPerformancePlan;
  blocks: readonly StoredDataBlock[];
  sceneId: string;
  automationLanes?: readonly AutomationLane[];
  sampleRate?: 44100 | 48000;
  bitDepth?: WavBitDepth;
  tailSeconds?: number;
  normalize?: boolean;
  rangeQuarters?: { start: number; end: number };
  soloInFront?: { enabled: boolean; dimDb: number };
  signal?: AbortSignal;
  onProgress?: (progress: number, phase: string) => void;
  loadTone?: () => Promise<ToneModule>;
}

export interface OfflineBounceResult {
  wavBuffer: ArrayBuffer;
  sampleRate: number;
  bitDepth: WavBitDepth;
  durationSeconds: number;
  frameCount: number;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('WAV export cancelled.', 'AbortError');
  }
}

function collectRequiredWorklets(
  blocks: readonly StoredDataBlock[],
  sceneId: string
): Array<{ moduleKey: string; url: string }> {
  const seen = new Map<string, string>();
  const addInserts = (inserts?: readonly InsertFxSlot[]) => {
    for (const slot of inserts ?? []) {
      const spec = getWorkletFxSpec(slot.type);
      if (spec) {
        seen.set(spec.moduleKey, spec.url);
      }
    }
  };
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const scene = sceneDataOf(byId.get(sceneId));
  for (const rb of scene?.returnBuses ?? []) {
    addInserts(rb.inserts);
  }
  for (const block of blocks) {
    const track = trackDataOf(block);
    if (!track) {
      continue;
    }
    addInserts(track.inserts);
    const kind = track.synthPatch?.kind;
    if (kind === 'modal' || kind === 'waveguide' || kind === 'granular') {
      const spec = getWorkletSynthSpec(kind);
      seen.set(spec.moduleKey, spec.url);
    }
  }
  return Array.from(seen.entries()).map(([moduleKey, url]) => ({ moduleKey, url }));
}

function createGraphEngineAdapter(graph: PersistentAudioGraph): Partial<AudioEngine> {
  return {
    configureChannel: (busId: string, config: Partial<ChannelConfig>) =>
      graph.configureChannel(busId, config),
    removeChannel: (busId: string) => graph.removeChannel(busId),
    configureGroupBus: (groupId: string, config: Partial<GroupBusConfig>) =>
      graph.configureGroupBus(groupId, config),
    removeGroupBus: (groupId: string) => graph.removeGroupBus(groupId),
    setMasterGainDb: (gainDb: number | null, rampSeconds?: number) =>
      graph.setMasterGainDb(gainDb, rampSeconds),
    setMasterMute: (muted: boolean, rampSeconds?: number) =>
      graph.setMasterMute(muted, rampSeconds),
    setSoloInFront: (enabled: boolean, dimDb?: number, rampSeconds?: number) =>
      graph.setSoloInFront(enabled, dimDb, rampSeconds),
    setChannelInserts: (busId: string, inserts: InsertFxSlot[]) =>
      graph.setChannelInserts(busId, inserts),
    setGroupInserts: (groupId: string, inserts: InsertFxSlot[]) =>
      graph.setGroupInserts(groupId, inserts),
    setChannelParam: (
      busId: string,
      paramPath: ChannelParamPath,
      value: number | boolean,
      rampSeconds?: number,
      atAudioTime?: number
    ) => graph.setParam(busId, paramPath, value, rampSeconds, atAudioTime),
  };
}

/**
 * Renders the active Scene offline into a stereo 16-bit or 24-bit PCM WAV buffer.
 */
export async function bounceSceneToWav(
  options: OfflineBounceOptions
): Promise<OfflineBounceResult> {
  const {
    plan,
    blocks,
    sceneId,
    automationLanes = [],
    sampleRate = 48000,
    bitDepth = 24,
    normalize = true,
    signal,
    onProgress,
  } = options;

  const tailSeconds = Math.max(0, Math.min(12, options.tailSeconds ?? 2.5));
  const tempoMap = plan.timebase.timeline.tempoMap;
  const planDurationQ = Math.max(0.25, rationalToNumber(plan.duration.quarterNotes));
  const startQ = Math.max(0, options.rangeQuarters?.start ?? 0);
  const endQ = Math.max(
    startQ + 0.25,
    Math.min(planDurationQ, options.rangeQuarters?.end ?? planDurationQ)
  );
  const startSec = quartersToSeconds(startQ, tempoMap);
  const endSec = quartersToSeconds(endQ, tempoMap);
  const totalDurationSec = Math.max(0.25, endSec - startSec + tailSeconds);

  const report = (p: number, phase: string) => {
    updateAudioLoadProgress('offline-wav-bounce', p);
    onProgress?.(p, phase);
  };

  const finishLoad = beginAudioLoad('offline-wav-bounce', 'Exporting WAV…', 0);
  const voicesToDispose: Voice[] = [];
  const graph = new PersistentAudioGraph();

  try {
    throwIfAborted(signal);
    report(0.08, 'Initializing offline audio context…');

    const tone = await (options.loadTone ?? (() => import('tone')))();
    throwIfAborted(signal);

    return await withOfflineToneContext(
      tone,
      2,
      totalDurationSec,
      sampleRate,
      async (offlineToneCtx) => {
        const rawCtx = resolveRawAudioContext(tone);
        const worklets = collectRequiredWorklets(blocks, sceneId);
        if (rawCtx && worklets.length > 0 && supportsAudioWorklet(rawCtx)) {
          report(0.18, `Loading ${worklets.length} DSP worklet(s)…`);
          await Promise.all(worklets.map((w) => ensureWorkletModule(rawCtx, w.moduleKey, w.url)));
          throwIfAborted(signal);
        }

        report(0.28, 'Building mixer & insert FX graph…');
        graph.attach(tone);
        const adapter = createGraphEngineAdapter(graph);
        syncSceneToAudioEngine(adapter, blocks, sceneId);
        if (options.soloInFront) {
          graph.setSoloInFront(options.soloInFront.enabled, options.soloInFront.dimDb, 0);
        }

        // Flush microtasks so async worklet insert FX finish mounting onto the OfflineAudioContext
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        throwIfAborted(signal);

        // Filter events into [startQ, endQ) and group by track busId
        const byBus = new Map<string, MusicalPerformanceEvent[]>();
        for (const ev of plan.events) {
          const evStartQ = rationalToNumber(ev.at.quarterNotes);
          if (evStartQ < startQ - 1e-9 || evStartQ >= endQ - 1e-9) {
            continue;
          }
          const busId = ev.busId ?? 'default';
          let list = byBus.get(busId);
          if (!list) {
            list = [];
            byBus.set(busId, list);
          }
          list.push(ev);
        }

        report(0.42, 'Scheduling tracks & pre-rendering SoundFonts…');
        for (const [busId, events] of byBus.entries()) {
          throwIfAborted(signal);
          const config = graph.getChannelConfig(busId);
          const channelInput = graph.getChannelInput(busId);
          const patch = config.synthPatch;
          const instrumentId =
            patch?.kind === 'preset'
              ? patch.instrumentId
              : (events[0]?.instrumentId ?? config.instrumentId);

          if (isSoundfontVoice(instrumentId)) {
            const sf = soundfontVoice(instrumentId);
            if (sf && rawCtx && typeof rawCtx.createBuffer === 'function') {
              const notes: SoundfontNote[] = events.map((ev) => {
                const evStartQ = rationalToNumber(ev.at.quarterNotes);
                const evDurQ = Math.min(
                  rationalToNumber(ev.duration.quarterNotes),
                  Math.max(0.02, endQ - evStartQ)
                );
                const evStartSec = quartersToSeconds(evStartQ, tempoMap) - startSec;
                const evEndSec = quartersToSeconds(evStartQ + evDurQ, tempoMap) - startSec;
                const baseHz = eventFrequencyHz({ pitch: ev.pitch });
                const detuneCents = ev.expression?.detuneCents;
                const hz =
                  detuneCents !== undefined && Number.isFinite(detuneCents)
                    ? baseHz * 2 ** (detuneCents / 1200)
                    : baseHz;
                return {
                  at: Math.max(0, evStartSec),
                  durationSeconds: Math.max(0.02, evEndSec - evStartSec),
                  midi: 69 + 12 * Math.log2(Math.max(16, hz) / 440),
                  velocity: clampGain(ev.velocity),
                  patch: sf.patch,
                };
              });
              const renderedSf = await renderSoundfont({
                bank: sf.bank,
                notes,
                sampleRate,
                signal,
              });
              if (renderedSf.left.length > 0) {
                const audioBuf = rawCtx.createBuffer(2, renderedSf.left.length, sampleRate);
                audioBuf.copyToChannel(new Float32Array(renderedSf.left), 0);
                audioBuf.copyToChannel(new Float32Array(renderedSf.right), 1);
                const src = rawCtx.createBufferSource();
                src.buffer = audioBuf;
                connectWorkletToDestination(
                  src as unknown as Parameters<typeof connectWorkletToDestination>[0],
                  channelInput
                );
                src.start(0);
              }
            }
            continue;
          }

          let voice: Voice | undefined;
          if (patch && patch.kind !== 'preset') {
            voice = createPatchSynthVoice(tone, patch, channelInput);
          } else {
            const def = instrumentDefinition(instrumentId);
            if (def.kind !== 'sampled' && def.kind !== 'soundfont') {
              voice = createPolySynthVoice(tone, def, channelInput);
            }
          }
          if (!voice) {
            continue;
          }
          voicesToDispose.push(voice);

          // Wait for async worklet / Csound WASM initialization before scheduling offline events
          if (voice.ready) {
            await voice.ready;
          }
          await Promise.resolve();
          await Promise.resolve();

          for (const ev of events) {
            const evStartQ = rationalToNumber(ev.at.quarterNotes);
            const evDurQ = Math.min(
              rationalToNumber(ev.duration.quarterNotes),
              Math.max(0.02, endQ - evStartQ)
            );
            const evStartSec = Math.max(0, quartersToSeconds(evStartQ, tempoMap) - startSec);
            const evEndSec = quartersToSeconds(evStartQ + evDurQ, tempoMap) - startSec;
            const durSec = Math.max(0.02, evEndSec - evStartSec);
            const baseHz = eventFrequencyHz({ pitch: ev.pitch });
            const detuneCents = ev.expression?.detuneCents;
            const hz =
              detuneCents !== undefined && Number.isFinite(detuneCents)
                ? baseHz * 2 ** (detuneCents / 1200)
                : baseHz;
            voice.triggerAttackRelease(hz, durSec, evStartSec, clampGain(ev.velocity));
          }
        }

        // Schedule curve automation ramps across the full bounce window
        if (automationLanes.length > 0) {
          report(0.56, 'Applying curve automation…');
          const ramps = collectAutomationRamps(
            automationLanes,
            startQ,
            endQ,
            0,
            startSec,
            tempoMap
          );
          for (const ramp of ramps) {
            graph.setParam(
              ramp.busId,
              ramp.paramPath,
              ramp.value,
              ramp.rampSeconds,
              ramp.atAudioTime
            );
          }
        }

        throwIfAborted(signal);
        report(0.65, `Rendering ${totalDurationSec.toFixed(1)} s of stereo audio…`);
        const rendered = await offlineToneCtx.render();
        throwIfAborted(signal);

        report(0.9, `Encoding ${bitDepth}-bit PCM WAV…`);
        const left = rendered.getChannelData(0);
        const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;
        const wavBuffer = encodeWavPcm([left, right], sampleRate, bitDepth, {
          normalize,
          dither: bitDepth === 16,
        });

        report(1, 'Done');
        return {
          wavBuffer,
          sampleRate,
          bitDepth,
          durationSeconds: totalDurationSec,
          frameCount: left.length,
        };
      }
    );
  } catch (err) {
    if (!(err instanceof DOMException && err.name === 'AbortError')) {
      recordAudioTelemetryEvent(
        'playback-error',
        'Offline WAV export failed',
        err instanceof Error ? err.message : String(err)
      );
    }
    throw err;
  } finally {
    for (const v of voicesToDispose) {
      try {
        v.dispose();
      } catch {
        // Ignore teardown errors on offline nodes.
      }
    }
    try {
      graph.dispose();
    } catch {
      // Ignore teardown errors on offline graph.
    }
    finishLoad();
  }
}
