import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  userEvent,
  waitFor,
  within,
} from '@test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectMenu } from './components/ProjectMenu';
import {
  CompositionSettingsProvider,
  STORAGE_KEY as settingsKey,
  useCompositionSettings,
} from './compositionSettings';
import { acceptsDataBlocks, endEditSession, type PacketBlock } from './dataBlock';
import { DEMO_PROJECTS } from './demoProjects';
import { DeskProvider, useDesk } from './desk';
import {
  enqueueDeskTask,
  getProject,
  listProjects,
  loadDesk,
  putProjects,
  writeDeskNow,
} from './deskStore';
import { renderDesk, storedDesk } from './deskTestUtils';
import { DEVELOPER_OPTIONS_KEY } from './developerOptions';
import { historyChangeCount, recordChange, resetHistory } from './history';
import { packet, type DataItem, type DataPacket } from './model';
import { musicalDuration, musicalPosition } from './musicalTime';
import {
  captureWorkbenchState,
  createProject,
  currentProjectKey,
  openProject,
  parseProjectFile,
  projectFileText,
  readCurrentProject,
  restoreWorkbenchState,
  saveProject,
  type OpenableDesk,
} from './projects';
import { isReloading } from './reloading';
import { compositionStateKeys } from './stateKeys';
import { usePersistentState } from './usePersistentState';

const stopAll = vi.fn();
vi.mock('./audio/AudioEngineProvider', () => ({
  useAudioEngine: () => ({ stopAll }),
}));

const nodeKey = 'hrifa.composition-workbench.fractioning.a.v1';
const extraKey = 'hrifa.composition-workbench.interference.generators.v1.instance.x';

function notes(count: number, shift = 0): DataItem[] {
  return Array.from({ length: count }, (_unused, index) => ({
    id: `note:${index}`,
    value: {
      onset: musicalPosition(index),
      interOnset: musicalDuration(1),
      duration: musicalDuration(1),
      pitches: [6000 + (shift + (index % 12)) * 100],
      velocity: 90,
    },
    provenance: [],
  }));
}

function dataBlock(id: string, count = 4): PacketBlock {
  return {
    schemaVersion: 2,
    typeId: 'notes',
    id,
    name: id,
    createdAt: '2026-11-11T00:00:00Z',
    payload: { kind: 'packet', packet: packet('events', 'note', notes(count)) },
  };
}

const withShift = (dataBlock: PacketBlock, shift: number): DataPacket =>
  packet('events', 'note', notes(dataBlock.payload.packet.items.length, shift));

const plain = <T,>(value: T) => JSON.parse(JSON.stringify(value)) as T;

function edit(desk: ReturnType<typeof useDesk>, id: string, shift: number) {
  endEditSession(id);
  const target = desk.dataBlocks.find((dataBlock) => dataBlock.id === id)!;
  expect(
    desk.commitDataBlockEditById(id, withShift(target, shift), 'edit', {
      handEdit: true,
    }).ok
  ).toBe(true);
}

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  stopAll.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('workbench state helpers', () => {
  it('captures only workbench entries', () => {
    localStorage.setItem(nodeKey, '5');
    localStorage.setItem('hrifa.other-page.v1', 'x');
    localStorage.setItem(currentProjectKey, '{}');
    expect(captureWorkbenchState()).toEqual({ [nodeKey]: '5' });
  });

  it('restores exactly the project, removing entries added since, and can keep settings', () => {
    localStorage.setItem(settingsKey, '{"edo":12}');
    localStorage.setItem(nodeKey, '5');
    const project = createProject('A', null);
    localStorage.setItem(settingsKey, '{"edo":19}');
    localStorage.setItem(nodeKey, '7');
    localStorage.setItem(extraKey, '[]');
    restoreWorkbenchState(project.entries, { includeSettings: false });
    expect(localStorage.getItem(nodeKey)).toBe('5');
    expect(localStorage.getItem(extraKey)).toBeNull();
    expect(localStorage.getItem(settingsKey)).toBe('{"edo":19}');
    restoreWorkbenchState(project.entries, { includeSettings: true });
    expect(localStorage.getItem(settingsKey)).toBe('{"edo":12}');
  });

  it('names an unnamed project after its time', () => {
    expect(createProject('  ', null, localStorage, new Date(2026, 0, 2)).name).toMatch(/^Project /);
  });

  it('round-trips through a file with fresh ids, only workbench keys and the desk', () => {
    const project = {
      ...createProject('A', [dataBlock('a')]),
      entries: { [nodeKey]: '5', 'evil.key': 'x' },
    };
    const [imported] = parseProjectFile(projectFileText([project]));
    expect(imported.name).toBe('A');
    expect(imported.id).not.toBe(project.id);
    expect(imported.entries).toEqual({ [nodeKey]: '5' });
    expect(imported.desk).toEqual([dataBlock('a')]);
  });

  it('unwraps objects saved with strips when a file is imported (W-77)', () => {
    const stripped = {
      schemaVersion: 2,
      id: 'o',
      typeId: 'object',
      name: 'Obj',
      createdAt: '2026-11-24T00:00:00Z',
      payload: {
        kind: 'record',
        data: {
          registerSpan: { lowMc: 0, highMc: 12700 },
          mute: false,
          strips: ['s1', 's2'].map((id) => ({
            id,
            dataRef: null,
            start: { numerator: 0, denominator: 1 },
            duration: { numerator: 4, denominator: 1 },
            mapping: 'loop',
            contentOffset: { numerator: 0, denominator: 1 },
            modifiers: [],
            mute: false,
            parentStrip: null,
          })),
        },
      },
    };
    const project = {
      ...createProject('Old', null),
      desk: [dataBlock('a'), stripped] as unknown as PacketBlock[],
    };
    const [imported] = parseProjectFile(projectFileText([project]));
    expect(imported.desk?.map((block) => block.id)).toEqual(['a', 'o', 'o:s2']);
    expect((imported.desk?.[1].payload as { data: { timeSpan: unknown } }).data.timeSpan).toEqual({
      start: { numerator: 0, denominator: 1 },
      duration: { numerator: 4, denominator: 1 },
    });
  });

  it('rejects files that are not a project export', () => {
    const snapshots = JSON.stringify({
      format: 'hrifa-workbench-snapshots',
      version: 1,
      snapshots: [],
    });
    expect(() => parseProjectFile(snapshots)).toThrow(/not a workbench project/);
    expect(() => parseProjectFile('nope')).toThrow(/not valid JSON/);
    expect(() => parseProjectFile('{"projects":[]}')).toThrow(/not a workbench project/);
  });
});

describe('saving and opening a project', () => {
  it('round-trips the workbench keys and the whole desk, lineage included, via IndexedDB', async () => {
    const first = await renderDesk();
    act(() => first.result.current.addDataBlock(dataBlock('a')));
    act(() => first.result.current.addDataBlock(dataBlock('b')));
    act(() => edit(first.result.current, 'a', 1));
    act(() => edit(first.result.current, 'a', 2));
    localStorage.setItem(nodeKey, '5');
    const saved = plain(first.result.current.dataBlocks);
    expect(saved[0].lineage!.versions).toHaveLength(3);

    const result = await saveProject({
      name: 'Alpha',
      existing: null,
      desk: first.result.current.dataBlocks,
    });
    expect(result.ok).toBe(true);
    const [listed] = await listProjects();
    expect(listed).toMatchObject({ name: 'Alpha', hasDesk: true });
    expect(listed.entries).toEqual({ [nodeKey]: '5' });
    // The desk drifts after the save, and a fresh page loads that drifted desk.
    act(() => first.result.current.addDataBlock(dataBlock('drifted')));
    act(() => first.result.current.removeDataBlock('a'));
    first.unmount();
    localStorage.setItem(nodeKey, '9');
    const second = await renderDesk();
    expect(second.result.current.dataBlocks.map((dataBlock) => dataBlock.id)).toEqual([
      'b',
      'drifted',
    ]);
    let opened: Awaited<ReturnType<typeof openProject>> | undefined;
    await act(async () => {
      opened = await openProject({
        id: listed.id,
        desk: second.result.current,
        includeSettings: true,
      });
    });
    expect(opened?.ok).toBe(true);
    expect(localStorage.getItem(nodeKey)).toBe('5');
    // The page on screen is left alone until the reload.
    expect(second.result.current.dataBlocks.map((dataBlock) => dataBlock.id)).toEqual([
      'b',
      'drifted',
    ]);
    // The reload would read the desk from IndexedDB: it holds the project's, lineage and all.
    expect(await storedDesk(second.result.current)).toEqual(saved);
    expect(acceptsDataBlocks(await storedDesk(second.result.current))).toBe(true);
  });

  it('replaces the desk entirely: data-blocks not in the project are gone, project data-blocks keep their lineage', async () => {
    const { result } = await renderDesk();
    act(() => result.current.addDataBlock(dataBlock('keep')));
    act(() => edit(result.current, 'keep', 1));
    const project = plain(result.current.dataBlocks);
    await saveProject({ name: 'P', existing: null, desk: result.current.dataBlocks });
    // After saving: the desk drifts. A data-block is added, the kept one edited again, then removed.
    act(() => result.current.addDataBlock(dataBlock('extra')));
    act(() => edit(result.current, 'keep', 7));
    act(() => edit(result.current, 'keep', 8));
    const [listed] = await listProjects();

    await act(async () => {
      await openProject({ id: listed.id, desk: result.current, includeSettings: true });
    });
    const stored = await loadDesk();
    expect(plain(stored.dataBlocks)).toEqual(project);
    expect(stored.dataBlocks.map((dataBlock) => dataBlock.id)).toEqual(['keep']);
    expect(stored.dataBlocks[0].lineage!.versions).toHaveLength(2);
    expect(result.current.dataBlocks.map((dataBlock) => dataBlock.id)).toEqual(['keep', 'extra']);
  });

  it('overwrites the current project when saving again under the same (or no) name', async () => {
    const first = await saveProject({ name: 'One', existing: null, desk: [dataBlock('a')] });
    if (!first.ok) {
      throw new Error(first.error);
    }
    await saveProject({ name: '', existing: first.project, desk: [dataBlock('b')] });
    await saveProject({ name: 'One', existing: first.project, desk: [dataBlock('c')] });
    let projects = await listProjects();
    expect(projects).toHaveLength(1);
    expect((await getProject(first.project.id))!.desk![0].id).toBe('c');
    await saveProject({ name: 'Two', existing: first.project, desk: [dataBlock('d')] });
    projects = await listProjects();
    expect(projects.map((project) => project.name).sort()).toEqual(['One', 'Two']);
  });

  it('leaves the desk alone when a project holds none (saved while the desk was unreadable)', async () => {
    const { result } = await renderDesk();
    act(() => result.current.addDataBlock(dataBlock('stay')));
    localStorage.setItem(nodeKey, '5');
    const saved = await saveProject({ name: 'No desk', existing: null, desk: null });
    if (!saved.ok) {
      throw new Error(saved.error);
    }
    localStorage.setItem(nodeKey, '9');
    await act(async () => {
      await openProject({ id: saved.project.id, desk: result.current, includeSettings: true });
    });
    expect(localStorage.getItem(nodeKey)).toBe('5');
    expect(result.current.dataBlocks.map((dataBlock) => dataBlock.id)).toEqual(['stay']);
  });
});

describe('a failed or refused open', () => {
  async function seeded() {
    const rendered = await renderDesk();
    act(() => rendered.result.current.addDataBlock(dataBlock('now')));
    await storedDesk(rendered.result.current);
    localStorage.setItem(nodeKey, '9');
    const saved = await saveProject({
      name: 'Other',
      existing: null,
      desk: [dataBlock('then')],
    });
    if (!saved.ok) {
      throw new Error(saved.error);
    }
    // The project's own key value differs from what is live.
    await putProjects([{ ...(await getProject(saved.project.id))!, entries: { [nodeKey]: '5' } }]);
    return { ...rendered, id: saved.project.id };
  }

  async function expectUntouched(
    rendered: Awaited<ReturnType<typeof seeded>>,
    result: Awaited<ReturnType<typeof openProject>> | undefined
  ) {
    expect(result?.ok).toBe(false);
    expect(localStorage.getItem(nodeKey)).toBe('9');
    expect(rendered.result.current.dataBlocks.map((dataBlock) => dataBlock.id)).toEqual(['now']);
    expect((await loadDesk()).dataBlocks.map((dataBlock) => dataBlock.id)).toEqual(['now']);
  }

  it('writes nothing when the desk cannot be saved', async () => {
    const rendered = await seeded();
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    let result: Awaited<ReturnType<typeof openProject>> | undefined;
    await act(async () => {
      result = await openProject({
        id: rendered.id,
        desk: rendered.result.current,
        includeSettings: true,
      });
    });
    vi.restoreAllMocks();
    expect(result).toMatchObject({ ok: false });
    expect(result && !result.ok && result.error).toMatch(/nothing was opened/);
    await expectUntouched(rendered, result);
  });

  it('refuses when another tab changed the desk (rev conflict)', async () => {
    const rendered = await seeded();
    const other = await loadDesk();
    await enqueueDeskTask(() =>
      writeDeskNow({
        dataBlocks: [...other.dataBlocks, dataBlock('theirs')],
        stored: other.stored,
        expectedRev: other.rev,
      })
    );
    let result: Awaited<ReturnType<typeof openProject>> | undefined;
    await act(async () => {
      result = await openProject({
        id: rendered.id,
        desk: rendered.result.current,
        includeSettings: true,
      });
    });
    expect(result?.ok).toBe(false);
    expect(localStorage.getItem(nodeKey)).toBe('9');
    expect(rendered.result.current.dataBlocks.map((dataBlock) => dataBlock.id)).toEqual(['now']);
    expect((await loadDesk()).dataBlocks.map((dataBlock) => dataBlock.id)).toEqual([
      'now',
      'theirs',
    ]);
  });

  it('refuses while the desk is loading or locked, and for a project that is gone', async () => {
    const rendered = await seeded();
    const replaceDesk = vi.fn();
    const base: OpenableDesk = { allDataBlocks: [], loading: false, locked: false, replaceDesk };
    const loading = await openProject({
      id: rendered.id,
      desk: { ...base, loading: true },
      includeSettings: true,
    });
    const locked = await openProject({
      id: rendered.id,
      desk: { ...base, locked: true },
      includeSettings: true,
    });
    const gone = await openProject({ id: 'nope', desk: base, includeSettings: true });
    [loading, locked, gone].forEach((outcome) => expect(outcome.ok).toBe(false));
    expect(replaceDesk).not.toHaveBeenCalled();
    await expectUntouched(rendered, loading);
  });

  it('puts everything back when localStorage fails after the desk was replaced', async () => {
    const rendered = await seeded();
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === nodeKey && value === '5') {
        throw new DOMException('full', 'QuotaExceededError');
      }
      return real.call(this, key, value);
    });
    let result: Awaited<ReturnType<typeof openProject>> | undefined;
    await act(async () => {
      result = await openProject({
        id: rendered.id,
        desk: rendered.result.current,
        includeSettings: true,
      });
    });
    vi.restoreAllMocks();
    await expectUntouched(rendered, result);
  });
});

describe('the page closing for a reload', () => {
  async function openSeeded() {
    const rendered = await renderDesk();
    act(() => rendered.result.current.addDataBlock(dataBlock('now')));
    await storedDesk(rendered.result.current);
    const saved = await saveProject({ name: 'B', existing: null, desk: [dataBlock('then')] });
    if (!saved.ok) {
      throw new Error(saved.error);
    }
    await putProjects([{ ...(await getProject(saved.project.id))!, entries: { [nodeKey]: '5' } }]);
    localStorage.setItem(nodeKey, '9');
    return { ...rendered, id: saved.project.id };
  }

  it('after a successful open, later writes and recorded changes leave storage and the count alone', async () => {
    const rendered = await openSeeded();
    const hook = renderHook(() =>
      usePersistentState(nodeKey, '9', (value): value is string => typeof value === 'string')
    );
    const before = historyChangeCount();
    await act(async () => {
      const result = await openProject({
        id: rendered.id,
        desk: rendered.result.current,
        includeSettings: true,
      });
      expect(result.ok).toBe(true);
    });
    expect(isReloading()).toBe(true);
    expect(localStorage.getItem(nodeKey)).toBe('5');
    // The old page keeps running: a state write, a recorded change and a desk edit.
    act(() => hook.result.current[1]('stale'));
    recordChange({ key: nodeKey, previous: '"a"', next: '"b"' });
    act(() => rendered.result.current.addDataBlock(dataBlock('late')));
    await act(async () => {
      await rendered.result.current.flushDesk();
    });
    expect(localStorage.getItem(nodeKey)).toBe('5');
    expect(historyChangeCount()).toBe(before);
    // The reload reads the project's desk, not the stale one.
    expect((await loadDesk()).dataBlocks.map((dataBlock) => dataBlock.id)).toEqual(['then']);
  });

  it('keeps the marker on the opened project, clean, when the old page changes after the open', async () => {
    const user = userEvent.setup();
    let desk: ReturnType<typeof useDesk> | undefined;
    function Probe() {
      desk = useDesk();
      return null;
    }
    const reload = vi.fn();
    render(
      <DeskProvider>
        <Probe />
        <ProjectMenu reload={reload} />
      </DeskProvider>
    );
    await waitFor(() => expect(desk!.loading).toBe(false));
    act(() => desk!.addDataBlock(dataBlock('a')));
    for (const name of ['A', 'B']) {
      await clickMenuItem(user, 'Save as…');
      const dialog = await screen.findByRole('dialog', { name: 'Save as' });
      const input = within(dialog).getByRole('textbox', { name: 'Project name' });
      await user.clear(input);
      await user.type(input, name);
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));
      await screen.findByText(`Saved “${name}”.`);
    }
    const projects = await listProjects();
    const a = projects.find((project) => project.name === 'A')!;
    const b = projects.find((project) => project.name === 'B')!;
    // Current is B; open A, then the old page changes before the reload lands.
    await openSavedProject(user, 'A');
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    act(() => desk!.addDataBlock(dataBlock('late')));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(readCurrentProject()).toEqual({ id: a.id, name: 'A', dirty: false });
    expect(b.id).not.toBe(a.id);
  });

  it('clears the flag when the open fails', async () => {
    const rendered = await openSeeded();
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await act(async () => {
      await openProject({ id: rendered.id, desk: rendered.result.current, includeSettings: true });
    });
    vi.restoreAllMocks();
    expect(isReloading()).toBe(false);
  });

  it('reports a distinct message when the desk in storage cannot be put back', async () => {
    const rendered = await openSeeded();
    const real = rendered.result.current;
    const desk: OpenableDesk = {
      allDataBlocks: real.allDataBlocks,
      loading: false,
      locked: false,
      replaceDesk: (dataBlocks, options) =>
        options?.restore
          ? Promise.resolve({ ok: false, error: 'Disk gone.' })
          : real.replaceDesk(dataBlocks, options),
    };
    const realSet = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === nodeKey && value === '5') {
        throw new DOMException('full', 'QuotaExceededError');
      }
      return realSet.call(this, key, value);
    });
    let result: Awaited<ReturnType<typeof openProject>> | undefined;
    await act(async () => {
      result = await openProject({ id: rendered.id, desk, includeSettings: true });
    });
    vi.restoreAllMocks();
    expect(result && !result.ok && result.error).toMatch(/desk in storage could not be put back/);
    expect(result && !result.ok && result.error).toMatch(/Disk gone/);
    expect(isReloading()).toBe(false);
  });
});

type User = ReturnType<typeof userEvent.setup>;

async function openFileMenu(user: User) {
  await user.click(screen.getByRole('button', { name: 'File' }));
}

async function clickMenuItem(user: User, name: string | RegExp) {
  await openFileMenu(user);
  await user.click(await screen.findByRole('menuitem', { name }));
}

async function openSavedProject(user: User, name: string) {
  await clickMenuItem(user, 'Open project');
  // A submenu closes when the pointer travels to it in jsdom (no layout for its safe area), so click directly.
  const pattern = new RegExp(`^${name}( \\(current\\))?$`);
  fireEvent.click(await screen.findByRole('menuitem', { name: pattern }));
}

async function openManage(user: User) {
  await clickMenuItem(user, 'Open project');
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Manage projects…' }));
  return screen.findByRole('dialog', { name: 'Manage projects' });
}

describe('ProjectMenu', () => {
  function renderMenu(reload = vi.fn()) {
    let desk: ReturnType<typeof useDesk> | undefined;
    function Probe() {
      desk = useDesk();
      return null;
    }
    render(
      <DeskProvider>
        <Probe />
        <ProjectMenu reload={reload} />
      </DeskProvider>
    );
    return { desk: () => desk!, reload };
  }

  async function saveAs(user: User, name: string) {
    await clickMenuItem(user, 'Save as…');
    const dialog = await screen.findByRole('dialog', { name: 'Save as' });
    const input = within(dialog).getByRole('textbox', { name: 'Project name' });
    await user.clear(input);
    await user.type(input, name);
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await screen.findByText(`Saved “${name}”.`);
  }

  it('saves, shows the current project, and opens without asking when nothing changed', async () => {
    const user = userEvent.setup();
    const { desk, reload } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    act(() => desk().addDataBlock(dataBlock('a')));
    localStorage.setItem(nodeKey, '5');
    await saveAs(user, 'Test A');
    expect(readCurrentProject()).toEqual({ id: expect.any(String), name: 'Test A', dirty: false });

    localStorage.setItem(nodeKey, '9');
    await openSavedProject(user, 'Test A');
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog', { name: 'Unsaved changes' })).toBeNull();
    expect(stopAll).toHaveBeenCalled();
    expect(localStorage.getItem(nodeKey)).toBe('5');
  });

  it.each([
    [true, '{"edo":12}'],
    [false, '{"edo":19}'],
  ])('with the developer option %s, opening leaves settings as %s', async (include, expected) => {
    const user = userEvent.setup();
    const { desk, reload } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    act(() => desk().addDataBlock(dataBlock('a')));
    localStorage.setItem(settingsKey, '{"edo":12}');
    await saveAs(user, 'S');
    localStorage.setItem(settingsKey, '{"edo":19}');
    localStorage.setItem(DEVELOPER_OPTIONS_KEY, JSON.stringify({ openIncludesSettings: include }));
    await openSavedProject(user, 'S');
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem(settingsKey)).toBe(expected);
  });

  it('a playback setting change marks the project unsaved', async () => {
    const user = userEvent.setup();
    let settings: ReturnType<typeof useCompositionSettings> | undefined;
    function Probe() {
      settings = useCompositionSettings();
      return null;
    }
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <Probe />
          <ProjectMenu reload={vi.fn()} />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    await saveAs(user, 'P');
    expect(readCurrentProject()?.dirty).toBe(false);
    act(() => settings!.updateTransport({ metronome: true }));
    await waitFor(() => expect(readCurrentProject()?.dirty).toBe(true));
  });

  it('never captures the developer option in a project', async () => {
    localStorage.setItem(DEVELOPER_OPTIONS_KEY, '{"openIncludesSettings":false}');
    localStorage.setItem(nodeKey, '1');
    const captured = captureWorkbenchState();
    expect(Object.keys(captured)).not.toContain(DEVELOPER_OPTIONS_KEY);
  });

  it('the tab title and the File menu star unsaved work; the status message fades', async () => {
    const user = userEvent.setup();
    const { desk } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    const star = screen.getByTestId('file-menu-unsaved');
    expect(document.title).toBe('Untitled — comma');
    expect(star).toHaveStyle({ visibility: 'hidden' });
    // The star is decoration: the button's name stays "File".
    expect(screen.getByRole('button', { name: 'File' })).toBeInTheDocument();

    act(() => desk().addDataBlock(dataBlock('a')));
    await saveAs(user, 'Etude');
    await waitFor(() => expect(document.title).toBe('Etude — comma'));
    expect(star).toHaveStyle({ visibility: 'hidden' });
    // The save message pops in, then fades by itself after a few seconds.
    const message = screen.getByText('Saved “Etude”.');
    expect(message).toBeVisible();
    // Fully gone after the fade: hidden (not just transparent), so nothing stays on screen.
    await waitFor(() => expect(message).not.toBeVisible(), { timeout: 6000 });

    act(() => desk().addDataBlock(dataBlock('b')));
    await waitFor(() => expect(document.title).toBe('* Etude — comma'));
    expect(star).toHaveStyle({ visibility: 'visible' });
  }, 15_000);

  it('opening while dirty prompts: Cancel changes nothing, Discard opens', async () => {
    const user = userEvent.setup();
    const { desk, reload } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    act(() => desk().addDataBlock(dataBlock('a')));
    await saveAs(user, 'Saved');
    act(() => desk().addDataBlock(dataBlock('later')));
    await waitFor(() => expect(readCurrentProject()?.dirty).toBe(true));

    await openSavedProject(user, 'Saved');
    const dialog = await screen.findByRole('dialog', { name: 'Unsaved changes' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Unsaved changes' })).toBeNull()
    );
    expect(reload).not.toHaveBeenCalled();
    expect(desk().dataBlocks.map((dataBlock) => dataBlock.id)).toEqual(['a', 'later']);

    await openSavedProject(user, 'Saved');
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Unsaved changes' })).getByRole('button', {
        name: 'Discard',
      })
    );
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect((await loadDesk()).dataBlocks.map((dataBlock) => dataBlock.id)).toEqual(['a']);
  });

  it('New project, nothing changed: reloads once, marker is Untitled and clean, desk emptied, settings kept', async () => {
    const user = userEvent.setup();
    const { desk, reload } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    act(() => desk().addDataBlock(dataBlock('a')));
    localStorage.setItem(settingsKey, '{"edo":19}');
    localStorage.setItem(nodeKey, '5');
    await saveAs(user, 'Before');
    await act(async () => {
      await desk().flushDesk();
    });
    expect((await loadDesk()).dataBlocks.map((dataBlock) => dataBlock.id)).toEqual(['a']);

    await clickMenuItem(user, 'New project');
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog', { name: 'Unsaved changes' })).toBeNull();
    expect(stopAll).toHaveBeenCalled();
    expect(readCurrentProject()).toEqual({ id: '', name: '', dirty: false });
    expect(localStorage.getItem(nodeKey)).toBeNull();
    expect(localStorage.getItem(settingsKey)).toBe('{"edo":19}');
    expect((await loadDesk()).dataBlocks).toEqual([]);
  });

  it('New project while dirty asks: Cancel does nothing, Discard runs it', async () => {
    const user = userEvent.setup();
    const { desk, reload } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    act(() => desk().addDataBlock(dataBlock('a')));
    await saveAs(user, 'Saved');
    act(() => desk().addDataBlock(dataBlock('later')));
    await waitFor(() => expect(readCurrentProject()?.dirty).toBe(true));

    await clickMenuItem(user, 'New project');
    const dialog = await screen.findByRole('dialog', { name: 'Unsaved changes' });
    // The whole sentence, so a lost space between the two sentences is caught.
    expect(
      within(dialog).getByText(
        /“Saved” has changes that are not saved\. Starting a new project replaces everything/
      )
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Unsaved changes' })).toBeNull()
    );
    expect(reload).not.toHaveBeenCalled();
    expect(desk().dataBlocks.map((dataBlock) => dataBlock.id)).toEqual(['a', 'later']);

    await clickMenuItem(user, 'New project');
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Unsaved changes' })).getByRole('button', {
        name: 'Discard',
      })
    );
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect((await loadDesk()).dataBlocks).toEqual([]);
  });

  it('Export audio… closes the menu and opens the Export WAV dialog', async () => {
    const user = userEvent.setup();
    renderMenu();
    await clickMenuItem(user, 'Export audio…');
    await screen.findByRole('dialog', { name: 'Export WAV' });
    expect(screen.queryByRole('menuitem', { name: 'New project' })).toBeNull();
  });

  it('Save first saves the current project, then opens the other one', async () => {
    const user = userEvent.setup();
    const { desk, reload } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    act(() => desk().addDataBlock(dataBlock('a')));
    await saveAs(user, 'First');
    act(() => desk().addDataBlock(dataBlock('b')));
    await saveAs(user, 'Second');
    act(() => desk().addDataBlock(dataBlock('c')));
    await waitFor(() => expect(readCurrentProject()?.dirty).toBe(true));

    await openSavedProject(user, 'First');
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Unsaved changes' })).getByRole('button', {
        name: 'Save first',
      })
    );
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    const projects = await listProjects();
    const second = projects.find((project) => project.name === 'Second')!;
    // The unsaved work went into the current project (Second) before First replaced the page.
    expect((await getProject(second.id))!.desk!.map((dataBlock) => dataBlock.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect((await loadDesk()).dataBlocks.map((dataBlock) => dataBlock.id)).toEqual(['a']);
  });

  it('shows why an open was refused and changes nothing', async () => {
    const user = userEvent.setup();
    const { desk, reload } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    act(() => desk().addDataBlock(dataBlock('a')));
    await saveAs(user, 'P');
    act(() => desk().addDataBlock(dataBlock('b')));
    await waitFor(() => expect(readCurrentProject()?.dirty).toBe(true));
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await openSavedProject(user, 'P');
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Unsaved changes' })).getByRole('button', {
        name: 'Discard',
      })
    );
    expect(await screen.findByText(/nothing was opened/)).toBeInTheDocument();
    vi.restoreAllMocks();
    expect(reload).not.toHaveBeenCalled();
    expect(desk().dataBlocks.map((dataBlock) => dataBlock.id)).toEqual(['a', 'b']);
  });

  it('deletes only after confirmation', async () => {
    const user = userEvent.setup();
    await putProjects([
      { id: 'p-old', name: 'Old one', savedAt: '2026-11-01T00:00:00Z', entries: {}, desk: null },
    ]);
    renderMenu();
    const manage = await openManage(user);
    expect(await within(manage).findByText(/no desk/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete project Old one' }));
    expect(await listProjects()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Delete project' }));
    await waitFor(async () => expect(await listProjects()).toHaveLength(0));
  });

  it('loads a layout only after confirming, and names the export Export all projects', async () => {
    const user = userEvent.setup();
    const workspacesKey = compositionStateKeys.workspaces;
    await putProjects([
      {
        id: 'p-lay',
        name: 'Laid out',
        savedAt: '2026-11-01T00:00:00Z',
        entries: { [workspacesKey]: '"saved layout"' },
        desk: null,
      },
    ]);
    const { reload } = renderMenu();
    const manage = await openManage(user);
    expect(within(manage).getByRole('button', { name: 'Export all projects' })).toBeEnabled();
    const layoutButton = await within(manage).findByRole('button', {
      name: 'Load workspace layout from Laid out',
    });
    await user.click(layoutButton);
    expect(within(manage).getByText('Load layout into project?')).toBeInTheDocument();
    await user.click(within(manage).getByRole('button', { name: 'Cancel' }));
    expect(reload).not.toHaveBeenCalled();
    expect(localStorage.getItem(workspacesKey)).not.toBe('"saved layout"');
    await user.click(layoutButton);
    await user.click(within(manage).getByRole('button', { name: 'Load layout' }));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem(workspacesKey)).toBe('"saved layout"');
  });

  it('Save project on a named project asks before overwriting, then saves', async () => {
    const user = userEvent.setup();
    const { desk } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    act(() => desk().addDataBlock(dataBlock('a')));
    await saveAs(user, 'Named');
    act(() => desk().addDataBlock(dataBlock('b')));
    await clickMenuItem(user, 'Save project');
    const dialog = await screen.findByRole('dialog', { name: 'Overwrite “Named”?' });
    await user.click(within(dialog).getByRole('button', { name: 'Overwrite' }));
    await screen.findByText('Saved “Named”.');
    const projects = await listProjects();
    expect(projects).toHaveLength(1);
    expect((await getProject(projects[0].id))!.desk!.map((block) => block.id)).toEqual(['a', 'b']);
  });

  it('Save project on an untitled project asks for a name', async () => {
    const user = userEvent.setup();
    const { desk } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    await clickMenuItem(user, 'Save project');
    await screen.findByRole('dialog', { name: 'Save as' });
    expect(screen.queryByRole('dialog', { name: /Overwrite/ })).toBeNull();
  });

  it('Save as with a new name makes a new current project; both are in Open project', async () => {
    const user = userEvent.setup();
    const { desk } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    await saveAs(user, 'One');
    await saveAs(user, 'Two');
    expect(readCurrentProject()).toEqual({ id: expect.any(String), name: 'Two', dirty: false });
    await clickMenuItem(user, 'Open project');
    expect(await screen.findByRole('menuitem', { name: 'One' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Two (current)' })).toBeInTheDocument();
  });

  it('Export project writes what is on screen through the save picker', async () => {
    const user = userEvent.setup();
    const { desk } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    act(() => desk().addDataBlock(dataBlock('unsaved-block')));
    const write = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    const picker = vi.fn().mockResolvedValue({ createWritable: async () => ({ write, close }) });
    Object.defineProperty(window, 'showSaveFilePicker', { value: picker, configurable: true });
    try {
      await clickMenuItem(user, 'Export project…');
      await waitFor(() => expect(close).toHaveBeenCalled());
    } finally {
      Reflect.deleteProperty(window, 'showSaveFilePicker');
    }
    const suggested: string = picker.mock.calls[0][0].suggestedName;
    expect(suggested).toMatch(/^Project \d{8}-\d{6}\.json$/);
    const written = String(write.mock.calls[0][0]);
    expect(written).toContain('unsaved-block');
    // The project inside is named like the file, so an import lists the same name.
    expect(written).toContain(`"${suggested.replace(/\.json$/, '')}"`);
  });

  it('Export project: cancelling the save dialog says nothing', async () => {
    const user = userEvent.setup();
    const { desk } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    const picker = vi.fn().mockRejectedValue(new DOMException('cancelled', 'AbortError'));
    Object.defineProperty(window, 'showSaveFilePicker', { value: picker, configurable: true });
    try {
      await clickMenuItem(user, 'Export project…');
      await waitFor(() => expect(picker).toHaveBeenCalled());
    } finally {
      Reflect.deleteProperty(window, 'showSaveFilePicker');
    }
    expect(screen.queryByText(/could not be exported/)).toBeNull();
  });

  it('Save as with the current name unchanged asks before overwriting', async () => {
    const user = userEvent.setup();
    const { desk } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    await saveAs(user, 'Etude');
    await clickMenuItem(user, 'Save as…');
    const dialog = await screen.findByRole('dialog', { name: 'Save as' });
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    const overwrite = await screen.findByRole('dialog', { name: 'Overwrite “Etude”?' });
    await user.click(within(overwrite).getByRole('button', { name: 'Overwrite' }));
    await waitFor(() => expect(screen.getAllByText('Saved “Etude”.').length).toBeGreaterThan(0));
    expect(await listProjects()).toHaveLength(1);
  });

  it('Import project with several projects adds them all and opens none', async () => {
    const user = userEvent.setup();
    const { desk, reload } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    const text = projectFileText([
      { id: 'p-1', name: 'One', savedAt: '2026-11-01T00:00:00Z', entries: {}, desk: [] },
      { id: 'p-2', name: 'Two', savedAt: '2026-11-02T00:00:00Z', entries: {}, desk: [] },
    ]);
    await user.upload(
      screen.getByTestId('import-project-input'),
      new File([text], 'both.json', { type: 'application/json' })
    );
    await screen.findByText('Imported 2 projects.');
    expect((await listProjects()).map((project) => project.name).sort()).toEqual(['One', 'Two']);
    expect(reload).not.toHaveBeenCalled();
  });

  it('Save first before New project saves the work, then starts the new project', async () => {
    const user = userEvent.setup();
    const { desk, reload } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    act(() => desk().addDataBlock(dataBlock('a')));
    await saveAs(user, 'Kept');
    act(() => desk().addDataBlock(dataBlock('b')));
    await waitFor(() => expect(readCurrentProject()?.dirty).toBe(true));
    await clickMenuItem(user, 'New project');
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Unsaved changes' })).getByRole('button', {
        name: 'Save first',
      })
    );
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    const kept = (await listProjects()).find((project) => project.name === 'Kept')!;
    expect((await getProject(kept.id))!.desk!.map((block) => block.id)).toEqual(['a', 'b']);
    expect((await loadDesk()).dataBlocks).toEqual([]);
  });

  it('Export project falls back to a download without the save picker', async () => {
    const user = userEvent.setup();
    const { desk } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    const createObjectURL = vi.fn().mockReturnValue('blob:x');
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await clickMenuItem(user, 'Export project…');
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
    expect(click).toHaveBeenCalled();
    click.mockRestore();
  });

  it('Import project adds a one-project file and opens it', async () => {
    const user = userEvent.setup();
    const { desk, reload } = renderMenu();
    await waitFor(() => expect(desk().loading).toBe(false));
    const text = projectFileText([
      { id: 'p-in', name: 'Imported', savedAt: '2026-11-01T00:00:00Z', entries: {}, desk: [] },
    ]);
    await user.upload(
      screen.getByTestId('import-project-input'),
      new File([text], 'in.json', { type: 'application/json' })
    );
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect((await listProjects()).map((project) => project.name)).toEqual(['Imported']);
  });

  it('Load workspace layout toggles the option and leaves the menu open', async () => {
    const user = userEvent.setup();
    renderMenu();
    await clickMenuItem(user, 'Open project');
    const item = await screen.findByRole('menuitem', { name: 'Load workspace layout' });
    const box = within(item).getByRole('checkbox', { hidden: true });
    const before = (box as HTMLInputElement).checked;
    fireEvent.click(item);
    await waitFor(() => expect((box as HTMLInputElement).checked).toBe(!before));
    expect(screen.getByRole('menuitem', { name: 'Manage projects…' })).toBeInTheDocument();
  });

  it('Demo projects lists the demos', async () => {
    const user = userEvent.setup();
    renderMenu();
    await clickMenuItem(user, 'Demo projects');
    const demo = await screen.findByRole('menuitem', { name: DEMO_PROJECTS[0].name });
    expect(demo).toBeInTheDocument();
  });
});
