import { useEffect } from 'react';
import { act, render, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { CompositionSettingsProvider, useCompositionSettings } from '../compositionSettings';
import {
  DeskProvider,
  useDeskActions,
  useDeskSelector,
  useDeskStatus,
  type DeskActions,
} from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { rationalToNumber } from '../musicalTime';
import {
  SceneEvaluationProvider,
  useOptionalSceneEvaluationContext,
} from './SceneEvaluationContext';
import { writeSceneSession } from './sceneSession';
import {
  claveBlock,
  collectionBlock,
  objectBlock,
  sceneBlock,
  trackBlock,
} from './sceneTestHelpers';
import { objectDataOf } from './sceneTypes';

let actions: DeskActions | undefined;
let loading = true;
const seen: {
  deskLength: number | null;
  planQuarters: number | null;
  tempo: number;
  evaluation: unknown;
}[] = [];
let setTempo: (tempo: number) => void = () => undefined;

function Reader() {
  actions = useDeskActions();
  loading = useDeskStatus().loading;
  const deskLength = useDeskSelector((snapshot) => {
    const data = objectDataOf(snapshot.allDataBlocks.find((block) => block.id === 'o1'));
    return data ? rationalToNumber(data.timeSpan.duration) : null;
  });
  const { settings, updateTransport } = useCompositionSettings();
  setTempo = (tempo) => updateTransport({ tempo });
  const evaluation = useOptionalSceneEvaluationContext()?.evaluation;
  const planQuarters = evaluation ? rationalToNumber(evaluation.plan.duration.quarterNotes) : null;
  useEffect(() => {
    seen.push({ deskLength, planQuarters, tempo: settings.transport.tempo, evaluation });
  });
  return null;
}

describe('scene evaluation store (M4d)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetHistory();
    seen.length = 0;
    actions = undefined;
    loading = true;
  });

  async function mount() {
    await seedDesk([
      claveBlock(),
      sceneBlock('s1', 'root'),
      collectionBlock('root', ['t1']),
      trackBlock('t1', false, 'Track One'),
      objectBlock(
        'o1',
        { start: 0, duration: 4, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
        'Lead'
      ),
    ]);
    writeSceneSession({ activeSceneId: 's1', selectedId: null });
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <SceneEvaluationProvider>
            <Reader />
          </SceneEvaluationProvider>
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    await waitFor(() => expect(loading).toBe(false));
    await act(async () => {
      await Promise.resolve();
    });
  }

  it('an effect in the commit of a playable edit sees the plan of the same desk', async () => {
    await mount();
    const before = seen.at(-1);
    expect(before?.deskLength).toBe(4);
    expect(before?.planQuarters).not.toBeNull();
    seen.length = 0;
    act(() => {
      const list = actions?.latestDataBlockList() ?? [];
      actions?.applyDataBlockList(
        list.map((block) =>
          block.id === 'o1'
            ? objectBlock(
                'o1',
                { start: 0, duration: 8, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
                'Lead'
              )
            : block
        )
      );
    });
    const after = seen.filter((entry) => entry.deskLength === 8);
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((entry) => entry.planQuarters === after[0].planQuarters)).toBe(true);
    // Nothing in the edit's commits shows the old plan next to the new desk.
    expect(after[0].planQuarters).not.toBe(before?.planQuarters);
  });

  it('an effect in the commit of a tempo change sees an evaluation built for the new tempo', async () => {
    await mount();
    const before = seen.at(-1);
    expect(before?.evaluation).toBeTruthy();
    const newTempo = (before?.tempo ?? 100) + 20;
    seen.length = 0;
    act(() => setTempo(newTempo));
    const after = seen.filter((entry) => entry.tempo === newTempo);
    expect(after.length).toBeGreaterThan(0);
    // Never the old evaluation next to the new tempo, not even in the first commit.
    expect(after.every((entry) => entry.evaluation !== before?.evaluation)).toBe(true);
  });
});
