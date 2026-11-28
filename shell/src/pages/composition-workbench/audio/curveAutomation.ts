import type { TempoChange } from '../musicalTime';
import { quartersToSeconds } from './rollingScheduler';
import type { ChannelParamPath } from './types';

export interface AutomationPoint {
  atQuarters: number;
  value: number;
}

export interface AutomationLane {
  busId: string;
  paramPath: ChannelParamPath;
  points: readonly AutomationPoint[];
}

export interface AutomationRamp {
  busId: string;
  paramPath: ChannelParamPath;
  value: number;
  atAudioTime: number;
  rampSeconds: number;
}

/**
 * Evaluates piecewise-linear `points` at `quarters`.
 * Returns `undefined` when `points` is empty.
 */
export function evaluateCurveAt(
  points: readonly AutomationPoint[],
  quarters: number
): number | undefined {
  if (points.length === 0) {
    return undefined;
  }
  const sorted = [...points].sort((a, b) => a.atQuarters - b.atQuarters);
  if (quarters <= sorted[0].atQuarters) {
    return sorted[0].value;
  }
  const last = sorted[sorted.length - 1];
  if (quarters >= last.atQuarters) {
    return last.value;
  }
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (quarters >= a.atQuarters && quarters <= b.atQuarters) {
      const span = b.atQuarters - a.atQuarters;
      if (span <= 0) {
        return b.value;
      }
      const t = (quarters - a.atQuarters) / span;
      return a.value + (b.value - a.value) * t;
    }
  }
  return last.value;
}

/**
 * Produces scheduled automation ramps for `[windowStartQ, windowEndQ)` in the rolling lookahead.
 * Emits the interpolated value at `windowStartQ` plus every breakpoint inside `(windowStartQ, windowEndQ)`
 * and the interpolated end value at `windowEndQ` when spanning a segment.
 */
export function collectAutomationRamps(
  lanes: readonly AutomationLane[],
  windowStartQ: number,
  windowEndQ: number,
  windowAudioStart: number,
  windowStartSec: number,
  tempoMap: readonly TempoChange[]
): AutomationRamp[] {
  if (windowEndQ <= windowStartQ || lanes.length === 0) {
    return [];
  }
  const ramps: AutomationRamp[] = [];
  for (const lane of lanes) {
    if (lane.points.length === 0) {
      continue;
    }
    const sorted = [...lane.points].sort((a, b) => a.atQuarters - b.atQuarters);
    const startVal = evaluateCurveAt(sorted, windowStartQ);
    if (startVal !== undefined) {
      ramps.push({
        busId: lane.busId,
        paramPath: lane.paramPath,
        value: startVal,
        atAudioTime: windowAudioStart,
        rampSeconds: 0.008,
      });
    }
    let prevTime = windowAudioStart;
    for (const pt of sorted) {
      if (pt.atQuarters <= windowStartQ || pt.atQuarters >= windowEndQ) {
        continue;
      }
      const ptSec = quartersToSeconds(pt.atQuarters, tempoMap);
      const ptAudio = windowAudioStart + (ptSec - windowStartSec);
      ramps.push({
        busId: lane.busId,
        paramPath: lane.paramPath,
        value: pt.value,
        atAudioTime: ptAudio,
        rampSeconds: Math.max(0.005, ptAudio - prevTime),
      });
      prevTime = ptAudio;
    }
    const endVal = evaluateCurveAt(sorted, windowEndQ);
    const endSec = quartersToSeconds(windowEndQ, tempoMap);
    const endAudio = windowAudioStart + (endSec - windowStartSec);
    if (endVal !== undefined && endAudio > prevTime) {
      ramps.push({
        busId: lane.busId,
        paramPath: lane.paramPath,
        value: endVal,
        atAudioTime: endAudio,
        rampSeconds: Math.max(0.005, endAudio - prevTime),
      });
    }
  }
  return ramps;
}
