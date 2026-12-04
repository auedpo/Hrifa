import { useEffect, useRef, useState } from 'react';
import { Group, Menu, Modal, Notification, Portal, Stack, Text } from '@mantine/core';
import { Button, Checkbox, TextInput } from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { DEMO_PROJECTS, type DemoProjectMeta } from '../demoProjects';
import { useOptionalDeskLoading, useOptionalDeskNow } from '../desk';
import {
  getProject,
  listProjects,
  putProjects,
  type ProjectRecord,
  type StoredProject,
} from '../deskStore';
import { readDeveloperOptions, useDeveloperOptions } from '../developerOptions';
import { historyChangeCount, useHistoryChangeCount } from '../history';
import { exportFileName, exportProjectName } from '../projectExportFile';
import {
  createProject,
  loadProjectLayout,
  newProjectId,
  openProject,
  openProjectRecord,
  parseProjectFile,
  projectFileText,
  readCurrentProject,
  saveProject,
  writeCurrentProject,
  type CurrentProject,
} from '../projects';
import { isReloading, setReloading } from '../reloading';
import { writeSceneSession } from '../scene/sceneSession';
import { ExportWavModal } from './ExportWavModal';
import { ManageProjectsModal } from './ManageProjectsModal';

function FileMenuIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ display: 'block', flex: 'none' }}
    >
      <rect x="1.5" y="2" width="13" height="12" rx="2" fill="currentColor" fillOpacity="0.2" />
      <path d="M4.5 5.4h7M4.5 8h7M4.5 10.6h5" />
    </svg>
  );
}

function downloadText(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/** The part of the File System Access API used to pick where an export is written. */
interface SaveFilePickerWindow {
  showSaveFilePicker?(options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }): Promise<{
    createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
  }>;
}

/** How long after asking for a reload the page waits before saying the reload did not land. */
const RELOAD_STALL_MS = 4000;

/** How long a status message stays before it fades. */
const STATUS_FADE_MS = 4000;
/** How long the fade itself takes. */
const STATUS_FADE_OUT_MS = 200;

/** The app's working name in the tab title (human 2026-12-02: "that's my working name for it"). */
const APP_TAB_NAME = 'comma';

/** The browser tab's title: `* Etude — comma` while Etude has unsaved changes. */
function projectTabTitle(current: CurrentProject) {
  const name = current.id ? current.name : 'Untitled';
  return `${current.dirty ? '* ' : ''}${name} — ${APP_TAB_NAME}`;
}

type AskTarget =
  | { kind: 'saved'; project: StoredProject }
  | { kind: 'demo'; demo: DemoProjectMeta }
  | { kind: 'new' };

const UNTITLED: CurrentProject = { id: '', name: '', dirty: false };

/**
 * Header menu for saved projects: save the whole workbench (every setting and the desk with its
 * version history) under a name, open one (replacing everything, then reloading), rename, delete,
 * and export/import them as a JSON file. It tracks the current project and whether anything has
 * changed since it was saved or opened, and asks before an open would throw that work away.
 */
export function ProjectMenu({ reload = () => window.location.reload() }: { reload?(): void }) {
  const engine = useAudioEngine();
  // The desk is read when Save or Open runs, never subscribed to: a desk edit does not redraw this menu.
  const deskNow = useOptionalDeskNow();
  const deskLoading = useOptionalDeskLoading();
  const [developerOptions, updateDeveloperOptions] = useDeveloperOptions();
  const [projects, setProjects] = useState<StoredProject[] | null>(null);
  const [current, setCurrentState] = useState<CurrentProject>(
    () => readCurrentProject() ?? UNTITLED
  );
  const currentRef = useRef(current);
  const [saveName, setSaveName] = useState('');
  const [dialog, setDialog] = useState<'manage' | 'overwrite' | 'saveas' | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  // The project or demo the human asked to open while there were unsaved changes.
  const [asking, setAsking] = useState<AskTarget | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [busy, setBusyState] = useState(false);
  // Read by handlers that may run before the next render (Enter in the name field).
  const busyRef = useRef(false);
  function setBusy(value: boolean) {
    busyRef.current = value;
    setBusyState(value);
  }
  // The status message pops in at the top left, can be closed, and fades after STATUS_FADE_MS
  // (human 2026-12-02). `seq` restarts the fade when the same message is shown again.
  const [statusState, setStatusState] = useState({ text: '', seq: 0 });
  const [statusShown, setStatusShown] = useState(false);
  const status = statusState.text;
  function setStatus(text: string) {
    setStatusState((previous) => ({ text, seq: previous.seq + 1 }));
  }
  useEffect(() => {
    if (!statusState.text) {
      setStatusShown(false);
      return;
    }
    setStatusShown(true);
    const timer = window.setTimeout(() => setStatusShown(false), STATUS_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [statusState]);
  // Saving or opening while the desk is still loading would capture or touch an empty desk.
  const deskBusy = deskLoading;

  function setCurrent(next: CurrentProject) {
    // An open is under way: the marker already names the opened project and must stay as written.
    if (isReloading()) {
      return;
    }
    currentRef.current = next;
    setCurrentState(next);
    writeCurrentProject(next.id || next.dirty ? next : null);
  }

  // Any recorded change since the last save or open makes the workbench dirty. The count at mount
  // is the baseline, so a persisted flag from before a reload survives and a fresh load starts clean.
  const changes = useHistoryChangeCount();
  const baseline = useRef(changes);
  useEffect(() => {
    if (changes === baseline.current || isReloading()) {
      return;
    }
    baseline.current = changes;
    if (!currentRef.current.dirty) {
      setCurrent({ ...currentRef.current, dirty: true });
    }
  }, [changes]);

  // The browser tab names the project and stars unsaved work, like Blender's title bar
  // ("* (Unsaved) — Blender"); human 2026-12-02: "could the tab really show that?".
  useEffect(() => {
    const previous = document.title;
    return () => {
      document.title = previous;
    };
  }, []);
  useEffect(() => {
    document.title = projectTabTitle(current);
  }, [current]);

  async function refresh() {
    try {
      setProjects(await listProjects());
    } catch {
      setProjects((existing) => existing ?? []);
      setStatus('Saved projects could not be read.');
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  /** Saves the workbench; true when it is stored. */
  async function save(name = ''): Promise<boolean> {
    if (deskBusy || busyRef.current) {
      return false;
    }
    setBusy(true);
    try {
      return await saveNow(name);
    } finally {
      setBusy(false);
    }
  }

  function openSaveAs() {
    setSaveName(currentRef.current.id ? currentRef.current.name : '');
    setDialog('saveas');
  }

  async function saveNow(name: string): Promise<boolean> {
    // The count before anything is captured: a change that lands while saving is not in the project,
    // so it must still count as unsaved.
    const changesAtCapture = historyChangeCount();
    // Never capture a desk that has not loaded or could not be read: it would look empty.
    const desk = deskNow?.();
    const deskReady = desk && !desk.loading && !desk.locked;
    const existing = currentRef.current.id ? currentRef.current : null;
    const result = await saveProject({
      name,
      existing,
      desk: deskReady ? desk.allDataBlocks : null,
    });
    if (!result.ok) {
      setStatus(result.error);
      return false;
    }
    baseline.current = changesAtCapture;
    setCurrent({
      id: result.project.id,
      name: result.project.name,
      // A change recorded while the save ran is not in the project.
      dirty: historyChangeCount() !== changesAtCapture,
    });
    await refresh();
    setStatus(`Saved “${result.project.name}”.`);
    return true;
  }

  async function open(project: StoredProject) {
    if (busyRef.current) {
      return;
    }
    setBusy(true);
    try {
      let result: Awaited<ReturnType<typeof openProject>>;
      try {
        result = await openProject({
          id: project.id,
          desk: deskNow?.(),
          // Read when opening, so the Developer menu's current choice always applies.
          includeSettings: readDeveloperOptions().openIncludesSettings,
          includeLayout: readDeveloperOptions().openIncludesLayout,
        });
      } catch (error) {
        // openProject reports failures as results; this is a safety net so the page never stays
        // frozen by a stray reloading flag.
        setReloading(false);
        setStatus(
          `Nothing was opened: ${error instanceof Error ? error.message : 'unexpected error'}.`
        );
        return;
      }
      if (!result.ok) {
        setStatus(result.error);
        return;
      }
      // The old page keeps running until the reload lands; it must not mark anything dirty or write
      // storage meanwhile (isReloading), and its marker already names the opened project.
      const opened = { id: result.project.id, name: result.project.name, dirty: false };
      currentRef.current = opened;
      writeCurrentProject(opened);
      reload();
      try {
        engine.stopAll();
      } catch {
        // Stopping sound must never keep the reload from landing.
      }
      // If the page is somehow still here, nothing on it saves any more: say so.
      window.setTimeout(() => {
        setStatus(`“${opened.name}” is stored. Reload the page to finish opening it.`);
      }, RELOAD_STALL_MS);
    } finally {
      setBusy(false);
    }
  }

  function requestOpen(project: StoredProject) {
    if (currentRef.current.dirty) {
      setAsking({ kind: 'saved', project });
    } else {
      void open(project);
    }
  }

  async function openDemo(demo: DemoProjectMeta) {
    if (busyRef.current) {
      return;
    }
    setBusy(true);
    try {
      let result: Awaited<ReturnType<typeof openProjectRecord>>;
      try {
        result = await openProjectRecord({
          project: demo.build(),
          desk: deskNow?.(),
          includeSettings: true,
          includeLayout: false,
        });
      } catch (error) {
        setReloading(false);
        setStatus(
          `Nothing was opened: ${error instanceof Error ? error.message : 'unexpected error'}.`
        );
        return;
      }
      if (!result.ok) {
        setStatus(result.error);
        return;
      }
      const opened = { id: '', name: demo.name, dirty: false };
      currentRef.current = opened;
      writeCurrentProject(opened);
      if (demo.defaultSceneSession) {
        writeSceneSession(demo.defaultSceneSession);
      }
      reload();
      try {
        engine.stopAll();
      } catch {
        // Stopping sound must never keep the reload from landing.
      }
      window.setTimeout(() => {
        setStatus(`“${opened.name}” is loaded. Reload the page to finish opening it.`);
      }, RELOAD_STALL_MS);
    } finally {
      setBusy(false);
    }
  }

  /** Starts a new project: scenes, tracks and the desk are cleared; settings and layout stay. */
  async function openNew() {
    if (busyRef.current) {
      return;
    }
    setBusy(true);
    try {
      let result: Awaited<ReturnType<typeof openProjectRecord>>;
      try {
        result = await openProjectRecord({
          project: {
            id: newProjectId(),
            name: 'Untitled',
            savedAt: new Date().toISOString(),
            entries: {},
            desk: [],
          },
          desk: deskNow?.(),
          // With an empty record, false keeps the current values and true would reset them.
          includeSettings: false,
          includeLayout: false,
        });
      } catch (error) {
        setReloading(false);
        setStatus(
          `Nothing was opened: ${error instanceof Error ? error.message : 'unexpected error'}.`
        );
        return;
      }
      if (!result.ok) {
        setStatus(result.error);
        return;
      }
      const opened = { id: '', name: '', dirty: false };
      currentRef.current = opened;
      writeCurrentProject(opened);
      reload();
      try {
        engine.stopAll();
      } catch {
        // Stopping sound must never keep the reload from landing.
      }
      window.setTimeout(() => {
        setStatus('The new project is ready. Reload the page to finish starting it.');
      }, RELOAD_STALL_MS);
    } finally {
      setBusy(false);
    }
  }

  function requestNew() {
    if (currentRef.current.dirty) {
      setAsking({ kind: 'new' });
    } else {
      void openNew();
    }
  }

  async function loadLayoutOnly(project: StoredProject) {
    if (busyRef.current) {
      return;
    }
    setBusy(true);
    try {
      let result: Awaited<ReturnType<typeof loadProjectLayout>>;
      try {
        result = await loadProjectLayout({ id: project.id });
      } catch (error) {
        setReloading(false);
        setStatus(
          `No layout was loaded: ${error instanceof Error ? error.message : 'unexpected error'}.`
        );
        return;
      }
      if (!result.ok) {
        setStatus(result.error);
        return;
      }
      reload();
      try {
        engine.stopAll();
      } catch {
        // Stopping sound must never keep the reload from landing.
      }
      window.setTimeout(() => {
        setStatus(`Layout from “${result.project.name}” is stored. Reload the page to apply it.`);
      }, RELOAD_STALL_MS);
    } finally {
      setBusy(false);
    }
  }

  function requestOpenDemo(demo: DemoProjectMeta) {
    if (currentRef.current.dirty) {
      setAsking({ kind: 'demo', demo });
    } else {
      void openDemo(demo);
    }
  }

  async function saveThenOpen(target: AskTarget) {
    setAsking(null);
    if (await save()) {
      if (target.kind === 'saved') {
        await open(target.project);
      } else if (target.kind === 'demo') {
        await openDemo(target.demo);
      } else {
        await openNew();
      }
    }
  }

  async function exportFile() {
    try {
      const full = await Promise.all((projects ?? []).map((project) => getProject(project.id)));
      downloadText(
        `workbench-projects-${new Date().toISOString().slice(0, 10)}.json`,
        projectFileText(full.filter((project): project is ProjectRecord => project !== null))
      );
    } catch {
      setStatus('The projects could not be exported.');
    }
  }

  async function importFile(file: File | null) {
    if (!file) {
      return;
    }
    try {
      const imported = parseProjectFile(await file.text());
      await putProjects(imported);
      const list = await listProjects();
      setProjects(list);
      const added = imported.length === 1 ? list.find((p) => p.id === imported[0].id) : undefined;
      if (added) {
        requestOpen(added);
      } else {
        setStatus(`Imported ${imported.length} project${imported.length === 1 ? '' : 's'}.`);
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Import failed.');
    }
  }

  /** Writes what is on screen, unsaved changes included, to a file the human picks. */
  async function exportProject() {
    const now = new Date();
    const desk = deskNow?.();
    // A desk that has not loaded or could not be read would be written as no desk at all.
    if (desk && (desk.loading || desk.locked)) {
      setStatus('The desk could not be read, so nothing was exported.');
      return;
    }
    const named = currentRef.current.id ? currentRef.current.name : '';
    // The project inside the file carries the same name the file is offered under.
    const projectName = exportProjectName(named, now);
    const text = projectFileText([createProject(projectName, desk ? desk.allDataBlocks : null)]);
    const fileName = exportFileName(named, now);
    const picker = (window as SaveFilePickerWindow).showSaveFilePicker;
    if (!picker) {
      downloadText(fileName, text);
      return;
    }
    try {
      const handle = await picker.call(window, {
        suggestedName: fileName,
        types: [{ description: 'Hrifa project', accept: { 'application/json': ['.json'] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(text);
      await writable.close();
      setStatus(`Exported “${fileName}”.`);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setStatus('The project could not be exported.');
      }
    }
  }

  return (
    <>
      <Menu
        // The menu sits at the header's left end, so it opens to the right.
        position="bottom-start"
        shadow="sm"
        width={240}
        onOpen={() => void refresh()}
      >
        <Menu.Target>
          <Button variant="default" leftSection={<FileMenuIcon />}>
            File
            {/* Unsaved work stars the menu like the tab title. The star's space is always kept,
                so the button never changes width; it is aria-hidden, the name stays "File". */}
            <span
              aria-hidden
              data-testid="file-menu-unsaved"
              style={{ visibility: current.dirty ? 'visible' : 'hidden', marginInlineStart: 2 }}
            >
              *
            </span>
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item disabled={deskBusy || busy} onClick={requestNew}>
            New project
          </Menu.Item>
          <Menu.Sub>
            <Menu.Sub.Target>
              <Menu.Sub.Item>Open project</Menu.Sub.Item>
            </Menu.Sub.Target>
            <Menu.Sub.Dropdown>
              {projects === null || projects.length === 0 ? (
                <Menu.Item disabled>
                  {projects === null ? 'Loading projects…' : 'No saved projects'}
                </Menu.Item>
              ) : (
                projects.map((project) => (
                  <Menu.Item
                    key={project.id}
                    disabled={deskBusy || busy}
                    title={project.name}
                    onClick={() => requestOpen(project)}
                  >
                    {project.name}
                    {project.id === current.id ? ' (current)' : ''}
                  </Menu.Item>
                ))
              )}
              <Menu.Divider />
              <Menu.Item
                closeMenuOnClick={false}
                leftSection={
                  <Checkbox
                    size="xs"
                    tabIndex={-1}
                    readOnly
                    aria-hidden
                    checked={developerOptions.openIncludesLayout}
                  />
                }
                onClick={() =>
                  updateDeveloperOptions({
                    openIncludesLayout: !developerOptions.openIncludesLayout,
                  })
                }
              >
                Load workspace layout
              </Menu.Item>
              <Menu.Item onClick={() => setDialog('manage')}>Manage projects…</Menu.Item>
            </Menu.Sub.Dropdown>
          </Menu.Sub>
          <Menu.Divider />
          <Menu.Item onClick={() => importInput.current?.click()}>Import project…</Menu.Item>
          <Menu.Item
            disabled={deskBusy || busy}
            onClick={() => (current.id ? setDialog('overwrite') : openSaveAs())}
          >
            Save project
          </Menu.Item>
          <Menu.Item disabled={deskBusy || busy} onClick={openSaveAs}>
            Save as…
          </Menu.Item>
          <Menu.Divider />
          <Menu.Item disabled={deskBusy || busy} onClick={() => void exportProject()}>
            Export project…
          </Menu.Item>
          <Menu.Divider />
          <Menu.Sub>
            <Menu.Sub.Target>
              <Menu.Sub.Item>Demo projects</Menu.Sub.Item>
            </Menu.Sub.Target>
            <Menu.Sub.Dropdown>
              {DEMO_PROJECTS.map((demo) => (
                <Menu.Item
                  key={demo.id}
                  disabled={deskBusy || busy}
                  title={demo.description}
                  onClick={() => requestOpenDemo(demo)}
                >
                  {demo.name}
                </Menu.Item>
              ))}
            </Menu.Sub.Dropdown>
          </Menu.Sub>
          <Menu.Divider />
          <Menu.Item onClick={() => setExportOpen(true)}>Export audio…</Menu.Item>
        </Menu.Dropdown>
      </Menu>
      <input
        ref={importInput}
        type="file"
        hidden
        data-testid="import-project-input"
        accept=".json,application/json"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0] ?? null;
          event.currentTarget.value = '';
          void importFile(file);
        }}
      />
      <ManageProjectsModal
        opened={dialog === 'manage'}
        onClose={() => setDialog(null)}
        projects={projects}
        current={current}
        busy={busy}
        deskBusy={deskBusy}
        onOpen={requestOpen}
        onLoadLayout={(project) => void loadLayoutOnly(project)}
        onBackUp={() => void exportFile()}
        onChanged={refresh}
        onStatus={setStatus}
        onCurrentRenamed={(id, name) => {
          if (currentRef.current.id === id) {
            setCurrent({ ...currentRef.current, name });
          }
        }}
        onCurrentDeleted={(id) => {
          if (currentRef.current.id === id) {
            setCurrent({ ...UNTITLED, dirty: currentRef.current.dirty });
          }
        }}
      />
      <Modal
        opened={dialog === 'overwrite'}
        onClose={() => setDialog(null)}
        title={`Overwrite “${current.name}”?`}
        centered
        size="sm"
      >
        <Stack gap="md">
          <Text size="sm">Saving replaces the stored copy of “{current.name}”.</Text>
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setDialog(null);
                void save();
              }}
            >
              Overwrite
            </Button>
          </Group>
        </Stack>
      </Modal>
      <Modal
        opened={dialog === 'saveas'}
        onClose={() => setDialog(null)}
        title="Save as"
        centered
        size="sm"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            // The current name unchanged would overwrite it, so it asks first, like Save project.
            if (currentRef.current.id && saveName.trim() === currentRef.current.name) {
              setDialog('overwrite');
              return;
            }
            setDialog(null);
            void save(saveName);
          }}
        >
          <Stack gap="md">
            <TextInput
              label="Project name"
              data-autofocus
              value={saveName}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setSaveName(event.currentTarget.value)}
            />
            <Group justify="flex-end" gap="xs">
              <Button variant="default" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button type="submit">Save</Button>
            </Group>
          </Stack>
        </form>
      </Modal>
      {status !== '' && (
        <Portal>
          {/* The browser runs the fade (a CSS transition), not React: Mantine's Transition left a
              half-faded message on screen until the mouse passed over it (human 2026-12-02). At
              the end of the fade, visibility turns hidden, so nothing stays painted or hoverable. */}
          <Notification
            withBorder
            withCloseButton
            aria-live="polite"
            aria-hidden={!statusShown}
            onClose={() => setStatusShown(false)}
            style={{
              position: 'fixed',
              left: 16,
              // Just under the header, so it never covers the File menu.
              top: 'calc(var(--app-shell-header-height, 0px) + 8px)',
              zIndex: 400,
              maxWidth: 360,
              opacity: statusShown ? 1 : 0,
              visibility: statusShown ? 'visible' : 'hidden',
              pointerEvents: statusShown ? 'auto' : 'none',
              transition: statusShown
                ? `opacity ${STATUS_FADE_OUT_MS}ms ease`
                : `opacity ${STATUS_FADE_OUT_MS}ms ease, visibility 0s linear ${STATUS_FADE_OUT_MS}ms`,
            }}
          >
            {status}
          </Notification>
        </Portal>
      )}
      <Modal
        opened={asking !== null}
        onClose={() => setAsking(null)}
        title="Unsaved changes"
        centered
        size="sm"
      >
        <Stack gap="md">
          <Text size="sm">
            {current.id ? `“${current.name}”` : 'The workbench'} has changes that are not saved.{' '}
            {asking?.kind === 'new'
              ? 'Starting a new project'
              : `Opening “${asking?.kind === 'saved' ? asking.project.name : asking?.demo.name}”`}{' '}
            replaces everything on the page, the desk included.
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button
              variant="default"
              color="red"
              onClick={() => {
                const target = asking;
                setAsking(null);
                if (!target) {
                  return;
                }
                if (target.kind === 'saved') {
                  void open(target.project);
                } else if (target.kind === 'demo') {
                  void openDemo(target.demo);
                } else {
                  void openNew();
                }
              }}
            >
              Discard
            </Button>
            <Button onClick={() => asking && void saveThenOpen(asking)}>Save first</Button>
          </Group>
        </Stack>
      </Modal>
      <ExportWavModal opened={exportOpen} onClose={() => setExportOpen(false)} />
    </>
  );
}
