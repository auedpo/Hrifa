import type { Convolver, Gain, Limiter, Meter, Panner } from 'tone';
import { makeImpulse, DEFAULT_WET_MIX } from '../../../lib/audio/reverb';
import { safeRampParam } from '../../../lib/audio/safeParam';
import { MAX_LINEAR_GAIN, dbToLinearGain, type InsertFxSlot } from './audioSchema';
import { createInsertFxSync, type InsertFxInstance } from './insertFxFactory';
import { applyInsertDiffs, routeInsertSlotParam, sameInsertStructure } from './insertSlotDiffs';
import {
  MASTER_BUS_ID,
  PREVIEW_BUS_ID,
  type ChannelConfig,
  type ChannelParamPath,
  type GroupBusConfig,
} from './types';

type ToneModule = typeof import('tone');

const DEFAULT_RAMP_SECONDS = 0.008;
const CLICK_GUARD_SECONDS = 0.012;

export function clampGain(gain: number): number {
  if (!Number.isFinite(gain)) {
    return 0;
  }
  return Math.max(0, Math.min(MAX_LINEAR_GAIN, gain));
}

export function clampPan(pan: number): number {
  if (!Number.isFinite(pan)) {
    return 0;
  }
  return Math.max(-1, Math.min(1, pan));
}

const defaultChannelConfig = (): ChannelConfig => ({
  instrumentId: 'preview.triangle',
  groupId: null,
  gain: 1,
  pan: 0,
  muted: false,
  solo: false,
});

const defaultGroupConfig = (): GroupBusConfig => ({
  parentGroupId: null,
  gain: 1,
  pan: 0,
  muted: false,
  solo: false,
});

interface SendState {
  level: number;
  preFader: boolean;
  lastAppliedGain?: number;
}

interface BusNodes {
  input: Gain;
  panner?: Panner;
  gain: Gain;
  meter?: Meter;
  sendNodes: Map<string, Gain>;
  insertInstances: InsertFxInstance[];
}

interface ChannelStripRecord {
  id: string;
  config: ChannelConfig;
  inserts: InsertFxSlot[];
  sends: Map<string, SendState>;
  lastAppliedGain?: number;
  nodes?: BusNodes;
}

interface GroupBusRecord {
  id: string;
  config: GroupBusConfig;
  inserts: InsertFxSlot[];
  sends: Map<string, SendState>;
  lastAppliedGain?: number;
  nodes?: BusNodes;
}

interface ReverbSendNodes {
  input: Gain;
  wetGain: Gain;
  convolver?: Convolver;
}

function setParamValue(param: unknown, value: number, rampSeconds: number, atAudioTime?: number) {
  safeRampParam(param, value, { rampSeconds, atAudioTime });
}

interface RawAudioParamLike {
  cancelScheduledValues?: (t: number) => void;
  setValueAtTime?: (v: number, t: number) => void;
}

function clickGuardZero(param: unknown, now: number | undefined): void {
  if (!param || typeof param !== 'object') {
    return;
  }
  const obj = param as { _param?: unknown } & RawAudioParamLike;
  const raw = (obj._param ?? obj) as RawAudioParamLike;
  const t = typeof now === 'number' && Number.isFinite(now) ? now : 0;
  try {
    raw.cancelScheduledValues?.(t);
    raw.setValueAtTime?.(0, t);
  } catch {
    // Ignore on minimal mocks without AudioParam automation methods.
  }
}

function connectNodes(tone: ToneModule, from: unknown, to: unknown): void {
  const toneConnect = (tone as unknown as { connect?: (a: unknown, b: unknown) => void }).connect;
  if (typeof toneConnect === 'function') {
    toneConnect(from, to);
    return;
  }
  const src = from as { connect?: (dest: unknown) => void } | undefined;
  src?.connect?.(to);
}

function readMeterStereoDb(meter: Meter | undefined): [number, number] {
  if (!meter || typeof meter.getValue !== 'function') {
    return [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  }
  const raw = meter.getValue() as number | number[];
  if (Array.isArray(raw)) {
    const l = raw.length > 0 && Number.isFinite(raw[0]) ? raw[0] : Number.NEGATIVE_INFINITY;
    const rSrc = raw.length > 1 ? raw[1] : raw[0];
    const r = Number.isFinite(rSrc) ? rSrc : Number.NEGATIVE_INFINITY;
    return [l, r];
  }
  const scalar = Number.isFinite(raw) ? raw : Number.NEGATIVE_INFINITY;
  return [scalar, scalar];
}

function readMeterDb(meter: Meter | undefined): number {
  const [l, r] = readMeterStereoDb(meter);
  return Math.max(l, r);
}

function disposeBusNodes(nodes: BusNodes | undefined) {
  if (!nodes) {
    return;
  }
  nodes.insertInstances.forEach((ins) => ins.dispose());
  nodes.insertInstances.length = 0;
  nodes.input.dispose();
  nodes.panner?.dispose();
  nodes.gain.dispose();
  nodes.meter?.dispose();
  nodes.sendNodes.forEach((sendGain) => sendGain.dispose());
  nodes.sendNodes.clear();
}

/**
 * Persistent DAW-style audio bus hierarchy:
 * - Track ChannelStrip (input -> InsertFx[] -> Panner -> Gain + Meter) -> optional nested GroupBus(es)
 *   -> Master input (sum) -> Master InsertFx[] -> Master Gain (fader + Mute)
 *   -> Safety Limiter(-1) + Meter -> Destination
 * - Shared Convolution Reverb send bus (`send:reverb`)
 * - Dedicated Preview bus (`PREVIEW_BUS_ID`) -> Master input
 */
export class PersistentAudioGraph {
  private tone?: ToneModule;
  private masterInput?: Gain;
  private masterGain?: Gain;
  private masterLimiter?: Limiter;
  private masterMeter?: Meter;
  private masterGainDb: number | null = 0;
  private masterMuted = false;
  private masterInserts: InsertFxSlot[] = [];
  private masterInsertInstances: InsertFxInstance[] = [];
  private soloInFront = false;
  private soloInFrontDimDb = -18;
  private reverbPreset: 'dry' | 'room' | 'hall' = 'dry';
  private appliedReverbPreset: 'dry' | 'room' | 'hall' | null = null;
  private reverbMix = DEFAULT_WET_MIX;
  private reverbNodes?: ReverbSendNodes;
  private channels = new Map<string, ChannelStripRecord>();
  private groups = new Map<string, GroupBusRecord>();

  constructor() {
    this.ensureChannelRecord(PREVIEW_BUS_ID);
  }

  get attached(): boolean {
    return this.tone !== undefined && this.masterGain !== undefined;
  }

  attach(tone: ToneModule): void {
    if (this.tone === tone && this.masterGain) {
      return;
    }
    this.tone = tone;
    const initialMasterLinear = this.masterMuted ? 0 : dbToLinearGain(this.masterGainDb);
    this.masterInput = new tone.Gain(1);
    this.masterGain = new tone.Gain(clampGain(initialMasterLinear));
    if (typeof tone.Limiter === 'function') {
      this.masterLimiter = new tone.Limiter(-1).toDestination() as Limiter;
    } else {
      this.masterLimiter = undefined;
    }
    const meterCtor = (
      tone as unknown as { Meter?: new (opts?: { channelCount?: number }) => Meter }
    ).Meter;
    if (typeof meterCtor === 'function') {
      this.masterMeter = new meterCtor({ channelCount: 2 });
      if (this.masterLimiter) {
        connectNodes(tone, this.masterLimiter, this.masterMeter);
      }
    }
    if (this.masterLimiter) {
      connectNodes(tone, this.masterGain, this.masterLimiter);
    } else {
      this.masterGain.toDestination();
      if (this.masterMeter) {
        connectNodes(tone, this.masterGain, this.masterMeter);
      }
    }
    this.rewireMasterChain(false);
    this.setupReverbBus(tone);
    this.ensureChannelRecord(PREVIEW_BUS_ID);
    this.groups.forEach((group) => this.materializeGroupNodes(group));
    this.groups.forEach((group) => this.connectGroupOutput(group));
    this.channels.forEach((channel) => this.materializeChannelNodes(channel));
    this.channels.forEach((channel) => this.connectChannelOutput(channel));
    this.recomputeAllEffectiveGains(0);
  }

  getMasterGain(): Gain | undefined {
    return this.masterGain;
  }

  /** The master sum point: channels, groups and the reverb return feed this, before the FX. */
  getMasterInput(): Gain | undefined {
    return this.masterInput;
  }

  setMasterGainDb(gainDb: number | null, rampSeconds = DEFAULT_RAMP_SECONDS): void {
    this.masterGainDb = gainDb;
    this.applyMasterGain(rampSeconds);
  }

  setMasterMute(muted: boolean, rampSeconds = DEFAULT_RAMP_SECONDS): void {
    this.masterMuted = muted;
    this.applyMasterGain(rampSeconds);
  }

  /** The master bus's Insert FX: they run after the master sum, before the master fader and limiter. */
  setMasterInserts(inserts: InsertFxSlot[]): void {
    const prev = this.masterInserts;
    const next = inserts.map((s) => ({ ...s, params: { ...s.params } }));
    this.masterInserts = next;
    if (!this.tone || !this.masterGain) {
      return;
    }
    if (sameInsertStructure(prev, next) && this.masterInsertInstances.length === next.length) {
      applyInsertDiffs(
        { insertInstances: this.masterInsertInstances },
        prev,
        next,
        DEFAULT_RAMP_SECONDS
      );
    } else {
      this.rewireMasterChain(true);
    }
  }

  setReverbPreset(preset: 'dry' | 'room' | 'hall', mix?: number): void {
    this.reverbPreset = preset;
    if (mix !== undefined && Number.isFinite(mix)) {
      this.reverbMix = Math.max(0, Math.min(1, mix));
    }
    if (this.tone && this.reverbNodes) {
      this.applyReverbState(this.tone, this.reverbNodes);
    }
  }

  getChannelMeterDb(busId: string): number {
    const target = this.groups.get(busId) ?? this.channels.get(busId);
    return readMeterDb(target?.nodes?.meter);
  }

  getMasterMeterDb(): number {
    return readMeterDb(this.masterMeter);
  }

  getChannelMeterStereoDb(busId: string): [number, number] {
    const target = this.groups.get(busId) ?? this.channels.get(busId);
    return readMeterStereoDb(target?.nodes?.meter);
  }

  getMasterMeterStereoDb(): [number, number] {
    return readMeterStereoDb(this.masterMeter);
  }

  getChannelConfig(busId: string): ChannelConfig {
    return { ...(this.channels.get(busId)?.config ?? defaultChannelConfig()) };
  }

  getGroupConfig(groupId: string): GroupBusConfig | undefined {
    const group = this.groups.get(groupId);
    return group ? { ...group.config } : undefined;
  }

  hasChannel(busId: string): boolean {
    return this.channels.has(busId);
  }

  getChannelIds(): string[] {
    return Array.from(this.channels.keys());
  }

  hasGroup(groupId: string): boolean {
    return this.groups.has(groupId);
  }

  getChannelInput(busId: string): Gain {
    const channel = this.ensureChannelRecord(busId);
    if (!channel.nodes) {
      throw new Error(`Audio graph is not attached; cannot access channel ${busId}.`);
    }
    return channel.nodes.input;
  }

  getGroupInput(groupId: string): Gain {
    const group = this.ensureGroupRecord(groupId);
    if (!group.nodes) {
      throw new Error(`Audio graph is not attached; cannot access group bus ${groupId}.`);
    }
    return group.nodes.input;
  }

  configureChannel(busId: string, patch: Partial<ChannelConfig>): void {
    const record = this.ensureChannelRecord(busId);
    const prev = record.config;
    const prevGroupId = prev.groupId;
    const nextGroupId = patch.groupId === undefined ? prevGroupId : patch.groupId;
    if (nextGroupId !== null && !this.groups.has(nextGroupId)) {
      this.ensureGroupRecord(nextGroupId);
    }
    const nextGain = clampGain(patch.gain ?? prev.gain);
    const nextPan = clampPan(patch.pan ?? prev.pan);
    const nextMuted = patch.muted ?? prev.muted;
    const nextSolo = patch.solo ?? prev.solo;
    record.config = {
      ...prev,
      ...patch,
      gain: nextGain,
      pan: nextPan,
      groupId: nextGroupId,
    };
    if (record.nodes && nextGroupId !== prevGroupId) {
      this.connectChannelOutput(record, true);
    }
    if (nextPan !== prev.pan) {
      this.applyBusPan(record.nodes, nextPan, DEFAULT_RAMP_SECONDS);
    }
    if (
      nextGain !== prev.gain ||
      nextMuted !== prev.muted ||
      nextSolo !== prev.solo ||
      nextGroupId !== prevGroupId
    ) {
      this.recomputeAllEffectiveGains(DEFAULT_RAMP_SECONDS);
    }
  }

  setChannelInserts(busId: string, inserts: InsertFxSlot[]): void {
    const record = this.ensureChannelRecord(busId);
    const prev = record.inserts;
    const next = inserts.map((s) => ({ ...s, params: { ...s.params } }));
    record.inserts = next;
    if (!record.nodes) {
      return;
    }
    if (sameInsertStructure(prev, next) && record.nodes.insertInstances.length === next.length) {
      applyInsertDiffs(record.nodes, prev, next, DEFAULT_RAMP_SECONDS);
    } else {
      this.rebuildInsertChain(record.nodes, next, true);
    }
  }

  setGroupInserts(groupId: string, inserts: InsertFxSlot[]): void {
    const record = this.ensureGroupRecord(groupId);
    const prev = record.inserts;
    const next = inserts.map((s) => ({ ...s, params: { ...s.params } }));
    record.inserts = next;
    if (!record.nodes) {
      return;
    }
    if (sameInsertStructure(prev, next) && record.nodes.insertInstances.length === next.length) {
      applyInsertDiffs(record.nodes, prev, next, DEFAULT_RAMP_SECONDS);
    } else {
      this.rebuildInsertChain(record.nodes, next, true);
    }
  }

  removeChannel(busId: string): void {
    if (busId === PREVIEW_BUS_ID) {
      return;
    }
    const record = this.channels.get(busId);
    if (!record) {
      return;
    }
    disposeBusNodes(record.nodes);
    this.channels.delete(busId);
    this.recomputeAllEffectiveGains(DEFAULT_RAMP_SECONDS);
  }

  configureGroupBus(groupId: string, patch: Partial<GroupBusConfig>): void {
    const record = this.ensureGroupRecord(groupId);
    const prev = record.config;
    const prevParentId = prev.parentGroupId;
    let nextParentId = patch.parentGroupId === undefined ? prevParentId : patch.parentGroupId;
    if (nextParentId !== null) {
      if (!this.groups.has(nextParentId)) {
        this.ensureGroupRecord(nextParentId);
      }
      if (this.wouldCreateCycle(groupId, nextParentId)) {
        nextParentId = prevParentId;
      }
    }
    const nextGain = clampGain(patch.gain ?? prev.gain);
    const nextPan = clampPan(patch.pan ?? prev.pan);
    const nextMuted = patch.muted ?? prev.muted;
    const nextSolo = patch.solo ?? prev.solo;
    const nextIsReturn = Boolean(patch.isReturn ?? prev.isReturn);
    record.config = {
      ...prev,
      ...patch,
      gain: nextGain,
      pan: nextPan,
      parentGroupId: nextParentId,
      isReturn: nextIsReturn,
    };
    if (record.nodes && nextParentId !== prevParentId) {
      this.connectGroupOutput(record, true);
    }
    if (nextPan !== prev.pan) {
      this.applyBusPan(record.nodes, nextPan, DEFAULT_RAMP_SECONDS);
    }
    if (
      nextGain !== prev.gain ||
      nextMuted !== prev.muted ||
      nextSolo !== prev.solo ||
      nextParentId !== prevParentId ||
      nextIsReturn !== Boolean(prev.isReturn)
    ) {
      this.recomputeAllEffectiveGains(DEFAULT_RAMP_SECONDS);
    }
  }

  removeGroupBus(groupId: string): void {
    const record = this.groups.get(groupId);
    if (!record) {
      return;
    }
    const fallbackParentId = record.config.parentGroupId;
    this.groups.forEach((childGroup) => {
      if (childGroup.id !== groupId && childGroup.config.parentGroupId === groupId) {
        childGroup.config.parentGroupId = fallbackParentId;
        this.connectGroupOutput(childGroup, true);
      }
    });
    this.channels.forEach((channel) => {
      if (channel.config.groupId === groupId) {
        channel.config.groupId = fallbackParentId;
        this.connectChannelOutput(channel, true);
      }
    });
    disposeBusNodes(record.nodes);
    this.groups.delete(groupId);
    this.recomputeAllEffectiveGains(DEFAULT_RAMP_SECONDS);
  }

  clickGuardChannelInput(busId: string): void {
    const record = this.channels.get(busId);
    if (!record?.nodes || !this.tone) {
      return;
    }
    clickGuardZero(record.nodes.input.gain, this.tone.now?.());
    setParamValue(record.nodes.input.gain, 1, CLICK_GUARD_SECONDS);
  }

  setParam(
    busId: string,
    paramPath: ChannelParamPath,
    value: number | boolean,
    rampSeconds = DEFAULT_RAMP_SECONDS,
    atAudioTime?: number
  ): void {
    if (busId === MASTER_BUS_ID && paramPath.startsWith('insert:')) {
      routeInsertSlotParam(
        this.masterInserts,
        this.masterInsertInstances,
        paramPath,
        value,
        rampSeconds,
        atAudioTime
      );
      return;
    }
    const target: ChannelStripRecord | GroupBusRecord =
      this.groups.get(busId) ?? this.channels.get(busId) ?? this.ensureChannelRecord(busId);

    if (paramPath === 'gain' && typeof value === 'number') {
      target.config.gain = clampGain(value);
      if (atAudioTime !== undefined) {
        target.lastAppliedGain = target.config.gain;
        setParamValue(target.nodes?.gain.gain, target.config.gain, rampSeconds, atAudioTime);
      } else {
        this.recomputeAllEffectiveGains(rampSeconds);
      }
      return;
    }
    if (paramPath === 'pan' && typeof value === 'number') {
      target.config.pan = clampPan(value);
      this.applyBusPan(target.nodes, target.config.pan, rampSeconds, atAudioTime);
      return;
    }
    if (paramPath === 'mute' && typeof value === 'boolean') {
      target.config.muted = value;
      this.recomputeAllEffectiveGains(rampSeconds);
      return;
    }
    if (paramPath === 'solo' && typeof value === 'boolean') {
      target.config.solo = value;
      this.recomputeAllEffectiveGains(rampSeconds);
      return;
    }
    if (paramPath.startsWith('send-pre:') && typeof value === 'boolean') {
      const sendId = paramPath.slice(9);
      const existing = target.sends.get(sendId);
      const state: SendState = {
        level: existing?.level ?? 0,
        preFader: value,
        lastAppliedGain: existing?.lastAppliedGain,
      };
      target.sends.set(sendId, state);
      this.recomputeSendForBus(target, sendId, state, rampSeconds);
      return;
    }
    if (paramPath.startsWith('send:') && typeof value === 'number') {
      const sendId = paramPath.slice(5);
      const level = clampGain(value);
      const existing = target.sends.get(sendId);
      const state: SendState = {
        level,
        preFader: existing?.preFader ?? false,
        lastAppliedGain: existing?.lastAppliedGain,
      };
      target.sends.set(sendId, state);
      if (atAudioTime !== undefined) {
        state.lastAppliedGain = level;
        this.applySendNodeGain(target, sendId, level, rampSeconds, atAudioTime);
      } else {
        this.recomputeSendForBus(target, sendId, state, rampSeconds);
      }
      return;
    }
    if (paramPath.startsWith('insert:')) {
      const rest = paramPath.slice(7);
      const sep = rest.indexOf(':');
      if (sep <= 0) {
        return;
      }
      const slotId = rest.slice(0, sep);
      const paramKey = rest.slice(sep + 1);
      const slot = target.inserts.find((s) => s.id === slotId);
      if (slot) {
        if (paramKey === 'enabled' && typeof value === 'boolean') {
          slot.enabled = value;
        } else if (typeof value === 'number') {
          slot.params[paramKey] = value;
        }
      }
      const instance = target.nodes?.insertInstances.find((ins) => ins.id === slotId);
      if (!instance) {
        return;
      }
      if (paramKey === 'enabled' && typeof value === 'boolean') {
        instance.setEnabled(value, rampSeconds);
      } else if (typeof value === 'number') {
        instance.setParam(paramKey, value, rampSeconds, atAudioTime);
      }
    }
  }

  getSendLevel(busId: string, sendId: string): number {
    const target = this.groups.get(busId) ?? this.channels.get(busId);
    return target?.sends.get(sendId)?.level ?? 0;
  }

  dispose(): void {
    this.channels.forEach((channel) => disposeBusNodes(channel.nodes));
    this.channels.clear();
    this.groups.forEach((group) => disposeBusNodes(group.nodes));
    this.groups.clear();
    if (this.reverbNodes) {
      this.reverbNodes.input.dispose();
      this.reverbNodes.wetGain.dispose();
      this.reverbNodes.convolver?.dispose();
      this.reverbNodes = undefined;
      this.appliedReverbPreset = null;
    }
    this.masterMeter?.dispose();
    this.masterMeter = undefined;
    this.masterInsertInstances.forEach((ins) => ins.dispose());
    this.masterInsertInstances = [];
    this.masterInput?.dispose();
    this.masterInput = undefined;
    this.masterGain?.dispose();
    this.masterGain = undefined;
    this.masterLimiter?.dispose();
    this.masterLimiter = undefined;
    this.tone = undefined;
  }

  /** Master input -> master inserts -> Master Gain (the master -> limiter link is made once in attach). */
  private rewireMasterChain(isLiveRebuild: boolean): void {
    const tone = this.tone;
    const master = this.masterGain;
    const masterInput = this.masterInput;
    if (!tone || !master || !masterInput) {
      return;
    }
    // Build every next instance before touching the live graph so a bad FX throws atomically.
    const next: InsertFxInstance[] = [];
    try {
      for (const slot of this.masterInserts) {
        next.push(createInsertFxSync(tone, slot));
      }
    } catch (error) {
      next.forEach((ins) => ins.dispose());
      throw error;
    }
    if (isLiveRebuild) {
      clickGuardZero(master.gain, tone.now?.());
    }
    masterInput.disconnect();
    this.masterInsertInstances.forEach((ins) => ins.dispose());
    this.masterInsertInstances = next;
    let head: unknown = masterInput;
    for (const instance of next) {
      connectNodes(tone, head, instance.input);
      head = instance.output;
    }
    connectNodes(tone, head, master);
    if (isLiveRebuild) {
      this.applyMasterGain(CLICK_GUARD_SECONDS);
    }
  }

  private applyMasterGain(rampSeconds: number): void {
    if (!this.masterGain) {
      return;
    }
    const linear = this.masterMuted ? 0 : clampGain(dbToLinearGain(this.masterGainDb));
    setParamValue(this.masterGain.gain, linear, rampSeconds);
  }

  private setupReverbBus(tone: ToneModule): void {
    if (!this.masterInput) {
      return;
    }
    const input = new tone.Gain(1);
    const wetGain = new tone.Gain(0);
    const convCtor = (tone as unknown as { Convolver?: new () => Convolver }).Convolver;
    let convolver: Convolver | undefined;
    if (typeof convCtor === 'function') {
      convolver = new convCtor();
      connectNodes(tone, input, convolver);
      connectNodes(tone, convolver, wetGain);
    } else {
      connectNodes(tone, input, wetGain);
    }
    connectNodes(tone, wetGain, this.masterInput);
    this.reverbNodes = { input, wetGain, convolver };
    this.appliedReverbPreset = null;
    this.applyReverbState(tone, this.reverbNodes);
  }

  private applyReverbState(tone: ToneModule, nodes: ReverbSendNodes): void {
    if (this.reverbPreset === 'dry') {
      this.appliedReverbPreset = 'dry';
      setParamValue(nodes.wetGain.gain, 0, DEFAULT_RAMP_SECONDS);
      return;
    }
    if (nodes.convolver && this.appliedReverbPreset !== this.reverbPreset) {
      clickGuardZero(nodes.wetGain.gain, tone.now?.());
      try {
        const ctx = tone.getContext();
        const sampleRate = ctx?.sampleRate ?? 48000;
        const channels = makeImpulse(this.reverbPreset, sampleRate);
        const audioBuf = ctx?.rawContext?.createBuffer?.(2, channels[0].length, sampleRate);
        if (audioBuf) {
          audioBuf.getChannelData(0).set(channels[0]);
          audioBuf.getChannelData(1).set(channels[1]);
          (nodes.convolver as unknown as { buffer: AudioBuffer }).buffer = audioBuf;
        }
      } catch {
        // Minimal fake contexts without createBuffer stay silent on convolver buffer assignment.
      }
      this.appliedReverbPreset = this.reverbPreset;
    }
    setParamValue(nodes.wetGain.gain, this.reverbMix, DEFAULT_RAMP_SECONDS);
  }

  private ensureChannelRecord(busId: string): ChannelStripRecord {
    let record = this.channels.get(busId);
    if (!record) {
      record = {
        id: busId,
        config: defaultChannelConfig(),
        inserts: [],
        sends: new Map(),
      };
      this.channels.set(busId, record);
      if (this.attached) {
        this.materializeChannelNodes(record);
        this.connectChannelOutput(record);
        this.recomputeAllEffectiveGains(0);
      }
    }
    return record;
  }

  private ensureGroupRecord(groupId: string): GroupBusRecord {
    let record = this.groups.get(groupId);
    if (!record) {
      record = {
        id: groupId,
        config: defaultGroupConfig(),
        inserts: [],
        sends: new Map(),
      };
      this.groups.set(groupId, record);
      if (this.attached) {
        this.materializeGroupNodes(record);
        this.connectGroupOutput(record);
        this.recomputeAllEffectiveGains(0);
      }
    }
    return record;
  }

  private createBusNodes(
    panValue: number,
    initialGain: number,
    inserts: InsertFxSlot[]
  ): BusNodes | undefined {
    if (!this.tone) {
      return undefined;
    }
    const input = new this.tone.Gain(1);
    const gain = new this.tone.Gain(clampGain(initialGain));
    let panner: Panner | undefined;
    if (typeof this.tone.Panner === 'function') {
      panner = new this.tone.Panner(clampPan(panValue)) as Panner;
      panner.connect(gain);
    }
    const meterCtor = (
      this.tone as unknown as { Meter?: new (opts?: { channelCount?: number }) => Meter }
    ).Meter;
    let meter: Meter | undefined;
    if (typeof meterCtor === 'function') {
      meter = new meterCtor({ channelCount: 2 });
      connectNodes(this.tone, gain, meter);
    }
    const nodes: BusNodes = {
      input,
      panner,
      gain,
      meter,
      sendNodes: new Map(),
      insertInstances: [],
    };
    this.rebuildInsertChain(nodes, inserts);
    return nodes;
  }

  private rebuildInsertChain(
    nodes: BusNodes,
    inserts: InsertFxSlot[],
    isLiveRebuild = false
  ): void {
    if (!this.tone) {
      return;
    }
    const tone = this.tone;
    // Construct every next insert instance before disturbing the live graph so a bad FX throws atomically.
    const nextInstances: InsertFxInstance[] = [];
    try {
      for (const slot of inserts) {
        nextInstances.push(createInsertFxSync(tone, slot));
      }
    } catch (error) {
      nextInstances.forEach((ins) => ins.dispose());
      throw error;
    }

    if (isLiveRebuild) {
      clickGuardZero(nodes.input.gain, tone.now?.());
    }
    nodes.input.disconnect();
    nodes.insertInstances.forEach((ins) => ins.dispose());
    nodes.insertInstances.length = 0;

    let head: unknown = nodes.input;
    const target = nodes.panner ?? nodes.gain;
    if (nextInstances.length === 0) {
      connectNodes(tone, nodes.input, target);
    } else {
      for (const instance of nextInstances) {
        nodes.insertInstances.push(instance);
        connectNodes(tone, head, instance.input);
        head = instance.output;
      }
      connectNodes(tone, head, target);
    }
    if (!nodes.panner && nodes.sendNodes.size > 0) {
      nodes.sendNodes.forEach((sendGain) => connectNodes(tone, head, sendGain));
    }

    if (isLiveRebuild) {
      setParamValue(nodes.input.gain, 1, CLICK_GUARD_SECONDS);
    }
  }

  private materializeChannelNodes(record: ChannelStripRecord): void {
    if (record.nodes || !this.tone) {
      return;
    }
    record.nodes = this.createBusNodes(record.config.pan, record.config.gain, record.inserts);
    record.lastAppliedGain = clampGain(record.config.gain);
    record.sends.forEach((state, sendId) => {
      state.lastAppliedGain = undefined;
      this.recomputeSendForBus(record, sendId, state, 0);
    });
  }

  private materializeGroupNodes(record: GroupBusRecord): void {
    if (record.nodes || !this.tone) {
      return;
    }
    record.nodes = this.createBusNodes(record.config.pan, record.config.gain, record.inserts);
    record.lastAppliedGain = clampGain(record.config.gain);
    record.sends.forEach((state, sendId) => {
      state.lastAppliedGain = undefined;
      this.recomputeSendForBus(record, sendId, state, 0);
    });
    this.connectPendingSendsToGroup(record);
  }

  private connectPendingSendsToGroup(group: GroupBusRecord): void {
    if (!group.nodes || !this.tone) {
      return;
    }
    const reconnect = (target: ChannelStripRecord | GroupBusRecord) => {
      const sendGain = target.nodes?.sendNodes.get(group.id) as
        | { disconnect?: () => void }
        | undefined;
      if (sendGain && group.nodes && this.tone) {
        sendGain.disconnect?.();
        connectNodes(this.tone, sendGain, group.nodes.input);
      }
    };
    this.channels.forEach(reconnect);
    this.groups.forEach(reconnect);
  }

  private connectChannelOutput(record: ChannelStripRecord, isReparent = false): void {
    if (!record.nodes || !this.masterInput) {
      return;
    }
    if (isReparent) {
      clickGuardZero(record.nodes.gain.gain, this.tone?.now?.());
    }
    record.nodes.gain.disconnect();
    if (record.nodes.meter && this.tone) {
      connectNodes(this.tone, record.nodes.gain, record.nodes.meter);
    }
    const targetGroup =
      record.config.groupId !== null ? this.groups.get(record.config.groupId) : undefined;
    if (targetGroup?.nodes) {
      record.nodes.gain.connect(targetGroup.nodes.input);
    } else {
      record.nodes.gain.connect(this.masterInput);
    }
  }

  private connectGroupOutput(record: GroupBusRecord, isReparent = false): void {
    if (!record.nodes || !this.masterInput) {
      return;
    }
    if (isReparent) {
      clickGuardZero(record.nodes.gain.gain, this.tone?.now?.());
    }
    record.nodes.gain.disconnect();
    if (record.nodes.meter && this.tone) {
      connectNodes(this.tone, record.nodes.gain, record.nodes.meter);
    }
    const parent =
      record.config.parentGroupId !== null
        ? this.groups.get(record.config.parentGroupId)
        : undefined;
    if (parent?.nodes) {
      record.nodes.gain.connect(parent.nodes.input);
    } else {
      record.nodes.gain.connect(this.masterInput);
    }
  }

  private wouldCreateCycle(groupId: string, candidateParentId: string): boolean {
    let cursor: string | null = candidateParentId;
    const visited = new Set<string>();
    while (cursor !== null) {
      if (cursor === groupId || visited.has(cursor)) {
        return true;
      }
      visited.add(cursor);
      cursor = this.groups.get(cursor)?.config.parentGroupId ?? null;
    }
    return false;
  }

  private hasTrackOrGroupSolo(): boolean {
    for (const channel of this.channels.values()) {
      if (channel.id !== PREVIEW_BUS_ID && channel.config.solo) {
        return true;
      }
    }
    for (const group of this.groups.values()) {
      if (!group.config.isReturn && group.config.solo) {
        return true;
      }
    }
    return false;
  }

  private hasReturnSolo(): boolean {
    for (const group of this.groups.values()) {
      if (group.config.isReturn && group.config.solo) {
        return true;
      }
    }
    return false;
  }

  private hasSoloAncestor(groupId: string | null): boolean {
    let cursor = groupId;
    const visited = new Set<string>();
    while (cursor !== null) {
      if (visited.has(cursor)) {
        return false;
      }
      visited.add(cursor);
      const group = this.groups.get(cursor);
      if (!group) {
        return false;
      }
      if (!group.config.isReturn && group.config.solo) {
        return true;
      }
      cursor = group.config.parentGroupId;
    }
    return false;
  }

  private hasSoloDescendant(groupId: string, visited = new Set<string>()): boolean {
    if (visited.has(groupId)) {
      return false;
    }
    visited.add(groupId);
    for (const channel of this.channels.values()) {
      if (
        channel.id !== PREVIEW_BUS_ID &&
        channel.config.groupId === groupId &&
        channel.config.solo
      ) {
        return true;
      }
    }
    for (const group of this.groups.values()) {
      if (group.config.parentGroupId === groupId && !group.config.isReturn) {
        if (group.config.solo || this.hasSoloDescendant(group.id, visited)) {
          return true;
        }
      }
    }
    return false;
  }

  private isChannelSoloAudible(channel: ChannelStripRecord, anySolo: boolean): boolean {
    if (channel.id === PREVIEW_BUS_ID || !anySolo) {
      return true;
    }
    return channel.config.solo || this.hasSoloAncestor(channel.config.groupId);
  }

  private isGroupSoloAudible(group: GroupBusRecord, anySolo: boolean): boolean {
    if (!anySolo) {
      return true;
    }
    return (
      group.config.solo ||
      this.hasSoloAncestor(group.config.parentGroupId) ||
      this.hasSoloDescendant(group.id) ||
      this.receivesFromSoloAudible(group.id, new Set())
    );
  }

  /**
   * True when a send into `groupId` comes from a source that the solo rule keeps audible, so a track
   * that is a send target passes what it receives from a soloed track (its own clips are judged on their
   * own channel).
   */
  private receivesFromSoloAudible(groupId: string, visited: Set<string>): boolean {
    const check = (owner: ChannelStripRecord | GroupBusRecord, isGroup: boolean): boolean => {
      if (owner.id === PREVIEW_BUS_ID || visited.has(owner.id) || owner.config.muted) {
        return false;
      }
      const state = owner.sends.get(groupId);
      if (!state || state.level <= 0) {
        return false;
      }
      visited.add(owner.id);
      if (isGroup) {
        const group = owner as GroupBusRecord;
        return (
          group.config.solo ||
          this.hasSoloAncestor(group.config.parentGroupId) ||
          this.hasSoloDescendant(group.id) ||
          this.receivesFromSoloAudible(group.id, visited)
        );
      }
      return this.isChannelSoloAudible(owner as ChannelStripRecord, true);
    };
    for (const channel of this.channels.values()) {
      if (check(channel, false)) {
        return true;
      }
    }
    for (const group of this.groups.values()) {
      if (check(group, true)) {
        return true;
      }
    }
    return false;
  }

  private isSendAudible(
    target: ChannelStripRecord | GroupBusRecord,
    anyTrackOrGroupSolo: boolean
  ): boolean {
    if (target.config.muted) {
      return false;
    }
    if ('instrumentId' in target.config) {
      return this.isChannelSoloAudible(target as ChannelStripRecord, anyTrackOrGroupSolo);
    }
    return this.isGroupSoloAudible(target as GroupBusRecord, anyTrackOrGroupSolo);
  }

  private computeSendEffectiveGain(
    target: ChannelStripRecord | GroupBusRecord,
    state: SendState,
    anyTrackOrGroupSolo: boolean
  ): number {
    if (!this.isSendAudible(target, anyTrackOrGroupSolo)) {
      return 0;
    }
    return state.preFader
      ? clampGain(state.level)
      : clampGain(state.level * clampGain(target.config.gain));
  }

  private setGainIfChanged(
    record: { lastAppliedGain?: number; nodes?: BusNodes },
    nextGain: number,
    rampSeconds: number
  ): void {
    if (
      record.lastAppliedGain !== undefined &&
      Math.abs(record.lastAppliedGain - nextGain) <= 1e-6
    ) {
      return;
    }
    record.lastAppliedGain = nextGain;
    setParamValue(record.nodes?.gain.gain, nextGain, rampSeconds);
  }

  setSoloInFront(enabled: boolean, dimDb = -18, rampSeconds = DEFAULT_RAMP_SECONDS): void {
    const clampedDim = Number.isFinite(dimDb) ? Math.max(-48, Math.min(0, dimDb)) : -18;
    if (this.soloInFront === enabled && this.soloInFrontDimDb === clampedDim) {
      return;
    }
    this.soloInFront = enabled;
    this.soloInFrontDimDb = clampedDim;
    this.recomputeAllEffectiveGains(rampSeconds);
  }

  /** The own-clips channel of a return track that is soloed plays (return solo works like today). */
  private isSoloedReturnClipChannel(channel: ChannelStripRecord): boolean {
    const parent =
      channel.config.groupId !== null ? this.groups.get(channel.config.groupId) : undefined;
    return (
      parent !== undefined &&
      parent.id === channel.id &&
      parent.config.isReturn === true &&
      parent.config.solo
    );
  }

  private recomputeAllEffectiveGains(rampSeconds: number): void {
    const anyTrackOrGroupSolo = this.hasTrackOrGroupSolo();
    const anyReturnSolo = this.hasReturnSolo();
    const pureReturnSolo = anyReturnSolo && !anyTrackOrGroupSolo;
    const soloDimScale = this.soloInFront ? dbToLinearGain(this.soloInFrontDimDb) : 0;

    this.groups.forEach((group) => {
      let effective: number;
      if (group.config.isReturn) {
        if (group.config.muted) {
          effective = 0;
        } else if (anyReturnSolo && !group.config.solo) {
          effective = clampGain(group.config.gain * soloDimScale);
        } else {
          effective = clampGain(group.config.gain);
        }
      } else if (group.config.muted) {
        effective = 0;
      } else if (pureReturnSolo || !this.isGroupSoloAudible(group, anyTrackOrGroupSolo)) {
        effective = clampGain(group.config.gain * soloDimScale);
      } else {
        effective = clampGain(group.config.gain);
      }
      this.setGainIfChanged(group, effective, rampSeconds);
      group.sends.forEach((state, sendId) => {
        const sendEffective = this.computeSendEffectiveGain(group, state, anyTrackOrGroupSolo);
        this.applySendEffectiveGain(group, sendId, state, sendEffective, rampSeconds);
      });
    });

    this.channels.forEach((channel) => {
      const isPreview = channel.id === PREVIEW_BUS_ID;
      let effective: number;
      if (channel.config.muted) {
        effective = 0;
      } else if (this.isSoloedReturnClipChannel(channel)) {
        effective = clampGain(channel.config.gain);
      } else if (
        (!isPreview && pureReturnSolo) ||
        !this.isChannelSoloAudible(channel, anyTrackOrGroupSolo)
      ) {
        effective = clampGain(channel.config.gain * soloDimScale);
      } else {
        effective = clampGain(channel.config.gain);
      }
      this.setGainIfChanged(channel, effective, rampSeconds);
      channel.sends.forEach((state, sendId) => {
        const sendEffective = this.computeSendEffectiveGain(channel, state, anyTrackOrGroupSolo);
        this.applySendEffectiveGain(channel, sendId, state, sendEffective, rampSeconds);
      });
    });
  }

  private recomputeSendForBus(
    target: ChannelStripRecord | GroupBusRecord,
    sendId: string,
    state: SendState,
    rampSeconds: number
  ): void {
    const anyTrackOrGroupSolo = this.hasTrackOrGroupSolo();
    const effective = this.computeSendEffectiveGain(target, state, anyTrackOrGroupSolo);
    this.applySendEffectiveGain(target, sendId, state, effective, rampSeconds);
  }

  private applyBusPan(
    nodes: BusNodes | undefined,
    pan: number,
    rampSeconds: number,
    atAudioTime?: number
  ): void {
    if (!nodes?.panner) {
      return;
    }
    setParamValue(nodes.panner.pan, clampPan(pan), rampSeconds, atAudioTime);
  }

  private applySendEffectiveGain(
    target: ChannelStripRecord | GroupBusRecord,
    sendId: string,
    state: SendState,
    effective: number,
    rampSeconds: number
  ): void {
    if (!target.nodes || !this.tone) {
      return;
    }
    const existingNode = target.nodes.sendNodes.get(sendId);
    if (
      existingNode &&
      state.lastAppliedGain !== undefined &&
      Math.abs(state.lastAppliedGain - effective) <= 1e-6
    ) {
      return;
    }
    state.lastAppliedGain = effective;
    this.applySendNodeGain(target, sendId, effective, rampSeconds);
  }

  private applySendNodeGain(
    target: ChannelStripRecord | GroupBusRecord,
    sendId: string,
    level: number,
    rampSeconds: number,
    atAudioTime?: number
  ): void {
    if (!target.nodes || !this.tone) {
      return;
    }
    let sendGain = target.nodes.sendNodes.get(sendId);
    if (!sendGain) {
      sendGain = new this.tone.Gain(level);
      const sendTap =
        target.nodes.panner ??
        target.nodes.insertInstances[target.nodes.insertInstances.length - 1]?.output ??
        target.nodes.input;
      connectNodes(this.tone, sendTap, sendGain);
      const targetGroup = this.groups.get(sendId);
      if (targetGroup?.nodes) {
        connectNodes(this.tone, sendGain, targetGroup.nodes.input);
      } else if (sendId === 'reverb' && this.reverbNodes) {
        connectNodes(this.tone, sendGain, this.reverbNodes.input);
      }
      target.nodes.sendNodes.set(sendId, sendGain);
    } else {
      setParamValue(sendGain.gain, level, rampSeconds, atAudioTime);
    }
  }
}
