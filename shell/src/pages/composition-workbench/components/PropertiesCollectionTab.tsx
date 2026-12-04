import { useMemo } from 'react';
import { SectionGroup } from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { useDeskSelector } from '../desk';
import { arrangerLanes } from '../scene/arrangerLanes';
import { returnBusesOf, returnToggleReason } from '../scene/returnTrackOps';
import { objectsOnTrack } from '../scene/sceneOps';
import { collectionDataOf, sceneDataOf, trackDataOf } from '../scene/sceneTypes';
import { deepEqualData, sceneViewBlocks } from '../scene/sceneViews';
import { ChannelStripInspector, MasterChannelInspector } from './ChannelStripInspector';
import { RenameField, useTabActions } from './PropertiesShared';
import { IdRow, PathLine } from './PropertiesTabs';
import { propertiesPathSteps, type PropertiesTarget } from './propertiesTarget';

/** The selected collection or track block, whole (every mix field). */
function useSelectedBlock(selectedId: string | undefined) {
  return useDeskSelector((snapshot) =>
    selectedId === undefined
      ? undefined
      : snapshot.allDataBlocks.find((candidate) => candidate.id === selectedId)
  );
}

/** The path line and the name field. Redraws when the path or the name changes. */
function CollectionHeader({ target }: { target: PropertiesTarget }) {
  const { sceneId, selectedId } = target;
  const block = useSelectedBlock(selectedId);
  const isTrack = useMemo(() => trackDataOf(block) !== null, [block]);
  const isMaster = target.kind === 'master';
  const steps = useDeskSelector(
    (snapshot) => propertiesPathSteps(snapshot.allDataBlocks, sceneId, selectedId ?? null),
    deepEqualData
  );
  const { apply, deskReason } = useTabActions(selectedId);
  return (
    <>
      <PathLine steps={steps} />
      {!isMaster && (
        <IdRow tab={isTrack ? 'track' : 'collection'}>
          <RenameField
            targetId={block?.id}
            name={block?.name ?? ''}
            disabled={deskReason !== null}
            apply={apply}
          />
        </IdRow>
      )}
    </>
  );
}

/**
 * The channel strip of the selected collection or track. It reads the block whole, the scene's return and
 * track names (by value) and the object count of the track. It sits below the `SectionGroup` (which makes a
 * new context value whenever it redraws, and that would redraw every section however they are memoized), so a
 * block change reaches the sections only as props, and `ChannelStripInspector` memoizes each section.
 */
function CollectionStrip({ target }: { target: PropertiesTarget }) {
  const { sceneId, selectedId } = target;
  const id = selectedId ?? '';
  const block = useSelectedBlock(selectedId);
  const track = useMemo(() => trackDataOf(block), [block]);
  const collection = useMemo(() => collectionDataOf(block), [block]);
  // The scene's return tracks and track names, by value: a send level or an Insert FX on any track
  // leaves these lists (and so the Sends section) unchanged.
  const returns = useDeskSelector(
    (snapshot) =>
      sceneId === null
        ? undefined
        : returnBusesOf(sceneViewBlocks('mixer', snapshot.allDataBlocks), sceneId).map((bus) => ({
            id: bus.id,
            name: bus.name,
          })),
    deepEqualData
  );
  const sceneTracks = useDeskSelector(
    (snapshot) =>
      sceneId === null
        ? undefined
        : arrangerLanes(sceneViewBlocks('mixer', snapshot.allDataBlocks), sceneId).map((lane) => ({
            id: lane.id,
            name: lane.name,
          })),
    deepEqualData
  );
  const toggleReason = useDeskSelector((snapshot) =>
    track && selectedId !== undefined
      ? returnToggleReason(sceneViewBlocks('mixer', snapshot.allDataBlocks), selectedId)
      : null
  );
  const objectCount = useDeskSelector((snapshot) =>
    track ? objectsOnTrack(snapshot.allDataBlocks, id).length : undefined
  );
  const engine = useAudioEngine();
  const { apply, deskReason } = useTabActions(selectedId);
  return (
    <ChannelStripInspector
      busId={id}
      sceneId={sceneId}
      hasScene={sceneId !== null}
      returns={returns}
      sceneTracks={sceneTracks}
      returnToggleReason={toggleReason}
      track={track ?? undefined}
      collection={collection ?? undefined}
      objectCount={objectCount}
      disabled={deskReason !== null}
      engine={engine}
      apply={apply}
    />
  );
}

/**
 * The Collection tab (a collection or a track): the channel strip, Synth, Insert FX and Sends. This outer
 * component reads only the target, so it redraws on a selection change, never for an edit of the block.
 * Mounted only while it shows.
 */
function MasterStrip({ target }: { target: PropertiesTarget }) {
  const { sceneId } = target;
  const scene = useDeskSelector((snapshot) =>
    sceneId === null ? undefined : snapshot.allDataBlocks.find((block) => block.id === sceneId)
  );
  const sceneData = useMemo(() => sceneDataOf(scene), [scene]);
  const engine = useAudioEngine();
  const { apply, deskReason } = useTabActions(target.selectedId);
  if (sceneId === null || !sceneData) {
    return null;
  }
  return (
    <MasterChannelInspector
      sceneId={sceneId}
      scene={sceneData}
      disabled={deskReason !== null}
      engine={engine}
      apply={apply}
    />
  );
}

export function PropertiesCollectionTab({ target }: { target: PropertiesTarget }) {
  if (target.kind === 'master') {
    return (
      <>
        <CollectionHeader target={target} />
        <SectionGroup>
          <MasterStrip target={target} />
        </SectionGroup>
      </>
    );
  }
  return (
    <>
      <CollectionHeader target={target} />
      <SectionGroup>
        <CollectionStrip target={target} />
      </SectionGroup>
    </>
  );
}
