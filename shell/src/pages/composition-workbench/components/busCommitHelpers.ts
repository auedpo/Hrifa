import type { InsertFxSlot, SendConfig, SynthPatch } from '../audio/audioSchema';
import type { StoredDataBlock } from '../dataBlocks/registry';
import {
  effectiveReturnBuses,
  setBusInserts,
  setBusSends,
  setTrackSynthPatch,
  toggleSceneSolo,
  updateReturnBus,
  type SceneOpResult,
} from '../scene/sceneOps';
import { collectionDataOf, sceneDataOf, trackDataOf } from '../scene/sceneTypes';

export function readBusInserts(list: readonly StoredDataBlock[], busId: string): InsertFxSlot[] {
  const block = list.find((b) => b.id === busId);
  if (!block) {
    return [];
  }
  return trackDataOf(block)?.inserts ?? collectionDataOf(block)?.inserts ?? [];
}

export function readBusSends(list: readonly StoredDataBlock[], busId: string): SendConfig[] {
  const block = list.find((b) => b.id === busId);
  if (!block) {
    return [];
  }
  return trackDataOf(block)?.sends ?? collectionDataOf(block)?.sends ?? [];
}

export function readBusSolo(list: readonly StoredDataBlock[], busId: string): boolean {
  const block = list.find((b) => b.id === busId);
  if (!block) {
    return false;
  }
  return Boolean(trackDataOf(block)?.solo ?? collectionDataOf(block)?.solo);
}

export function readTrackSynthPatch(
  list: readonly StoredDataBlock[],
  busId: string,
  fallback: SynthPatch
): SynthPatch {
  const block = list.find((b) => b.id === busId);
  if (!block) {
    return fallback;
  }
  return trackDataOf(block)?.synthPatch ?? fallback;
}

export function readReturnInserts(
  list: readonly StoredDataBlock[],
  sceneId: string,
  returnId: string
): InsertFxSlot[] {
  const sceneBlock = list.find((b) => b.id === sceneId);
  if (!sceneBlock) {
    return [];
  }
  const sceneData = sceneDataOf(sceneBlock);
  if (!sceneData) {
    return [];
  }
  return effectiveReturnBuses(sceneData).find((r) => r.id === returnId)?.inserts ?? [];
}

export function updateBusInsertsInList(
  list: readonly StoredDataBlock[],
  busId: string,
  updater: (current: InsertFxSlot[]) => InsertFxSlot[]
): SceneOpResult {
  return setBusInserts(list, busId, updater(readBusInserts(list, busId)));
}

export function updateReturnInsertsInList(
  list: readonly StoredDataBlock[],
  sceneId: string,
  returnId: string,
  updater: (current: InsertFxSlot[]) => InsertFxSlot[]
): SceneOpResult {
  return updateReturnBus(list, sceneId, returnId, {
    inserts: updater(readReturnInserts(list, sceneId, returnId)),
  });
}

export function updateBusSendsInList(
  list: readonly StoredDataBlock[],
  busId: string,
  updater: (current: SendConfig[]) => SendConfig[]
): SceneOpResult {
  return setBusSends(list, busId, updater(readBusSends(list, busId)));
}

export function updateTrackSynthPatchInList(
  list: readonly StoredDataBlock[],
  busId: string,
  fallback: SynthPatch,
  updater: (current: SynthPatch) => SynthPatch
): SceneOpResult {
  return setTrackSynthPatch(list, busId, updater(readTrackSynthPatch(list, busId, fallback)));
}

export function handleSceneSoloClick(opts: {
  sceneId: string;
  busId: string;
  currentSolo: boolean;
  modifiers: { additive: boolean; soloInFront: boolean };
  soloInFrontEnabled: boolean;
  setSoloInFront: (next: boolean) => void;
  commit: (fn: (list: readonly StoredDataBlock[]) => SceneOpResult) => void;
}): void {
  if (opts.modifiers.soloInFront) {
    const nextSif = !opts.soloInFrontEnabled;
    opts.setSoloInFront(nextSif);
    if (nextSif && !opts.currentSolo) {
      opts.commit((list) => toggleSceneSolo(list, opts.sceneId, opts.busId, { additive: false }));
    }
    return;
  }
  opts.commit((list) =>
    toggleSceneSolo(list, opts.sceneId, opts.busId, { additive: opts.modifiers.additive })
  );
}

/** Whether any Track or Collection in the list has its Solo pressed (the only time Solo in front is drawn). */
export function anySoloPressed(blocks: readonly StoredDataBlock[]): boolean {
  return blocks.some((block) => Boolean(trackDataOf(block)?.solo ?? collectionDataOf(block)?.solo));
}
