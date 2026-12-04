import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Popover, Text } from '@mantine/core';
import { Button, MuteButton, Select, SoloButton } from '../../../ui';
import {
  useCompositionSettingsActions,
  useCompositionSettingsSelector,
  useSoloInFrontNow,
  useSoloInFrontWhen,
} from '../compositionSettings';
import { EnsureDataBlockOps } from '../dataBlockOps';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { NOTES_TYPE_ID } from '../dataBlocks/types/notes';
import { RHYTHM_TYPE_ID } from '../dataBlocks/types/rhythm';
import { barQuarters } from '../meterTime';
import { addPopulatedObject, type QuickDataBlockTypeId } from '../scene/objectCreationOps';
import { outlinerMasterRow, type OutlinerRow } from '../scene/outlinerRows';
import type { SceneEvaluationResult } from '../scene/SceneEvaluationContext';
import {
  addChildEmpty,
  addCollection,
  addEmpty,
  collectionOf,
  createScene,
  deleteSummary,
  renameBlock,
  setMasterMute,
  setMute,
  toggleSceneSolo,
  type SceneOpResult,
} from '../scene/sceneOps';
import { MASTER_SELECTION_ID } from '../scene/sceneSession';
import { objectDataOf } from '../scene/sceneTypes';
import { selectWithTab } from '../scene/selectWithTab';
import {
  addTrack,
  moveObjectToTrack,
  reorderMemberInScene,
  reorderObjectInScene,
} from '../scene/trackOps';
import { useSceneEvaluationSlice } from '../scene/useScenePlayback';
import { ShareLinkIcon } from './ArrangerTrackHeader';
import { useOpenDataBlock } from './OpenDataBlockContext';
import { OutlinerMasterRowView } from './OutlinerMasterRow';
import { TRACK_COLOR, TabIcon, TrackIcon, tabColor } from './PropertiesTabs';
import {
  NO_DESK,
  newSceneEnv,
  useSceneActions,
  useSceneView,
  useSceneWritable,
} from './SceneEditorContext';
import classes from './ScenePanels.module.css';

export function OutlinerPanel() {
  return (
    <EnsureDataBlockOps>
      <OutlinerBody />
    </EnsureDataBlockOps>
  );
}

const selectWarnings = (evaluation: SceneEvaluationResult | null) =>
  evaluation?.warnings.join(' ') ?? '';

function OutlinerBody() {
  const { blocks, scenes, scene, rows, selectedRow, selectedId } = useSceneView('structure');
  const writable = useSceneWritable();
  const editor = useSceneActions();
  const { updateSession } = editor;
  const openDataBlock = useOpenDataBlock();
  const { updateSettings } = useCompositionSettingsActions();
  const meter = useCompositionSettingsSelector((settings) => settings.transport.meter);
  const subdivision = useCompositionSettingsSelector(
    (settings) => settings.transport.subdivision ?? null
  );
  const soloInFrontNow = useSoloInFrontNow();
  const soloInFront = useSoloInFrontWhen(rows.some((row) => row.solo));
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState('');
  // The row being dragged and the row it is over (a Track onto a Collection, an object onto a Track).
  const dragRef = useRef<string | null>(null);
  const [dropState, setDropState] = useState<{
    id: string;
    pos: 'before' | 'after' | 'into';
  } | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);

  // The evaluation is shared with the Arranger (scene/useScenePlayback.ts). The only Play is the
  // header transport (AUDITFIXES-6); the Outliner has none.
  // Only its warnings are drawn: a tempo change builds a new evaluation with the same warnings and redraws nothing.
  const warnings = useSceneEvaluationSlice(blocks, scene?.id ?? null, selectWarnings);

  function report(result: SceneOpResult) {
    setMessage(result.ok ? '' : result.error);
    return result;
  }

  function select(id: string | null) {
    // A click opens the Properties tab of the row's kind (M4), in the same write.
    const kind = id === MASTER_SELECTION_ID ? 'master' : rows.find((row) => row.id === id)?.kind;
    updateSession(id !== null && kind ? selectWithTab(id, kind) : { selectedId: id });
  }

  const visible = rows.filter((row) => {
    let parent = row.parentRowId;
    while (parent !== null) {
      if (collapsed.has(parent)) {
        return false;
      }
      parent = rows.find((candidate) => candidate.id === parent)?.parentRowId ?? null;
    }
    return true;
  });

  function addAndSelect(result: SceneOpResult) {
    report(result);
    if (result.ok && result.created[0]) {
      select(result.created[0]);
      if (result.created[1]) {
        openDataBlock?.(result.created[1]);
      }
    }
  }

  function addWithData(typeId: QuickDataBlockTypeId) {
    if (!scene) {
      return;
    }
    addAndSelect(
      editor.commit((list) =>
        addPopulatedObject(list, newSceneEnv(), scene.id, selectedRow?.id ?? null, typeId, {
          duration: barQuarters(meter),
          timeSignature: meter,
          subdivision,
        })
      )
    );
  }

  const selectedCollection = selectedRow?.kind === 'collection' ? selectedRow.id : null;
  // A new Track goes into the selected Collection, or the Collection of the selected Track.
  const trackTarget =
    selectedRow?.kind === 'track'
      ? (collectionOf(blocks, selectedRow.id)?.id ?? null)
      : selectedCollection;

  /** Whether the row being dragged may be dropped on `target` (and what that would do). */
  function dropAction(target: OutlinerRow, pos: 'before' | 'after' | 'into') {
    const dragged = rows.find((candidate) => candidate.id === dragRef.current);
    if (!dragged || !writable || dragged.id === target.id) {
      return null;
    }
    if (dragged.kind === 'object' && target.kind === 'track') {
      return (list: readonly StoredDataBlock[]) => moveObjectToTrack(list, dragged.id, target.id);
    }
    if (dragged.kind === 'object' && target.kind === 'object') {
      const p = pos === 'after' ? 'after' : 'before';
      return (list: readonly StoredDataBlock[]) =>
        reorderObjectInScene(list, dragged.id, target.id, p);
    }
    if (
      (dragged.kind === 'track' || dragged.kind === 'collection') &&
      (target.kind === 'track' || target.kind === 'collection')
    ) {
      const effectivePos =
        target.kind === 'collection' ? pos : pos === 'after' ? 'after' : 'before';
      return (list: readonly StoredDataBlock[]) =>
        reorderMemberInScene(list, dragged.id, target.id, effectivePos);
    }
    return null;
  }
  const noScene = 'Create or choose a scene first.';
  const deskReason = writable ? null : NO_DESK;
  const addReason = scene === null ? noScene : deskReason;
  const childReason =
    addReason ?? (selectedRow?.kind === 'object' ? null : 'Select an object to add a child to.');
  const deleteReason =
    deskReason ?? (selectedRow ? null : 'Select an object, a track or a collection first.');
  const summary = selectedRow && confirming ? deleteSummary(blocks, selectedRow.id) : null;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (renamingId !== null) {
      return;
    }
    const index = visible.findIndex((row) => row.id === selectedId);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? index + 1 : index - 1;
      const target = visible[Math.max(0, Math.min(visible.length - 1, index < 0 ? 0 : next))];
      if (target) {
        select(target.id);
      }
    } else if (event.key === 'F2' && selectedRow && writable) {
      event.preventDefault();
      setRenamingId(selectedRow.id);
    } else if (event.key === 'Delete' && selectedRow && deleteReason === null) {
      event.preventDefault();
      setConfirming(true);
    }
  }

  return (
    <section className={`${classes.panel} ${classes.outliner}`} aria-label="Outliner">
      <div className={classes.bar}>
        {scenes.length === 0 ? (
          <Text className={classes.sceneName}>No scene yet</Text>
        ) : (
          <Select
            className={classes.picker}
            aria-label="Scene"
            placeholder="Choose a scene"
            allowDeselect={false}
            data={scenes.map((block) => ({ value: block.id, label: block.name }))}
            value={scene?.id ?? null}
            onChange={(id) => updateSession({ activeSceneId: id, selectedId: null })}
            comboboxProps={{ transitionProps: { duration: 0 } }}
          />
        )}
        <Button
          variant="default"
          disabled={!writable}
          data-info={deskReason ?? 'Create a scene with an empty root collection and open it.'}
          onClick={() => {
            const result = report(editor.commit((list) => createScene(list, newSceneEnv())));
            if (result.ok) {
              updateSession({ activeSceneId: result.created[0], selectedId: null });
            }
          }}
        >
          New scene
        </Button>
      </div>
      <div className={classes.bar}>
        <Button
          variant="default"
          disabled={addReason !== null}
          data-info={
            addReason ??
            'Add an empty object to the selected track, or to the first track of the selected collection or the scene.'
          }
          onClick={() =>
            scene &&
            addAndSelect(
              editor.commit((list) =>
                addEmpty(list, newSceneEnv(), scene.id, selectedRow?.id ?? null)
              )
            )
          }
        >
          Add Empty
        </Button>
        <Button
          variant="default"
          disabled={addReason !== null}
          data-info={
            addReason ??
            'Add a new object with a fresh linked Notes data-block and open it in the editor.'
          }
          onClick={() => addWithData(NOTES_TYPE_ID)}
        >
          Add Notes
        </Button>
        <Button
          variant="default"
          disabled={addReason !== null}
          data-info={
            addReason ??
            'Add a new object with a fresh linked Rhythm data-block and open it in the editor.'
          }
          onClick={() => addWithData(RHYTHM_TYPE_ID)}
        >
          Add Rhythm
        </Button>
        <Button
          variant="default"
          disabled={childReason !== null}
          data-info={childReason ?? 'Add an empty object placed under the selected object.'}
          onClick={() =>
            scene &&
            selectedRow &&
            addAndSelect(
              editor.commit((list) => addChildEmpty(list, newSceneEnv(), scene.id, selectedRow.id))
            )
          }
        >
          Add Child Empty
        </Button>
        <Button
          variant="default"
          disabled={addReason !== null}
          data-info={addReason ?? 'Add a collection inside the selected collection, or the scene.'}
          onClick={() =>
            scene &&
            addAndSelect(
              editor.commit((list) =>
                addCollection(list, newSceneEnv(), scene.id, selectedCollection)
              )
            )
          }
        >
          Add Collection
        </Button>
        <Button
          variant="default"
          disabled={addReason !== null}
          data-info={addReason ?? 'Add a track inside the selected collection, or the scene.'}
          onClick={() =>
            scene &&
            addAndSelect(
              editor.commit((list) => addTrack(list, newSceneEnv(), scene.id, trackTarget))
            )
          }
        >
          Add Track
        </Button>
        <Popover
          opened={confirming && deleteReason === null}
          onChange={setConfirming}
          position="bottom-end"
          withinPortal={false}
          transitionProps={{ duration: 0 }}
        >
          <Popover.Target>
            <Button
              variant="default"
              disabled={deleteReason !== null}
              data-info={
                deleteReason ??
                'Delete the selected item. Objects placed under it keep their place.'
              }
              onClick={() => setConfirming((current) => !current)}
            >
              Delete
            </Button>
          </Popover.Target>
          <Popover.Dropdown>
            {summary && (
              <>
                <Text>{deleteLine(summary)}</Text>
                <Button
                  mt="xs"
                  onClick={() => {
                    setConfirming(false);
                    if (selectedRow) {
                      report(editor.remove(selectedRow.id));
                      select(null);
                    }
                  }}
                >
                  Confirm delete
                </Button>
              </>
            )}
          </Popover.Dropdown>
        </Popover>
      </div>
      <div className={classes.line} title={message || warnings} role="status">
        {message || warnings}
      </div>
      <div
        ref={treeRef}
        className={classes.tree}
        role="tree"
        aria-label="Scene"
        tabIndex={0}
        onKeyDown={onKeyDown}
      >
        {scene === null ? (
          <Text className={classes.empty}>
            {scenes.length === 0 ? 'No scene yet.' : 'Choose a scene.'}
          </Text>
        ) : rows.length === 0 ? (
          <Text className={classes.empty}>Nothing in this scene yet.</Text>
        ) : (
          visible.map((row) => (
            <OutlinerRowView
              key={row.id}
              row={row}
              selected={row.id === selectedId}
              collapsed={collapsed.has(row.id)}
              renaming={renamingId === row.id}
              writable={writable}
              draggable={
                writable &&
                (row.kind === 'object' || row.kind === 'track' || row.kind === 'collection')
              }
              dropPos={dropState?.id === row.id ? dropState.pos : undefined}
              onDragStart={() => {
                dragRef.current = row.id;
              }}
              onDragOver={(pos) => {
                const accepts = dropAction(row, pos) !== null;
                setDropState((current) =>
                  accepts ? { id: row.id, pos } : current?.id === row.id ? null : current
                );
                return accepts;
              }}
              onDrop={(pos) => {
                const action = dropAction(row, pos);
                dragRef.current = null;
                setDropState(null);
                if (action) {
                  report(editor.commit(action));
                }
              }}
              onDragEnd={() => {
                dragRef.current = null;
                setDropState(null);
              }}
              onSelectParent={(parentId) => {
                select(parentId);
                treeRef.current?.focus();
              }}
              onSelect={() => {
                select(row.id);
                treeRef.current?.focus();
              }}
              onToggle={() =>
                setCollapsed((current) => {
                  const next = new Set(current);
                  if (!next.delete(row.id)) {
                    next.add(row.id);
                  }
                  return next;
                })
              }
              onStartRename={() => writable && setRenamingId(row.id)}
              onOpenObject={
                row.kind === 'object'
                  ? () => {
                      select(row.id);
                      const primaryId = objectDataOf(blocks.find((block) => block.id === row.id))
                        ?.primaryDataRef?.id;
                      if (primaryId && openDataBlock) {
                        openDataBlock(primaryId);
                      } else if (writable) {
                        setRenamingId(row.id);
                      }
                    }
                  : undefined
              }
              onRename={(name) => {
                setRenamingId(null);
                if (name !== null && name.trim() !== row.name) {
                  report(editor.commit((list) => renameBlock(list, row.id, name)));
                }
                treeRef.current?.focus();
              }}
              onMute={() => report(editor.commit((list) => setMute(list, row.id, !row.mute)))}
              soloInFront={soloInFront}
              onSolo={(modifiers) => {
                if (!scene) {
                  return;
                }
                if (modifiers.soloInFront) {
                  const nextSif = !soloInFrontNow();
                  updateSettings({ soloInFront: nextSif });
                  if (nextSif && !row.solo) {
                    report(
                      editor.commit((list) =>
                        toggleSceneSolo(list, scene.id, row.id, { additive: false })
                      )
                    );
                  }
                  return;
                }
                report(
                  editor.commit((list) =>
                    toggleSceneSolo(list, scene.id, row.id, { additive: modifiers.additive })
                  )
                );
              }}
            />
          ))
        )}
        {scene !== null && (
          <OutlinerMasterRowView
            row={outlinerMasterRow(blocks, scene.id)}
            selected={selectedId === MASTER_SELECTION_ID}
            writable={writable}
            onSelect={() => {
              select(MASTER_SELECTION_ID);
              treeRef.current?.focus();
            }}
            onMute={() => {
              const next = !outlinerMasterRow(blocks, scene.id).mute;
              report(editor.commit((list) => setMasterMute(list, scene.id, next)));
            }}
          />
        )}
      </div>
    </section>
  );
}

function deleteLine(summary: NonNullable<ReturnType<typeof deleteSummary>>) {
  if (summary.kind === 'track') {
    const count = summary.objects ?? 0;
    return `Delete Track ${summary.name} and its ${count} ${count === 1 ? 'object' : 'objects'}?`;
  }
  const placed =
    summary.children === 0
      ? ''
      : ` ${summary.children} ${summary.children === 1 ? 'object' : 'objects'} placed under it keep their place.`;
  if (summary.kind === 'collection') {
    const moved =
      summary.members === 0
        ? ''
        : summary.movesTo
          ? ` Its ${summary.members} ${summary.members === 1 ? 'item moves' : 'items move'} up to ${summary.movesTo}.`
          : '';
    return `Delete ${summary.name}?${moved}`;
  }
  return `Delete ${summary.name}?${placed || ' Data-blocks stay on the desk.'}`;
}

function OutlinerRowView({
  row,
  selected,
  collapsed,
  renaming,
  writable,
  draggable,
  dropPos,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onSelectParent,
  onSelect,
  onToggle,
  onStartRename,
  onOpenObject,
  onRename,
  onMute,
  soloInFront,
  onSolo,
}: {
  row: OutlinerRow;
  selected: boolean;
  collapsed: boolean;
  renaming: boolean;
  writable: boolean;
  draggable: boolean;
  dropPos?: 'before' | 'after' | 'into';
  onDragStart(): void;
  /** True when the row accepts the drag (the drop is then allowed). */
  onDragOver(pos: 'before' | 'after' | 'into'): boolean;
  onDrop(pos: 'before' | 'after' | 'into'): void;
  onDragEnd(): void;
  onSelectParent(parentId: string): void;
  onSelect(): void;
  onToggle(): void;
  onStartRename(): void;
  onOpenObject?: () => void;
  onRename(name: string | null): void;
  onMute(): void;
  soloInFront?: boolean;
  onSolo(modifiers: { additive: boolean; soloInFront: boolean }): void;
}) {
  // Enter, Escape and blur all end a rename; only the first counts (focusing the tree on Enter blurs
  // the input, which used to commit a second time and made Escape commit).
  const settledRef = useRef(false);
  useEffect(() => {
    if (renaming) {
      settledRef.current = false;
    }
  }, [renaming]);
  const finishRename = (value: string | null) => {
    if (!settledRef.current) {
      settledRef.current = true;
      onRename(value);
    }
  };
  const dropClass =
    dropPos === 'before'
      ? classes.rowDropBefore
      : dropPos === 'after'
        ? classes.rowDropAfter
        : dropPos === 'into'
          ? classes.rowDrop
          : '';
  const resolveDropPos = (el: HTMLElement, clientY: number): 'before' | 'after' | 'into' => {
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) {
      return row.kind === 'track' || row.kind === 'collection' ? 'into' : 'before';
    }
    const rel = (clientY - rect.top) / rect.height;
    if (row.kind === 'collection' || row.kind === 'track') {
      return rel < 0.28 ? 'before' : rel > 0.72 ? 'after' : 'into';
    }
    return rel < 0.5 ? 'before' : 'after';
  };
  return (
    <div
      className={`${classes.row} ${row.muted ? classes.rowMuted : ''} ${dropClass}`}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={selected}
      aria-expanded={row.hasChildren ? !collapsed : undefined}
      style={{ paddingLeft: `${0.25 + row.depth * 1}rem` }}
      tabIndex={-1}
      onClick={onSelect}
      onDoubleClick={onOpenObject ?? onStartRename}
      draggable={draggable}
      onDragStart={(event) => {
        event.dataTransfer?.setData('text/plain', row.id);
        onDragStart();
      }}
      onDragOver={(event) => {
        const pos = resolveDropPos(event.currentTarget, event.clientY);
        if (onDragOver(pos)) {
          event.preventDefault();
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        const pos = resolveDropPos(event.currentTarget, event.clientY);
        onDrop(pos);
      }}
      onDragEnd={onDragEnd}
    >
      <button
        type="button"
        className={classes.toggle}
        tabIndex={-1}
        disabled={!row.hasChildren}
        aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${row.name}`}
        data-info={
          row.hasChildren
            ? collapsed
              ? 'Show what is inside.'
              : 'Hide what is inside.'
            : undefined
        }
        onClick={(event) => {
          event.stopPropagation();
          onToggle();
        }}
      >
        {row.hasChildren ? (collapsed ? '▸' : '▾') : ''}
      </button>
      {row.kind === 'track' ? (
        <span className={classes.glyphIcon} style={TRACK_COLOR} aria-hidden>
          <TrackIcon size={12} />
        </span>
      ) : (
        <span
          className={classes.glyphIcon}
          style={
            row.kind === 'collection' && !collapsed
              ? ({ '--tab': 'var(--text)' } as CSSProperties)
              : tabColor(row.kind === 'collection' ? 'collection' : 'object')
          }
          aria-hidden
        >
          <TabIcon
            tab={row.kind === 'collection' ? 'collection' : 'object'}
            size={12}
            open={row.kind === 'collection' ? !collapsed : false}
          />
        </span>
      )}
      {renaming ? (
        <input
          className={classes.rowInput}
          aria-label={`Rename ${row.name}`}
          defaultValue={row.name}
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onBlur={(event) => finishRename(event.currentTarget.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Enter') {
              finishRename(event.currentTarget.value);
            } else if (event.key === 'Escape') {
              finishRename(null);
            }
          }}
        />
      ) : (
        <span className={classes.rowName}>{row.name}</span>
      )}
      {row.aliasOf && (
        <button
          type="button"
          className={classes.toggle}
          tabIndex={-1}
          data-testid="outliner-alias-badge"
          aria-label={`Alias of ${row.aliasOf.name}: select library source`}
          title={`Alias of ${row.aliasOf.name}. Click to select the Library Object.`}
          data-info={`Alias of ${row.aliasOf.name}. Click to select the Library Object.`}
          draggable={false}
          onClick={(event) => {
            event.stopPropagation();
            onSelectParent(row.aliasOf!.id);
          }}
        >
          <ShareLinkIcon />
        </button>
      )}
      {row.childOf && (
        <button
          type="button"
          className={classes.toggle}
          tabIndex={-1}
          aria-label={`Child of ${row.childOf.name}: select the parent`}
          title={`Child of ${row.childOf.name}. Click to select the parent.`}
          data-info={`Child of ${row.childOf.name}. Click to select the parent.`}
          draggable={false}
          onClick={(event) => {
            event.stopPropagation();
            onSelectParent(row.childOf!.id);
          }}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            aria-hidden
            style={{ display: 'block', flex: 'none' }}
          >
            <path
              d="M2.5 0.5v7h7M6.5 4.5l3 3-3 3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
      <span className={classes.rowData}>{row.data}</span>
      {(row.kind === 'track' || row.kind === 'collection') && (
        <SoloButton
          tabIndex={-1}
          disabled={!writable}
          pressed={row.solo}
          inherited={row.inheritedSolo || row.passThroughSolo}
          soloInFront={soloInFront}
          label={`Solo ${row.name}`}
          info={
            row.inheritedSolo
              ? 'Soloed because a collection around it is soloed.'
              : row.passThroughSolo
                ? 'Passing through a soloed child.'
                : row.solo
                  ? 'Unsolo (Ctrl/Cmd+click additive, Alt+click solo in front)'
                  : 'Exclusive solo (Ctrl/Cmd+click additive, Alt+click solo in front)'
          }
          onToggle={(_next, event) =>
            onSolo({
              additive: event.ctrlKey || event.metaKey,
              soloInFront: event.altKey,
            })
          }
        />
      )}
      <MuteButton
        tabIndex={-1}
        disabled={!writable}
        pressed={row.mute}
        inherited={row.inheritedMute}
        label={`Mute ${row.name}`}
        info={
          row.inheritedMute
            ? 'Silent because a collection around it is muted.'
            : row.mute
              ? 'Unmute'
              : 'Mute'
        }
        onToggle={onMute}
      />
    </div>
  );
}
