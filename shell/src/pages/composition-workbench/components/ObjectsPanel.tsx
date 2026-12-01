import { useState, useSyncExternalStore } from 'react';
import { Text } from '@mantine/core';
import { Button, KitScope } from '../../../ui';
import { volumePercentToGain } from '../audio';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { auditionSettingsStore } from '../auditionPreferences';
import {
  useCompositionSettingsSelector,
  useCompositionSettingsStore,
} from '../compositionSettings';
import { EnsureDataBlockOps } from '../dataBlockOps';
import { isPacketBlock } from '../dataBlocks/registry';
import { useDeskActions } from '../desk';
import { formatLength } from '../meterTime';
import { transportRhythmContext } from '../rhythmRealization';
import { LIBRARY_OBJECT_DRAG_MIME } from '../scene/arrangerCreation';
import { BARE_RHYTHM_SCENE_SOUND, auditionObjectPlan } from '../scene/evaluateScene';
import {
  addLibraryObject,
  addToLibrary,
  aliasesOfSource,
  uniqueObjectsOf,
} from '../scene/libraryOps';
import { isLibraryObject, libraryObjectsOf, objectDataOf } from '../scene/sceneTypes';
import { transportTimeline } from '../transport';
import { ShareLinkIcon } from './ArrangerTrackHeader';
import { DataBlockPreview } from './DataBlockPreview';
import { useOpenDataBlock } from './OpenDataBlockContext';
import { newSceneEnv, useSceneActions, useSceneView, useSceneWritable } from './SceneEditorContext';
import classes from './ObjectsPanel.module.css';

const AUDITION_VOLUME = 30;
type ObjectsFilter = 'library' | 'all';

/**
 * The Object Library dock panel (`objects`, sibling of `desk`; W-121).
 * - `Library`: explicit Library Objects (`trackRef: null`, `parentRef: null`, in no collection).
 * - `All`: deduplicated view of every unique Object in the project (Library Objects + placed
 *   non-alias Objects). Dragging any card onto an Arranger lane places a linked Alias (auto-
 *   promoting an ordinary placed Object into the Library on first reuse); Alt-drag places a copy.
 */
export function ObjectsPanel() {
  return (
    <EnsureDataBlockOps>
      <ObjectsPanelBody />
    </EnsureDataBlockOps>
  );
}

function ObjectsPanelBody() {
  const { blocks, selectedId } = useSceneView('structure');
  const writable = useSceneWritable();
  const editor = useSceneActions();
  const { updateSession } = editor;
  const { latestDataBlockList } = useDeskActions();
  const openDataBlock = useOpenDataBlock();
  const engine = useAudioEngine();
  const meter = useCompositionSettingsSelector((settings) => settings.transport.meter);
  // Read only when an object is auditioned, so a tempo or audition change redraws nothing here.
  const settingsStore = useCompositionSettingsStore();
  const [filter, setFilter] = useState<ObjectsFilter>('library');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  const libraryItems = libraryObjectsOf(blocks);
  const allItems = uniqueObjectsOf(blocks);
  const items = filter === 'library' ? libraryItems : allItems;

  const playingId = useSyncExternalStore(
    (listener) => engine.subscribe(listener),
    () => {
      for (const block of allItems) {
        if (engine.clock?.(block.id) !== undefined) {
          return block.id;
        }
      }
      return null;
    }
  );

  const byId = new Map(blocks.map((block) => [block.id, block]));

  function handleNew() {
    const result = editor.commit((list) => addLibraryObject(list, newSceneEnv()));
    setMessage(result.ok ? '' : result.error);
    if (result.ok && result.created[0]) {
      updateSession({ selectedId: result.created[0] });
    }
  }

  function handlePromote(objectId: string) {
    const result = editor.commit((list) => addToLibrary(list, newSceneEnv(), objectId));
    setMessage(result.ok ? '' : result.error);
    if (result.ok && result.created[0]) {
      updateSession({ selectedId: result.created[0] });
    }
  }

  async function handleAudition(objectId: string) {
    if (playingId === objectId) {
      engine.stopSource(objectId);
      setMessage('');
      return;
    }
    const { transport } = settingsStore.get();
    const built = auditionObjectPlan(latestDataBlockList(), objectId, {
      settings: { ...auditionSettingsStore.get(), loop: false },
      context: {
        pulseUnit: transportRhythmContext(transport).pulseUnit,
        rhythmSound: BARE_RHYTHM_SCENE_SOUND,
      },
      timeline: transportTimeline(transport),
    });
    if (!built.ok) {
      setMessage(built.reason);
      return;
    }
    setMessage('');
    try {
      await engine.play({
        plan: built.plan,
        busGains: { preview: volumePercentToGain(AUDITION_VOLUME) },
        followTransport: true,
        loop: false,
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not audition object.');
    }
  }

  function handleDelete(objectId: string) {
    const result = editor.remove(objectId);
    setConfirmDeleteId(null);
    setMessage(result.ok ? '' : result.error);
    if (result.ok && selectedId === objectId) {
      updateSession({ selectedId: null });
    }
  }

  return (
    <KitScope>
      <section className={classes.panel} aria-label="Objects">
        <div className={classes.toolbar}>
          <Button
            variant="default"
            disabled={!writable}
            data-info="Create a new Library Object. Drag it onto an Arranger track to place linked Aliases."
            onClick={handleNew}
          >
            + New Object
          </Button>
          <div className={classes.filterGroup} role="group" aria-label="Object filter">
            <Button
              variant={filter === 'library' ? 'filled' : 'default'}
              aria-pressed={filter === 'library'}
              data-info="Show only Library Objects."
              onClick={() => setFilter('library')}
            >
              Library ({libraryItems.length})
            </Button>
            <Button
              variant={filter === 'all' ? 'filled' : 'default'}
              aria-pressed={filter === 'all'}
              data-info="Show every unique Object in the project. Dragging a placed Object onto the Arranger auto-promotes it into a Library Object and places a linked Alias."
              onClick={() => setFilter('all')}
            >
              All ({allItems.length})
            </Button>
          </div>
          <span className={classes.hint}>Drag = Alias · Alt = Copy</span>
        </div>

        <div className={classes.list} data-testid="objects-library-list">
          {items.length === 0 ? (
            <Text className={classes.empty}>
              {filter === 'library'
                ? 'No Library Objects yet. Click "+ New Object", switch to All to drag any placed object as an Alias, or right-click an Arranger block and choose "Add to Library".'
                : 'No Objects in this project yet. Click "+ New Object" or double-click a track in the Arranger.'}
            </Text>
          ) : (
            items.map((block) => {
              const data = objectDataOf(block);
              if (!data) {
                return null;
              }
              const isLib = isLibraryObject(blocks, block.id);
              const primary = data.primaryDataRef ? byId.get(data.primaryDataRef.id) : undefined;
              const aliases = isLib ? aliasesOfSource(blocks, block.id) : [];
              const aliasCount = aliases.length;
              const modCount = data.modifiers.length;
              const isSelected = selectedId === block.id;
              const isPlaying = playingId === block.id;
              const isConfirming = confirmDeleteId === block.id;
              const lengthLabel = formatLength(data.timeSpan.duration, meter);
              const trackName = data.trackRef ? byId.get(data.trackRef.id)?.name : undefined;

              return (
                <div
                  key={block.id}
                  className={classes.card}
                  role="button"
                  tabIndex={0}
                  data-testid={`library-object-card-${block.id}`}
                  data-selected={isSelected}
                  data-library={isLib}
                  draggable={writable}
                  onDragStart={(event) => {
                    event.dataTransfer.setData(LIBRARY_OBJECT_DRAG_MIME, block.id);
                    event.dataTransfer.effectAllowed = 'copyLink';
                  }}
                  onClick={() => updateSession({ selectedId: block.id })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      updateSession({ selectedId: block.id });
                    }
                  }}
                  onDoubleClick={() => {
                    updateSession({ selectedId: block.id });
                    if (primary) {
                      openDataBlock?.(primary.id);
                    }
                  }}
                >
                  <div className={classes.cardTop}>
                    <span className={classes.name} title={block.name}>
                      {block.name}
                    </span>
                    {isLib ? (
                      <span
                        className={classes.aliasBadge}
                        data-active={aliasCount > 0}
                        title={
                          aliasCount === 1
                            ? '1 linked Alias on the timeline'
                            : `${aliasCount} linked Aliases on the timeline`
                        }
                      >
                        {aliasCount > 0 && <ShareLinkIcon />}
                        {aliasCount === 1 ? '1 alias' : `${aliasCount} aliases`}
                      </span>
                    ) : (
                      <span
                        className={classes.aliasBadge}
                        data-active="false"
                        title="Placed on track. Drag onto the Arranger to auto-promote into a Library Object and place a linked Alias."
                      >
                        {trackName ?? 'On track'}
                      </span>
                    )}
                  </div>

                  <div className={classes.previewScreen} data-testid={`object-preview-${block.id}`}>
                    {primary && isPacketBlock(primary) ? (
                      <DataBlockPreview packet={primary.payload.packet} />
                    ) : (
                      <span className={classes.previewEmpty}>No data-block</span>
                    )}
                  </div>

                  <div className={classes.meta}>
                    <span className={classes.chip}>{primary ? primary.name : 'Empty'}</span>
                    <span className={classes.chip}>{lengthLabel}</span>
                    <span className={classes.chip}>{data.mapping}</span>
                    <span className={classes.chip}>
                      {modCount === 1 ? '1 mod' : `${modCount} mods`}
                    </span>
                  </div>

                  <div className={classes.actions}>
                    <Button
                      variant={isPlaying ? 'filled' : 'default'}
                      aria-label={isPlaying ? `Stop ${block.name}` : `Audition ${block.name}`}
                      disabled={!primary}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleAudition(block.id);
                      }}
                      onDoubleClick={(event) => event.stopPropagation()}
                    >
                      {isPlaying ? 'Stop' : 'Audition'}
                    </Button>
                    {!isLib && (
                      <Button
                        variant="default"
                        disabled={!writable}
                        data-info="Promote this placed Object into the Library and convert it into a linked Alias."
                        onClick={(event) => {
                          event.stopPropagation();
                          handlePromote(block.id);
                        }}
                        onDoubleClick={(event) => event.stopPropagation()}
                      >
                        Add to Library
                      </Button>
                    )}
                    <span className={classes.spacer} />
                    {isConfirming ? (
                      <>
                        <Button
                          variant="default"
                          color="red"
                          disabled={!writable}
                          onClick={(event) => {
                            event.stopPropagation();
                            handleDelete(block.id);
                          }}
                          onDoubleClick={(event) => event.stopPropagation()}
                        >
                          {aliasCount > 0 ? `Make ${aliasCount} unique & delete` : 'Confirm delete'}
                        </Button>
                        <Button
                          variant="subtle"
                          onClick={(event) => {
                            event.stopPropagation();
                            setConfirmDeleteId(null);
                          }}
                          onDoubleClick={(event) => event.stopPropagation()}
                        >
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button
                        variant="subtle"
                        disabled={!writable}
                        aria-label={`Delete ${block.name}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (aliasCount > 0) {
                            setConfirmDeleteId(block.id);
                          } else {
                            handleDelete(block.id);
                          }
                        }}
                        onDoubleClick={(event) => event.stopPropagation()}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className={classes.status} role="status">
          {message}
        </div>
      </section>
    </KitScope>
  );
}
