import { Text } from '@mantine/core';
import { SectionGroup } from '../../../ui';
import { useDeskSelector } from '../desk';
import { deepEqualData } from '../scene/sceneViews';
import { CompositionSettingsSections } from './CompositionSettingsPanel';
import { RenameField, useTabActions } from './PropertiesShared';
import { IdRow, PathLine } from './PropertiesTabs';
import { propertiesPathSteps, type PropertiesTarget } from './propertiesTarget';
import classes from './ScenePanels.module.css';

/** The active scene block, whole. */
function useActiveScene(sceneId: string | null) {
  return useDeskSelector((snapshot) =>
    sceneId === null ? null : (snapshot.allDataBlocks.find((block) => block.id === sceneId) ?? null)
  );
}

/** The path line and the scene's name. */
function SceneHeader({ target }: { target: PropertiesTarget }) {
  const { sceneId, selectedId } = target;
  const scene = useActiveScene(sceneId);
  // The first step of the path: the scene (or a library Object's own name), by value.
  const firstStep = useDeskSelector(
    (snapshot) =>
      propertiesPathSteps(snapshot.allDataBlocks, sceneId, selectedId ?? null).slice(0, 1),
    deepEqualData
  );
  const { apply, deskReason } = useTabActions(selectedId);
  return (
    <>
      <PathLine steps={firstStep} />
      {scene && (
        <IdRow tab="scene">
          <RenameField
            targetId={scene.id}
            name={scene.name}
            disabled={deskReason !== null}
            apply={apply}
          />
        </IdRow>
      )}
    </>
  );
}

/**
 * The Scene tab: the scene's name and the composition settings. This
 * outer component reads only the target, and the parts below read the scene block, never the selection's
 * data, so editing the selected object never redraws it. Mounted only while it shows.
 */
export function PropertiesSceneTab({ target }: { target: PropertiesTarget }) {
  return (
    <>
      <SceneHeader target={target} />
      <SectionGroup>
        {target.kind === 'none' && (
          <Text className={classes.empty}>Select an object or a collection in the Outliner.</Text>
        )}
        <CompositionSettingsSections />
      </SectionGroup>
    </>
  );
}
