import { fireEvent, render, screen, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ScrubNumber } from '../../../ui';
import { transportStore } from '../audio/transportStore';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { rational } from '../musicalTime';
import { ScenePlaybackHost } from '../scene/ScenePlaybackHost';
import { writeSceneSession } from '../scene/sceneSession';
import {
  claveBlock,
  collectionBlock,
  objectBlock,
  sceneBlock,
  trackBlock,
} from '../scene/sceneTestHelpers';
import { ArrangerPanel } from './ArrangerPanel';
import { PositionScrub } from './PositionScrub';
import { mockEngineState } from './sceneEngineMock';
import { TransportBar } from './TransportBar';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

// Space ALWAYS plays and stops (human 2026-12-01); only a field in text entry keeps it.
async function renderTransportWithControls() {
  await seedDesk([
    claveBlock(),
    sceneBlock('scene-1', 'root'),
    collectionBlock('root', ['t1']),
    trackBlock('t1', false, 'Track 1'),
    objectBlock(
      'lead',
      { start: 0, duration: 8, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
      'Lead'
    ),
  ]);
  writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <TransportBar selectedInstanceId={null} />
        <ScrubNumber aria-label="Send level" value={0.5} onChange={() => undefined} />
        <PositionScrub
          aria-label="Start"
          value={rational(0, 1)}
          meter="4/4"
          kind="position"
          onCommit={() => null}
        />
        <div role="treeitem" aria-selected="true" tabIndex={0} aria-label="Outliner node row" />
        <div role="row" tabIndex={0} aria-label="Data block row" />
        <ScenePlaybackHost />
        <ArrangerPanel />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
  await screen.findByRole('button', { name: 'Block Lead' }, { timeout: 5000 });
}

const space = (target: Element, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', {
    key: ' ',
    code: 'Space',
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
};
const live = () => mockEngineState.live().length;

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
  transportStore.reset();
  document.querySelectorAll('[data-test-extra]').forEach((el) => el.remove());
});

describe('Space always plays and stops', () => {
  it('toggles from every focused control, with an unrelated dialog in the DOM, and types in text fields', async () => {
    await renderTransportWithControls();
    const targets: [string, () => HTMLElement][] = [
      [
        'ScrubNumber (Mixer send level)',
        () => screen.getByRole('spinbutton', { name: 'Send level' }),
      ],
      ['PositionScrub', () => screen.getByRole('spinbutton', { name: 'Start' })],
      ['Mute button', () => screen.getByRole('button', { name: 'Mute Track 1' })],
      ['Arranger grid', () => screen.getByRole('grid', { name: 'Scene timeline' })],
      ['Outliner node row', () => screen.getByRole('treeitem', { name: 'Outliner node row' })],
      ['data-block row', () => screen.getByRole('row', { name: 'Data block row' })],
    ];
    for (const [label, find] of targets) {
      const el = find();
      el.focus();
      const down = space(el);
      await waitFor(() => expect(live(), `${label} starts`).toBeGreaterThan(0));
      expect(down.defaultPrevented, `${label} prevents default`).toBe(true);
      expect(screen.queryByRole('textbox', { name: 'Send level' })).toBeNull();
      expect(screen.queryByRole('textbox', { name: 'Start' })).toBeNull();
      space(el);
      await waitFor(() => expect(live(), `${label} stops`).toBe(0));
    }

    // An unrelated (even hidden) dialog in the DOM does not block Space.
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('data-test-extra', '');
    dialog.hidden = true;
    document.body.appendChild(dialog);
    const grid = screen.getByRole('grid', { name: 'Scene timeline' });
    space(grid);
    await waitFor(() => expect(live()).toBeGreaterThan(0));
    space(grid);
    await waitFor(() => expect(live()).toBe(0));

    // A text field (the Outliner rename field) keeps Space for typing.
    const playedBefore = mockEngineState.played.length;
    const rename = document.createElement('input');
    rename.type = 'text';
    rename.setAttribute('data-test-extra', '');
    document.body.appendChild(rename);
    rename.focus();
    expect(space(rename).defaultPrevented).toBe(false);
    expect(mockEngineState.played).toHaveLength(playedBefore);
    expect(live()).toBe(0);
  });

  it('header Play starts and Space then stops', async () => {
    await renderTransportWithControls();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(live()).toBeGreaterThan(0));
    space(screen.getByRole('button', { name: 'Mute Track 1' }));
    await waitFor(() => expect(live()).toBe(0));
  });
});
