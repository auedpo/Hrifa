import type { Gain } from 'tone';
import { volumePercentToGain } from '../audio';
import {
  addDuration,
  compareRational,
  musicalDurationToTicks,
  musicalPositionToSeconds,
  musicalPositionToTicks,
  rational,
  type Rational,
} from '../musicalTime';
import { defaultSoundSettings, type SoundSet } from '../sounds';
import {
  applyTransport,
  COUNT_IN_BUS,
  countInQuarterNotes,
  countInSeconds,
  defaultTransportSettings,
  METER_BUS,
  transportBusGain,
  type TransportSettings,
} from '../transport';
import { clampGain } from './audioGraph';
import { createPolySynthVoice, type Voice } from './channelVoiceFactory';
import { eventFrequencyHz } from './eventFrequency';
import { instrumentDefinition } from './instrumentRegistry';
import {
  createAbortError,
  isSecondsPlan,
  isSoundfontEvent,
  raceWithAbort,
  type SamplerHost,
  type SoundfontPlayback,
  type ToneModule,
} from './samplerHost';
import type {
  MusicalPerformanceEvent,
  MusicalPerformancePlan,
  PerformanceEvent,
  PlaybackRequest,
  PlaybackSession,
  SecondsPerformanceEvent,
} from './types';

/** When a session is stopped by hand, sampled voices fade over this long instead of being cut. */
export const STOP_FADE_SECONDS = 0.08;

export interface ActiveSession {
  id: string;
  sourceId: string;
  active: boolean;
  buses: Map<string, Gain>;
  instruments: Map<string, Voice>;
  timebaseKind: 'seconds' | 'musical';
  /** performance.now() when the material (not the count-in) starts sounding. */
  startedAtMs: number;
  /** True while this session holds the global transport in loop mode. */
  looping: boolean;
  /** Length of one pass in seconds when looping. */
  loopSeconds?: number;
  transportScheduleIds: number[];
  timer?: ReturnType<typeof globalThis.setTimeout>;
  onComplete?: () => void;
}

export interface SessionPlayerHost {
  ensureTone: () => Promise<ToneModule>;
  getTone: () => ToneModule | undefined;
  getChannelInput: (busId: string) => Gain;
  samplerHost: SamplerHost;
  pendingReleaseCleanups: Set<() => void>;
  onNotify: () => void;
}

function sessionId(sourceId: string): string {
  return `${sourceId}:${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`;
}

/**
 * Manages oneshot/musical `PlaybackSession` lifetimes, transport scheduling, SoundFont buffer
 * playback, and `AbortController` request cancellation (`ScaleExplorer`, fallback plans, `W-113`).
 */
export class SessionPlayer {
  private sessions = new Map<string, ActiveSession>();
  private pendingPlays = new Map<
    string,
    { controller: AbortController; timebaseKind: 'seconds' | 'musical' }
  >();
  private transport: TransportSettings = defaultTransportSettings;
  private metronomeSounds: SoundSet = defaultSoundSettings.metronome;

  constructor(private readonly host: SessionPlayerHost) {}

  get playing(): boolean {
    return this.sessions.size > 0;
  }

  clock(sourceId: string) {
    const session = [...this.sessions.values()].find(
      (candidate) => candidate.sourceId === sourceId
    );
    return session
      ? {
          startedAtMs: session.startedAtMs,
          ...(session.looping ? { loopSeconds: session.loopSeconds } : {}),
        }
      : undefined;
  }

  setTransport(settings: TransportSettings, metronomeSounds?: SoundSet) {
    this.transport = settings;
    this.metronomeSounds = metronomeSounds ?? this.metronomeSounds;
    this.sessions.forEach((session) =>
      [METER_BUS, COUNT_IN_BUS].forEach((busId) => {
        const gain = transportBusGain(busId, settings, volumePercentToGain);
        if (gain !== undefined) {
          this.setBusGain(session.id, busId, gain);
        }
      })
    );
  }

  async play(original: PlaybackRequest): Promise<PlaybackSession> {
    if (original.loop && original.plan.timebase.kind !== 'musical') {
      throw new Error('Looping requires a musical performance plan.');
    }
    const request: PlaybackRequest = original.followTransport
      ? {
          ...original,
          plan: applyTransport(original.plan, this.transport, this.metronomeSounds),
          busGains: {
            ...original.busGains,
            [METER_BUS]: transportBusGain(METER_BUS, this.transport, volumePercentToGain) ?? 1,
            [COUNT_IN_BUS]:
              transportBusGain(COUNT_IN_BUS, this.transport, volumePercentToGain) ?? 1,
          },
        }
      : original;
    this.stopSource(request.plan.sourceId);
    if (request.plan.timebase.kind === 'musical') {
      this.abortPendingMusical();
      [...this.sessions.values()]
        .filter((session) => session.timebaseKind === 'musical')
        .forEach((session) => this.finishSession(session.id, false));
    }
    const controller = new AbortController();
    this.pendingPlays.set(request.plan.sourceId, {
      controller,
      timebaseKind: request.plan.timebase.kind,
    });
    const { signal } = controller;
    let tone: ToneModule;
    let soundfonts: SoundfontPlayback[];
    try {
      tone = await raceWithAbort(this.host.ensureTone(), signal);
      if (signal.aborted) {
        throw createAbortError();
      }
      await this.host.samplerHost.loadSampledVoices(tone, request.plan, signal);
      if (signal.aborted) {
        throw createAbortError();
      }
      soundfonts = await this.host.samplerHost.renderSoundfontEvents(tone, request.plan, signal);
      if (signal.aborted) {
        throw createAbortError();
      }
    } finally {
      if (this.pendingPlays.get(request.plan.sourceId)?.controller === controller) {
        this.pendingPlays.delete(request.plan.sourceId);
      }
    }
    if (original.loop && soundfonts.length) {
      throw new Error('SoundFont voices cannot be used in a looping plan yet.');
    }
    const id = sessionId(request.plan.sourceId);
    const state: ActiveSession = {
      id,
      sourceId: request.plan.sourceId,
      active: true,
      buses: new Map(),
      instruments: new Map(),
      timebaseKind: request.plan.timebase.kind,
      looping: false,
      // Both timebases start 60 ms ahead (see the scheduling below).
      startedAtMs:
        performance.now() +
        60 +
        (original.followTransport ? countInSeconds(this.transport) * 1000 : 0),
      transportScheduleIds: [],
      onComplete: request.onComplete,
    };
    this.sessions.set(id, state);
    this.host.onNotify();

    const players = soundfonts.map((playback, index) =>
      this.addSoundfontPlayer(tone, state, playback, index, request.busGains)
    );
    if (isSecondsPlan(request.plan)) {
      const start = tone.now() + 0.06;
      players.forEach((player) => player.start(start));
      request.plan.events
        .filter((event) => !isSoundfontEvent(event))
        .sort((left, right) => left.atSeconds - right.atSeconds)
        .forEach((event) => this.scheduleSecondsEvent(tone, state, event, start, request.busGains));

      state.timer = globalThis.setTimeout(
        () => this.finishSession(id, true),
        (request.plan.durationSeconds + 0.3) * 1000
      );
    } else {
      // One pass is the caller's own plan length; applyTransport lengthens the scheduled plan with
      // count-in and click tails, which must not become part of the loop.
      const loop = original.loop
        ? {
            start: original.followTransport ? countInQuarterNotes(this.transport) : rational(0),
            length: (original.plan as MusicalPerformancePlan).duration.quarterNotes,
          }
        : undefined;
      const playable = {
        ...request.plan,
        events: request.plan.events.filter((event) => !isSoundfontEvent(event)),
      };
      this.scheduleMusicalPlan(tone, state, playable, request.busGains, loop, (baseTicks) =>
        players.forEach((player) => {
          const scheduleId = tone
            .getTransport()
            .schedule((time) => player.start(time), tone.Ticks(baseTicks));
          state.transportScheduleIds.push(scheduleId);
        })
      );
    }

    return {
      id,
      sourceId: state.sourceId,
      get active() {
        return state.active;
      },
      setBusGain: (busId, gain) => this.setBusGain(id, busId, gain),
      stop: () => this.finishSession(id, false),
    };
  }

  stopSource(sourceId: string) {
    this.abortPendingSource(sourceId);
    [...this.sessions.values()]
      .filter((session) => session.sourceId === sourceId)
      .forEach((session) => this.finishSession(session.id, false));
  }

  stopAll() {
    for (const [sourceId, pending] of Array.from(this.pendingPlays.entries())) {
      this.pendingPlays.delete(sourceId);
      pending.controller.abort();
    }
    [...this.sessions.keys()].forEach((id) => this.finishSession(id, false));
  }

  private abortPendingSource(sourceId: string) {
    const pending = this.pendingPlays.get(sourceId);
    if (pending) {
      this.pendingPlays.delete(sourceId);
      pending.controller.abort();
    }
  }

  private abortPendingMusical() {
    for (const [sourceId, pending] of Array.from(this.pendingPlays.entries())) {
      if (pending.timebaseKind === 'musical') {
        this.pendingPlays.delete(sourceId);
        pending.controller.abort();
      }
    }
  }

  /** Put a rendered SoundFont buffer on its bus. The session owns the player and its tail. */
  private addSoundfontPlayer(
    tone: ToneModule,
    session: ActiveSession,
    playback: SoundfontPlayback,
    index: number,
    initialGains: Record<string, number> | undefined
  ) {
    const bus = this.getBus(tone, session, playback.busId, initialGains?.[playback.busId] ?? 1);
    const player = new tone.Player(playback.buffer).connect(bus) as import('tone').Player;
    session.instruments.set(`soundfont:${index}`, {
      triggerAttackRelease: () => undefined,
      releaseAll: () => player.stop(),
      dispose: () => player.dispose(),
      // the rendered audio already holds the release tails; let a finished plan play them out
      tailSeconds: playback.seconds,
    });
    return player;
  }

  private scheduleSecondsEvent(
    tone: ToneModule,
    session: ActiveSession,
    event: SecondsPerformanceEvent,
    start: number,
    initialGains: Record<string, number> | undefined
  ) {
    const instrument = this.getInstrument(tone, session, event, initialGains);
    instrument.triggerAttackRelease(
      eventFrequencyHz(event),
      event.durationSeconds,
      start + event.atSeconds,
      clampGain(event.velocity)
    );
  }

  private scheduleMusicalPlan(
    tone: ToneModule,
    session: ActiveSession,
    plan: MusicalPerformancePlan,
    initialGains: Record<string, number> | undefined,
    loop?: { start: Rational; length: Rational },
    onBaseTicks?: (baseTicks: number) => void
  ) {
    if (compareRational(plan.duration.quarterNotes, rational(0)) <= 0) {
      throw new Error('A musical performance plan requires a positive duration.');
    }
    musicalPositionToSeconds(
      { quarterNotes: plan.duration.quarterNotes },
      plan.timebase.timeline.tempoMap
    );
    plan.events.forEach((event) => {
      if (compareRational(event.at.quarterNotes, rational(0)) < 0) {
        throw new Error(`${event.id} begins before the musical timeline origin.`);
      }
      if (compareRational(event.duration.quarterNotes, rational(0)) <= 0) {
        throw new Error(`${event.id} requires a positive musical duration.`);
      }
      if (
        compareRational(
          addDuration(event.at, event.duration).quarterNotes,
          plan.duration.quarterNotes
        ) > 0
      ) {
        throw new Error(`${event.id} extends beyond the performance-plan duration.`);
      }
    });
    const transport = tone.getTransport();
    const ppq = transport.PPQ;
    const baseTicks = transport.ticks + Math.max(1, ppq / 16);
    const tempoChanges = [...plan.timebase.timeline.tempoMap].sort(
      (left, right) => musicalPositionToTicks(left.at, ppq) - musicalPositionToTicks(right.at, ppq)
    );
    transport.bpm.value = tempoChanges[0].bpm;

    let loopStartTicks = 0;
    if (loop) {
      // Loop points are whole ticks so every pass restarts on the same tick; a pass length that is
      // not a whole number of ticks (a 7-tuplet at 960 PPQ) is rounded, drifting under half a tick.
      loopStartTicks = Math.round(
        baseTicks + musicalDurationToTicks({ quarterNotes: loop.start }, ppq)
      );
      const loopEndTicks =
        loopStartTicks + Math.round(musicalDurationToTicks({ quarterNotes: loop.length }, ppq));
      if (loopEndTicks <= loopStartTicks) {
        throw new Error('A looping plan requires a pass of at least one tick.');
      }
      // Tone reads a bare number as seconds, so ticks go in as "<n>i" notation.
      transport.loopStart = `${loopStartTicks}i`;
      transport.loopEnd = `${loopEndTicks}i`;
      transport.loop = true;
      session.looping = true;
      session.loopSeconds = musicalPositionToSeconds(
        { quarterNotes: loop.length },
        plan.timebase.timeline.tempoMap
      );
      if (tempoChanges.length > 1) {
        // Each pass starts at the plan's opening tempo, not wherever the last pass left it.
        const resetId = transport.schedule(
          (time) => transport.bpm.setValueAtTime(tempoChanges[0].bpm, time),
          tone.Ticks(loopStartTicks)
        );
        session.transportScheduleIds.push(resetId);
      }
    }

    tempoChanges.slice(1).forEach((change) => {
      const scheduleId = transport.schedule(
        (time) => transport.bpm.setValueAtTime(change.bpm, time),
        tone.Ticks(baseTicks + musicalPositionToTicks(change.at, ppq))
      );
      session.transportScheduleIds.push(scheduleId);
    });

    onBaseTicks?.(baseTicks);

    [...plan.events]
      .sort(
        (left, right) =>
          musicalPositionToTicks(left.at, ppq) - musicalPositionToTicks(right.at, ppq)
      )
      .forEach((event) =>
        this.scheduleMusicalEvent(tone, session, event, plan, baseTicks, ppq, initialGains)
      );

    if (!loop) {
      const completionId = transport.schedule(
        (time) => {
          void time;
          globalThis.setTimeout(() => this.finishSession(session.id, true), 0);
        },
        tone.Ticks(baseTicks + musicalDurationToTicks(plan.duration, ppq))
      );
      session.transportScheduleIds.push(completionId);
    }
    if (transport.state !== 'started') {
      transport.start(tone.now() + 0.06);
    }
  }

  private scheduleMusicalEvent(
    tone: ToneModule,
    session: ActiveSession,
    event: MusicalPerformanceEvent,
    plan: MusicalPerformancePlan,
    baseTicks: number,
    ppq: number,
    initialGains: Record<string, number> | undefined
  ) {
    const instrument = this.getInstrument(tone, session, event, initialGains);
    const end = addDuration(event.at, event.duration);
    const durationSeconds =
      musicalPositionToSeconds(end, plan.timebase.timeline.tempoMap) -
      musicalPositionToSeconds(event.at, plan.timebase.timeline.tempoMap);
    const scheduleId = tone
      .getTransport()
      .schedule(
        (time) =>
          instrument.triggerAttackRelease(
            eventFrequencyHz(event),
            durationSeconds,
            time,
            clampGain(event.velocity)
          ),
        tone.Ticks(baseTicks + musicalPositionToTicks(event.at, ppq))
      );
    session.transportScheduleIds.push(scheduleId);
  }

  private getInstrument(
    tone: ToneModule,
    session: ActiveSession,
    event: PerformanceEvent,
    initialGains: Record<string, number> | undefined
  ): Voice {
    const bus = this.getBus(tone, session, event.busId, initialGains?.[event.busId] ?? 1);
    const instrumentKey = `${event.busId}:${event.instrumentId}`;
    let instrument = session.instruments.get(instrumentKey);
    if (!instrument) {
      const definition = instrumentDefinition(event.instrumentId);
      if (definition.kind === 'sampled') {
        const entry = this.host.samplerHost.getSampledEntry(event.instrumentId);
        if (!entry) {
          throw new Error(`Sampled instrument ${event.instrumentId} was not loaded.`);
        }
        // Re-route the shared output to this session's bus. A tail still ringing from an earlier session keeps
        // sounding, now through this bus.
        const voice = this.host.samplerHost.createSampledVoice(entry, bus, false);
        session.instruments.set(instrumentKey, voice);
        return voice;
      }
      if (definition.kind === 'soundfont') {
        throw new Error('SoundFont notes are rendered ahead of time, not triggered on a voice.');
      }
      instrument = createPolySynthVoice(tone, definition, bus);
      session.instruments.set(instrumentKey, instrument);
    }
    return instrument;
  }

  private getBus(tone: ToneModule, session: ActiveSession, busId: string, initialGain: number) {
    let bus = session.buses.get(busId);
    if (!bus) {
      const channelInput = this.host.getChannelInput(busId);
      bus = new tone.Gain(clampGain(initialGain)).connect(channelInput);
      session.buses.set(busId, bus);
    }
    return bus;
  }

  private setBusGain(id: string, busId: string, gain: number) {
    const bus = this.sessions.get(id)?.buses.get(busId);
    if (!bus) {
      return;
    }
    bus.gain.rampTo(clampGain(gain), 0.008);
  }

  private finishSession(id: string, completed: boolean) {
    const session = this.sessions.get(id);
    if (!session) {
      return;
    }
    session.active = false;
    if (session.timer !== undefined) {
      globalThis.clearTimeout(session.timer);
    }
    const transport = this.host.getTone()?.getTransport();
    session.transportScheduleIds.forEach((scheduleId) => transport?.clear(scheduleId));
    if (session.looping && transport) {
      transport.loop = false;
    }
    // Synth voices are released and disposed at once. Sampled voices ring on: after a natural finish their
    // release tails get time to play out, and after a manual stop they fade quickly, instead of being cut.
    const ringing: Voice[] = [];
    session.instruments.forEach((instrument) => {
      if (instrument.tailSeconds === undefined) {
        instrument.releaseAll();
        instrument.dispose();
      } else {
        ringing.push(instrument);
      }
    });
    const buses = [...session.buses.values()];
    if (ringing.length === 0) {
      buses.forEach((bus) => bus.dispose());
    } else {
      if (!completed) {
        buses.forEach((bus) => bus.gain.rampTo(0, STOP_FADE_SECONDS));
      }
      const wait = completed
        ? Math.max(...ringing.map((voice) => voice.tailSeconds ?? 0))
        : STOP_FADE_SECONDS + 0.04;
      let tailTimer: ReturnType<typeof globalThis.setTimeout> | undefined;
      let tailDisposed = false;
      const cleanupSessionTail = () => {
        if (tailDisposed) {
          return;
        }
        tailDisposed = true;
        if (tailTimer !== undefined) {
          globalThis.clearTimeout(tailTimer);
          tailTimer = undefined;
        }
        this.host.pendingReleaseCleanups.delete(cleanupSessionTail);
        ringing.forEach((voice) => {
          voice.releaseAll();
          voice.dispose();
        });
        buses.forEach((bus) => bus.dispose());
      };
      this.host.pendingReleaseCleanups.add(cleanupSessionTail);
      tailTimer = globalThis.setTimeout(cleanupSessionTail, wait * 1000);
    }
    this.sessions.delete(id);
    if (completed) {
      session.onComplete?.();
    }
    this.host.onNotify();
  }
}
