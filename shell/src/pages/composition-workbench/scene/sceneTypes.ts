import { markerColorNames, type MarkerColorName } from '../../../theme/markers';
import {
  TRACK_PALETTE_HUES,
  TRACK_PALETTE_STEPS,
  type TrackPaletteHue,
  type TrackPaletteStep,
} from '../../../theme/tokens';
import {
  createDefaultSubtractivePatch,
  validateGainDb,
  validateInsertFxList,
  validatePan,
  validateSendList,
  validateSynthPatch,
  type InsertFxSlot,
  type SendConfig,
  type SynthPatch,
} from '../audio/audioSchema';
import {
  DATA_BLOCK_SCHEMA_VERSION,
  registerDataBlockType,
  type BlankRequest,
  type Ref,
  type RecordBlock,
  type SlotRef,
  type StoredDataBlock,
} from '../dataBlocks/registry';
import { addRational, rational, type Rational } from '../musicalTime';

/**
 * The scene, object and collection record types (workbench O1; W-66). Records only: the data holds
 * references under stable slots, so users, unlink, remap and delete-blanking come from the registry.
 * Pure: no React, no storage. The evaluator (`evaluateScene.ts`) is what turns a scene into sound.
 */

export const SCENE_TYPE_ID = 'scene';
export const OBJECT_TYPE_ID = 'object';
export const COLLECTION_TYPE_ID = 'collection';
export const TRACK_TYPE_ID = 'track';

export type ObjectMapping = 'loop' | 'stretch' | 'one-shot';
export type RegisterMapping = 'show' | 'filter' | 'fold';

/**
 * A modifier on an object (O3, W-72). `type` is a registered modifier id (`scene/modifiers`),
 * `params` its settings, and `refs` its references to other data-blocks by slot name (a Pitch set
 * for Snap, Harmonize and Melodicize); a blank slot is null. The slot is the key
 * `modifier:<id>:<slot>` in the object's references, so a referenced block counts the object as a
 * user and a delete blanks just that slot (the modifier stays).
 */
export interface ModifierInstance {
  id: string;
  type: string;
  mute: boolean;
  params: Record<string, unknown>;
  refs: Record<string, Ref | null>;
}

const MODIFIER_SLOT_PREFIX = 'modifier:';
const modifierSlot = (modifierId: string, slot: string) =>
  `${MODIFIER_SLOT_PREFIX}${modifierId}:${slot}`;
export const SOURCE_OBJECT_SLOT = 'source-object';

export interface ReturnBusData {
  id: string;
  name: string;
  color?: TrackColor | null;
  gainDb?: number | null;
  pan?: number;
  mute?: boolean;
  solo?: boolean;
  inserts?: InsertFxSlot[];
  reverbPreset?: 'dry' | 'room' | 'hall';
}

export interface SceneData {
  rootCollectionRef: Ref | null;
  /** Reserved (validated as an array, nothing uses it yet). */
  markers: unknown[];
  masterGainDb?: number | null;
  masterMute?: boolean;
  /** Insert FX on the master bus, run before the master gain and limiter (absent = none). */
  masterInserts?: InsertFxSlot[];
  /** Set once the scene's returns are Track blocks (`isReturn`); the migration skips such a scene. */
  returnsAsTracks?: true;
}

export interface CollectionData {
  /** Objects or collections, each at most once. */
  memberRefs: Ref[];
  mute: boolean;
  solo?: boolean;
  gainDb?: number | null;
  pan?: number;
  inserts?: InsertFxSlot[];
  sends?: SendConfig[];
}

export type TrackColor =
  | MarkerColorName
  | TrackPaletteHue
  | `${TrackPaletteHue}:deep`
  | `${TrackPaletteHue}:soft`;

export const TRACK_COLORS = markerColorNames;
export const TRACK_COLOR_HUES = TRACK_PALETTE_HUES;
export const TRACK_COLOR_STEPS = TRACK_PALETTE_STEPS;

/** Builds the stored `TrackColor` token for a palette cell (Studio uses bare hue for back-compat). */
export function trackColorToken(hue: TrackPaletteHue, step: TrackPaletteStep): TrackColor {
  return step === 'studio' ? hue : `${hue}:${step}`;
}

/** Resolves a stored `TrackColor` to its CSS custom property (supports 11×3 stepped + legacy hues). */
export function trackColorCss(color: TrackColor | null | undefined): string | undefined {
  if (!color) {
    return undefined;
  }
  const [hue, step] = color.split(':');
  if ((TRACK_PALETTE_HUES as readonly string[]).includes(hue)) {
    return step === 'deep' || step === 'soft'
      ? `var(--track-${hue}-${step})`
      : `var(--track-${hue})`;
  }
  return `var(--mark-${color})`;
}

/** Resolves a stored `TrackColor` to its contrast-matched ink CSS custom property (WCAG 3 APCA |Lc| >= 54). */
export function trackColorInkCss(color: TrackColor | null | undefined): string | undefined {
  if (!color) {
    return undefined;
  }
  const [hue, step] = color.split(':');
  if ((TRACK_PALETTE_HUES as readonly string[]).includes(hue)) {
    return step === 'deep' || step === 'soft'
      ? `var(--track-${hue}-${step}-ink)`
      : `var(--track-${hue}-ink)`;
  }
  return 'var(--roll-note-colored-text)';
}

/** True when `value` is a supported 11×3 stepped track color or legacy marker hue name. */
export function isTrackColor(value: unknown): value is TrackColor {
  if (typeof value !== 'string') {
    return false;
  }
  if ((markerColorNames as readonly string[]).includes(value)) {
    return true;
  }
  const [hue, step, extra] = value.split(':');
  if (extra !== undefined || !(TRACK_PALETTE_HUES as readonly string[]).includes(hue)) {
    return false;
  }
  return step === undefined || step === 'deep' || step === 'soft';
}

/**
 * A Track (TK1a, W-82): one row of an Arranger inside a Collection. It stores its name (the block
 * name), mute, solo, gain/pan/patch/inserts/sends, and optional theme color (`null` for explicit
 * neutral, omitted for default palette); fold is per-viewer session state. A Track belongs to
 * exactly one Collection through that Collection's `memberRefs`; its contents are COMPUTED from
 * `ObjectData.trackRef`, never stored.
 */
export interface TrackData {
  mute: boolean;
  /** Theme hue name, null for explicit neutral, or undefined for automatic default palette. */
  color?: TrackColor | null;
  solo?: boolean;
  gainDb?: number | null;
  pan?: number;
  synthPatch?: SynthPatch;
  inserts?: InsertFxSlot[];
  sends?: SendConfig[];
  /** A return track: drawn below the other tracks and mixed beside Master. */
  isReturn?: boolean;
}

export interface ObjectData {
  /**
   * The Track this object sits on (W-82): the ONE truth of membership; a Track's contents are computed from
   * it. Null only for an object no Track holds, which the evaluator never reaches.
   */
  trackRef: Ref | null;
  /** The object this one is placed relative to, or null (a root-level object). */
  parentRef: Ref | null;
  /** `start` is relative to the parent's world start (or to the scene start with no parent). */
  timeSpan: { start: Rational; duration: Rational };
  /**
   * How far into the data (one cycle, after the modifier stack) the object's own start falls, in exact
   * quarter notes (O2d, W-74). Loop: the cycle grid is anchored `-offset` mod cycle length from the
   * start. One-shot: the first `offset` quarters are skipped (a negative offset is leading silence).
   * Stretch ignores it.
   */
  contentOffset: Rational;
  /** Stored and validated; applied by `registerMapping` (U7b). */
  registerSpan: { lowMc: number; highMc: number };
  /** What the register span does to notes outside it: show (nothing), filter (drop) or fold (move in). */
  registerMapping: RegisterMapping;
  primaryDataRef: Ref | null;
  mapping: ObjectMapping;
  modifiers: ModifierInstance[];
  mute: boolean;
  /**
   * Optional link to a Library Object (`trackRef: null`, `parentRef: null`, in no collection)
   * whose shared musical fields (`primaryDataRef`, `modifiers`, `registerSpan`, `registerMapping`,
   * `mapping`) this Alias inherits (W-121). One level only: a source must be a Library Object,
   * never another alias.
   */
  sourceObjectRef?: Ref | null;
}

export type SharedObjectFields = Pick<
  ObjectData,
  'primaryDataRef' | 'modifiers' | 'registerSpan' | 'registerMapping' | 'mapping'
>;

const MAPPINGS: readonly ObjectMapping[] = ['loop', 'stretch', 'one-shot'];
export const REGISTER_MAPPINGS: readonly RegisterMapping[] = ['show', 'filter', 'fold'];

function isRecordOf(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRef(value: unknown): value is Ref {
  return (
    isRecordOf(value) &&
    typeof value.id === 'string' &&
    value.id !== '' &&
    (value.version === undefined || typeof value.version === 'string')
  );
}

function isNullableRef(value: unknown): boolean {
  return value === null || isRef(value);
}

function isRationalValue(value: unknown): value is Rational {
  return (
    isRecordOf(value) &&
    Number.isSafeInteger(value.numerator) &&
    Number.isSafeInteger(value.denominator) &&
    (value.denominator as number) > 0
  );
}

function recordBlock(
  request: BlankRequest,
  typeId: string,
  data: SceneData | CollectionData | ObjectData | TrackData
): RecordBlock {
  return {
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id: request.id,
    typeId,
    name: request.name,
    createdAt: request.createdAt,
    payload: { kind: 'record', data },
  };
}

/** The data of a block of `typeId`, or null when it is another type or not a record. */
export function recordDataOf<T>(block: StoredDataBlock | undefined, typeId: string): T | null {
  return block !== undefined && block.typeId === typeId && block.payload.kind === 'record'
    ? (block.payload.data as T)
    : null;
}

export const sceneDataOf = (block: StoredDataBlock | undefined) =>
  recordDataOf<SceneData>(block, SCENE_TYPE_ID);
export const collectionDataOf = (block: StoredDataBlock | undefined) =>
  recordDataOf<CollectionData>(block, COLLECTION_TYPE_ID);
export const objectDataOf = (block: StoredDataBlock | undefined) =>
  recordDataOf<ObjectData>(block, OBJECT_TYPE_ID);
export const trackDataOf = (block: StoredDataBlock | undefined) =>
  recordDataOf<TrackData>(block, TRACK_TYPE_ID);

/** Deep-clones an object's modifier stack so copied or made-unique objects share no mutable state. */
export function cloneModifiers(modifiers: readonly ModifierInstance[]): ModifierInstance[] {
  return modifiers.map((modifier) => ({
    ...modifier,
    params:
      typeof structuredClone === 'function'
        ? structuredClone(modifier.params)
        : (JSON.parse(JSON.stringify(modifier.params)) as Record<string, unknown>),
    refs: Object.fromEntries(
      Object.entries(modifier.refs).map(([slot, ref]) => [slot, ref === null ? null : { ...ref }])
    ),
  }));
}

/** Copies the confirmed W-121 shared musical fields from a source ObjectData. */
export function copySharedObjectFields(source: ObjectData): SharedObjectFields {
  return {
    primaryDataRef: source.primaryDataRef === null ? null : { ...source.primaryDataRef },
    modifiers: cloneModifiers(source.modifiers),
    registerSpan: { ...source.registerSpan },
    registerMapping: source.registerMapping,
    mapping: source.mapping,
  };
}

/** True when `data` is an Alias linked to a Library Object via `sourceObjectRef`. */
export function isAliasObject(data: ObjectData | null | undefined): boolean {
  return data?.sourceObjectRef != null;
}

/**
 * True when `blockId` is a project-wide Library Object (W-121): an `ObjectData` record with
 * `trackRef: null`, `parentRef: null`, `sourceObjectRef` blank, and listed in no collection's
 * `memberRefs`.
 */
export function isLibraryObject(blocks: readonly StoredDataBlock[], blockId: string): boolean {
  const block = blocks.find((candidate) => candidate.id === blockId);
  const data = objectDataOf(block);
  if (!data || data.trackRef != null || data.parentRef !== null || data.sourceObjectRef != null) {
    return false;
  }
  for (const candidate of blocks) {
    const col = collectionDataOf(candidate);
    if (col && col.memberRefs.some((ref) => ref.id === blockId)) {
      return false;
    }
  }
  return true;
}

/** All Library Objects in `blocks`, in project order. */
export function libraryObjectsOf(blocks: readonly StoredDataBlock[]): StoredDataBlock[] {
  const memberIds = new Set<string>();
  for (const block of blocks) {
    const col = collectionDataOf(block);
    if (col) {
      for (const ref of col.memberRefs) {
        memberIds.add(ref.id);
      }
    }
  }
  return blocks.filter((block) => {
    const data = objectDataOf(block);
    return (
      data !== null &&
      data.trackRef == null &&
      data.parentRef === null &&
      data.sourceObjectRef == null &&
      !memberIds.has(block.id)
    );
  });
}

/**
 * Validates the one-level Alias invariant across project blocks (W-121): an alias cannot point to
 * itself, to a non-Object, to a placed Object, or to another Alias (no chains or cycles).
 */
export function validateAliasLink(
  blocks: readonly StoredDataBlock[],
  aliasId: string,
  sourceId: string
): string | null {
  if (aliasId === sourceId) {
    return 'An object cannot alias itself.';
  }
  const sourceBlock = blocks.find((candidate) => candidate.id === sourceId);
  const sourceData = objectDataOf(sourceBlock);
  if (!sourceData) {
    return 'An alias must point to an Object in the library.';
  }
  if (sourceData.sourceObjectRef != null) {
    return 'An alias cannot point to another alias (aliases are one level only).';
  }
  if (!isLibraryObject(blocks, sourceId)) {
    return 'An alias source must be a Library Object (not placed on a track or in a collection).';
  }
  if (blocks.some((block) => objectDataOf(block)?.sourceObjectRef?.id === aliasId)) {
    return 'This object has aliases of its own, so it cannot become an alias (aliases are one level only).';
  }
  return null;
}

/** Resolves an Object's effective shared fields (from its Library Object if aliased, else itself). */
export function resolvedObjectFields(
  object: ObjectData,
  byId: ReadonlyMap<string, StoredDataBlock>
): { effective: ObjectData; source: ObjectData | null; sourceBlock: StoredDataBlock | null } {
  const sourceId = object.sourceObjectRef?.id;
  if (!sourceId) {
    return { effective: object, source: null, sourceBlock: null };
  }
  const sourceBlock = byId.get(sourceId) ?? null;
  const source = objectDataOf(sourceBlock ?? undefined);
  // Enforce one-level resolution even on hand-edited JSON: ignore chains pointing at another alias.
  if (!source || source.sourceObjectRef != null) {
    return { effective: object, source: null, sourceBlock: null };
  }
  return {
    effective: {
      ...object,
      primaryDataRef: source.primaryDataRef,
      modifiers: source.modifiers,
      registerSpan: source.registerSpan,
      registerMapping: source.registerMapping,
      mapping: source.mapping,
    },
    source,
    sourceBlock,
  };
}

export const blankSceneData = (): SceneData => ({ rootCollectionRef: null, markers: [] });
export const blankCollectionData = (): CollectionData => ({ memberRefs: [], mute: false });
/** An Empty object: start 0, 4 quarters, the whole register, Loop, no data (it is silent). */
export const blankTrackData = (): TrackData => ({
  mute: false,
  synthPatch: createDefaultSubtractivePatch(),
});
export const blankObjectData = (): ObjectData => ({
  trackRef: null,
  parentRef: null,
  timeSpan: { start: rational(0), duration: rational(4) },
  contentOffset: rational(0),
  registerSpan: { lowMc: 0, highMc: 12700 },
  registerMapping: 'show',
  primaryDataRef: null,
  mapping: 'loop',
  modifiers: [],
  mute: false,
});

export const createBlankScene = (request: BlankRequest) =>
  recordBlock(request, SCENE_TYPE_ID, blankSceneData());
export const createBlankCollection = (request: BlankRequest) =>
  recordBlock(request, COLLECTION_TYPE_ID, blankCollectionData());
export const createBlankObject = (request: BlankRequest) =>
  recordBlock(request, OBJECT_TYPE_ID, blankObjectData());
export const createBlankTrack = (request: BlankRequest) =>
  recordBlock(request, TRACK_TYPE_ID, blankTrackData());

/**
 * The objects from `blockId` up through its parent refs, the block itself first, or null when the
 * parent chain is circular. A parent that is missing or not an object ends the chain (the reference is
 * blank or dangling: the object is then a root).
 */
export function objectChain(
  byId: ReadonlyMap<string, StoredDataBlock>,
  blockId: string
): { id: string; data: ObjectData }[] | null {
  const chain: { id: string; data: ObjectData }[] = [];
  const seen = new Set<string>();
  let currentId: string | null = blockId;
  while (currentId !== null) {
    if (seen.has(currentId)) {
      return null;
    }
    seen.add(currentId);
    const data = objectDataOf(byId.get(currentId));
    if (!data) {
      break;
    }
    chain.push({ id: currentId, data });
    currentId = data.parentRef?.id ?? null;
  }
  return chain;
}

/**
 * World start of a chain (sum of the relative starts). A parent is structure and the start reference
 * only: its end never limits a child (W-79).
 */
export function chainPlacement(chain: readonly { data: ObjectData }[]): {
  start: Rational;
} {
  let start = rational(0);
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    start = addRational(start, chain[index].data.timeSpan.start);
  }
  return { start };
}

/** The world start of an object (the parent chain's relative starts summed), or null when circular. */
export function objectWorldStart(
  blocks: readonly StoredDataBlock[],
  objectId: string
): Rational | null {
  const chain = objectChain(new Map(blocks.map((block) => [block.id, block])), objectId);
  return chain === null || chain.length === 0 ? null : chainPlacement(chain).start;
}

function validateSceneData(data: unknown): string | null {
  if (!isRecordOf(data) || !isNullableRef(data.rootCollectionRef) || !Array.isArray(data.markers)) {
    return 'A scene holds a root collection reference (or none) and a list of markers.';
  }
  const masterGainErr = validateGainDb(data.masterGainDb);
  if (masterGainErr) {
    return masterGainErr;
  }
  if (data.masterMute !== undefined && typeof data.masterMute !== 'boolean') {
    return 'Scene master mute must be a boolean.';
  }
  const masterInsertsErr = validateInsertFxList(data.masterInserts);
  if (masterInsertsErr) {
    return masterInsertsErr;
  }
  if (data.returnsAsTracks !== undefined && data.returnsAsTracks !== true) {
    return 'Scene returnsAsTracks must be true when present.';
  }
  return null;
}

function validateCollectionData(data: unknown): string | null {
  if (
    !isRecordOf(data) ||
    typeof data.mute !== 'boolean' ||
    !Array.isArray(data.memberRefs) ||
    !data.memberRefs.every(isRef)
  ) {
    return 'A collection holds a list of member references and a mute flag.';
  }
  if (data.solo !== undefined && typeof data.solo !== 'boolean') {
    return 'Collection solo must be a boolean.';
  }
  const gainErr = validateGainDb(data.gainDb);
  if (gainErr) {
    return gainErr;
  }
  const panErr = validatePan(data.pan);
  if (panErr) {
    return panErr;
  }
  const insertsErr = validateInsertFxList(data.inserts);
  if (insertsErr) {
    return insertsErr;
  }
  const sendsErr = validateSendList(data.sends);
  if (sendsErr) {
    return sendsErr;
  }
  const ids = (data.memberRefs as Ref[]).map((ref) => ref.id);
  return new Set(ids).size === ids.length ? null : 'A collection lists each member once.';
}

export function validateTrackData(data: unknown): string | null {
  if (!isRecordOf(data) || typeof data.mute !== 'boolean') {
    return 'A track holds a mute flag.';
  }
  if (data.color !== undefined && data.color !== null && !isTrackColor(data.color)) {
    return 'A track color must be a theme hue name or neutral.';
  }
  if (data.solo !== undefined && typeof data.solo !== 'boolean') {
    return 'Track solo must be a boolean.';
  }
  if (data.isReturn !== undefined && typeof data.isReturn !== 'boolean') {
    return 'A track return flag must be a boolean.';
  }
  const gainErr = validateGainDb(data.gainDb);
  if (gainErr) {
    return gainErr;
  }
  const panErr = validatePan(data.pan);
  if (panErr) {
    return panErr;
  }
  const patchErr = validateSynthPatch(data.synthPatch);
  if (patchErr) {
    return patchErr;
  }
  const insertsErr = validateInsertFxList(data.inserts);
  if (insertsErr) {
    return insertsErr;
  }
  const sendsErr = validateSendList(data.sends);
  if (sendsErr) {
    return sendsErr;
  }
  return null;
}

function validateObjectData(data: unknown): string | null {
  if (!isRecordOf(data)) {
    return 'An object holds placement data.';
  }
  if (data.trackRef !== undefined && !isNullableRef(data.trackRef)) {
    return 'An object track is a reference or blank.';
  }
  if (data.sourceObjectRef !== undefined && !isNullableRef(data.sourceObjectRef)) {
    return 'An object source is a reference or blank.';
  }
  const { timeSpan, registerSpan } = data;
  if (
    !isRecordOf(timeSpan) ||
    !isRationalValue(timeSpan.start) ||
    !isRationalValue(timeSpan.duration)
  ) {
    return 'An object has a start and a duration in exact quarter notes.';
  }
  if (timeSpan.duration.numerator <= 0) {
    return 'An object lasts longer than zero.';
  }
  if (
    !isRecordOf(registerSpan) ||
    !Number.isFinite(registerSpan.lowMc) ||
    !Number.isFinite(registerSpan.highMc) ||
    (registerSpan.lowMc as number) > (registerSpan.highMc as number)
  ) {
    return 'An object has a register span with the low pitch at or below the high pitch.';
  }
  if (!isRationalValue(data.contentOffset)) {
    return 'An object content offset is an exact quarter-note amount.';
  }
  if (!isNullableRef(data.parentRef) || !isNullableRef(data.primaryDataRef)) {
    return 'An object parent and data are references or blank.';
  }
  if (!MAPPINGS.includes(data.mapping as ObjectMapping)) {
    return 'An object maps its data as loop, stretch or one-shot.';
  }
  if (!REGISTER_MAPPINGS.includes(data.registerMapping as RegisterMapping)) {
    return 'An object shows, filters or folds notes outside its register span.';
  }
  if (typeof data.mute !== 'boolean') {
    return 'An object has a mute flag.';
  }
  const modifiers = data.modifiers;
  if (
    !Array.isArray(modifiers) ||
    !modifiers.every(
      (modifier) =>
        isRecordOf(modifier) &&
        typeof modifier.id === 'string' &&
        typeof modifier.type === 'string' &&
        typeof modifier.mute === 'boolean' &&
        isRecordOf(modifier.params) &&
        isRecordOf(modifier.refs) &&
        Object.values(modifier.refs).every(isNullableRef)
    ) ||
    new Set(modifiers.map((modifier: { id: string }) => modifier.id)).size !== modifiers.length
  ) {
    return 'An object holds a list of modifiers.';
  }
  return null;
}

const NO_AUDITION =
  'Play the scene instead; a scene, object or collection has no sound of its own.';

/**
 * Deleting an object that others are placed under: each child keeps its place by taking its WORLD
 * start as its own start, then loses the parent (W-68, row 6). Runs before the slot is blanked, while
 * the deleted block is still in `blocks`.
 */
function objectRefDeleted(
  data: unknown,
  slot: string,
  deleted: StoredDataBlock,
  blocks: readonly StoredDataBlock[]
): unknown {
  const object = data as ObjectData;
  if (slot === SOURCE_OBJECT_SLOT) {
    const source = objectDataOf(deleted);
    if (!source) {
      return data;
    }
    // Deleting a library Object that has aliases makes each alias unique first so nothing on the
    // timeline changes or goes silent (W-121). `mapRefs` clears `sourceObjectRef` right after.
    return {
      ...object,
      ...copySharedObjectFields(source),
    };
  }
  if (slot !== 'parent') {
    return data;
  }
  const chain = objectChain(new Map(blocks.map((block) => [block.id, block])), deleted.id);
  if (chain === null || chain.length === 0) {
    return data;
  }
  const parentWorldStart = chainPlacement(chain).start;
  return {
    ...object,
    timeSpan: {
      ...object.timeSpan,
      start: addRational(object.timeSpan.start, parentWorldStart),
    },
  };
}

/** Registers scene, collection and object; returns the removers. Called by `dataBlocks/types`. */
export function registerSceneTypes(): () => void {
  const removers = [
    registerDataBlockType({
      id: SCENE_TYPE_ID,
      label: 'Scene',
      container: 'scene',
      family: 'composite',
      channels: [],
      payload: 'record',
      noAuditionReason: NO_AUDITION,
      validate: validateSceneData,
      createBlank: createBlankScene,
      refs: (data): SlotRef[] => {
        const root = (data as SceneData).rootCollectionRef;
        return root === null ? [] : [{ slot: 'root', ref: root }];
      },
      mapRefs: (data, fn) => {
        const scene = data as SceneData;
        return {
          ...scene,
          rootCollectionRef:
            scene.rootCollectionRef === null ? null : fn('root', scene.rootCollectionRef),
        };
      },
    }),
    registerDataBlockType({
      id: COLLECTION_TYPE_ID,
      label: 'Collection',
      container: 'scene',
      family: 'composite',
      channels: [],
      payload: 'record',
      noAuditionReason: NO_AUDITION,
      validate: validateCollectionData,
      createBlank: createBlankCollection,
      refs: (data): SlotRef[] =>
        (data as CollectionData).memberRefs.map((ref) => ({ slot: `member:${ref.id}`, ref })),
      mapRefs: (data, fn) => {
        const collection = data as CollectionData;
        const memberRefs: Ref[] = [];
        for (const ref of collection.memberRefs) {
          const next = fn(`member:${ref.id}`, ref);
          // A remap onto a member already listed would repeat it, which `validate` rejects (and
          // the desk would then drop the whole collection on reload): keep the first listing.
          if (next !== null && !memberRefs.some((kept) => kept.id === next.id)) {
            memberRefs.push(next);
          }
        }
        return { ...collection, memberRefs };
      },
    }),
    registerDataBlockType({
      id: TRACK_TYPE_ID,
      label: 'Track',
      container: 'scene',
      family: 'composite',
      channels: [],
      payload: 'record',
      noAuditionReason: NO_AUDITION,
      validate: validateTrackData,
      createBlank: createBlankTrack,
      refs: (): SlotRef[] => [],
      mapRefs: (data) => data,
    }),
    registerDataBlockType({
      id: OBJECT_TYPE_ID,
      label: 'Object',
      container: 'scene',
      family: 'placed',
      channels: [],
      payload: 'record',
      noAuditionReason: NO_AUDITION,
      validate: validateObjectData,
      createBlank: createBlankObject,
      refs: (data): SlotRef[] => {
        const object = data as ObjectData;
        return [
          ...(object.trackRef == null ? [] : [{ slot: 'track', ref: object.trackRef }]),
          ...(object.parentRef === null ? [] : [{ slot: 'parent', ref: object.parentRef }]),
          ...(object.sourceObjectRef == null
            ? []
            : [{ slot: SOURCE_OBJECT_SLOT, ref: object.sourceObjectRef }]),
          ...(object.primaryDataRef === null ? [] : [{ slot: 'data', ref: object.primaryDataRef }]),
          ...object.modifiers.flatMap((modifier) =>
            Object.entries(modifier.refs).flatMap(([slot, ref]) =>
              ref === null ? [] : [{ slot: modifierSlot(modifier.id, slot), ref }]
            )
          ),
        ];
      },
      mapRefs: (data, fn) => {
        const object = data as ObjectData;
        return {
          ...object,
          // `trackRef` stays absent when the stored object never had one (a stored object the migration never reached).
          ...(object.trackRef === undefined
            ? {}
            : { trackRef: object.trackRef === null ? null : fn('track', object.trackRef) }),
          parentRef: object.parentRef === null ? null : fn('parent', object.parentRef),
          ...(object.sourceObjectRef === undefined
            ? {}
            : {
                sourceObjectRef:
                  object.sourceObjectRef === null
                    ? null
                    : fn(SOURCE_OBJECT_SLOT, object.sourceObjectRef),
              }),
          primaryDataRef: object.primaryDataRef === null ? null : fn('data', object.primaryDataRef),
          // A mapped null clears the slot; the modifier itself stays.
          modifiers: object.modifiers.map((modifier) => ({
            ...modifier,
            refs: Object.fromEntries(
              Object.entries(modifier.refs).map(([slot, ref]) => [
                slot,
                ref === null ? null : fn(modifierSlot(modifier.id, slot), ref),
              ])
            ),
          })),
        };
      },
      onRefDeleted: objectRefDeleted,
    }),
  ];
  return () => removers.forEach((remove) => remove());
}
