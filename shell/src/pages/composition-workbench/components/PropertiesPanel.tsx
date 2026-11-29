import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Collapse, Menu, Text, UnstyledButton } from '@mantine/core';
import {
  Button,
  KitScope,
  MuteButton,
  ScrubNumber,
  Section,
  SegmentedControl,
  Select,
  Switch,
  TextInput,
} from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { useCompositionSettings } from '../compositionSettings';
import { EnsureDataBlockOps, useDataBlockOps } from '../dataBlockOps';
import { dataBlockUsers } from '../dataBlocks/dataBlockRefs';
import {
  auditionRefusal,
  dataBlockTypes,
  type AuditionContext,
  type StoredDataBlock,
} from '../dataBlocks/registry';
import { NOTES_TYPE_ID } from '../dataBlocks/types/notes';
import { RHYTHM_TYPE_ID } from '../dataBlocks/types/rhythm';
import { barQuarters } from '../meterTime';
import { rational } from '../musicalTime';
import { formatMidicents } from '../pitch';
import { transportRhythmContext } from '../rhythmRealization';
import { modifierProblems } from '../scene/evaluateScene';
import { aliasesOfSource, fitToSource, makeUnique, sharedEditTargetId } from '../scene/libraryOps';
import { HARMONIZE_ID, MELODICIZE_ID, getModifierDef, modifierDefs } from '../scene/modifiers';
import {
  createAndLinkDataBlock,
  fitObjectToData,
  setPrimaryDataWithFit,
  type QuickDataBlockTypeId,
} from '../scene/objectCreationOps';
import type { OutlinerRow } from '../scene/outlinerRows';
import {
  addModifier,
  applyAll,
  applyModifier,
  moveModifier,
  objectsOnTrack,
  removeModifier,
  renameBlock,
  setMapping,
  setModifierMute,
  setModifierParam,
  setModifierRef,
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
  type ModifierInstance,
  type ObjectMapping,
  type RegisterMapping,
} from '../scene/sceneTypes';
import { sharedUsersTable } from '../scene/sharedUsersTable';
import { useSceneAudioSync } from '../scene/useSceneAudioSync';
import { useSceneEvaluation } from '../scene/useScenePlayback';
import { layerSound } from '../sounds';
import { ChannelStripInspector, MasterChannelInspector } from './ChannelStripInspector';
import { CompositionSettingsSections } from './CompositionSettingsPanel';
import { DataBlockMenu } from './DataBlockMenu';
import { useOpenDataBlock } from './OpenDataBlockContext';
import { PositionScrub } from './PositionScrub';
import { DuplicateSection, SharedAliasStrip } from './PropertiesObjectExtras';
import { IdRow, PathLine, PropertiesRail, TabIcon, type PathKind } from './PropertiesTabs';
import { NO_DESK, newSceneEnv, useSceneEditor } from './SceneEditorContext';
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

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={classes.field}>
      <span className={classes.fieldLabel}>{label}</span>
      <div className={classes.controls}>{children}</div>
    </div>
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
  const editor = useSceneEditor();
  const { selectedRow, selected, rows, blocks, writable, project, scene } = editor;
  useSceneAudioSync(blocks, scene?.id ?? null);
  const engine = useAudioEngine();
  const { settings } = useCompositionSettings();
  const ops = useDataBlockOps();
  const [message, setMessage] = useState('');
  const evaluation = useSceneEvaluation(blocks, scene?.id ?? null);
  const meter = settings.transport.meter;
  const selectedId = selected?.id;
  useEffect(() => {
    setMessage('');
  }, [selectedId]);

  const byId = useMemo(() => new Map(blocks.map((block) => [block.id, block])), [blocks]);
  const object = objectDataOf(selected);
  const collection = collectionDataOf(selected);
  const track = trackDataOf(selected);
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
  const { session, updateSession } = editor;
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
  const users = primary ? dataBlockUsers(project, primary.id) : [];
  const mine = users.find((user) => user.ownerId === sharedTargetId && user.slot === 'data');
  const heardRefusal = primary ? auditionRefusal(primary) : null;
  const userRows =
    primary && editor.scene ? sharedUsersTable(project, primary.id, editor.scene.id) : [];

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
      </>
    );
  }

  function collectionTab() {
    return (
      <>
        <PathLine steps={pathSteps} />
        <IdRow tab={track ? 'track' : 'collection'}>{renameField(selected, deskReason)}</IdRow>
        {track && (
          <Section heading="Track">
            <Field label="Objects">
              <Text className={classes.grow}>{objectsOnTrack(blocks, id).length}</Text>
            </Field>
          </Section>
        )}
        <ChannelStripInspector
          busId={id}
          sceneId={scene?.id ?? null}
          scene={sceneDataOf(scene ?? undefined) ?? undefined}
          track={track ?? undefined}
          collection={collection ?? undefined}
          disabled={deskReason !== null}
          engine={engine}
          apply={apply}
        />
      </>
    );
  }

  const realization = evaluation?.objects[id];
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
            label={<TabIcon tab="data" />}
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
            +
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
          ×
        </Button>
      </IdRow>
    );
    return indented ? <div style={{ paddingLeft: '1.1rem' }}>{row}</div> : row;
  }

  function objectTab() {
    return (
      <>
        <PathLine steps={pathSteps} />
        {renderSharedAliasStrip()}
        <IdRow tab="object">{renameField(selected, deskReason)}</IdRow>
        {renderPrimaryDataIdRow(true)}
        <Section heading={isLibrary ? 'Library Defaults' : 'Placement'}>
          {!isLibrary && (
            <>
              <Field label="Track">
                <Text
                  className={classes.grow}
                  data-info="The track this object sits on. Drag it onto another track to move it."
                >
                  {(object?.trackRef && blocks.find((b) => b.id === object.trackRef?.id)?.name) ||
                    'None'}
                </Text>
              </Field>
              <Field label="Parent">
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
                    object?.parentRef && parentOptions.some((o) => o.value === object.parentRef?.id)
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
              </Field>
              <Field label="Start">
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
              </Field>
            </>
          )}
          <Field label="Duration">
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
          </Field>
          <Field label="Mapping">
            <SegmentedControl
              aria-label="Mapping"
              data={MAPPING_OPTIONS}
              value={effectiveObject?.mapping ?? 'loop'}
              disabled={lock('mapping') !== null}
              data-info={
                lock('mapping') ??
                'Loop repeats the data across the span. Stretch fits one cycle to it. One-shot plays it once.'
              }
              onChange={(value) =>
                apply((list) => setMapping(list, sharedTargetId, value as ObjectMapping))
              }
            />
          </Field>
        </Section>
        <Section heading="Register">
          <Field label="Low">
            {registerField(
              'Low',
              'lowMc',
              'The lowest pitch of the span, in midicents (6000 is middle C).'
            )}
          </Field>
          <Field label="High">
            {registerField(
              'High',
              'highMc',
              'The highest pitch of the span, in midicents (6000 is middle C).'
            )}
          </Field>
          <Field label="Mapping">
            <SegmentedControl
              aria-label="Register mapping"
              data={REGISTER_OPTIONS}
              value={effectiveObject?.registerMapping ?? 'show'}
              disabled={lock('register') !== null}
              data-info={
                lock('register') ??
                'Show leaves the notes alone. Filter drops notes outside the span. Fold moves them in by octaves; a note with no octave inside the span is dropped.'
              }
              onChange={(value) =>
                apply((list) => setRegisterMapping(list, sharedTargetId, value as RegisterMapping))
              }
            />
          </Field>
          <Field label="Data range">
            <div className={classes.grow}>
              <Text size="sm">
                {range
                  ? `${formatMidicents(range.lowMc, settings.notation, settings.notationRoot)} to ${formatMidicents(range.highMc, settings.notation, settings.notationRoot)}`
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
          </Field>
        </Section>
        {isLibrary ? (
          <Section heading="Aliases">
            <Field label="Used by">
              <Text className={classes.grow}>
                {libraryAliases.length === 1
                  ? '1 alias on the timeline'
                  : `${libraryAliases.length} aliases on the timeline`}
              </Text>
            </Field>
          </Section>
        ) : (
          <>
            <Section heading="Playback">
              <Field label="Mute">
                <MuteButton
                  label="Mute"
                  pressed={object?.mute ?? false}
                  disabled={deskReason !== null}
                  onToggle={(next) => apply((list) => setMute(list, id, next))}
                />
              </Field>
            </Section>
            <DuplicateSection objectId={id} deskReason={deskReason} />
          </>
        )}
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
        <Section heading="Users">
          <Field label="Used by">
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
          </Field>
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
      </>
    );
  }

  return (
    <KitScope fill>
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

/** A number the person typed, or null when it is not one. */
function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  const value = Number(trimmed);
  return trimmed === '' || !Number.isFinite(value) ? null : value;
}

const ALLOCATION_OPTIONS = [
  { value: 'cycle', label: 'Cycle' },
  { value: 'cycle-rhythm', label: 'Cycle Rhythm' },
  { value: 'zip', label: 'Zip' },
  { value: 'cartesian', label: 'Cartesian' },
];

const APPLY_BELOW = 'Apply the modifiers above it first.';

/**
 * The modifier stack of the selected object (O3-ii, a thin slice): Add Modifier and Apply All on top,
 * then one card per modifier in stack order. Every edit is one op from `scene/sceneOps.ts` through the
 * panel's `apply`, which sends the refusal to the status line. Each card has the same slots whatever
 * is in them (a problem line that is always present), so nothing changes height on an edit.
 */
function ModifiersSection({
  objectId,
  modifiers,
  blocks,
  deskReason,
  apply,
}: {
  objectId: string;
  modifiers: ModifierInstance[];
  blocks: readonly StoredDataBlock[];
  deskReason: string | null;
  apply(run: (list: readonly StoredDataBlock[]) => SceneOpResult): string | null;
}) {
  const { settings } = useCompositionSettings();
  const pulseUnit = transportRhythmContext(settings.transport).pulseUnit;
  const rhythm = settings.sounds.rhythm;
  const context = useMemo(
    () => ({ pulseUnit, rhythmSound: layerSound(rhythm, 0) }),
    [pulseUnit, rhythm]
  );
  const problems = useMemo(
    () => modifierProblems(blocks, objectId, context),
    [blocks, objectId, context]
  );

  return (
    <div className={classes.modifiers}>
      <div className={classes.bar}>
        <span className={classes.heading}>Modifiers</span>
        <Menu position="bottom-end" withinPortal={false} transitionProps={{ duration: 0 }}>
          <Menu.Target>
            <Button
              variant="default"
              disabled={deskReason !== null}
              data-info={deskReason ?? 'Add a modifier at the bottom of the stack. It runs last.'}
            >
              Add Modifier <span aria-hidden>▾</span>
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {modifierDefs().map((def) => (
              <Menu.Item
                key={def.id}
                onClick={() => apply((list) => addModifier(list, newSceneEnv(), objectId, def.id))}
              >
                {def.label}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
        <Button
          variant="default"
          disabled={deskReason !== null || modifiers.length === 0}
          data-info={
            deskReason ??
            (modifiers.length === 0
              ? 'There are no modifiers to apply.'
              : 'Bake the whole stack into a new Notes data-block and clear the stack.')
          }
          onClick={() => apply((list) => applyAll(list, newSceneEnv(), objectId, context))}
        >
          Apply All
        </Button>
      </div>
      <div className={classes.cards}>
        {modifiers.map((modifier, index) => (
          <ModifierCard
            key={modifier.id}
            objectId={objectId}
            modifier={modifier}
            index={index}
            last={index === modifiers.length - 1}
            deskReason={deskReason}
            problem={problems.find((entry) => entry.modifierId === modifier.id)?.text ?? ''}
            context={context}
            blocks={blocks}
            apply={apply}
          />
        ))}
      </div>
    </div>
  );
}

function ModifierCard({
  objectId,
  modifier,
  index,
  last,
  deskReason,
  problem,
  context,
  blocks,
  apply,
}: {
  objectId: string;
  modifier: ModifierInstance;
  blocks: readonly StoredDataBlock[];
  index: number;
  last: boolean;
  deskReason: string | null;
  problem: string;
  context: AuditionContext;
  apply(run: (list: readonly StoredDataBlock[]) => SceneOpResult): string | null;
}) {
  const def = getModifierDef(modifier.type);
  if (!def) {
    return null;
  }
  const id = modifier.id;
  const params = modifier.params;
  const setParam = (key: string, value: unknown) =>
    apply((list) => setModifierParam(list, objectId, id, key, value));
  const numberField = (key: string, label: string, info: string) => (
    <Field label={label}>
      <CommitField
        ariaLabel={`${label} of ${def.label}`}
        value={String(params[key])}
        disabled={deskReason !== null}
        info={deskReason ?? info}
        onCommit={(text) => {
          const value = parseNumber(text);
          return value === null ? 'Enter a number.' : setParam(key, value);
        }}
      />
    </Field>
  );
  const applyReason =
    index > 0 ? APPLY_BELOW : modifier.mute ? 'Turn the modifier on to apply it.' : null;
  const upReason = index === 0 ? 'It is already at the top.' : null;
  const downReason = last ? 'It is already at the bottom.' : null;
  const hasPeriod = 'period' in params;

  return (
    <div className={`${classes.card} ${modifier.mute ? classes.cardMuted : ''}`}>
      <div className={classes.cardHead}>
        <span className={classes.cardName} title={def.label}>
          {def.label}
        </span>
        <MuteButton
          label={`Mute ${def.label}`}
          pressed={modifier.mute}
          disabled={deskReason !== null}
          info={deskReason ?? 'Skip this modifier. Muted skips it.'}
          onToggle={(next) => apply((list) => setModifierMute(list, objectId, id, next))}
        />
        <Button
          variant="default"
          aria-label={`Move ${def.label} Up`}
          disabled={deskReason !== null || upReason !== null}
          data-info={deskReason ?? upReason ?? 'Move this modifier up. It runs earlier.'}
          onClick={() => apply((list) => moveModifier(list, objectId, id, 'up'))}
        >
          ▲
        </Button>
        <Button
          variant="default"
          aria-label={`Move ${def.label} Down`}
          disabled={deskReason !== null || downReason !== null}
          data-info={deskReason ?? downReason ?? 'Move this modifier down. It runs later.'}
          onClick={() => apply((list) => moveModifier(list, objectId, id, 'down'))}
        >
          ▼
        </Button>
        <Button
          variant="default"
          aria-label={`Apply ${def.label}`}
          disabled={deskReason !== null || index > 0}
          data-info={
            deskReason ??
            applyReason ??
            'Bake this modifier into a new Notes data-block and remove it from the stack.'
          }
          onClick={() => apply((list) => applyModifier(list, newSceneEnv(), objectId, id, context))}
        >
          Apply
        </Button>
        <Button
          variant="default"
          aria-label={`Remove ${def.label}`}
          disabled={deskReason !== null}
          data-info={deskReason ?? 'Remove this modifier from the stack.'}
          onClick={() => apply((list) => removeModifier(list, objectId, id))}
        >
          ✕
        </Button>
      </div>
      {def.refSlots.map((slot) => {
        const target = modifier.refs[slot.slot]
          ? blocks.find((block) => block.id === modifier.refs[slot.slot]?.id)
          : undefined;
        return (
          <Field key={slot.slot} label={slot.label}>
            <DataBlockMenu
              spec={{ accepts: [...slot.accepts] }}
              label={target?.name ?? 'None'}
              ariaLabel={`${slot.label} of ${def.label}`}
              info="The pitches this modifier works with. A Pitch set gives exact cents."
              selectedId={target?.id ?? null}
              disabledReason={deskReason}
              onPick={(row) =>
                apply((list) => setModifierRef(list, objectId, id, slot.slot, row.block.id))
              }
            />
            <Button
              variant="default"
              disabled={deskReason !== null || !modifier.refs[slot.slot]}
              data-info={
                deskReason ?? 'Clear the pitch set. The object is silent until one is chosen.'
              }
              onClick={() => apply((list) => setModifierRef(list, objectId, id, slot.slot, null))}
            >
              None
            </Button>
          </Field>
        );
      })}
      {modifier.type === MELODICIZE_ID && (
        <>
          <Field label="Allocation">
            <Select
              className={classes.grow}
              aria-label={`Allocation of ${def.label}`}
              allowDeselect={false}
              disabled={deskReason !== null}
              data-info={deskReason ?? 'How the pitches are given to the rhythm attacks.'}
              data={ALLOCATION_OPTIONS}
              value={String(params.allocation)}
              onChange={(value) => value !== null && setParam('allocation', value)}
              comboboxProps={{ transitionProps: { duration: 0 } }}
            />
          </Field>
          {numberField(
            'articulationPercent',
            'Length %',
            'Note length as a percent of the time to the next attack, from 1 to 200.'
          )}
        </>
      )}
      {modifier.type === HARMONIZE_ID && (
        <>
          {numberField('voices', 'Voices', 'Pitches per note, from 2 to 8.')}
          {numberField('step', 'Step', 'Members skipped between added pitches, from 1 to 4.')}
        </>
      )}
      {hasPeriod && (
        <>
          <Field label="Repeat">
            <Switch
              aria-label={`Repeat Every Octave of ${def.label}`}
              checked={params.repeat === true}
              disabled={deskReason !== null}
              data-info={
                deskReason ??
                'Repeat the pitch set every period. Off keeps only the listed pitches.'
              }
              onChange={(event) => setParam('repeat', event.currentTarget.checked)}
            />
          </Field>
          {numberField(
            'period',
            'Period',
            'Cents after which the pitch set repeats. Applies to a Pitch set only: a Pitch classes input always repeats at 1200.'
          )}
        </>
      )}
      <div className={classes.line} title={problem}>
        {problem}
      </div>
    </div>
  );
}
