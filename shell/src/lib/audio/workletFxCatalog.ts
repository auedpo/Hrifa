/**
 * Maps `backend: 'worklet'` `InsertFxTypeId`s to their Vite `?worker&url` bundle URL and
 * `AudioWorkletProcessor` registration name (`W-116`).
 */
import type { InsertFxTypeId } from './insertFxRegistry';
import awDistortionUrl from './worklets/awDistortion.worklet.ts?worker&url';
import combResonatorUrl from './worklets/combResonator.worklet.ts?worker&url';
import consoleSatUrl from './worklets/consoleSat.worklet.ts?worker&url';
import creamCoatUrl from './worklets/creamCoat.worklet.ts?worker&url';
import galacticUrl from './worklets/galactic.worklet.ts?worker&url';
import granularCloudUrl from './worklets/granularCloud.worklet.ts?worker&url';
import ironOxide5Url from './worklets/ironOxide5.worklet.ts?worker&url';
import stereoAirUrl from './worklets/stereoAir.worklet.ts?worker&url';

export interface WorkletFxSpec {
  moduleKey: string;
  processorName: string;
  url: string;
}

const CATALOG: Partial<Record<InsertFxTypeId, WorkletFxSpec>> = {
  consoleSat: {
    moduleKey: 'hrifa-fx-console-sat',
    processorName: 'hrifa-console-sat-processor',
    url: consoleSatUrl,
  },
  stereoAir: {
    moduleKey: 'hrifa-fx-stereo-air',
    processorName: 'hrifa-stereo-air-processor',
    url: stereoAirUrl,
  },
  awDistortion: {
    moduleKey: 'hrifa-fx-aw-distortion',
    processorName: 'hrifa-aw-distortion-processor',
    url: awDistortionUrl,
  },
  galactic: {
    moduleKey: 'hrifa-fx-galactic',
    processorName: 'hrifa-galactic-processor',
    url: galacticUrl,
  },
  ironOxide5: {
    moduleKey: 'hrifa-fx-iron-oxide5',
    processorName: 'hrifa-iron-oxide5-processor',
    url: ironOxide5Url,
  },
  creamCoat: {
    moduleKey: 'hrifa-fx-cream-coat',
    processorName: 'hrifa-cream-coat-processor',
    url: creamCoatUrl,
  },
  combResonator: {
    moduleKey: 'hrifa-fx-comb-resonator',
    processorName: 'hrifa-comb-resonator-processor',
    url: combResonatorUrl,
  },
  granularCloud: {
    moduleKey: 'hrifa-fx-granular-cloud',
    processorName: 'hrifa-granular-cloud-fx-processor',
    url: granularCloudUrl,
  },
};

export function getWorkletFxSpec(type: InsertFxTypeId): WorkletFxSpec | undefined {
  return CATALOG[type];
}
