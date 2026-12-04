import { memo, useCallback, useMemo } from 'react';
import { useStoreSelector } from '../../../lib/core/react';
import { KitScope } from '../../../ui';
import { EnsureDataBlockOps } from '../dataBlockOps';
import { auditionRefusal } from '../dataBlocks/registry';
import { useDeskSelector } from '../desk';
import {
  resolvePropertiesTab,
  useSceneSessionSelector,
  writeSceneSession,
  type PropertiesTab,
} from '../scene/sceneSession';
import { deepEqualData } from '../scene/sceneViews';
import { PropertiesCollectionTab } from './PropertiesCollectionTab';
import { PropertiesDataTab } from './PropertiesDataTab';
import { PropertiesModifiersTab } from './PropertiesModifiersTab';
import { PropertiesObjectTab } from './PropertiesObjectTab';
import { PropertiesSceneTab } from './PropertiesSceneTab';
import {
  NoteStoreProvider,
  useCreateNoteStore,
  type PropertiesNoteStore,
} from './PropertiesShared';
import { PropertiesRail } from './PropertiesTabs';
import { primaryBlockOf, propertiesTarget, sameTarget } from './propertiesTarget';
import tabsClasses from './PropertiesTabs.module.css';
import classes from './ScenePanels.module.css';

export function PropertiesPanel() {
  return (
    <EnsureDataBlockOps>
      <PropertiesBody />
    </EnsureDataBlockOps>
  );
}

/**
 * The line under the tabs: the last refusal or note written for this selection, else why the selected
 * object's data cannot be heard. It is its own component so a note redraws only it.
 */
const StatusLine = memo(function StatusLine({
  selectedId,
  store,
}: {
  selectedId: string | undefined;
  store: PropertiesNoteStore;
}) {
  const note = useStoreSelector(store, (state) => (state.id === selectedId ? state.text : ''));
  const primary = useDeskSelector((snapshot) => primaryBlockOf(snapshot.allDataBlocks, selectedId));
  const heardRefusal = useMemo(() => (primary ? auditionRefusal(primary) : null), [primary]);
  const text = note || heardRefusal || '';
  return (
    <div className={classes.line} title={text} role="status">
      {text}
    </div>
  );
});

/**
 * The Properties shell: the rail and the one tab that shows. It reads only the selection's id and kind, the
 * active scene's id and the tab choice, so editing the selected block never redraws it. Each tab is its own
 * component with only the subscriptions it needs; a tab that is not showing is not mounted, so it never
 * redraws (the redraw guard, M4d).
 */
function PropertiesBody() {
  const activeSceneId = useSceneSessionSelector((session) => session.activeSceneId);
  const sessionSelectedId = useSceneSessionSelector((session) => session.selectedId);
  const target = useDeskSelector(
    (snapshot) => propertiesTarget(snapshot.allDataBlocks, activeSceneId, sessionSelectedId),
    sameTarget
  );
  const tabChoice = useSceneSessionSelector(
    (current) => ({
      propertiesTab: current.propertiesTab,
      lastObjectTab: current.lastObjectTab,
      lastCollectionTab: current.lastCollectionTab,
    }),
    deepEqualData
  );
  const noteStore = useCreateNoteStore();
  const { kind } = target;
  const tab = resolvePropertiesTab(tabChoice, kind);

  const selectTab = useCallback(
    (next: PropertiesTab) => {
      writeSceneSession({
        propertiesTab: next,
        ...(kind === 'object'
          ? { lastObjectTab: next }
          : kind === 'collection' || kind === 'track' || kind === 'master'
            ? { lastCollectionTab: next }
            : {}),
      });
    },
    [kind]
  );

  return (
    <NoteStoreProvider value={noteStore}>
      <KitScope fill propertySplit>
        <section className={tabsClasses.tabs} aria-label="Properties">
          <PropertiesRail kind={kind} active={tab} onSelect={selectTab} />
          <div className={tabsClasses.body} role="tabpanel" aria-label={`${tab} properties`}>
            {tab === 'scene' && <PropertiesSceneTab target={target} />}
            {tab === 'collection' && <PropertiesCollectionTab target={target} />}
            {tab === 'object' && <PropertiesObjectTab target={target} />}
            {tab === 'modifiers' && <PropertiesModifiersTab target={target} />}
            {tab === 'data' && <PropertiesDataTab target={target} />}
            <StatusLine selectedId={target.selectedId} store={noteStore} />
          </div>
        </section>
      </KitScope>
    </NoteStoreProvider>
  );
}
