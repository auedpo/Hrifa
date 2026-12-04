import { act, render, screen, userEvent, waitFor, within } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompositionSettingsProvider } from '../compositionSettings';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { DeskProvider } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { readSceneSession, writeSceneSession } from '../scene/sceneSession';
import {
  claveBlock,
  collectionBlock,
  objectBlock,
  sceneBlock,
  trackBlock,
} from '../scene/sceneTestHelpers';
import { propertiesTarget, sameTarget } from './propertiesTarget';
import { mockEngineState } from './sceneEngineMock';
import { OutlinerPanel, PropertiesPanel } from './ScenePanels';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

const blocks = (): StoredDataBlock[] => [
  claveBlock(),
  sceneBlock('s', 'root'),
  collectionBlock('root', ['verse', 'solo']),
  collectionBlock('verse', ['bass'], {}, 'Verse'),
  trackBlock('bass', false, 'Bass'),
  trackBlock('solo', false, 'Solo'),
  objectBlock('clip', { start: 0, duration: 4, trackRef: { id: 'bass' } }, 'Clip'),
];

async function renderFor(selectedId: string | null) {
  await seedDesk(blocks());
  writeSceneSession({ activeSceneId: 's', selectedId });
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <OutlinerPanel />
        <PropertiesPanel />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
}

const rail = () => within(screen.getByRole('tablist', { name: 'Properties tabs' }));
const enabledTabs = () =>
  rail()
    .getAllByRole('tab')
    .filter((tab) => tab.getAttribute('aria-disabled') !== 'true')
    .map((tab) => tab.getAttribute('aria-label'));

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
});

describe('Properties tabs and breadcrumb (M4)', () => {
  it('target ids: clip -> Verse and Bass; track in Verse; root track; nothing', () => {
    expect(propertiesTarget(blocks(), 's', 'clip')).toMatchObject({
      kind: 'object',
      collectionId: 'verse',
      trackId: 'bass',
    });
    expect(propertiesTarget(blocks(), 's', 'bass')).toMatchObject({
      kind: 'track',
      collectionId: 'verse',
      trackId: 'bass',
    });
    expect(propertiesTarget(blocks(), 's', 'verse')).toMatchObject({
      kind: 'collection',
      collectionId: 'verse',
      trackId: undefined,
    });
    expect(propertiesTarget(blocks(), 's', 'solo').collectionId).toBeUndefined();
    expect(propertiesTarget(blocks(), 's', null).kind).toBe('none');
  });

  it('render-count guard: editing the selected block leaves the shell target equal', () => {
    const before = propertiesTarget(blocks(), 's', 'clip');
    const edited = blocks().map((block) =>
      block.id === 'clip' ? { ...block, name: 'Renamed clip' } : block
    );
    expect(sameTarget(before, propertiesTarget(edited, 's', 'clip'))).toBe(true);
  });

  it('a clip shows Scene, Collection, Track, Object, Modifiers, Data', async () => {
    await renderFor('clip');
    await waitFor(() => expect(enabledTabs()).toHaveLength(6));
    expect(enabledTabs()).toEqual(['Scene', 'Collection', 'Track', 'Object', 'Modifiers', 'Data']);
  });

  it('a track shows Scene, Collection, Track; a root track hides Collection; nothing shows Scene', async () => {
    await renderFor('bass');
    await waitFor(() => expect(enabledTabs()).toEqual(['Scene', 'Collection', 'Track']));
    act(() => writeSceneSession({ selectedId: 'solo' }));
    await waitFor(() => expect(enabledTabs()).toEqual(['Scene', 'Track']));
    act(() => writeSceneSession({ selectedId: null }));
    await waitFor(() => expect(enabledTabs()).toEqual(['Scene']));
  });

  it('the Track tab shows the track; the Verse breadcrumb opens the Collection tab', async () => {
    await renderFor('clip');
    await waitFor(() => expect(enabledTabs()).toHaveLength(6));
    await userEvent.click(rail().getByRole('tab', { name: 'Track' }));
    await waitFor(() => expect(screen.getByDisplayValue('Bass')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: /Open the collection tab: Verse/ }));
    await waitFor(() => expect(screen.getByDisplayValue('Verse')).toBeInTheDocument());
    expect(rail().getByRole('tab', { name: 'Collection' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(readSceneSession().selectedId).toBe('clip');
  });

  it('clicking an Outliner row opens the tab of its kind; a clip keeps Modifiers', async () => {
    await renderFor(null);
    await userEvent.click(await screen.findByRole('treeitem', { name: /Bass/ }));
    await waitFor(() =>
      expect(rail().getByRole('tab', { name: 'Track' })).toHaveAttribute('aria-selected', 'true')
    );
    await userEvent.click(screen.getByRole('treeitem', { name: /Clip/ }));
    await waitFor(() =>
      expect(rail().getByRole('tab', { name: 'Object' })).toHaveAttribute('aria-selected', 'true')
    );
    await userEvent.click(rail().getByRole('tab', { name: 'Modifiers' }));
    await userEvent.click(screen.getByRole('treeitem', { name: /Verse/ }));
    await waitFor(() =>
      expect(rail().getByRole('tab', { name: 'Collection' })).toHaveAttribute(
        'aria-selected',
        'true'
      )
    );
  });
});
