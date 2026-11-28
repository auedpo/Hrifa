import type { Gain, Limiter, Panner } from 'tone';
import {
  PREVIEW_BUS_ID,
  type ChannelConfig,
  type ChannelParamPath,
  type GroupBusConfig,
} from './types';

type ToneModule = typeof import('tone');

const DEFAULT_RAMP_SECONDS = 0.008;

export function clampGain(gain: number): number {
  if (!Number.isFinite(gain)) {
    return 0;
  }
  return Math.max(0, Math.min(1, gain));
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

interface BusNodes {
  input: Gain;
  panner?: Panner;
  gain: Gain;
  sendNodes: Map<string, Gain>;
}

interface ChannelStripRecord {
  id: string;
  config: ChannelConfig;
  sends: Map<string, number>;
  nodes?: BusNodes;
}

interface GroupBusRecord {
  id: string;
  config: GroupBusConfig;
  sends: Map<string, number>;
  nodes?: BusNodes;
}

function setParamValue(
  param: { rampTo?: (value: number, time: number) => void; value?: number } | undefined,
  value: number,
  rampSeconds: number
) {
  if (!param) {
    return;
  }
  if (typeof param.rampTo === 'function') {
    param.rampTo(value, rampSeconds);
    return;
  }
  if ('value' in param) {
    param.value = value;
  }
}

function disposeBusNodes(nodes: BusNodes | undefined) {
  if (!nodes) {
    return;
  }
  nodes.input.dispose();
  nodes.panner?.dispose();
  nodes.gain.dispose();
  nodes.sendNodes.forEach((sendGain) => sendGain.dispose());
  nodes.sendNodes.clear();
}

/**
 * Persistent DAW-style audio bus hierarchy:
 * - Track ChannelStrip -> optional nested GroupBus(es) -> Master Gain -> Safety Limiter -> Destination
 * - Dedicated Preview bus (`PREVIEW_BUS_ID`) -> Master Gain -> Safety Limiter -> Destination
 *
 * Buses outlive Play/Stop sessions and are disposed only on explicit removal or engine disposal.
 */
export class PersistentAudioGraph {
  private tone?: ToneModule;
  private masterGain?: Gain;
  private masterLimiter?: Limiter;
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
    this.masterGain = new tone.Gain(1);
    if (typeof tone.Limiter === 'function') {
      this.masterLimiter = new tone.Limiter(-1).toDestination() as Limiter;
      this.masterGain.connect(this.masterLimiter);
    } else {
      this.masterLimiter = undefined;
      this.masterGain.toDestination();
    }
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
    const prevGroupId = record.config.groupId;
    const nextGroupId = patch.groupId === undefined ? prevGroupId : patch.groupId;
    if (nextGroupId !== null && !this.groups.has(nextGroupId)) {
      this.ensureGroupRecord(nextGroupId);
    }
    record.config = {
      ...record.config,
      ...patch,
      gain: clampGain(patch.gain ?? record.config.gain),
      pan: clampPan(patch.pan ?? record.config.pan),
      groupId: nextGroupId,
    };
    if (record.nodes && nextGroupId !== prevGroupId) {
      this.connectChannelOutput(record);
    }
    this.applyBusPan(record.nodes, record.config.pan, DEFAULT_RAMP_SECONDS);
    this.recomputeAllEffectiveGains(DEFAULT_RAMP_SECONDS);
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
    const prevParentId = record.config.parentGroupId;
    let nextParentId = patch.parentGroupId === undefined ? prevParentId : patch.parentGroupId;
    if (nextParentId !== null) {
      if (!this.groups.has(nextParentId)) {
        this.ensureGroupRecord(nextParentId);
      }
      if (this.wouldCreateCycle(groupId, nextParentId)) {
        nextParentId = prevParentId;
      }
    }
    record.config = {
      ...record.config,
      ...patch,
      gain: clampGain(patch.gain ?? record.config.gain),
      pan: clampPan(patch.pan ?? record.config.pan),
      parentGroupId: nextParentId,
    };
    if (record.nodes && nextParentId !== prevParentId) {
      this.connectGroupOutput(record);
    }
    this.applyBusPan(record.nodes, record.config.pan, DEFAULT_RAMP_SECONDS);
    this.recomputeAllEffectiveGains(DEFAULT_RAMP_SECONDS);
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
        this.connectGroupOutput(childGroup);
      }
    });
    this.channels.forEach((channel) => {
      if (channel.config.groupId === groupId) {
        channel.config.groupId = fallbackParentId;
        this.connectChannelOutput(channel);
      }
    });
    disposeBusNodes(record.nodes);
    this.groups.delete(groupId);
    this.recomputeAllEffectiveGains(DEFAULT_RAMP_SECONDS);
  }

  setParam(
    busId: string,
    paramPath: ChannelParamPath,
    value: number | boolean,
    rampSeconds = DEFAULT_RAMP_SECONDS
  ): void {
    const target: ChannelStripRecord | GroupBusRecord =
      this.channels.get(busId) ?? this.groups.get(busId) ?? this.ensureChannelRecord(busId);

    if (paramPath === 'gain' && typeof value === 'number') {
      target.config.gain = clampGain(value);
      this.recomputeAllEffectiveGains(rampSeconds);
      return;
    }
    if (paramPath === 'pan' && typeof value === 'number') {
      target.config.pan = clampPan(value);
      this.applyBusPan(target.nodes, target.config.pan, rampSeconds);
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
    if (paramPath.startsWith('send:') && typeof value === 'number') {
      const sendId = paramPath.slice(5);
      const level = clampGain(value);
      target.sends.set(sendId, level);
      this.applySendLevel(target, sendId, level, rampSeconds);
    }
  }

  getSendLevel(busId: string, sendId: string): number {
    const target = this.channels.get(busId) ?? this.groups.get(busId);
    return target?.sends.get(sendId) ?? 0;
  }

  dispose(): void {
    this.channels.forEach((channel) => disposeBusNodes(channel.nodes));
    this.channels.clear();
    this.groups.forEach((group) => disposeBusNodes(group.nodes));
    this.groups.clear();
    this.masterGain?.dispose();
    this.masterGain = undefined;
    this.masterLimiter?.dispose();
    this.masterLimiter = undefined;
    this.tone = undefined;
  }

  private ensureChannelRecord(busId: string): ChannelStripRecord {
    let record = this.channels.get(busId);
    if (!record) {
      record = {
        id: busId,
        config: defaultChannelConfig(),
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

  private createBusNodes(panValue: number, initialGain: number): BusNodes | undefined {
    if (!this.tone) {
      return undefined;
    }
    const input = new this.tone.Gain(1);
    const gain = new this.tone.Gain(clampGain(initialGain));
    let panner: Panner | undefined;
    if (typeof this.tone.Panner === 'function') {
      panner = new this.tone.Panner(clampPan(panValue)) as Panner;
      input.connect(panner);
      panner.connect(gain);
    } else {
      input.connect(gain);
    }
    return { input, panner, gain, sendNodes: new Map() };
  }

  private materializeChannelNodes(record: ChannelStripRecord): void {
    if (record.nodes || !this.tone) {
      return;
    }
    record.nodes = this.createBusNodes(record.config.pan, record.config.gain);
    record.sends.forEach((level, sendId) => this.applySendLevel(record, sendId, level, 0));
  }

  private materializeGroupNodes(record: GroupBusRecord): void {
    if (record.nodes || !this.tone) {
      return;
    }
    record.nodes = this.createBusNodes(record.config.pan, record.config.gain);
    record.sends.forEach((level, sendId) => this.applySendLevel(record, sendId, level, 0));
  }

  private connectChannelOutput(record: ChannelStripRecord): void {
    if (!record.nodes || !this.masterGain) {
      return;
    }
    record.nodes.gain.disconnect();
    const targetGroup =
      record.config.groupId !== null ? this.groups.get(record.config.groupId) : undefined;
    if (targetGroup?.nodes) {
      record.nodes.gain.connect(targetGroup.nodes.input);
    } else {
      record.nodes.gain.connect(this.masterGain);
    }
  }

  private connectGroupOutput(record: GroupBusRecord): void {
    if (!record.nodes || !this.masterGain) {
      return;
    }
    record.nodes.gain.disconnect();
    const parent =
      record.config.parentGroupId !== null
        ? this.groups.get(record.config.parentGroupId)
        : undefined;
    if (parent?.nodes) {
      record.nodes.gain.connect(parent.nodes.input);
    } else {
      record.nodes.gain.connect(this.masterGain);
    }
  }

  private wouldCreateCycle(groupId: string, candidateParentId: string): boolean {
    let cursor: string | null = candidateParentId;
    const visited = new Set<string>();
    while (cursor !== null) {
      if (cursor === groupId) {
        return true;
      }
      if (visited.has(cursor)) {
        return true;
      }
      visited.add(cursor);
      cursor = this.groups.get(cursor)?.config.parentGroupId ?? null;
    }
    return false;
  }

  private anySoloActive(): boolean {
    for (const channel of this.channels.values()) {
      if (channel.id !== PREVIEW_BUS_ID && channel.config.solo) {
        return true;
      }
    }
    for (const group of this.groups.values()) {
      if (group.config.solo) {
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
      if (group.config.solo) {
        return true;
      }
      cursor = group.config.parentGroupId;
    }
    return false;
  }

  private isChannelSoloAudible(channel: ChannelStripRecord, anySolo: boolean): boolean {
    if (channel.id === PREVIEW_BUS_ID || !anySolo) {
      return true;
    }
    return channel.config.solo || this.hasSoloAncestor(channel.config.groupId);
  }

  private recomputeAllEffectiveGains(rampSeconds: number): void {
    const anySolo = this.anySoloActive();
    this.groups.forEach((group) => {
      const effective = group.config.muted ? 0 : clampGain(group.config.gain);
      setParamValue(group.nodes?.gain.gain, effective, rampSeconds);
    });
    this.channels.forEach((channel) => {
      const effective =
        channel.config.muted || !this.isChannelSoloAudible(channel, anySolo)
          ? 0
          : clampGain(channel.config.gain);
      setParamValue(channel.nodes?.gain.gain, effective, rampSeconds);
    });
  }

  private applyBusPan(nodes: BusNodes | undefined, pan: number, rampSeconds: number): void {
    if (!nodes?.panner) {
      return;
    }
    setParamValue(nodes.panner.pan, clampPan(pan), rampSeconds);
  }

  private applySendLevel(
    target: ChannelStripRecord | GroupBusRecord,
    sendId: string,
    level: number,
    rampSeconds: number
  ): void {
    if (!target.nodes || !this.tone) {
      return;
    }
    let sendGain = target.nodes.sendNodes.get(sendId);
    if (!sendGain) {
      sendGain = new this.tone.Gain(level);
      target.nodes.input.connect(sendGain);
      target.nodes.sendNodes.set(sendId, sendGain);
    } else {
      setParamValue(sendGain.gain, level, rampSeconds);
    }
  }
}
