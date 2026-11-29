import {
  DATA_BLOCK_SCHEMA_VERSION,
  isPacketBlock,
  type RecordBlock,
  type Ref,
  type StoredDataBlock,
} from '../dataBlocks/registry';
import { addRational, compareRational, rational, type Rational } from '../musicalTime';
import { defaultDurationOfBlock } from './objectCreationOps';
import type { OpEnv, SceneOpResult } from './sceneOps';
import {
  blankObjectData,
  copySharedObjectFields,
  isAliasObject,
  isLibraryObject,
  OBJECT_TYPE_ID,
  objectDataOf,
  trackDataOf,
  validateAliasLink,
  type ModifierInstance,
  type ObjectData,
  type ObjectMapping,
} from './sceneTypes';

type Blocks = readonly StoredDataBlock[];

const ref = (id: string): Ref => ({ id });

function fail(error: string): SceneOpResult {
  return { ok: false, error };
}

function done(blocks: StoredDataBlock[], created: string[] = []): SceneOpResult {
  return { ok: true, blocks, created };
}

function uniqueLibraryName(blocks: Blocks, base: string): string {
  const existing = new Set(blocks.filter((b) => b.typeId === OBJECT_TYPE_ID).map((b) => b.name));
  if (!existing.has(base)) {
    return base;
  }
  let n = 2;
  while (existing.has(`${base} ${n}`)) {
    n += 1;
  }
  return `${base} ${n}`;
}

function cloneModifiersWithFreshIds(
  env: OpEnv,
  modifiers: readonly ModifierInstance[]
): ModifierInstance[] {
  return modifiers.map((modifier) => ({
    ...modifier,
    id: env.newId(),
    params:
      typeof structuredClone === 'function'
        ? structuredClone(modifier.params)
        : (JSON.parse(JSON.stringify(modifier.params)) as Record<string, unknown>),
    refs: Object.fromEntries(
      Object.entries(modifier.refs).map(([slot, r]) => [slot, r === null ? null : { ...r }])
    ),
  }));
}

function clampNonNegative(start: Rational): Rational {
  return compareRational(start, rational(0)) < 0 ? rational(0) : start;
}

function mapObjectBlock(
  blocks: Blocks,
  id: string,
  fn: (data: ObjectData) => ObjectData
): StoredDataBlock[] {
  return blocks.map((block): StoredDataBlock => {
    if (block.id !== id || isPacketBlock(block)) {
      return block;
    }
    return {
      ...block,
      payload: { kind: 'record', data: fn(block.payload.data as ObjectData) },
    };
  });
}

/** All placed Alias objects pointing at Library Object `sourceId`, in project order. */
export function aliasesOfSource(blocks: Blocks, sourceId: string): StoredDataBlock[] {
  return blocks.filter((block) => objectDataOf(block)?.sourceObjectRef?.id === sourceId);
}

/**
 * Resolves the target Object id for editing shared fields (`primaryDataRef`, `modifiers`,
 * `registerSpan`, `registerMapping`, `mapping`): for a valid Alias, returns its Library Object's
 * id so edits apply once and update every alias; otherwise returns `objectId`.
 */
export function sharedEditTargetId(blocks: Blocks, objectId: string): string {
  const data = objectDataOf(blocks.find((b) => b.id === objectId));
  const sourceId = data?.sourceObjectRef?.id;
  if (!sourceId) {
    return objectId;
  }
  return isLibraryObject(blocks, sourceId) ? sourceId : objectId;
}

/**
 * Creates a new project-wide Library Object (`trackRef: null`, `parentRef: null`, in no
 * collection) (W-121). Optionally links an existing packet data-block and fits default length.
 */
export function addLibraryObject(
  blocks: Blocks,
  env: OpEnv,
  options?: {
    name?: string;
    primaryDataRef?: Ref | null;
    duration?: Rational;
    mapping?: ObjectMapping;
  }
): SceneOpResult {
  const id = env.newId();
  const linkedBlock = options?.primaryDataRef
    ? blocks.find((b) => b.id === options.primaryDataRef?.id)
    : undefined;
  const inferredDuration = linkedBlock ? defaultDurationOfBlock(linkedBlock) : null;
  const duration = options?.duration ?? inferredDuration ?? rational(4);
  const name = options?.name ?? uniqueLibraryName(blocks, linkedBlock?.name ?? 'Library Object');
  const data: ObjectData = {
    ...blankObjectData(),
    trackRef: null,
    parentRef: null,
    timeSpan: { start: rational(0), duration },
    primaryDataRef: options?.primaryDataRef ? { ...options.primaryDataRef } : null,
    mapping: options?.mapping ?? 'loop',
  };
  const created: RecordBlock = {
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id,
    typeId: OBJECT_TYPE_ID,
    name,
    createdAt: env.now,
    payload: { kind: 'record', data },
  };
  return done([...blocks, created], [id]);
}

/**
 * Promotes a placed non-alias Object into the Object Library (W-121): creates a new Library Object
 * taking the shared fields and default duration, and turns the placed Object into its first Alias.
 */
export function addToLibrary(blocks: Blocks, env: OpEnv, objectId: string): SceneOpResult {
  const placed = blocks.find((b) => b.id === objectId);
  const data = objectDataOf(placed);
  if (!placed || !data) {
    return fail('Select an object first.');
  }
  if (isLibraryObject(blocks, objectId)) {
    return fail('That object is already in the Object Library.');
  }
  if (isAliasObject(data)) {
    return fail('That object is already a linked Alias.');
  }

  const libraryId = env.newId();
  const shared = copySharedObjectFields(data);
  const libraryData: ObjectData = {
    ...blankObjectData(),
    trackRef: null,
    parentRef: null,
    timeSpan: { start: rational(0), duration: data.timeSpan.duration },
    ...shared,
    modifiers: cloneModifiersWithFreshIds(env, shared.modifiers),
  };
  const libraryBlock: RecordBlock = {
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id: libraryId,
    typeId: OBJECT_TYPE_ID,
    name: placed.name,
    createdAt: env.now,
    payload: { kind: 'record', data: libraryData },
  };

  const next = mapObjectBlock(blocks, objectId, (entry) => ({
    ...entry,
    sourceObjectRef: ref(libraryId),
    primaryDataRef: null,
    modifiers: [],
  }));
  return done([...next, libraryBlock], [libraryId]);
}

/**
 * Places a new linked Alias of Library Object `sourceId` onto `trackId` at `start` (W-121).
 * Uses the Library Object's duration by default unless overridden.
 */
export function placeAlias(
  blocks: Blocks,
  env: OpEnv,
  sourceId: string,
  trackId: string,
  start: Rational,
  options?: { duration?: Rational; name?: string }
): SceneOpResult {
  if (!isLibraryObject(blocks, sourceId)) {
    return fail('Only a Library Object can be placed as an Alias.');
  }
  const sourceBlock = blocks.find((b) => b.id === sourceId)!;
  const source = objectDataOf(sourceBlock)!;
  const track = blocks.find((b) => b.id === trackId);
  if (!track || !trackDataOf(track)) {
    return fail('Drop onto a track to place an Alias.');
  }
  const id = env.newId();
  const clampedStart = clampNonNegative(start);
  const duration = options?.duration ?? source.timeSpan.duration;
  const aliasData: ObjectData = {
    ...blankObjectData(),
    trackRef: ref(trackId),
    parentRef: null,
    timeSpan: { start: clampedStart, duration },
    contentOffset: rational(0),
    sourceObjectRef: ref(sourceId),
    primaryDataRef: null,
    modifiers: [],
    mute: false,
  };
  const aliasBlock: RecordBlock = {
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id,
    typeId: OBJECT_TYPE_ID,
    name: options?.name ?? sourceBlock.name,
    createdAt: env.now,
    payload: { kind: 'record', data: aliasData },
  };
  return done([...blocks, aliasBlock], [id]);
}

/**
 * Places an independent copy (`sourceObjectRef: null`) of Library Object `sourceId` onto `trackId`
 * at `start` (Alt-drag from the Objects panel, W-121). Copies shared fields with fresh modifier ids.
 */
export function placeCopy(
  blocks: Blocks,
  env: OpEnv,
  sourceId: string,
  trackId: string,
  start: Rational,
  options?: { duration?: Rational; name?: string }
): SceneOpResult {
  if (!isLibraryObject(blocks, sourceId)) {
    return fail('Only a Library Object can be placed from the Objects panel.');
  }
  const sourceBlock = blocks.find((b) => b.id === sourceId)!;
  const source = objectDataOf(sourceBlock)!;
  const track = blocks.find((b) => b.id === trackId);
  if (!track || !trackDataOf(track)) {
    return fail('Drop onto a track to place a copy.');
  }
  const id = env.newId();
  const clampedStart = clampNonNegative(start);
  const duration = options?.duration ?? source.timeSpan.duration;
  const shared = copySharedObjectFields(source);
  const copyData: ObjectData = {
    ...blankObjectData(),
    trackRef: ref(trackId),
    parentRef: null,
    timeSpan: { start: clampedStart, duration },
    contentOffset: rational(0),
    ...shared,
    modifiers: cloneModifiersWithFreshIds(env, shared.modifiers),
    sourceObjectRef: null,
    mute: false,
  };
  const copyBlock: RecordBlock = {
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id,
    typeId: OBJECT_TYPE_ID,
    name: options?.name ?? uniqueLibraryName(blocks, sourceBlock.name),
    createdAt: env.now,
    payload: { kind: 'record', data: copyData },
  };
  return done([...blocks, copyBlock], [id]);
}

/**
 * Detaches an Alias from its Library Object (W-121): copies the source's shared fields (with fresh
 * modifier ids) onto the Alias and clears `sourceObjectRef`, preserving all per-alias placement fields.
 */
export function makeUnique(blocks: Blocks, env: OpEnv, aliasId: string): SceneOpResult {
  const aliasBlock = blocks.find((b) => b.id === aliasId);
  const alias = objectDataOf(aliasBlock);
  if (!aliasBlock || !alias || !alias.sourceObjectRef) {
    return fail('That object is not an Alias.');
  }
  const source = objectDataOf(blocks.find((b) => b.id === alias.sourceObjectRef?.id));
  if (!source) {
    return done(
      mapObjectBlock(blocks, aliasId, (entry) => ({
        ...entry,
        sourceObjectRef: null,
      }))
    );
  }
  const shared = copySharedObjectFields(source);
  return done(
    mapObjectBlock(blocks, aliasId, (entry) => ({
      ...entry,
      ...shared,
      modifiers: cloneModifiersWithFreshIds(env, shared.modifiers),
      sourceObjectRef: null,
    }))
  );
}

/** Resets one Alias's duration to match its Library Object's default duration (W-121). */
export function fitToSource(blocks: Blocks, aliasId: string): SceneOpResult {
  const alias = objectDataOf(blocks.find((b) => b.id === aliasId));
  if (!alias || !alias.sourceObjectRef) {
    return fail('That object is not an Alias.');
  }
  const source = objectDataOf(blocks.find((b) => b.id === alias.sourceObjectRef?.id));
  if (!source) {
    return fail('The source Library Object is missing.');
  }
  if (compareRational(alias.timeSpan.duration, source.timeSpan.duration) === 0) {
    return done([...blocks]);
  }
  return done(
    mapObjectBlock(blocks, aliasId, (entry) => ({
      ...entry,
      timeSpan: { ...entry.timeSpan, duration: source.timeSpan.duration },
    }))
  );
}

/** Hot-swaps an Alias to point at a different Library Object (Bitwig-style swap menu, W-121). */
export function setAliasSource(blocks: Blocks, aliasId: string, sourceId: string): SceneOpResult {
  const alias = objectDataOf(blocks.find((b) => b.id === aliasId));
  if (!alias) {
    return fail('Select an object first.');
  }
  const err = validateAliasLink(blocks, aliasId, sourceId);
  if (err) {
    return fail(err);
  }
  return done(
    mapObjectBlock(blocks, aliasId, (entry) => ({
      ...entry,
      sourceObjectRef: ref(sourceId),
      primaryDataRef: null,
      modifiers: [],
    }))
  );
}

/**
 * Deduplicated list of unique Objects in the project for the Objects panel's `All` view: every
 * Library Object plus every placed non-alias Object (placed Aliases are represented by their
 * Library Object card so 4 aliases appear as 1 card).
 */
export function uniqueObjectsOf(blocks: Blocks): StoredDataBlock[] {
  return blocks.filter((block) => {
    const data = objectDataOf(block);
    if (!data) {
      return false;
    }
    if (isLibraryObject(blocks, block.id)) {
      return true;
    }
    return data.trackRef !== null && !isAliasObject(data);
  });
}

/**
 * Places a linked Alias onto `trackId` at `start`, auto-promoting an ordinary placed Object into
 * the Object Library first (converting the original into the first Alias) so dragging any card from
 * the Objects panel's `All` view works in one undoable step. `created[0]` is always the new Alias.
 */
export function placeOrPromoteAlias(
  blocks: Blocks,
  env: OpEnv,
  objectId: string,
  trackId: string,
  start: Rational,
  options?: { duration?: Rational; name?: string }
): SceneOpResult {
  if (isLibraryObject(blocks, objectId)) {
    return placeAlias(blocks, env, objectId, trackId, start, options);
  }
  const data = objectDataOf(blocks.find((b) => b.id === objectId));
  if (!data) {
    return fail('Select an object first.');
  }
  if (data.sourceObjectRef) {
    return placeAlias(blocks, env, data.sourceObjectRef.id, trackId, start, options);
  }
  const promoted = addToLibrary(blocks, env, objectId);
  if (!promoted.ok) {
    return promoted;
  }
  const libraryId = promoted.created[0];
  const placed = placeAlias(promoted.blocks, env, libraryId, trackId, start, options);
  if (!placed.ok) {
    return placed;
  }
  return done(placed.blocks, [placed.created[0], libraryId]);
}

/**
 * Places an independent copy (`sourceObjectRef: null`) of either a Library Object or an ordinary
 * placed Object onto `trackId` at `start` (Alt-drag from the Objects panel `All` view). Does not
 * promote the original Object into the Library.
 */
export function placeOrCopyObject(
  blocks: Blocks,
  env: OpEnv,
  objectId: string,
  trackId: string,
  start: Rational,
  options?: { duration?: Rational; name?: string }
): SceneOpResult {
  if (isLibraryObject(blocks, objectId)) {
    return placeCopy(blocks, env, objectId, trackId, start, options);
  }
  const sourceBlock = blocks.find((b) => b.id === objectId);
  const source = objectDataOf(sourceBlock);
  if (!sourceBlock || !source) {
    return fail('Select an object first.');
  }
  if (source.sourceObjectRef) {
    return placeCopy(blocks, env, source.sourceObjectRef.id, trackId, start, options);
  }
  const track = blocks.find((b) => b.id === trackId);
  if (!track || !trackDataOf(track)) {
    return fail('Drop onto a track to place a copy.');
  }
  const id = env.newId();
  const clampedStart = clampNonNegative(start);
  const duration = options?.duration ?? source.timeSpan.duration;
  const shared = copySharedObjectFields(source);
  const copyData: ObjectData = {
    ...blankObjectData(),
    trackRef: ref(trackId),
    parentRef: null,
    timeSpan: { start: clampedStart, duration },
    contentOffset: rational(0),
    ...shared,
    modifiers: cloneModifiersWithFreshIds(env, shared.modifiers),
    sourceObjectRef: null,
    mute: false,
  };
  const copyBlock: RecordBlock = {
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id,
    typeId: OBJECT_TYPE_ID,
    name: options?.name ?? uniqueLibraryName(blocks, sourceBlock.name),
    createdAt: env.now,
    payload: { kind: 'record', data: copyData },
  };
  return done([...blocks, copyBlock], [id]);
}

/**
 * Duplicates a placed Object on its own track right after its end as a linked Alias: if the Object
 * is not yet aliased, auto-promotes it into the Object Library so both clips become linked Aliases.
 */
export function duplicateAsAlias(blocks: Blocks, env: OpEnv, objectId: string): SceneOpResult {
  const placed = blocks.find((b) => b.id === objectId);
  const data = objectDataOf(placed);
  if (!placed || !data || !data.trackRef) {
    return fail('Select a placed object on a track first.');
  }
  const nextStart = addRational(data.timeSpan.start, data.timeSpan.duration);
  return placeOrPromoteAlias(blocks, env, objectId, data.trackRef.id, nextStart, {
    duration: data.timeSpan.duration,
  });
}
