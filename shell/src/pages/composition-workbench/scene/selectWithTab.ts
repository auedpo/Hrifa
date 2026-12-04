import { readSceneSession, type PropertiesTab, type SceneSession } from './sceneSession';

/** What was clicked: a clip (Object), a collection, a track, or the master. */
export type ClickedKind = 'object' | 'collection' | 'track' | 'master';

/** The tabs that belong to each clicked kind (a clip owns Object, Modifiers and Data). */
const OWN_TABS: Record<ClickedKind, readonly PropertiesTab[]> = {
  object: ['object', 'modifiers', 'data'],
  collection: ['collection'],
  track: ['track'],
  master: ['track'],
};

/**
 * The Properties tab a click on an item picks (M4, human 2026-12-03): the open tab stays when it already belongs
 * to the clicked kind (clip to clip keeps Modifiers), else the kind's own tab opens.
 */
export function tabForClick(open: PropertiesTab, kind: ClickedKind): PropertiesTab {
  const own = OWN_TABS[kind];
  return own.includes(open) ? open : (own[0] ?? open);
}

/** The session patch of a click: the selection and its tab together, so one write never shows the wrong tab. */
export function selectionPatch(
  id: string,
  kind: ClickedKind,
  open: PropertiesTab
): Pick<SceneSession, 'selectedId' | 'propertiesTab'> {
  return { selectedId: id, propertiesTab: tabForClick(open, kind) };
}

/** `selectionPatch` against the open tab as stored right now (a click handler has no stale closure). */
export function selectWithTab(
  id: string,
  kind: ClickedKind
): Pick<SceneSession, 'selectedId' | 'propertiesTab'> {
  return selectionPatch(id, kind, readSceneSession().propertiesTab);
}
