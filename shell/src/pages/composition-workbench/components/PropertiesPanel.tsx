import { memo, useCallback, useMemo } from 'react';
import { useStoreSelector } from '../../../lib/core/react';
import { KitScope } from '../../../ui';
import { EnsureDataBlockOps } from '../dataBlockOps';
import { auditionRefusal } from '../dataBlocks/registry';
import { useDeskSelector } from '../desk';
import {
  liveTabs,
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
import { PathNavContext, PropertiesRail, type PathNav } from './PropertiesTabs';
import {
  primaryBlockOf,
  propertiesTarget,
  sameTarget,
  type PropertiesTarget,
} from './propertiesTarget';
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
  const { kind, collectionId, trackId } = target;
  const scope = useMemo(() => ({ collectionId, trackId }), [collectionId, trackId]);
  const tab = resolvePropertiesTab(tabChoice, kind, scope);
  // The Collection and Track tabs each show their own block: the selection itself, or the one it sits in.
  const collectionTarget = useMemo(
    (): PropertiesTarget => ({ ...target, kind: 'collection', selectedId: collectionId }),
    [target, collectionId]
  );
  const trackTarget = useMemo(
    (): PropertiesTarget => ({
      ...target,
      kind: kind === 'master' ? 'master' : 'track',
      selectedId: trackId,
    }),
    [target, kind, trackId]
  );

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
  const pathNav = useMemo(
    (): PathNav => ({
      live: liveTabs(kind, scope),
      collectionId,
      trackId,
      active: tab,
      go: selectTab,
    }),
    [kind, scope, collectionId, trackId, tab, selectTab]
  );

  return (
    <NoteStoreProvider value={noteStore}>
      <PathNavContext.Provider value={pathNav}>
        <KitScope fill propertySplit>
          <section className={tabsClasses.tabs} aria-label="Properties">
            <PropertiesRail kind={kind} scope={scope} active={tab} onSelect={selectTab} />
            <div className={tabsClasses.body} role="tabpanel" aria-label={`${tab} properties`}>
              {tab === 'scene' && <PropertiesSceneTab target={target} />}
              {tab === 'collection' && <PropertiesCollectionTab target={collectionTarget} />}
              {tab === 'track' && <PropertiesCollectionTab target={trackTarget} />}
              {tab === 'object' && <PropertiesObjectTab target={target} />}
              {tab === 'modifiers' && <PropertiesModifiersTab target={target} />}
              {tab === 'data' && <PropertiesDataTab target={target} />}
              <StatusLine selectedId={target.selectedId} store={noteStore} />
            </div>
          </section>
        </KitScope>
      </PathNavContext.Provider>
    </NoteStoreProvider>
  );
}
