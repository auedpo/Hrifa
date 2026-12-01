import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Group, Modal, Popover, Text } from '@mantine/core';
import { Button, TextInput } from '../../../ui';
import type { PerformancePlan } from '../audio/types';
import { useAuditionSettings } from '../auditionPreferences';
import {
  useCompositionSettingsSelector,
  useCompositionSettingsStore,
} from '../compositionSettings';
import { pitchClassConversionRefusal, type PacketBlock } from '../dataBlock';
import {
  EnsureDataBlockOps,
  useDataBlockOpsActions,
  useDataBlockSourceInstances,
  type DataBlockOps,
  type OpResult,
} from '../dataBlockOps';
import { getConversion } from '../dataBlocks/acceptance';
import { auditionBlock, HEAR_AS_CONVERSION_IDS } from '../dataBlocks/audition';
import { dataBlockUserCount, deleteImpact, unusedDeskBlocks } from '../dataBlocks/dataBlockRefs';
import {
  makeSourceRefusal,
  type AuditionSettings,
  type StoredDataBlock,
} from '../dataBlocks/registry';
import { useDeskActions, useDeskSelector, useDeskStatus, type DeskSnapshot } from '../desk';
import { transportRhythmContext } from '../rhythmRealization';
import { DESK_DATABLOCK_DRAG_MIME } from '../scene/arrangerCreation';
import { allUsersTable } from '../scene/sharedUsersTable';
import { layerSound } from '../sounds';
import { transportTimeline } from '../transport';
import { useNodePreview } from '../useNodePreview';
import { AuditionSettingsPopover, auditionControlsOf } from './AuditionSettingsPopover';
import { DataBlockMenu } from './DataBlockMenu';
import { DataBlockPreview } from './DataBlockPreview';
import { ImportLabChordPopover } from './ImportLabChordPopover';
import { MakeSingleUserButton } from './MakeSingleUserButton';
import { NewDataBlockPopover } from './NewDataBlockPopover';
import { UsersTable } from './UsersTable';
import classes from './DeskView.module.css';

/** What the cards show of the project: each card's user count, and which blocks nothing uses. */
interface DeskUsage {
  counts: Readonly<Record<string, number>>;
  unusedIds: readonly string[];
}

function sameDeskUsage(a: DeskUsage, b: DeskUsage): boolean {
  const keys = Object.keys(a.counts);
  return (
    keys.length === Object.keys(b.counts).length &&
    keys.every((key) => a.counts[key] === b.counts[key]) &&
    a.unusedIds.length === b.unusedIds.length &&
    a.unusedIds.every((id, index) => id === b.unusedIds[index])
  );
}

function sameCards(a: readonly PacketBlock[], b: readonly PacketBlock[]): boolean {
  return a === b || (a.length === b.length && a.every((block, index) => block === b[index]));
}

const NO_BLOCKS: StoredDataBlock[] = [];

function describe(dataBlock: PacketBlock) {
  const { packet } = dataBlock.payload;
  const extent = packet.frame?.extent;
  const length =
    extent === undefined
      ? ''
      : ` · ${Number(extent.toFixed(3))} ${packet.frame?.unit === 'quarterNote' ? 'qn' : (packet.frame?.unit ?? '')}`;
  return `${packet.kind} | ${packet.domain} · ${packet.items.length}${length}`;
}

/**
 * A card's Play, its settings and, for Values, the explicit Hear as MIDI note numbers. The refusal
 * (`auditionBlock`'s reason) is the disabled Play's hover text; Hear as is the only way Values
 * play, and the stored block is unchanged.
 */
function PlayButtons({
  dataBlock,
  playing,
  settings,
  onPlay,
}: {
  dataBlock: PacketBlock;
  playing: boolean;
  settings: AuditionSettings;
  onPlay(hearAs?: string): void;
}) {
  const result = auditionBlock(dataBlock, settings);
  // Every Hear as conversion registered for this type, each its own button (R1: no type ids here).
  const hearAsList = HEAR_AS_CONVERSION_IDS.map((id) => getConversion(id)).filter(
    (conversion) => conversion?.from === dataBlock.typeId
  );
  return (
    <>
      <Button
        variant="default"
        // While playing, Stop is always available.
        disabled={!playing && !result.ok}
        data-info={result.ok ? 'Play this data-block.' : result.reason}
        onClick={() => onPlay()}
      >
        {playing ? '■ Stop' : '▶ Play'}
      </Button>
      {hearAsList.map((conversion) => {
        if (!conversion) {
          return null;
        }
        const refusal = auditionBlock(dataBlock, settings, conversion.id);
        return (
          <Button
            key={conversion.id}
            variant="default"
            disabled={!playing && !refusal.ok}
            data-info={refusal.ok ? conversion.describe : refusal.reason}
            onClick={() => onPlay(conversion.id)}
          >
            {conversion.label}
          </Button>
        );
      })}
      <AuditionSettingsPopover typeId={dataBlock.typeId} />
    </>
  );
}

type Ops = DataBlockOps;

/** The stable callbacks a card calls; one object for the life of the Desk (see `DeskViewBody`). */
interface CardActions {
  open(dataBlock: PacketBlock): void;
  rename(id: string, name: string): void;
  setNote(id: string, note: string): void;
  setUsersOpen(id: string, open: boolean): void;
  toggleUsers(id: string): void;
  play(dataBlock: PacketBlock, hearAs?: string): void;
  makeSource(dataBlock: PacketBlock): void;
  duplicate(id: string): void;
  toPitchClasses(id: string): void;
  replace(fromId: string, toId: string): void;
  setConfirming(id: string, open: boolean): void;
  toggleConfirming(id: string): void;
  deleteBlock(id: string): void;
  makeSingleUser(id: string, entry: Parameters<Ops['makeSingleUser']>[1]): void;
}

interface DeskCardProps {
  dataBlock: PacketBlock;
  userCount: number;
  playing: boolean;
  confirming: boolean;
  usersOpen: boolean;
  auditionSettings: AuditionSettings;
  edo: number;
  meter: string;
  canMakeSource: boolean;
  /** The project, passed only to the card whose Used by or Delete popover is open (else null). */
  openProject: Ops['project'] | null;
  actions: CardActions;
}

/**
 * One desk card. Memoized: every prop is a primitive or a reference that only changes when this
 * card's own data-block, flags or shown settings change (`applyChange` keeps unchanged blocks'
 * identity), so a change elsewhere on the desk or project does not redraw it.
 */
const DeskCard = memo(function DeskCard({
  dataBlock,
  userCount,
  playing,
  confirming,
  usersOpen,
  auditionSettings,
  edo,
  meter,
  canMakeSource,
  openProject,
  actions,
}: DeskCardProps) {
  // Only an open popover needs the project: it arrives as `openProject` for that one card, so the
  // popover follows project changes (undo) while closed cards keep their memo.
  const impact = confirming && openProject ? deleteImpact(openProject, dataBlock.id) : null;
  return (
    <div
      className={classes.card}
      draggable
      onDragStart={(event) => {
        if ((event.target as Element).closest('input, button, textarea')) {
          event.preventDefault();
          return;
        }
        event.dataTransfer.setData(DESK_DATABLOCK_DRAG_MIME, dataBlock.id);
        event.dataTransfer.effectAllowed = 'copy';
      }}
      onDoubleClick={(event) => {
        if (!(event.target as Element).closest('input, button, textarea')) {
          actions.open(dataBlock);
        }
      }}
    >
      <TextInput
        variant="unstyled"
        aria-label="Data-block name"
        classNames={{ input: classes.name }}
        defaultValue={dataBlock.name}
        onBlur={(event) => {
          const name = event.currentTarget.value.trim();
          if (name && name !== dataBlock.name) {
            actions.rename(dataBlock.id, name);
          } else {
            event.currentTarget.value = dataBlock.name;
          }
        }}
      />
      <TextInput
        variant="unstyled"
        aria-label="Data-block note"
        placeholder="Add a note"
        classNames={{ input: classes.noteInput }}
        // Keyed on the stored note so an external change shows up in the uncontrolled input.
        key={`note-${dataBlock.id}-${dataBlock.note ?? ''}`}
        defaultValue={dataBlock.note ?? ''}
        onBlur={(event) => {
          const note = event.currentTarget.value.trim();
          if (note !== (dataBlock.note ?? '')) {
            actions.setNote(dataBlock.id, note);
          }
        }}
      />
      <div className={classes.screen}>
        <DataBlockPreview packet={dataBlock.payload.packet} />
      </div>
      <div className={classes.meta}>{describe(dataBlock)}</div>
      <div className={classes.usage}>
        {userCount === 0 ? (
          <Text c="dimmed">Not used</Text>
        ) : (
          <Popover
            opened={usersOpen}
            onChange={(open) => actions.setUsersOpen(dataBlock.id, open)}
            position="bottom-start"
            withinPortal={false}
            transitionProps={{ duration: 0 }}
          >
            <Popover.Target>
              <Button
                variant="subtle"
                data-info="Where this data-block is used. Make single user gives one place its own copy."
                onClick={() => actions.toggleUsers(dataBlock.id)}
              >
                Used by {userCount}
              </Button>
            </Popover.Target>
            <Popover.Dropdown>
              <UsersTable
                rows={usersOpen && openProject ? allUsersTable(openProject, dataBlock.id) : []}
                meter={meter}
                action={(row) =>
                  row.entry && (
                    <MakeSingleUserButton
                      users={userCount}
                      who="this place"
                      onClick={() => {
                        if (row.entry) {
                          actions.makeSingleUser(dataBlock.id, row.entry);
                        }
                      }}
                    />
                  )
                }
              />
            </Popover.Dropdown>
          </Popover>
        )}
      </div>
      <div className={classes.actions}>
        <PlayButtons
          dataBlock={dataBlock}
          playing={playing}
          settings={auditionSettings}
          onPlay={(hearAs) => actions.play(dataBlock, hearAs)}
        />
        <Button
          variant="default"
          disabled={!canMakeSource || makeSourceRefusal(dataBlock) !== null}
          data-info={
            makeSourceRefusal(dataBlock) ??
            'Place this data-block on the canvas as a source node that other nodes can read.'
          }
          onClick={() => actions.makeSource(dataBlock)}
        >
          Make source
        </Button>
        <Button
          variant="default"
          data-info="Add a copy of this data-block to the desk, named as a variation, to change without losing the original."
          onClick={() => actions.duplicate(dataBlock.id)}
        >
          Duplicate
        </Button>
        <Button
          variant="default"
          disabled={pitchClassConversionRefusal(dataBlock) !== null}
          data-info={
            pitchClassConversionRefusal(dataBlock) ??
            `Add a copy of this data-block to the desk with each pitch reduced to its pitch class in the project's ${edo}-EDO (0 to ${edo - 1}), keeping the timing. Pitches off the grid ask before snapping.`
          }
          onClick={() => actions.toPitchClasses(dataBlock.id)}
        >
          To pitch classes
        </Button>
        <DataBlockMenu
          spec={{ accepts: [dataBlock.typeId] }}
          label="Replace everywhere with"
          ariaLabel={`Replace ${dataBlock.name} everywhere with`}
          info="Point every place that uses this data-block at another one of the same type."
          exclude={[dataBlock.id]}
          disabledReason={userCount === 0 ? 'Nothing uses this data-block.' : null}
          onPick={(row) => actions.replace(dataBlock.id, row.block.id)}
        />
        <Popover
          opened={confirming}
          onChange={(open) => actions.setConfirming(dataBlock.id, open)}
          position="bottom-start"
          withinPortal={false}
          transitionProps={{ duration: 0 }}
        >
          <Popover.Target>
            <Button
              variant="default"
              data-info="Remove this data-block from the desk. Places that use it show it as missing."
              onClick={() => actions.toggleConfirming(dataBlock.id)}
            >
              Delete
            </Button>
          </Popover.Target>
          <Popover.Dropdown>
            {impact && (
              <>
                <Text>Delete {dataBlock.name}?</Text>
                {impact.users.length > 0 ? (
                  <Text>
                    Used by {impact.users.length}:{' '}
                    {impact.users.map((user) => user.label).join(', ')}. They will show it as
                    missing or blank.
                  </Text>
                ) : (
                  <Text>Nothing uses it.</Text>
                )}
                {impact.descendants.length > 0 && (
                  <Text>
                    Derived from it: {impact.descendants.map((block) => block.name).join(', ')}.
                    They are not changed.
                  </Text>
                )}
                <Button mt="xs" onClick={() => actions.deleteBlock(dataBlock.id)}>
                  Confirm delete
                </Button>
              </>
            )}
          </Popover.Dropdown>
        </Popover>
      </div>
    </div>
  );
});

interface DeskViewProps {
  onMakeSource?(dataBlock: PacketBlock): void;
  /** Double-clicking a card (not its fields or buttons) opens the data-block in the bottom panel. */
  onOpenDataBlock?(dataBlock: PacketBlock): void;
}

/**
 * The desk as a workspace view beside the node tree canvas: every data-block set aside, as a card. A card
 * can be heard, renamed or removed, and made into a source node on the canvas on request. Nothing
 * here reaches the node tree until the user asks (see ARCHITECTURE.md, "The desk").
 */
export function DeskView(props: DeskViewProps) {
  return (
    <EnsureDataBlockOps>
      <DeskViewBody {...props} />
    </EnsureDataBlockOps>
  );
}

function DeskViewBody({ onMakeSource, onOpenDataBlock }: DeskViewProps) {
  const dataBlocks = useDeskSelector((snapshot) => snapshot.dataBlocks, sameCards);
  const persistError = useDeskSelector((snapshot) => snapshot.persistError);
  const { loading, locked } = useDeskStatus();
  const { renameDataBlock, setDataBlockNote, duplicateDataBlockById, convertToPitchClassById } =
    useDeskActions();
  const ops = useDataBlockOpsActions();
  // The Desk draws the card list, each card's user count and the unused count: it selects exactly those, so a
  // change to a track, a scene or a clip that leaves them as they were redraws nothing here.
  const sources = useDataBlockSourceInstances();
  const selectUsage = useCallback(
    (snapshot: DeskSnapshot): DeskUsage => {
      const project = { dataBlocks: snapshot.allDataBlocks, instances: sources };
      const counts: Record<string, number> = {};
      for (const block of snapshot.dataBlocks) {
        counts[block.id] = dataBlockUserCount(project, block.id);
      }
      return { counts, unusedIds: unusedDeskBlocks(project).map((block) => block.id) };
    },
    [sources]
  );
  const usage = useDeskSelector(selectUsage, sameDeskUsage);
  // The meter is drawn on each card; the rest of the settings are read only when a card acts (never a redraw).
  const settingsStore = useCompositionSettingsStore();
  const meter = useCompositionSettingsSelector((settings) => settings.transport.meter);
  const edo = useCompositionSettingsSelector((settings) => settings.edo);
  const [auditionSettings] = useAuditionSettings();
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [onlyUnused, setOnlyUnused] = useState(false);
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [purgeIds, setPurgeIds] = useState<string[]>([]);
  const [usersOpenId, setUsersOpenId] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<{ fromId: string; toId: string } | null>(null);
  const [opError, setOpError] = useState<string | null>(null);
  const [snapPrompt, setSnapPrompt] = useState<{ id: string; message: string } | null>(null);
  // Hidden-record rule (O0): the filter and Purge consider only the blocks this view displays
  // (packets); an unused record has no card, so it is never listed or purged here.
  const unusedIds = useMemo(() => new Set(usage.unusedIds), [usage]);
  // Only an open Used by or Delete popover needs the whole project; it follows the desk while open.
  const needsProject = confirmingId !== null || usersOpenId !== null;
  const projectBlocks = useDeskSelector((snapshot) =>
    needsProject ? snapshot.allDataBlocks : NO_BLOCKS
  );
  const openProject = useMemo(
    () => (needsProject ? { dataBlocks: projectBlocks, instances: sources } : null),
    [needsProject, projectBlocks, sources]
  );
  const shown = onlyUnused ? dataBlocks.filter((block) => unusedIds.has(block.id)) : dataBlocks;

  function report(result: OpResult) {
    setOpError(result.ok ? null : result.error);
  }

  // The desk's own action row: New data-block lives here so it is there when the desk is empty too.
  const toolbar = (
    <div className={classes.actions}>
      <NewDataBlockPopover onCreated={(dataBlock) => onOpenDataBlock?.(dataBlock)} />
      <ImportLabChordPopover onImported={(dataBlock) => onOpenDataBlock?.(dataBlock)} />
      <Button
        variant={onlyUnused ? 'filled' : 'default'}
        aria-pressed={onlyUnused}
        data-info="Show only the data-blocks nothing uses. Nothing is removed by this."
        onClick={() => setOnlyUnused((current) => !current)}
      >
        Unused ({unusedIds.size})
      </Button>
      <Popover
        opened={purgeOpen}
        onChange={setPurgeOpen}
        position="bottom-start"
        withinPortal={false}
        transitionProps={{ duration: 0 }}
      >
        <Popover.Target>
          <Button
            variant="default"
            disabled={unusedIds.size === 0}
            data-info={
              unusedIds.size === 0
                ? 'Every data-block on the desk is used.'
                : 'List the unused data-blocks and delete them after you confirm. Nothing is ever purged automatically.'
            }
            onClick={() => {
              setPurgeIds([...unusedIds]);
              setPurgeOpen((current) => !current);
            }}
          >
            Purge unused
          </Button>
        </Popover.Target>
        <Popover.Dropdown>
          <Text>Delete these {purgeIds.length} unused data-blocks?</Text>
          <ul className={classes.impactList}>
            {purgeIds.map((id) => (
              <li key={id}>
                <Text>{dataBlocks.find((block) => block.id === id)?.name ?? id}</Text>
              </li>
            ))}
          </ul>
          <Button
            onClick={() => {
              report(ops.purge(purgeIds));
              setPurgeOpen(false);
            }}
          >
            Confirm purge
          </Button>
        </Popover.Dropdown>
      </Popover>
    </div>
  );
  const preview = useNodePreview({
    instanceId: 'desk',
    volume: 30,
    // On the transport like every other preview, so the metronome and count-in apply.
    followTransport: true,
    transportPlay: () => undefined,
    onEnd: () => setPlayingId(null),
  });

  function toPitchClasses(id: string, snap = false) {
    const settings = settingsStore.get();
    const result = convertToPitchClassById(id, { edo: settings.edo, snap });
    if (result.ok) {
      preview.setStatus('');
    } else if (result.needsSnap) {
      setSnapPrompt({ id, message: result.message });
    } else {
      preview.setStatus(result.error);
    }
  }

  async function audition(dataBlock: PacketBlock, hearAs?: string) {
    if (playingId === dataBlock.id) {
      preview.stop('');
      return;
    }
    // The listener's settings only reach the plan here; the stored block is never written.
    const settings = settingsStore.get();
    const loopable = auditionControlsOf(dataBlock.typeId).loop;
    const result = auditionBlock(
      dataBlock,
      { ...auditionSettings, loop: loopable && auditionSettings.loop },
      hearAs,
      // A rhythm's pulse and click sound come from the transport and the rhythm voice.
      {
        pulseUnit: transportRhythmContext(settings.transport).pulseUnit,
        rhythmSound: layerSound(settings.sounds.rhythm, 0),
      }
    );
    if (!result.ok) {
      preview.setStatus(result.reason);
      return;
    }
    try {
      // The plan carries the default timeline; the transport's tempo replaces it.
      const plan: PerformancePlan =
        result.plan.timebase.kind === 'musical'
          ? {
              ...result.plan,
              timebase: { kind: 'musical', timeline: transportTimeline(settings.transport) },
            }
          : result.plan;
      // A looping plan is exactly one cycle; the engine repeats it until Stop. `play` first stops
      // whatever was playing (which clears the playing id), so the id is set once sound has started.
      if (await preview.play(plan, result.label, { loop: loopable && auditionSettings.loop })) {
        setPlayingId(dataBlock.id);
      }
    } catch (error) {
      setPlayingId(null);
      preview.setStatus(error instanceof Error ? error.message : 'Audition could not start.');
    }
  }

  // The card callbacks are one stable object that reads the latest handlers, so a memoized card is
  // never re-rendered by a new closure. Handlers are installed after each commit, before any event.
  const handlers: CardActions = {
    open: (dataBlock) => onOpenDataBlock?.(dataBlock),
    rename: renameDataBlock,
    setNote: setDataBlockNote,
    setUsersOpen: (id, open) => setUsersOpenId(open ? id : null),
    toggleUsers: (id) => setUsersOpenId((current) => (current === id ? null : id)),
    play: (dataBlock, hearAs) => void audition(dataBlock, hearAs),
    makeSource: (dataBlock) => onMakeSource?.(dataBlock),
    duplicate: duplicateDataBlockById,
    toPitchClasses: (id) => toPitchClasses(id),
    replace: (fromId, toId) => setReplacing({ fromId, toId }),
    setConfirming: (id, open) => setConfirmingId(open ? id : null),
    toggleConfirming: (id) => setConfirmingId((current) => (current === id ? null : id)),
    deleteBlock: (id) => {
      setConfirmingId(null);
      report(ops.deleteBlock(id));
    },
    makeSingleUser: (id, entry) => {
      report(ops.makeSingleUser(id, entry));
      setUsersOpenId(null);
    },
  };
  const handlersRef = useRef(handlers);
  useLayoutEffect(() => {
    handlersRef.current = handlers;
  });
  const actions = useMemo<CardActions>(
    () => ({
      open: (dataBlock) => handlersRef.current.open(dataBlock),
      rename: (id, name) => handlersRef.current.rename(id, name),
      setNote: (id, note) => handlersRef.current.setNote(id, note),
      setUsersOpen: (id, open) => handlersRef.current.setUsersOpen(id, open),
      toggleUsers: (id) => handlersRef.current.toggleUsers(id),
      play: (dataBlock, hearAs) => handlersRef.current.play(dataBlock, hearAs),
      makeSource: (dataBlock) => handlersRef.current.makeSource(dataBlock),
      duplicate: (id) => handlersRef.current.duplicate(id),
      toPitchClasses: (id) => handlersRef.current.toPitchClasses(id),
      replace: (fromId, toId) => handlersRef.current.replace(fromId, toId),
      setConfirming: (id, open) => handlersRef.current.setConfirming(id, open),
      toggleConfirming: (id) => handlersRef.current.toggleConfirming(id),
      deleteBlock: (id) => handlersRef.current.deleteBlock(id),
      makeSingleUser: (id, entry) => handlersRef.current.makeSingleUser(id, entry),
    }),
    []
  );
  if (loading) {
    return (
      <div className={classes.desk}>
        {toolbar}
        <Text className={classes.empty} size="sm" role="status">
          Loading the desk…
        </Text>
      </div>
    );
  }

  // A failed save is never silent: the data-blocks on screen may not be what a reload will bring back.
  const saveWarning = persistError !== null && (
    <Alert
      color="yellow"
      p="xs"
      mb="xs"
      role="alert"
      icon={<span aria-hidden>⚠</span>}
      title="Desk changes could not be saved."
    >
      <Text>{persistError}</Text>
      {locked && <Text>Changes to the desk are turned off until it can be read.</Text>}
    </Alert>
  );

  if (dataBlocks.length === 0) {
    return (
      <div className={classes.desk}>
        {saveWarning}
        {toolbar}
        <Text className={classes.empty} size="sm">
          Nothing on the desk yet. Select notes in a piano roll and choose Send to desk (D).
        </Text>
      </div>
    );
  }

  const replacement = replacing ? ops.remapPreview(replacing.fromId, replacing.toId) : null;
  const nameOf = (id: string, fallback: string) =>
    dataBlocks.find((block) => block.id === id)?.name ?? fallback;

  return (
    <div className={classes.desk}>
      {saveWarning}
      {toolbar}
      {shown.length === 0 && (
        <Text className={classes.empty} size="sm">
          Every data-block is used.
        </Text>
      )}
      <div className={classes.grid}>
        {shown.map((dataBlock) => (
          <DeskCard
            key={dataBlock.id}
            dataBlock={dataBlock}
            userCount={usage.counts[dataBlock.id] ?? 0}
            playing={playingId === dataBlock.id}
            confirming={confirmingId === dataBlock.id}
            usersOpen={usersOpenId === dataBlock.id}
            auditionSettings={auditionSettings}
            edo={edo}
            meter={meter}
            canMakeSource={onMakeSource !== undefined}
            openProject={
              confirmingId === dataBlock.id || usersOpenId === dataBlock.id ? openProject : null
            }
            actions={actions}
          />
        ))}
      </div>
      <Modal
        opened={replacing !== null}
        onClose={() => setReplacing(null)}
        title="Replace everywhere"
        size="sm"
        transitionProps={{ duration: 0 }}
      >
        {replacing && replacement && (
          <>
            <Text size="sm">
              {replacement.refusal ??
                `Replace ${nameOf(replacing.fromId, 'it')} in ${replacement.count} ${replacement.count === 1 ? 'place' : 'places'} with ${nameOf(replacing.toId, 'the replacement')}?`}
            </Text>
            <Group justify="flex-end" mt="md" gap="xs">
              <Button variant="default" onClick={() => setReplacing(null)}>
                Cancel
              </Button>
              <Button
                disabled={replacement.refusal !== null}
                onClick={() => {
                  report(ops.remap(replacing.fromId, replacing.toId));
                  setReplacing(null);
                }}
              >
                Replace
              </Button>
            </Group>
          </>
        )}
      </Modal>
      <Modal
        opened={snapPrompt !== null}
        onClose={() => setSnapPrompt(null)}
        title="Pitches off the grid"
        size="sm"
        transitionProps={{ duration: 0 }}
      >
        <Text size="sm">{snapPrompt?.message}</Text>
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" onClick={() => setSnapPrompt(null)}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (snapPrompt) {
                toPitchClasses(snapPrompt.id, true);
              }
              setSnapPrompt(null);
            }}
          >
            Snap
          </Button>
        </Group>
      </Modal>
      {opError && (
        <Text className={classes.meta} mt="xs" role="alert">
          {opError}
        </Text>
      )}
      {preview.status && (
        <Text className={classes.meta} mt="xs">
          {preview.status}
        </Text>
      )}
    </div>
  );
}
