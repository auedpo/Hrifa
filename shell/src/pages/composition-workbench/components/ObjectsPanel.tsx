import { useState, useSyncExternalStore } from 'react';
import { Text } from '@mantine/core';
import { Button, KitScope } from '../../../ui';
import { volumePercentToGain } from '../audio';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { useAuditionSettings } from '../auditionPreferences';
import { useCompositionSettings } from '../compositionSettings';
import { EnsureDataBlockOps } from '../dataBlockOps';
import { formatLength } from '../meterTime';
import { transportRhythmContext } from '../rhythmRealization';
import { LIBRARY_OBJECT_DRAG_MIME } from '../scene/arrangerCreation';
import { auditionObjectPlan } from '../scene/evaluateScene';
import { addLibraryObject, aliasesOfSource } from '../scene/libraryOps';
import { libraryObjectsOf, objectDataOf } from '../scene/sceneTypes';
import { layerSound } from '../sounds';
import { transportTimeline } from '../transport';
import { ShareLinkIcon } from './ArrangerTrackHeader';
import { useOpenDataBlock } from './OpenDataBlockContext';
import { newSceneEnv, useSceneEditor } from './SceneEditorContext';
import classes from './ObjectsPanel.module.css';

const AUDITION_VOLUME = 30;

/**
 * The Object Library dock panel (`objects`, sibling of `desk`; W-121). Lists project-wide Library
 * Objects (`trackRef: null`, `parentRef: null`, in no collection): drag onto an Arranger lane to
 * place a linked Alias, or Alt-drag for an independent copy. Desk (`W-68`) stays packet-only.
 */
export function ObjectsPanel() {
  return (
    <EnsureDataBlockOps>
      <ObjectsPanelBody />
    </EnsureDataBlockOps>
  );
}

function ObjectsPanelBody() {
  const editor = useSceneEditor();
  const { blocks, writable, session, updateSession } = editor;
  const openDataBlock = useOpenDataBlock();
  const engine = useAudioEngine();
  const { settings } = useCompositionSettings();
  const [auditionSettings] = useAuditionSettings();
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  const playingId = useSyncExternalStore(
    (listener) => engine.subscribe(listener),
    () => {
      for (const block of libraryObjectsOf(blocks)) {
        if (engine.clock?.(block.id) !== undefined) {
          return block.id;
        }
      }
      return null;
    }
  );

  const byId = new Map(blocks.map((block) => [block.id, block]));
  const items = libraryObjectsOf(blocks);
  const meter = settings.transport.meter;

  function handleNew() {
    const result = editor.commit((list) => addLibraryObject(list, newSceneEnv()));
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
    const built = auditionObjectPlan(blocks, objectId, {
      settings: { ...auditionSettings, loop: false },
      context: {
        pulseUnit: transportRhythmContext(settings.transport).pulseUnit,
        rhythmSound: layerSound(settings.sounds.rhythm, 0),
      },
      timeline: transportTimeline(settings.transport),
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
    if (result.ok && session.selectedId === objectId) {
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
          <span className={classes.hint}>Drag = Alias · Alt = Copy</span>
        </div>

        <div className={classes.list} data-testid="objects-library-list">
          {items.length === 0 ? (
            <Text className={classes.empty}>
              No Library Objects yet. Click &ldquo;+ New Object&rdquo; or right-click an Arranger
              block and choose &ldquo;Add to Library&rdquo;.
            </Text>
          ) : (
            items.map((block) => {
              const data = objectDataOf(block);
              if (!data) {
                return null;
              }
              const primary = data.primaryDataRef ? byId.get(data.primaryDataRef.id) : undefined;
              const aliases = aliasesOfSource(blocks, block.id);
              const aliasCount = aliases.length;
              const modCount = data.modifiers.length;
              const isSelected = session.selectedId === block.id;
              const isPlaying = playingId === block.id;
              const isConfirming = confirmDeleteId === block.id;
              const lengthLabel = formatLength(data.timeSpan.duration, meter);

              return (
                <div
                  key={block.id}
                  className={classes.card}
                  role="button"
                  tabIndex={0}
                  data-testid={`library-object-card-${block.id}`}
                  data-selected={isSelected}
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
