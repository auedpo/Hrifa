/**
 * THE redraw guard (M4d). It mounts the real workbench page (every provider, the dock and EVERY registered panel,
 * each with a commit counter from `workbenchPanel`) and runs a table of actions. Each row names the EXACT set of
 * panels allowed to redraw; any other panel that redraws fails the test, naming the panel and the action. A panel
 * that is registered without a counter fails too, so a new panel cannot slip in unguarded.
 *
 * THE SETS ARE THE CONTRACT (the consumer table in `arcs/workbench/ARC.md` M4d, confirmed by the human). They were
 * set by the orchestrator, not by a builder. NEVER widen a set to make this test pass: fix the panel. A panel joins a
 * row only when it visibly SHOWS a value that changes for that action, approved by the orchestrator, with that
 * value named in a comment on the row. There are no known gaps.
 */
import { act, fireEvent, render, screen, userEvent, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeDocker, makeStore, makeWorkspace } from '../../lib/stage';
import { CompositionWorkbenchPage } from '../CompositionWorkbench.page';
import type { useCompositionSettingsActions } from './compositionSettings';
import type { CompositionNodeInstance } from './compositionWorkspace';
import type { DeskActions } from './desk';
import { seedDesk } from './deskTestUtils';
import { resetHistory } from './history';
import { setNodeCommitProbe, setPanelCommitProbe } from './layout/panelProbe';
import { COUNTED_PANEL_IDS, WORKBENCH_KINDS } from './layout/workbenchPanels';
import {
  ARRANGER_PANEL,
  CANVAS_PANEL,
  CHORDS_PANEL,
  DATA_BLOCK_EDITOR_PANEL,
  DESK_PANEL,
  DEVICE_CHAIN_PANEL,
  INSPECTOR_PANEL,
  MIXER_PANEL,
  NODE_DETAIL_PANEL,
  OBJECTS_PANEL,
  OUTLINER_PANEL,
  PROPERTIES_PANEL,
  WORKBENCH_PANEL_IDS,
} from './layout/workbenchWorkspaces';
import { rational } from './musicalTime';
import { setBusSends, toggleSceneSolo } from './scene/sceneOps';
import { writeSceneSession } from './scene/sceneSession';
import {
  claveBlock,
  collectionBlock,
  emptyRhythmBlock,
  notesBlock,
  objectBlock,
  pitchSetBlock,
  returnTrackBlock,
  sceneBlock,
  trackBlock,
} from './scene/sceneTestHelpers';
import { compositionStateKeys } from './usePersistentState';

const held = vi.hoisted(() => ({
  desk: undefined as DeskActions | undefined,
  settings: undefined as ReturnType<typeof useCompositionSettingsActions> | undefined,
}));

// The real playback host, plus a handle on the page's desk and settings writers (it sits inside every provider).
vi.mock('./scene/ScenePlaybackHost', async () => {
  const actual = await vi.importActual<typeof import('./scene/ScenePlaybackHost')>(
    './scene/ScenePlaybackHost'
  );
  const { createElement } = await import('react');
  const { useDeskActions } = await import('./desk');
  const { useCompositionSettingsActions: useActions } = await import('./compositionSettings');
  return {
    ScenePlaybackHost: () => {
      held.desk = useDeskActions();
      held.settings = useActions();
      return createElement(actual.ScenePlaybackHost);
    },
  };
});

const ALL_PANELS: readonly string[] = [
  INSPECTOR_PANEL,
  CANVAS_PANEL,
  DESK_PANEL,
  OBJECTS_PANEL,
  NODE_DETAIL_PANEL,
  DATA_BLOCK_EDITOR_PANEL,
  CHORDS_PANEL,
  OUTLINER_PANEL,
  PROPERTIES_PANEL,
  ARRANGER_PANEL,
  MIXER_PANEL,
  DEVICE_CHAIN_PANEL,
];

/** One workspace that shows every panel at once, except the Device chain, which is a parked tab behind the Mixer. */
function everyPanelWorkspace() {
  const dockers = [
    makeDocker('d-mix', 'Mix', [MIXER_PANEL, DEVICE_CHAIN_PANEL], MIXER_PANEL),
    makeDocker('d-arr', 'Arr', [ARRANGER_PANEL]),
    makeDocker('d-out', 'Out', [OUTLINER_PANEL]),
    makeDocker('d-obj', 'Obj', [OBJECTS_PANEL]),
    makeDocker('d-prop', 'Prop', [PROPERTIES_PANEL]),
    makeDocker('d-can', 'Can', [CANVAS_PANEL]),
    makeDocker('d-desk', 'Dsk', [DESK_PANEL]),
    makeDocker('d-det', 'Det', [NODE_DETAIL_PANEL, DATA_BLOCK_EDITOR_PANEL], NODE_DETAIL_PANEL),
    makeDocker('d-tools', 'Tools', [INSPECTOR_PANEL, CHORDS_PANEL], INSPECTOR_PANEL),
  ];
  return makeStore(
    [
      makeWorkspace({
        id: 'all',
        name: 'All',
        defaultDocker: 'd-det',
        collapsed: [],
        tree: {
          kind: 'split',
          dir: 'row',
          children: dockers.map((node) => ({ weight: 1, node })),
        },
      }),
    ],
    'all'
  );
}

const commits = new Map<string, number>();
const nodeCommits = new Map<string, number>();
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
const snapshot = () => new Map(commits);
function redrawnSince(before: Map<string, number>): string[] {
  return ALL_PANELS.filter((id) => (commits.get(id) ?? 0) !== (before.get(id) ?? 0)).sort();
}

describe('redraw guard: every panel, every action (M4d)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetHistory();
    commits.clear();
    held.desk = undefined;
    held.settings = undefined;
    setPanelCommitProbe((id) => commits.set(id, (commits.get(id) ?? 0) + 1));
    return () => setPanelCommitProbe(null);
  });

  it('every registered panel has a counter', () => {
    const registered = WORKBENCH_KINDS.map((kind) => kind.id).sort();
    expect([...COUNTED_PANEL_IDS].sort(), 'a panel registered without workbenchPanel()').toEqual(
      registered
    );
    expect([...WORKBENCH_PANEL_IDS].sort(), 'a panel id missing from this guard').toEqual(
      [...ALL_PANELS].sort()
    );
  });

  it('only the allowed panels redraw for each action', async () => {
    await seedDesk([
      claveBlock(),
      sceneBlock('s1', 'root'),
      // The send rows target this return track (W-134: new scenes have none built in).
      collectionBlock('root', ['t1', 't2', 's1:return:reverb']),
      returnTrackBlock('s1:return:reverb', 'Reverb'),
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
    localStorage.setItem(compositionStateKeys.workspaces, JSON.stringify(everyPanelWorkspace()));
    const user = userEvent.setup();
    render(<CompositionWorkbenchPage />);
    await waitFor(() => expect(held.desk).toBeDefined());
    await screen.findByRole('tab', { name: 'Device Chain' });
    await waitFor(() => expect(commits.get(ARRANGER_PANEL)).toBeGreaterThan(0));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    const desk = () => held.desk as DeskActions;
    const editDesk = (edit: (list: ReturnType<DeskActions['latestDataBlockList']>) => unknown) =>
      act(() => {
        const list = desk().latestDataBlockList();
        desk().applyDataBlockList(edit(list) as Parameters<DeskActions['applyDataBlockList']>[0]);
      });

    // Every registered panel must be mounted and counted before the table runs.
    for (const id of ALL_PANELS.filter((panel) => panel !== DEVICE_CHAIN_PANEL)) {
      expect(commits.get(id), `${id} has no counter commit (not mounted?)`).toBeGreaterThan(0);
    }

    const rows: {
      action: string;
      run: () => void | Promise<void>;
      allowed: readonly string[];
    }[] = [
      {
        // Mixer shows the send; Properties shows the selected track's channel strip; the parked Device chain does not redraw.
        action: 'send level on the selected track, Device chain parked',
        run: () =>
          editDesk((list) => {
            const result = setBusSends(list, 't1', [
              { id: 'send-1', targetBusId: 's1:return:reverb', gainDb: -12 },
            ]);
            return result.ok ? result.blocks : list;
          }),
        allowed: [MIXER_PANEL, PROPERTIES_PANEL],
      },
      {
        action: 'send level on another track',
        run: () =>
          editDesk((list) => {
            const result = setBusSends(list, 't2', [
              { id: 'send-1', targetBusId: 's1:return:reverb', gainDb: -12 },
            ]);
            return result.ok ? result.blocks : list;
          }),
        allowed: [MIXER_PANEL],
      },
      {
        action: 'Desk drop (a new clip)',
        run: () =>
          editDesk((list) => [
            ...list,
            objectBlock(
              'o2',
              { start: 4, duration: 4, primaryDataRef: { id: 'clave' }, trackRef: { id: 't2' } },
              'Dropped'
            ),
          ]),
        // Arranger and Outliner show the new clip; Desk shows the user count of `clave`, which the clip uses (1 to 2);
        // Objects shows "All (N)" (ObjectsPanel.tsx:167), which counts placed objects. Not Properties (the selection
        // did not change).
        allowed: [ARRANGER_PANEL, OUTLINER_PANEL, DESK_PANEL, OBJECTS_PANEL],
      },
      {
        action: 'rename a block no object uses',
        run: () => act(() => desk().renameDataBlock('spare', 'Spare renamed')),
        allowed: [DESK_PANEL],
      },
      {
        action: 'note edit in a block no object uses',
        run: () =>
          editDesk((list) =>
            list.map((block) =>
              block.id === 'spare'
                ? { ...block, payload: emptyRhythmBlock('spare').payload }
                : block
            )
          ),
        allowed: [DESK_PANEL],
      },
      {
        action: 'New data-block',
        run: () => {
          act(() => {
            desk().addBlankDataBlock('rhythm', rational(4));
          });
        },
        allowed: [DESK_PANEL],
      },
      {
        action: 'tempo change',
        run: () => act(() => held.settings?.updateTransport({ tempo: 90 })),
        // No panel shows the tempo (the header transport does, and it is not a dock panel). Audition and playback
        // read the tempo when they run, they never subscribe to it.
        allowed: [],
      },
      {
        action: 'a setting no scene panel shows (color by scale degree)',
        run: () => act(() => held.settings?.updateSettings({ colorByScaleDegree: true })),
        // No data-block is open in this setup, so no panel shows scale-degree colors.
        allowed: [],
      },
      {
        action: 'Arranger zoom',
        run: () => act(() => writeSceneSession({ arrangerZoom: 200 })),
        allowed: [ARRANGER_PANEL],
      },
      {
        action: 'selection change',
        run: () => act(() => writeSceneSession({ selectedId: 't2' })),
        allowed: [ARRANGER_PANEL, OBJECTS_PANEL, OUTLINER_PANEL, PROPERTIES_PANEL, MIXER_PANEL],
      },
      {
        // The data-block editor and the Inspector show the open data-block. Opening one also deselects the node, so
        // the canvas drops its active/selected highlight (CompositionCanvas.tsx:529-530) and node detail hides the
        // node it showed (NodeInstanceHost.tsx:68). Nothing else.
        action: 'open a data-block',
        run: async () => {
          // A Desk card opens its data-block on a double click.
          const card = screen.getAllByLabelText('Data-block name')[0].closest('[draggable="true"]');
          if (!card) {
            throw new Error('no Desk card');
          }
          act(() => {
            fireEvent.doubleClick(card);
          });
        },
        allowed: [DATA_BLOCK_EDITOR_PANEL, INSPECTOR_PANEL, CANVAS_PANEL, NODE_DETAIL_PANEL],
      },
      {
        // The Device chain was parked behind the Mixer: only it (now shown) redraws, once.
        action: 'dock tab switch (Mixer to Device Chain)',
        run: async () => {
          await user.click(screen.getByRole('tab', { name: 'Device Chain' }));
        },
        allowed: [DEVICE_CHAIN_PANEL],
      },
    ];

    // Every row runs before the verdict, so one failure lists all of them (action, then the panels that differ).
    const failures: string[] = [];
    for (const row of rows) {
      const before = snapshot();
      await row.run();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      const redrew = redrawnSince(before);
      const allowed = [...row.allowed].sort();
      const extra = redrew.filter((id) => !allowed.includes(id));
      const missing = allowed.filter((id) => !redrew.includes(id));
      if (extra.length > 0 || missing.length > 0) {
        failures.push(
          `${row.action}: redrew outside its set [${extra.join(', ')}]; allowed but did not redraw [${missing.join(', ')}]`
        );
      }
    }
    expect(failures, 'panels that redrew outside the allowed set').toEqual([]);
  }, 60_000);
});

/*
 * SETTINGS GUARD (M4d, set by the orchestrator 2026-12-01; the human chose "close the gaps"). The tables below are
 * the contract: a builder writes the harness that runs them and NEVER edits a table. A node kind, panel or editor
 * joins a row only when it visibly SHOWS a value that changes for that action, approved by the orchestrator, with
 * that value named in a comment on the row.
 *
 * Harness to build (the builder's job):
 * - Mount the real page with ONE instance of EVERY node kind below on the canvas, all panels open as in the test
 *   above, and a commit counter per NODE KIND (a Profiler around each node instance's view) as well as per panel.
 * - Fail when a node kind in NODE_KINDS has no counter commit (a new node kind must be added here, or it fails).
 * - For each row of SETTINGS_ROWS: apply the change, then compare the node kinds and panels that redrew with the
 *   row's sets, exactly like the panel table above (extra or missing both fail, naming the action).
 * - Then, for each kind in EDITOR_KINDS: open a data-block of that kind in the data-block editor, run every row of
 *   SETTINGS_ROWS again, and compare whether the data-block editor redrew with `editorsRedraw[kind]`.
 */
export const NODE_KINDS = [
  'interference',
  'pitch-list',
  'rhythm-list',
  'melodicization',
  'arithmetic',
  'fractioning',
  'pair-composition',
  'scale-construction',
  'scale-evolution',
  'rhythm-householder',
  'rhythm-edit',
  'swirling-mists',
  'data-block-source',
  'mixer',
] as const;

/** The editor kinds: the Notes editor, the Rhythm roll and the Sequence editor (each opened on its own data-block). */
export const EDITOR_KINDS = ['notes', 'rhythm', 'sequence'] as const;

export const SETTINGS_ROWS: readonly {
  action: string;
  change:
    | { transport: { tempo: number } }
    | { settings: { colorByScaleDegree: boolean } | { soloInFront: boolean } };
  nodeKinds: readonly (typeof NODE_KINDS)[number][];
  panels: readonly string[];
  editorsRedraw: Record<(typeof EDITOR_KINDS)[number], boolean>;
  /** Solo this track before the row (not counted) and unsolo it after (not counted). */
  soloedTrack?: string;
}[] = [
  {
    // No node, panel or editor shows the tempo (the header transport does, and it is not a dock panel). Playback,
    // audition and clocks read the tempo when they run; they never subscribe to it.
    action: 'tempo change',
    change: { transport: { tempo: 90 } },
    nodeKinds: [],
    panels: [],
    editorsRedraw: { notes: false, rhythm: false, sequence: false },
  },
  {
    // The Notes editor colors its notes by scale degree. Nothing else draws scale-degree colors.
    action: 'color by scale degree',
    change: { settings: { colorByScaleDegree: true } },
    nodeKinds: [],
    panels: [],
    editorsRedraw: { notes: true, rhythm: false, sequence: false },
  },
  {
    // The Mixer shows the Solo in front control. With no track soloed no Solo button is pressed, so its pressed look
    // (ui/letterToggle.module.css:51-52) shows nowhere: nothing else redraws.
    action: 'solo in front',
    change: { settings: { soloInFront: true } },
    nodeKinds: [],
    panels: [MIXER_PANEL],
    editorsRedraw: { notes: false, rhythm: false, sequence: false },
  },
  {
    // Track One soloed (and selected): its pressed Solo button changes look (ui/letterToggle.module.css:51-52) in
    // the Mixer, the Arranger, the Outliner and Properties (the selected track's channel strip).
    action: 'solo in front while Track One is soloed',
    soloedTrack: 't1',
    change: { settings: { soloInFront: true } },
    nodeKinds: [],
    panels: [MIXER_PANEL, ARRANGER_PANEL, OUTLINER_PANEL, PROPERTIES_PANEL],
    editorsRedraw: { notes: false, rhythm: false, sequence: false },
  },
];

/** One block per editor kind; each opens in its own editor (Notes editor, Rhythm roll, Sequence editor). */
const EDITOR_BLOCK_NAMES: Record<(typeof EDITOR_KINDS)[number], string> = {
  notes: 'Editor notes',
  rhythm: 'Editor rhythm',
  sequence: 'Editor sequence',
};

describe('settings redraw guard', () => {
  beforeEach(() => {
    localStorage.clear();
    resetHistory();
    commits.clear();
    nodeCommits.clear();
    held.desk = undefined;
    held.settings = undefined;
    setPanelCommitProbe((id) => commits.set(id, (commits.get(id) ?? 0) + 1));
    setNodeCommitProbe((id) => nodeCommits.set(id, (nodeCommits.get(id) ?? 0) + 1));
    return () => {
      setPanelCommitProbe(null);
      setNodeCommitProbe(null);
    };
  });

  it('settings changes redraw only the node views, panels and editors that show them', async () => {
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
      notesBlock('nb', [{ at: 0, pitches: [6000] }], EDITOR_BLOCK_NAMES.notes),
      claveBlock('rb', EDITOR_BLOCK_NAMES.rhythm),
      pitchSetBlock('sb', [6000, 6400], EDITOR_BLOCK_NAMES.sequence),
    ]);
    writeSceneSession({ activeSceneId: 's1', selectedId: 't1' });
    localStorage.setItem(compositionStateKeys.workspaces, JSON.stringify(everyPanelWorkspace()));
    const instances: CompositionNodeInstance[] = NODE_KINDS.map((nodeId, index) => ({
      id: `guard-${nodeId}`,
      nodeId,
      x: index * 20,
      y: 0,
      ...(nodeId === 'data-block-source' ? { dataBlockId: 'clave' } : {}),
    }));
    localStorage.setItem(compositionStateKeys.compositionInstances, JSON.stringify(instances));
    render(<CompositionWorkbenchPage />);
    await waitFor(() => expect(held.settings).toBeDefined());
    await screen.findByRole('tab', { name: 'Device Chain' });
    await waitFor(() => expect(commits.get(ARRANGER_PANEL)).toBeGreaterThan(0));
    await settle();

    const missingKinds = NODE_KINDS.filter((kind) => !(nodeCommits.get(kind) ?? 0));
    expect(missingKinds, 'node kinds with no counter commit (not mounted, or not listed)').toEqual(
      []
    );

    // Each row flips its setting (the first application turns it on) so every run is a real change.
    const flips = new Map<string, boolean>();
    let tempo = 90;
    const apply = (row: (typeof SETTINGS_ROWS)[number]) =>
      act(() => {
        if ('transport' in row.change) {
          tempo += 1;
          held.settings?.updateTransport({ tempo });
          return;
        }
        const key = Object.keys(row.change.settings)[0];
        const next = !(flips.get(key) ?? false);
        flips.set(key, next);
        held.settings?.updateSettings({ [key]: next });
      });

    // A row with `soloedTrack` solos that track before it and unsolos it after, through the op the Solo button uses
    // (neither step is counted).
    const toggleSolo = async (trackId: string) => {
      act(() => {
        const list = (held.desk as DeskActions).latestDataBlockList();
        const result = toggleSceneSolo(list, 's1', trackId, { additive: false });
        if (result.ok) {
          (held.desk as DeskActions).applyDataBlockList(
            result.blocks as Parameters<DeskActions['applyDataBlockList']>[0]
          );
        }
      });
      await settle();
    };

    const failures: string[] = [];
    for (const row of SETTINGS_ROWS) {
      if (row.soloedTrack) {
        await toggleSolo(row.soloedTrack);
      }
      const beforePanels = snapshot();
      const beforeNodes = new Map(nodeCommits);
      await apply(row);
      await settle();
      const panels = redrawnSince(beforePanels);
      const nodes = NODE_KINDS.filter(
        (kind) => (nodeCommits.get(kind) ?? 0) !== (beforeNodes.get(kind) ?? 0)
      );
      const checks: [string, string[], string[]][] = [
        ['panels', panels, [...row.panels]],
        ['node kinds', [...nodes], [...row.nodeKinds]],
      ];
      for (const [label, redrew, allowed] of checks) {
        const extra = redrew.filter((id) => !allowed.includes(id));
        const missing = allowed.filter((id) => !redrew.includes(id));
        if (extra.length > 0 || missing.length > 0) {
          failures.push(
            `${row.action}: ${label} redrew outside the set [${extra.join(', ')}]; allowed but did not redraw [${missing.join(', ')}]`
          );
        }
      }
      if (row.soloedTrack) {
        await toggleSolo(row.soloedTrack);
      }
    }

    for (const kind of EDITOR_KINDS) {
      const card = screen
        .getAllByLabelText('Data-block name')
        .find((input) => (input as HTMLInputElement).value === EDITOR_BLOCK_NAMES[kind])
        ?.closest('[draggable="true"]');
      if (!card) {
        throw new Error(`no Desk card for the ${kind} editor block`);
      }
      act(() => {
        fireEvent.doubleClick(card);
      });
      await settle();
      for (const row of SETTINGS_ROWS) {
        if (row.soloedTrack) {
          await toggleSolo(row.soloedTrack);
        }
        const before = commits.get(DATA_BLOCK_EDITOR_PANEL) ?? 0;
        await apply(row);
        await settle();
        const redrew = (commits.get(DATA_BLOCK_EDITOR_PANEL) ?? 0) !== before;
        if (redrew !== row.editorsRedraw[kind]) {
          failures.push(
            `${row.action}: the ${kind} editor ${redrew ? 'redrew' : 'did not redraw'}, expected ${row.editorsRedraw[kind] ? 'a redraw' : 'no redraw'}`
          );
        }
        if (row.soloedTrack) {
          await toggleSolo(row.soloedTrack);
        }
      }
    }
    expect(failures, 'nodes, panels or editors that redrew outside the contract').toEqual([]);
  }, 90_000);
});
