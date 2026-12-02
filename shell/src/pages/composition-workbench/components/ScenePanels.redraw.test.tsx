import { Profiler, type ReactNode } from 'react';
import { act, render, screen, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompositionSettingsProvider, useCompositionSettingsActions } from '../compositionSettings';
import { DataBlockOpsProvider } from '../dataBlockOps';
import { registerDataBlockType } from '../dataBlocks/registry';
import { collectionBlock as bundleBlock, collectionTestType } from '../dataBlocks/testTypes';
import { DeskProvider, useDeskActions, useDeskStatus, type DeskActions } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { rational } from '../musicalTime';
import { ParkGate } from '../PanelParkGate';
import { useOptionalSceneEvaluationContext } from '../scene/SceneEvaluationContext';
import { setBusSends, setGainDb } from '../scene/sceneOps';
import { writeSceneSession } from '../scene/sceneSession';
import {
  claveBlock,
  collectionBlock,
  emptyRhythmBlock,
  objectBlock,
  returnTrackBlock,
  sceneBlock,
  trackBlock,
} from '../scene/sceneTestHelpers';
import { WorkbenchSessions } from '../WorkbenchSessions';
import { ArrangerPanel } from './ArrangerPanel';
import { DataBlockEditorSlot } from './DataBlockEditorSlot';
import { DeviceChainPanel } from './DeviceChainPanel';
import { MixerPanel } from './MixerPanel';
import { ObjectsPanel } from './ObjectsPanel';
import { mockEngineState } from './sceneEngineMock';
import { OutlinerPanel, PropertiesPanel } from './ScenePanels';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

/** How many times each panel committed (a mount counts as one). */
const commits = new Map<string, number>();
function Counted({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Profiler id={id} onRender={() => commits.set(id, (commits.get(id) ?? 0) + 1)}>
      {children}
    </Profiler>
  );
}
const NO_INSTANCES: never[] = [];
const ignoreInstances = () => undefined;
const PANELS = ['arranger', 'outliner', 'mixer', 'chain', 'objects', 'properties'] as const;
const snapshotCounts = () => Object.fromEntries(PANELS.map((id) => [id, commits.get(id) ?? 0]));
/** The panels that committed since `before`. */
function redrawn(before: Record<string, number>): string[] {
  return PANELS.filter((id) => (commits.get(id) ?? 0) !== before[id]);
}

let actions: DeskActions | undefined;
let loading = true;
let settingsActions: ReturnType<typeof useCompositionSettingsActions> | undefined;
/** Every distinct scene evaluation the shared store published (one entry per new value). */
const evaluations: unknown[] = [];
function Grab() {
  actions = useDeskActions();
  loading = useDeskStatus().loading;
  settingsActions = useCompositionSettingsActions();
  const evaluation = useOptionalSceneEvaluationContext()?.evaluation;
  if (evaluation && evaluations[evaluations.length - 1] !== evaluation) {
    evaluations.push(evaluation);
  }
  return null;
}

async function renderScenePanels() {
  await seedDesk([
    claveBlock(),
    sceneBlock('s1', 'root'),
    returnTrackBlock('s1:return:reverb', 'Reverb'),
    returnTrackBlock('s1:return:delay', 'Delay'),
    collectionBlock('root', ['t1', 't2', 's1:return:reverb', 's1:return:delay']),
    trackBlock('t1', false, 'Track One'),
    trackBlock('t2', false, 'Track Two'),
    objectBlock(
      'o1',
      { start: 0, duration: 4, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
      'Lead'
    ),
    claveBlock('spare', 'Spare'),
  ]);
  writeSceneSession({ activeSceneId: 's1', selectedId: 't1' });
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <DataBlockOpsProvider instances={NO_INSTANCES} setInstances={ignoreInstances}>
          {/* The real provider stack the page uses, so the shared scene evaluation reaches every panel. */}
          <WorkbenchSessions>
            <Grab />
            <Counted id="arranger">
              <ArrangerPanel />
            </Counted>
            <Counted id="outliner">
              <OutlinerPanel />
            </Counted>
            <Counted id="mixer">
              <MixerPanel />
            </Counted>
            <Counted id="chain">
              <DeviceChainPanel />
            </Counted>
            <Counted id="objects">
              <ObjectsPanel />
            </Counted>
            <Counted id="properties">
              <PropertiesPanel />
            </Counted>
          </WorkbenchSessions>
        </DataBlockOpsProvider>
      </DeskProvider>
    </CompositionSettingsProvider>
  );
  await waitFor(() => expect(loading).toBe(false));
  await screen.findByLabelText('Mixer');
  await screen.findByRole('button', { name: 'Block Lead' });
  // Let the load settle, then count from here.
  await act(async () => {
    await Promise.resolve();
  });
}

function editDesk(edit: (list: ReturnType<DeskActions['latestDataBlockList']>) => unknown) {
  act(() => {
    const list = actions?.latestDataBlockList() ?? [];
    const next = edit(list);
    actions?.applyDataBlockList(next as Parameters<DeskActions['applyDataBlockList']>[0]);
  });
}

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
  commits.clear();
  evaluations.length = 0;
  settingsActions = undefined;
  actions = undefined;
  loading = true;
});

describe('scene panels redraw only for their own data (M4d)', () => {
  it('a send level on another track redraws only the Mixer', async () => {
    await renderScenePanels();
    const before = snapshotCounts();
    editDesk((list) => {
      const result = setBusSends(list, 't2', [
        { id: 'send-1', targetBusId: 's1:return:reverb', gainDb: -12 },
      ]);
      return result.ok ? result.blocks : list;
    });
    expect(redrawn(before)).toEqual(['mixer']);
  });

  it('a send level on the selected track redraws the Mixer, the Device chain and Properties', async () => {
    await renderScenePanels();
    const before = snapshotCounts();
    editDesk((list) => {
      const result = setBusSends(list, 't1', [
        { id: 'send-1', targetBusId: 's1:return:reverb', gainDb: -12 },
      ]);
      return result.ok ? result.blocks : list;
    });
    expect(redrawn(before)).toEqual(['mixer', 'chain', 'properties']);
  });

  it('a track gain redraws the Mixer and the Arranger lane header, not the Outliner or Objects', async () => {
    await renderScenePanels();
    const before = snapshotCounts();
    editDesk((list) => {
      const result = setGainDb(list, 't2', -6);
      return result.ok ? result.blocks : list;
    });
    expect(redrawn(before)).toEqual(['arranger', 'mixer']);
  });

  it('a Desk drop redraws only the panels that show the new clip', async () => {
    await renderScenePanels();
    const before = snapshotCounts();
    editDesk((list) => [
      ...list,
      objectBlock('o2', { start: 4, duration: 4, trackRef: { id: 't2' } }, 'Dropped'),
    ]);
    const changed = redrawn(before);
    expect(changed).toEqual(expect.arrayContaining(['arranger', 'outliner', 'objects']));
    expect(changed).not.toContain('mixer');
    expect(changed).not.toContain('chain');
    expect(screen.getByRole('button', { name: 'Block Dropped' })).toBeInTheDocument();
  });

  it('a desk block no object uses redraws no scene panel', async () => {
    await renderScenePanels();
    const before = snapshotCounts();
    editDesk((list) => [...list, claveBlock('unused', 'Unused')]);
    expect(redrawn(before)).toEqual([]);
  });

  it('New data-block redraws no scene panel and re-evaluates nothing', async () => {
    await renderScenePanels();
    const before = snapshotCounts();
    const evaluated = evaluations.length;
    act(() => {
      actions?.addBlankDataBlock('rhythm', rational(4));
    });
    expect(redrawn(before)).toEqual([]);
    expect(evaluations).toHaveLength(evaluated);
  });

  it('renaming a block no object uses redraws no scene panel and re-evaluates nothing', async () => {
    await renderScenePanels();
    const before = snapshotCounts();
    const evaluated = evaluations.length;
    act(() => actions?.renameDataBlock('spare', 'Spare renamed'));
    expect(redrawn(before)).toEqual([]);
    expect(evaluations).toHaveLength(evaluated);
  });

  it('a note edit in a block no object uses redraws no scene panel and re-evaluates nothing', async () => {
    await renderScenePanels();
    const before = snapshotCounts();
    const evaluated = evaluations.length;
    editDesk((list) =>
      list.map((block) =>
        block.id === 'spare' ? { ...block, payload: emptyRhythmBlock('spare').payload } : block
      )
    );
    expect(redrawn(before)).toEqual([]);
    expect(evaluations).toHaveLength(evaluated);
  });

  it('a note edit in a block the scene plays re-evaluates once', async () => {
    await renderScenePanels();
    const before = snapshotCounts();
    const evaluated = evaluations.length;
    editDesk((list) =>
      list.map((block) =>
        block.id === 'clave' ? { ...block, payload: emptyRhythmBlock('clave').payload } : block
      )
    );
    expect(evaluations).toHaveLength(evaluated + 1);
    expect(redrawn(before)).toContain('arranger');
  });

  it('a setting no scene panel shows redraws none and re-evaluates nothing; a tempo change re-evaluates once and redraws none', async () => {
    await renderScenePanels();
    let before = snapshotCounts();
    let evaluated = evaluations.length;
    act(() => settingsActions?.updateSettings({ colorByScaleDegree: true }));
    act(() => settingsActions?.updateSettings({ soloInFront: false }));
    expect(redrawn(before)).toEqual([]);
    expect(evaluations).toHaveLength(evaluated);

    before = snapshotCounts();
    evaluated = evaluations.length;
    act(() => settingsActions?.updateTransport({ tempo: 90 }));
    // The new evaluation has the same quarter-note lengths, previews and warnings, which is all any panel draws.
    expect(redrawn(before)).toEqual([]);
    expect(evaluations).toHaveLength(evaluated + 1);
  });

  it('a selection change redraws the panels that show the selection, once each', async () => {
    await renderScenePanels();
    const before = snapshotCounts();
    act(() => writeSceneSession({ selectedId: 't2' }));
    expect(redrawn(before).sort()).toEqual(
      ['arranger', 'chain', 'mixer', 'objects', 'outliner', 'properties'].sort()
    );
    const counts = Object.fromEntries(
      PANELS.map((id) => [id, (commits.get(id) ?? 0) - before[id]])
    );
    expect(counts).toEqual({
      arranger: 1,
      outliner: 1,
      mixer: 1,
      chain: 1,
      objects: 1,
      properties: 1,
    });
  });

  it('a zoom change redraws only the Arranger; a Properties tab change only Properties', async () => {
    await renderScenePanels();
    let before = snapshotCounts();
    act(() => writeSceneSession({ arrangerZoom: 200 }));
    expect(redrawn(before)).toEqual(['arranger']);
    before = snapshotCounts();
    act(() => writeSceneSession({ propertiesTab: 'scene' }));
    expect(redrawn(before)).toEqual(['properties']);
  });
});

describe('data-blocks reached through another data-block (M4d)', () => {
  it('editing a block used only through another block redraws the panels that show its parent', async () => {
    const unregister = registerDataBlockType(collectionTestType);
    try {
      await seedDesk([
        claveBlock(),
        claveBlock('deep', 'Deep'),
        bundleBlock('bundle', 'Bundle', [['a', 'part', 'deep']]),
        sceneBlock('s1', 'root'),
        returnTrackBlock('s1:return:reverb', 'Reverb'),
        returnTrackBlock('s1:return:delay', 'Delay'),
        collectionBlock('root', ['t1', 's1:return:reverb', 's1:return:delay']),
        trackBlock('t1', false, 'Track One'),
        objectBlock(
          'o1',
          { start: 0, duration: 4, primaryDataRef: { id: 'bundle' }, trackRef: { id: 't1' } },
          'Lead'
        ),
      ]);
      writeSceneSession({ activeSceneId: 's1', selectedId: 't1' });
      render(
        <CompositionSettingsProvider>
          <DeskProvider>
            <DataBlockOpsProvider instances={NO_INSTANCES} setInstances={ignoreInstances}>
              <WorkbenchSessions>
                <Grab />
                <Counted id="arranger">
                  <ArrangerPanel />
                </Counted>
                <Counted id="outliner">
                  <OutlinerPanel />
                </Counted>
                <Counted id="mixer">
                  <MixerPanel />
                </Counted>
              </WorkbenchSessions>
            </DataBlockOpsProvider>
          </DeskProvider>
        </CompositionSettingsProvider>
      );
      await waitFor(() => expect(loading).toBe(false));
      await screen.findByLabelText('Mixer');
      await act(async () => {
        await Promise.resolve();
      });
      const before = snapshotCounts();
      act(() => actions?.renameDataBlock('deep', 'Deep renamed'));
      const changed = redrawn(before);
      expect(changed).toEqual(expect.arrayContaining(['arranger', 'outliner']));
      expect(changed).not.toContain('mixer');
    } finally {
      unregister();
    }
  });
});

describe('parked panels (M4d)', () => {
  function parkedHost(parked: boolean) {
    return {
      'data-panel-host': 'p',
      ...(parked ? { 'data-parked': 'true' } : {}),
    };
  }

  async function renderParked() {
    await seedDesk([
      claveBlock(),
      sceneBlock('s1', 'root'),
      returnTrackBlock('s1:return:reverb', 'Reverb'),
      returnTrackBlock('s1:return:delay', 'Delay'),
      collectionBlock('root', ['t1', 's1:return:reverb', 's1:return:delay']),
      trackBlock('t1', false, 'Track One'),
      objectBlock(
        'o1',
        { start: 0, duration: 4, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
        'Lead'
      ),
    ]);
    writeSceneSession({ activeSceneId: 's1', selectedId: 't1' });
    const hosts = ['mixer', 'properties', 'editor', 'arranger', 'outliner'] as const;
    const utils = render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <DataBlockOpsProvider instances={NO_INSTANCES} setInstances={ignoreInstances}>
            {/* The real provider stack the page uses (scene evaluation, audio sync, playback host), so no
                context path (the scene evaluation reaches panels through one) can be missed. */}
            <WorkbenchSessions>
              <Grab />
              {hosts.map((id) => (
                <div key={id} data-testid={`host-${id}`} {...parkedHost(false)}>
                  <Counted id={id}>
                    <ParkGate>
                      {id === 'mixer' ? (
                        <MixerPanel />
                      ) : id === 'properties' ? (
                        <PropertiesPanel />
                      ) : id === 'arranger' ? (
                        <ArrangerPanel />
                      ) : id === 'outliner' ? (
                        <OutlinerPanel />
                      ) : (
                        <DataBlockEditorSlot dataBlockId="clave" onMissing={() => undefined} />
                      )}
                    </ParkGate>
                  </Counted>
                </div>
              ))}
            </WorkbenchSessions>
          </DataBlockOpsProvider>
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    await waitFor(() => expect(loading).toBe(false));
    await screen.findByLabelText('Mixer');
    await act(async () => {
      await Promise.resolve();
    });
    // Park both hosts the way the dock does (the mark the observer reads), then count from here.
    await act(async () => {
      for (const id of hosts) {
        screen.getByTestId(`host-${id}`).setAttribute('data-parked', 'true');
      }
      await Promise.resolve();
    });
    return utils;
  }

  const show = async (id: string) => {
    await act(async () => {
      screen.getByTestId(`host-${id}`).removeAttribute('data-parked');
      await Promise.resolve();
    });
  };

  it('a parked Mixer and Properties skip a desk edit, then show it once when shown', async () => {
    await renderParked();
    const mixerBefore = commits.get('mixer') ?? 0;
    const propertiesBefore = commits.get('properties') ?? 0;
    editDesk((list) =>
      list.map((block) => (block.id === 't1' ? { ...block, name: 'Renamed Track' } : block))
    );
    expect(commits.get('mixer') ?? 0).toBe(mixerBefore);
    expect(commits.get('properties') ?? 0).toBe(propertiesBefore);

    await show('mixer');
    expect(commits.get('mixer')).toBe(mixerBefore + 1);
    expect(screen.getAllByText('Renamed Track').length).toBeGreaterThan(0);

    await show('properties');
    expect(commits.get('properties')).toBe(propertiesBefore + 1);
    expect(screen.getByTestId('host-properties')).toHaveTextContent('Renamed Track');
  });

  it('a parked Arranger skips an edit, then shows the new data once when shown', async () => {
    await renderParked();
    const before = commits.get('arranger') ?? 0;
    editDesk((list) =>
      list.map((block) => (block.id === 'o1' ? { ...block, name: 'Renamed Lead' } : block))
    );
    expect(commits.get('arranger') ?? 0).toBe(before);
    await show('arranger');
    expect(commits.get('arranger')).toBe(before + 1);
    expect(screen.getByTestId('host-arranger')).toHaveTextContent('Renamed Lead');
  });

  it('a parked Arranger, Outliner and Properties skip a clip move (the scene evaluation changes)', async () => {
    await renderParked();
    const before = {
      arranger: commits.get('arranger') ?? 0,
      outliner: commits.get('outliner') ?? 0,
      properties: commits.get('properties') ?? 0,
    };
    editDesk((list) =>
      list.map((block) =>
        block.id === 'o1'
          ? objectBlock(
              'o1',
              { start: 1, duration: 4, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
              'Lead'
            )
          : block
      )
    );
    expect(commits.get('arranger') ?? 0).toBe(before.arranger);
    expect(commits.get('outliner') ?? 0).toBe(before.outliner);
    expect(commits.get('properties') ?? 0).toBe(before.properties);
    await show('arranger');
    expect(commits.get('arranger')).toBe(before.arranger + 1);
  });

  it('a parked open data-block editor skips an edit, then shows the new data once when shown', async () => {
    await renderParked();
    const before = commits.get('editor') ?? 0;
    act(() => actions?.renameDataBlock('clave', 'Renamed Clave'));
    expect(commits.get('editor') ?? 0).toBe(before);
    await show('editor');
    // Exactly one redraw, with the new data (the roll's modifier-key reset no longer queues a no-op update).
    expect(commits.get('editor')).toBe(before + 1);
    expect(screen.getByTestId('host-editor')).toHaveTextContent('Renamed Clave');
  });

  it('a parked panel skips a session change and shows the current selection when shown', async () => {
    await renderParked();
    const before = commits.get('mixer') ?? 0;
    act(() => writeSceneSession({ selectedId: null }));
    expect(commits.get('mixer') ?? 0).toBe(before);
    await show('mixer');
    expect(commits.get('mixer')).toBe(before + 1);
  });
});
