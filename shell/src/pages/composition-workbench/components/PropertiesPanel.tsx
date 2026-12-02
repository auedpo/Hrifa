import { useCallback, useMemo, useState } from 'react';
import { Collapse, Menu, Text, UnstyledButton } from '@mantine/core';
import {
  Button,
  DuplicateCopyIcon,
  KitScope,
  MuteButton,
  Row,
  ScrubNumber,
  Section,
  SectionGroup,
  SegmentedControl,
  Select,
  TextInput,
  UnlinkIcon,
} from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { useCompositionSettingsSelector } from '../compositionSettings';
import { EnsureDataBlockOps, useDataBlockInstances, useDataBlockOpsActions } from '../dataBlockOps';
import { dataBlockUsers, type UserEntry } from '../dataBlocks/dataBlockRefs';
import { auditionRefusal, dataBlockTypes, type StoredDataBlock } from '../dataBlocks/registry';
import { NOTES_TYPE_ID } from '../dataBlocks/types/notes';
import { RHYTHM_TYPE_ID } from '../dataBlocks/types/rhythm';
import { useDeskSelector } from '../desk';
import { barQuarters } from '../meterTime';
import { rational } from '../musicalTime';
import { formatMidicents } from '../pitch';
import { arrangerLanes } from '../scene/arrangerLanes';
import { aliasesOfSource, fitToSource, makeUnique, sharedEditTargetId } from '../scene/libraryOps';
import {
  createAndLinkDataBlock,
  fitObjectToData,
  setPrimaryDataWithFit,
  type QuickDataBlockTypeId,
} from '../scene/objectCreationOps';
import type { OutlinerRow } from '../scene/outlinerRows';
import { returnBusesOf, returnToggleReason } from '../scene/returnTrackOps';
import type { SceneEvaluationResult } from '../scene/SceneEvaluationContext';
import {
  objectsOnTrack,
  renameBlock,
  setMapping,
  setMute,
  setParent,
  setPrimaryData,
  setRegisterMapping,
  setRegisterSpan,
  setTimeSpan,
  type SceneOpResult,
} from '../scene/sceneOps';
import {
  resolvePropertiesTab,
  useSceneSessionSelector,
  type PropertiesKind,
  type PropertiesTab,
} from '../scene/sceneSession';
import {
  collectionDataOf,
  isAliasObject,
  isLibraryObject,
  objectDataOf,
  resolvedObjectFields,
  sceneDataOf,
  trackDataOf,
  type ObjectMapping,
  type RegisterMapping,
} from '../scene/sceneTypes';
import { deepEqualData, propertiesScope } from '../scene/sceneViews';
import { sharedUsersTable, type SharedUserRow } from '../scene/sharedUsersTable';
import { useSceneEvaluationSlice } from '../scene/useScenePlayback';
import { ChannelStripInspector, MasterChannelInspector } from './ChannelStripInspector';
import { CompositionSettingsSections } from './CompositionSettingsPanel';
import { DataBlockMenu } from './DataBlockMenu';
import { useOpenDataBlock } from './OpenDataBlockContext';
import { PositionScrub } from './PositionScrub';
import { ModifiersSection } from './PropertiesModifiersSection';
import { DuplicateSection, SharedAliasStrip } from './PropertiesObjectExtras';
import { IdRow, PathLine, PropertiesRail, TabIcon, type PathKind } from './PropertiesTabs';
import {
  NO_DESK,
  newSceneEnv,
  useSceneActions,
  useSceneView,
  useSceneWritable,
} from './SceneEditorContext';
import { UsersTable } from './UsersTable';
import tabsClasses from './PropertiesTabs.module.css';
import classes from './ScenePanels.module.css';

const PACKET_TYPE_IDS = () =>
  dataBlockTypes()
    .filter((type) => type.payload === 'packet')
    .map((type) => type.id);

const MAPPING_OPTIONS: { value: ObjectMapping; label: string }[] = [
  { value: 'loop', label: 'Loop' },
  { value: 'stretch', label: 'Stretch' },
  { value: 'one-shot', label: 'One-shot' },
];

/** The top of the stored register span (midicents), the Object default. */
const REGISTER_MAX_MC = 12700;

const REGISTER_OPTIONS: { value: RegisterMapping; label: string }[] = [
  { value: 'show', label: 'Show' },
  { value: 'filter', label: 'Filter' },
  { value: 'fold', label: 'Fold' },
];

const NONE = '__none__';
const NO_USERS: { users: UserEntry[]; userRows: SharedUserRow[] } = { users: [], userRows: [] };

/** A text field that commits on Enter or blur; the reason for a refusal goes to the panel's line. */
function CommitField({
  value,
  ariaLabel,
  disabled,
  info,
  onCommit,
}: {
  value: string;
  ariaLabel: string;
  disabled?: boolean;
  info?: string;
  /** Returns the refusal, or null when the edit landed. */
  onCommit(text: string): string | null;
}) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  const [bad, setBad] = useState(false);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
    setBad(false);
  }
  function commit() {
    if (draft.trim() === value) {
      setBad(false);
      return;
    }
    const problem = onCommit(draft);
    setBad(problem !== null);
    if (problem === null) {
      setDraft(value);
    }
  }
  return (
    <TextInput
      className={classes.grow}
      aria-label={ariaLabel}
      value={draft}
      error={bad}
      disabled={disabled}
      data-info={info}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit();
        } else if (event.key === 'Escape') {
          setDraft(value);
          setBad(false);
        }
      }}
    />
  );
}

export function PropertiesPanel() {
  return (
    <EnsureDataBlockOps>
      <PropertiesBody />
    </EnsureDataBlockOps>
  );
}

function PropertiesBody() {
  const {
    selectedRow,
    rows,
    blocks,
    scene: viewScene,
    selected: viewSelected,
  } = useSceneView('structure', propertiesScope);
  // The active scene WHOLE: the view cuts the mix fields (master gain, return buses), and the Master and
  // send rows show them, so a view scene would show the defaults and never redraw on a scrub.
  const viewSceneId = viewScene?.id;
  const scene = useDeskSelector((snapshot) =>
    viewSceneId === undefined
      ? null
      : (snapshot.allDataBlocks.find((block) => block.id === viewSceneId) ?? null)
  );
  const writable = useSceneWritable();
  const editor = useSceneActions();
  // The selection whole (the view cuts the audio mix fields): a send level on the selected track
  // redraws this panel, a send level on another track does not.
  const selectedViewId = viewSelected?.id;
  const selected = useDeskSelector((snapshot) =>
    selectedViewId === undefined
      ? undefined
      : snapshot.allDataBlocks.find((block) => block.id === selectedViewId)
  );
  const engine = useAudioEngine();
  const meter = useCompositionSettingsSelector((settings) => settings.transport.meter);
  const notation = useCompositionSettingsSelector((settings) => settings.notation);
  const notationRoot = useCompositionSettingsSelector((settings) => settings.notationRoot);
  const ops = useDataBlockOpsActions();
  const instances = useDataBlockInstances();
  const selectedId = selected?.id;
  // Only the selected object's realization (register counts, range) is drawn: a tempo change builds a new
  // evaluation with the same realization and redraws nothing.
  const selectRealization = useCallback(
    (evaluation: SceneEvaluationResult | null) => evaluation?.objects[selectedId ?? ''],
    [selectedId]
  );
  const realization = useSceneEvaluationSlice(
    blocks,
    scene?.id ?? null,
    selectRealization,
    deepEqualData
  );
  // The line under the panel belongs to the selection it was written for: another selection shows none
  // (derived, so a selection change is one redraw and no effect has to clear it).
  const [note, setNote] = useState<{ id: string | undefined; text: string }>({
    id: undefined,
    text: '',
  });
  const message = note.id === selectedId ? note.text : '';
  const setMessage = (text: string) => setNote({ id: selectedId, text });

  const byId = useMemo(() => new Map(blocks.map((block) => [block.id, block])), [blocks]);
  const object = objectDataOf(selected);
  const collection = collectionDataOf(selected);
  const track = trackDataOf(selected);
  const sceneIdForMix = scene?.id ?? null;
  const selectedTrackId = track ? (selected?.id ?? null) : null;
  const mixReturns = useMemo(
    () => (sceneIdForMix ? returnBusesOf(blocks, sceneIdForMix) : undefined),
    [blocks, sceneIdForMix]
  );
  const mixSceneTracks = useMemo(
    () =>
      sceneIdForMix
        ? arrangerLanes(blocks, sceneIdForMix).map((lane) => ({ id: lane.id, name: lane.name }))
        : undefined,
    [blocks, sceneIdForMix]
  );
  const mixReturnToggleReason = useMemo(
    () => (selectedTrackId ? returnToggleReason(blocks, selectedTrackId) : null),
    [blocks, selectedTrackId]
  );
  const isObject = object !== null;
  const isLibrary = isObject && selected !== undefined && isLibraryObject(blocks, selected.id);
  const isAlias = isObject && isAliasObject(object);
  const resolved = object ? resolvedObjectFields(object, byId) : null;
  const effectiveObject = resolved?.effective ?? object;
  const sourceBlock = resolved?.sourceBlock ?? null;
  const hasSelection =
    !!selected &&
    (isLibrary || (!!selectedRow && (object !== null || collection !== null || track !== null)));
  const kind: PropertiesKind = !hasSelection
    ? 'none'
    : isObject
      ? 'object'
      : track
        ? 'track'
        : 'collection';
  const { updateSession } = editor;
  const session = useSceneSessionSelector(
    (current) => ({
      propertiesTab: current.propertiesTab,
      lastObjectTab: current.lastObjectTab,
      lastCollectionTab: current.lastCollectionTab,
      usersOpen: current.usersOpen,
    }),
    deepEqualData
  );
  const tab = resolvePropertiesTab(session, kind);

  function selectTab(next: PropertiesTab) {
    updateSession({
      propertiesTab: next,
      ...(kind === 'object'
        ? { lastObjectTab: next }
        : kind === 'collection' || kind === 'track'
          ? { lastCollectionTab: next }
          : {}),
    });
  }

  /** `coalesceKey`: repeated scrub steps with the same key are ONE undo step (until the pointer is released). */
  function apply(
    run: (list: readonly StoredDataBlock[]) => SceneOpResult,
    coalesceKey?: string
  ): string | null {
    const result = editor.commit(run, coalesceKey);
    setMessage(result.ok ? '' : result.error);
    return result.ok ? null : result.error;
  }

  const id = selected?.id ?? '';
  const sharedTargetId = isObject ? sharedEditTargetId(blocks, id) : id;
  const aliasUses = isAlias && sourceBlock ? aliasesOfSource(blocks, sourceBlock.id) : [];
  const libraryAliases = isLibrary ? aliasesOfSource(blocks, id) : [];
  const deskReason = writable ? null : NO_DESK;
  const objectOnly = (what: string) =>
    isObject ? null : `${track ? 'A track' : 'A collection'} has no ${what}.`;
  const lock = (what: string) => deskReason ?? objectOnly(what);
  const openDataBlock = useOpenDataBlock();

  const primary = effectiveObject?.primaryDataRef
    ? blocks.find((b) => b.id === effectiveObject.primaryDataRef?.id)
    : undefined;
  const primaryId = primary?.id;
  const sceneId = scene?.id;
  const usersOpen = session.usersOpen;
  // Who uses the data-block: read from the desk by selector, so the panel redraws only when this
  // data-block's users change (not on every desk change, as a rendered project would).
  const { users, userRows } = useDeskSelector((snapshot) => {
    if (primaryId === undefined) {
      return NO_USERS;
    }
    const project = { dataBlocks: snapshot.allDataBlocks, instances };
    return {
      users: dataBlockUsers(project, primaryId),
      userRows:
        usersOpen && sceneId !== undefined ? sharedUsersTable(project, primaryId, sceneId) : [],
    };
  }, deepEqualData);
  const mine = users.find((user) => user.ownerId === sharedTargetId && user.slot === 'data');
  const heardRefusal = primary ? auditionRefusal(primary) : null;

  const parentOptions = [
    { value: NONE, label: 'None' },
    ...rows
      .filter((row) => row.kind === 'object' && row.id !== id)
      .map((row) => ({ value: row.id, label: row.name })),
  ];

  /** Scene, then the rows the selection is listed under, then the selection itself. Library Objects have no Track/Scene path. */
  const pathSteps: { tab: PathKind; name: string }[] = [];
  if (isLibrary && selected) {
    pathSteps.push({ tab: 'object', name: selected.name });
  } else {
    if (scene) {
      pathSteps.push({ tab: 'scene', name: scene.name });
    }
    if (selectedRow) {
      const chain: OutlinerRow[] = [];
      for (
        let row: OutlinerRow | undefined = selectedRow;
        row;
        row = rows.find((entry) => entry.id === row?.parentRowId)
      ) {
        chain.unshift(row);
      }
      for (const row of chain) {
        pathSteps.push({ tab: row.kind, name: row.name });
      }
    }
  }

  const renameField = (
    target: StoredDataBlock | undefined,
    disabled: string | null,
    ariaLabel = 'Name'
  ) => (
    <CommitField
      ariaLabel={ariaLabel}
      value={target?.name ?? ''}
      disabled={disabled !== null || !target}
      onCommit={(text) => (target ? apply((list) => renameBlock(list, target.id, text)) : null)}
    />
  );

  function sceneTab() {
    const activeSceneData = sceneDataOf(scene ?? undefined);
    return (
      <>
        <PathLine steps={pathSteps.slice(0, 1)} />
        {scene && <IdRow tab="scene">{renameField(scene, deskReason)}</IdRow>}
        <SectionGroup>
          {scene && activeSceneData && (
            <MasterChannelInspector
              sceneId={scene.id}
              scene={activeSceneData}
              disabled={deskReason !== null}
              engine={engine}
              apply={apply}
            />
          )}
          {!hasSelection && (
            <Text className={classes.empty}>Select an object or a collection in the Outliner.</Text>
          )}
          <CompositionSettingsSections />
        </SectionGroup>
      </>
    );
  }

  function collectionTab() {
    return (
      <>
        <PathLine steps={pathSteps} />
        <IdRow tab={track ? 'track' : 'collection'}>{renameField(selected, deskReason)}</IdRow>
        <SectionGroup>
          <ChannelStripInspector
            busId={id}
            sceneId={scene?.id ?? null}
            scene={sceneDataOf(scene ?? undefined) ?? undefined}
            returns={mixReturns}
            sceneTracks={mixSceneTracks}
            returnToggleReason={mixReturnToggleReason}
            track={track ?? undefined}
            collection={collection ?? undefined}
            objectCount={track ? objectsOnTrack(blocks, id).length : undefined}
            disabled={deskReason !== null}
            engine={engine}
            apply={apply}
          />
        </SectionGroup>
      </>
    );
  }

  const range = realization?.range ?? null;
  /**
   * Midicents on a ScrubNumber (UI-RULES: numeric fields are scrub boxes). Each end is clamped by the
   * other, so Low can never pass High and no edit is refused.
   */
  const registerField = (label: string, key: 'lowMc' | 'highMc', info: string) => {
    const span = effectiveObject?.registerSpan ?? { lowMc: 0, highMc: REGISTER_MAX_MC };
    return (
      <div className={classes.grow} data-info={lock('register') ?? info}>
        <ScrubNumber
          aria-label={label}
          value={span[key]}
          step={100}
          clamp={key === 'lowMc' ? [0, span.highMc] : [span.lowMc, REGISTER_MAX_MC]}
          defaultValue={key === 'lowMc' ? 0 : REGISTER_MAX_MC}
          disabled={lock('register') !== null}
          onChange={(value) => {
            const next = { ...span, [key]: Math.round(value) };
            apply(
              (list) => setRegisterSpan(list, sharedTargetId, next.lowMc, next.highMc),
              `${sharedTargetId}:register:${key}`
            );
          }}
        />
      </div>
    );
  };

  function renderSharedAliasStrip() {
    if (!isAlias || !sourceBlock) {
      return null;
    }
    return (
      <SharedAliasStrip
        uses={aliasUses.length}
        disabled={deskReason !== null}
        onMakeUnique={() => apply((list) => makeUnique(list, newSceneEnv(), id))}
      />
    );
  }

  function renderPrimaryDataIdRow(indented = false) {
    const unlinkReason =
      lock('data') ?? (effectiveObject?.primaryDataRef ? null : 'Already an Empty.');
    const row = (
      <IdRow
        tab="data"
        picker={
          <DataBlockMenu
            spec={{ accepts: PACKET_TYPE_IDS() }}
            label={
              <span className={tabsClasses.tabTint}>
                <TabIcon tab="data" />
              </span>
            }
            ariaLabel="Data"
            info="Browse data to be linked. Fits duration to data (Alt-click to keep current duration). None is an Empty: silent."
            selectedId={primary?.id ?? null}
            disabledReason={lock('data')}
            onPick={(row, pickOpts) =>
              apply((list) =>
                setPrimaryDataWithFit(list, sharedTargetId, row.block.id, {
                  fitDuration: !pickOpts?.altKey,
                })
              )
            }
          />
        }
      >
        <div className={tabsClasses.idname}>
          {renameField(primary, deskReason, indented ? 'Data-block name' : 'Name')}
        </div>
        <Button
          variant="default"
          aria-label="Make single user"
          disabled={!primary || !mine || deskReason !== null || users.length < 2}
          data-info={
            users.length < 2
              ? 'Only one place uses this data-block, so it is already single user.'
              : 'Make single user: give this object its own copy, named as a variation. The other places keep the original.'
          }
          onClick={() => {
            if (primary && mine) {
              const result = ops.makeSingleUser(primary.id, mine);
              setMessage(result.ok ? '' : result.error);
            }
          }}
        >
          {primary ? users.length : 0}
        </Button>
        {primary ? (
          <Button
            variant="default"
            aria-label="New"
            disabled={!mine || deskReason !== null}
            data-info="Duplicate this data-block and use the copy here. The other places keep the original."
            onClick={() => {
              if (mine) {
                const result = ops.makeSingleUser(primary.id, mine);
                setMessage(result.ok ? '' : result.error);
              }
            }}
          >
            <DuplicateCopyIcon />
          </Button>
        ) : (
          <Menu position="bottom-end" withinPortal transitionProps={{ duration: 0 }}>
            <Menu.Target>
              <Button
                variant="default"
                aria-label="New data-block"
                disabled={lock('data') !== null}
                data-info={
                  lock('data') ?? 'Create a fresh data-block and link it to this Empty object.'
                }
              >
                New ▾
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              {(
                [
                  [NOTES_TYPE_ID, 'New Notes'],
                  [RHYTHM_TYPE_ID, 'New Rhythm'],
                ] as [QuickDataBlockTypeId, string][]
              ).map(([typeId, label]) => (
                <Menu.Item
                  key={typeId}
                  onClick={() => {
                    const result = editor.commit((list) =>
                      createAndLinkDataBlock(list, newSceneEnv(), sharedTargetId, typeId, {
                        duration: barQuarters(meter),
                        timeSignature: meter,
                      })
                    );
                    setMessage(result.ok ? '' : result.error);
                    if (result.ok && result.created[0]) {
                      openDataBlock?.(result.created[0]);
                    }
                  }}
                >
                  {label}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        )}
        <Button
          variant="default"
          aria-label="Unlink"
          disabled={unlinkReason !== null}
          data-info={unlinkReason ?? 'Unlink: the object becomes an Empty.'}
          onClick={() => apply((list) => setPrimaryData(list, sharedTargetId, null))}
        >
          <UnlinkIcon />
        </Button>
      </IdRow>
    );
    return indented ? <div style={{ paddingLeft: '1.1rem' }}>{row}</div> : row;
  }

  function objectTab() {
    const rangeSummary = range
      ? `${formatMidicents(range.lowMc, notation, notationRoot)}–${formatMidicents(range.highMc, notation, notationRoot)}`
      : undefined;
    return (
      <>
        <PathLine steps={pathSteps} />
        {renderSharedAliasStrip()}
        <IdRow tab="object">{renameField(selected, deskReason)}</IdRow>
        {renderPrimaryDataIdRow(true)}
        <SectionGroup>
          <Section heading={isLibrary ? 'Library Defaults' : 'Placement'} collapsible defaultOpen>
            {!isLibrary && (
              <>
                <Row name="Track">
                  <Text
                    className={classes.grow}
                    data-info="The track this object sits on. Drag it onto another track to move it."
                  >
                    {(object?.trackRef && blocks.find((b) => b.id === object.trackRef?.id)?.name) ||
                      'None'}
                  </Text>
                </Row>
                <Row name="Parent">
                  <Select
                    className={classes.grow}
                    aria-label="Parent"
                    allowDeselect={false}
                    disabled={lock('parent') !== null}
                    data-info={
                      lock('parent') ??
                      'Place this object relative to another object. Its start is then counted from the parent start.'
                    }
                    data={parentOptions}
                    value={
                      object?.parentRef &&
                      parentOptions.some((o) => o.value === object.parentRef?.id)
                        ? object.parentRef.id
                        : NONE
                    }
                    onChange={(value) =>
                      apply((list) =>
                        setParent(list, id, value === null || value === NONE ? null : value)
                      )
                    }
                    comboboxProps={{ transitionProps: { duration: 0 } }}
                  />
                </Row>
                <Row name="Start">
                  <PositionScrub
                    aria-label="Start"
                    className={classes.grow}
                    kind="position"
                    meter={meter}
                    value={object?.timeSpan.start ?? rational(0)}
                    defaultValue={rational(0)}
                    disabled={lock('start') !== null}
                    info={
                      lock('start') ??
                      `Start as bar.beat.tick.% in ${meter}, counted from the parent start (or the scene start). Drag a part, or type 2, 1.3.5 or 1/4n.`
                    }
                    onError={setMessage}
                    onCommit={(start) =>
                      apply((list) => setTimeSpan(list, id, { start }), `${id}:start`)
                    }
                  />
                </Row>
              </>
            )}
            <Row name="Duration">
              <PositionScrub
                aria-label="Duration"
                className={classes.grow}
                kind="length"
                meter={meter}
                value={object?.timeSpan.duration ?? rational(4)}
                defaultValue={rational(4)}
                disabled={lock('duration') !== null}
                info={
                  lock('duration') ??
                  `Length as bars.beats.ticks.% in ${meter}. Drag a part, or type 2, 0.1.2 or 1/4b.`
                }
                onError={setMessage}
                onCommit={(duration) =>
                  apply((list) => setTimeSpan(list, id, { duration }), `${id}:duration`)
                }
              />
              {isAlias ? (
                <Button
                  variant="default"
                  aria-label="Fit to source"
                  disabled={lock('duration') !== null || !sourceBlock}
                  data-info={
                    lock('duration') ??
                    'Reset this alias duration to match its Library Object default length.'
                  }
                  onClick={() => apply((list) => fitToSource(list, id))}
                >
                  Fit to source
                </Button>
              ) : (
                <Button
                  variant="default"
                  aria-label="Fit to data"
                  disabled={lock('duration') !== null || !primary}
                  data-info={
                    lock('duration') ??
                    (!primary
                      ? 'Link a data-block first to fit duration.'
                      : 'Resize this object to match its linked data-block length.')
                  }
                  onClick={() => apply((list) => fitObjectToData(list, id))}
                >
                  Fit
                </Button>
              )}
            </Row>
            <Row name="Mapping">
              <Select
                className={classes.grow}
                aria-label="Mapping"
                allowDeselect={false}
                data={MAPPING_OPTIONS}
                value={effectiveObject?.mapping ?? 'loop'}
                disabled={lock('mapping') !== null}
                data-info={
                  lock('mapping') ??
                  'Loop repeats the data across the span. Stretch fits one cycle to it. One-shot plays it once.'
                }
                onChange={(value) =>
                  value && apply((list) => setMapping(list, sharedTargetId, value as ObjectMapping))
                }
                comboboxProps={{ transitionProps: { duration: 0 } }}
              />
            </Row>
          </Section>
          <Section
            heading="Register"
            collapsible
            defaultOpen
            aside={
              rangeSummary ? (
                <span className={classes.asideSummary}>{rangeSummary}</span>
              ) : undefined
            }
          >
            <Row name="Low">
              {registerField(
                'Low',
                'lowMc',
                'The lowest pitch of the span, in midicents (6000 is middle C).'
              )}
            </Row>
            <Row name="High">
              {registerField(
                'High',
                'highMc',
                'The highest pitch of the span, in midicents (6000 is middle C).'
              )}
            </Row>
            <Row name="Mapping">
              <SegmentedControl
                className={classes.grow}
                aria-label="Register mapping"
                data={REGISTER_OPTIONS}
                value={effectiveObject?.registerMapping ?? 'show'}
                disabled={lock('register') !== null}
                data-info={
                  lock('register') ??
                  'Show leaves the notes alone. Filter drops notes outside the span. Fold moves them in by octaves; a note with no octave inside the span is dropped.'
                }
                onChange={(value) =>
                  apply((list) =>
                    setRegisterMapping(list, sharedTargetId, value as RegisterMapping)
                  )
                }
              />
            </Row>
            <Row name="Data range">
              <div className={classes.grow}>
                <Text size="sm">
                  {range
                    ? `${formatMidicents(range.lowMc, notation, notationRoot)} to ${formatMidicents(range.highMc, notation, notationRoot)}`
                    : 'none'}
                </Text>
                <Text size="sm" c="dimmed">
                  {effectiveObject?.registerMapping === 'filter'
                    ? `${realization?.dropped ?? 0} dropped`
                    : effectiveObject?.registerMapping === 'fold'
                      ? `${realization?.moved ?? 0} moved, ${realization?.dropped ?? 0} dropped`
                      : ' '}
                </Text>
              </div>
            </Row>
          </Section>
          {isLibrary ? (
            <Section heading="Aliases" collapsible defaultOpen>
              <Row name="Used by">
                <Text className={classes.grow}>
                  {libraryAliases.length === 1
                    ? '1 alias on the timeline'
                    : `${libraryAliases.length} aliases on the timeline`}
                </Text>
              </Row>
            </Section>
          ) : (
            <>
              <Section heading="Playback" collapsible defaultOpen>
                <Row name="Mute">
                  <MuteButton
                    label="Mute"
                    pressed={object?.mute ?? false}
                    disabled={deskReason !== null}
                    onToggle={(next) => apply((list) => setMute(list, id, next))}
                  />
                </Row>
              </Section>
              <DuplicateSection objectId={id} deskReason={deskReason} />
            </>
          )}
        </SectionGroup>
      </>
    );
  }

  function modifiersTab() {
    return (
      <>
        <PathLine
          steps={[
            { tab: 'object', name: selected?.name ?? '' },
            { tab: 'modifiers', name: 'Modifiers' },
          ]}
        />
        {renderSharedAliasStrip()}
        {effectiveObject && (
          <ModifiersSection
            objectId={sharedTargetId}
            modifiers={effectiveObject.modifiers}
            blocks={blocks}
            deskReason={deskReason}
            apply={apply}
          />
        )}
      </>
    );
  }

  function dataTab() {
    const editDataReason =
      deskReason ??
      (!primary
        ? 'There is no data to edit: this object is an Empty.'
        : !openDataBlock
          ? 'The Data-block editor is not available here.'
          : null);
    return (
      <>
        <PathLine
          steps={[
            { tab: 'object', name: selected?.name ?? '' },
            { tab: 'data', name: primary?.name ?? 'None' },
          ]}
        />
        {renderSharedAliasStrip()}
        {renderPrimaryDataIdRow(false)}
        <Button
          variant="default"
          aria-label="Edit data"
          disabled={editDataReason !== null}
          data-info={editDataReason ?? 'Edit data: open this data-block in the Data-block editor.'}
          onClick={() => {
            if (primary && openDataBlock) {
              openDataBlock(primary.id);
            }
          }}
        >
          Edit data
        </Button>
        <SectionGroup>
          <Section heading="Users" collapsible defaultOpen>
            <Row name="Used by">
              {primary ? (
                <UnstyledButton
                  className={`${classes.grow} ${classes.usersToggle}`}
                  aria-expanded={session.usersOpen}
                  aria-controls="users-table"
                  data-info={
                    session.usersOpen
                      ? 'Hide the list of what uses this data-block.'
                      : 'Show the list of what uses this data-block.'
                  }
                  onClick={() => updateSession({ usersOpen: !session.usersOpen })}
                >
                  <span className={classes.usersCaret} aria-hidden>
                    {session.usersOpen ? '▾' : '▸'}
                  </span>
                  {`Used by ${users.length}`}
                </UnstyledButton>
              ) : (
                <Text c="dimmed" className={classes.grow}>
                  No data
                </Text>
              )}
            </Row>
            {primary && (
              <Collapse expanded={session.usersOpen} transitionDuration={0}>
                <UsersTable
                  id="users-table"
                  rows={userRows}
                  meter={meter}
                  currentId={id}
                  onSelect={(rowId) => updateSession({ selectedId: rowId })}
                />
              </Collapse>
            )}
          </Section>
        </SectionGroup>
      </>
    );
  }

  return (
    <KitScope fill propertySplit>
      <section className={tabsClasses.tabs} aria-label="Properties">
        <PropertiesRail kind={kind} active={tab} onSelect={selectTab} />
        <div className={tabsClasses.body} role="tabpanel" aria-label={`${tab} properties`}>
          {tab === 'scene' && sceneTab()}
          {tab === 'collection' && collectionTab()}
          {tab === 'object' && objectTab()}
          {tab === 'modifiers' && modifiersTab()}
          {tab === 'data' && dataTab()}
          <div className={classes.line} title={message || heardRefusal || ''} role="status">
            {message || heardRefusal || ''}
          </div>
        </div>
      </section>
    </KitScope>
  );
}
