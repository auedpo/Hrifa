import { useState } from 'react';
import { Group, Modal, ScrollArea, Stack, Text } from '@mantine/core';
import { Button, TextInput } from '../../../ui';
import { deleteProject, renameProject, type StoredProject } from '../deskStore';
import type { CurrentProject } from '../projects';

function formatSavedAt(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export interface ManageProjectsModalProps {
  opened: boolean;
  onClose(): void;
  /** null while the saved projects are loading. */
  projects: StoredProject[] | null;
  current: CurrentProject;
  busy: boolean;
  deskBusy: boolean;
  onOpen(project: StoredProject): void;
  onLoadLayout(project: StoredProject): void;
  onBackUp(): void;
  /** The list changed (deleted or renamed): read it again. */
  onChanged(): Promise<void>;
  onStatus(text: string): void;
  onCurrentRenamed(id: string, name: string): void;
  onCurrentDeleted(id: string): void;
}

/** The list window behind File > Open project > Manage projects…: open, layout, rename, delete, export all. */
export function ManageProjectsModal({
  opened,
  onClose,
  projects,
  current,
  busy,
  deskBusy,
  onOpen,
  onLoadLayout,
  onBackUp,
  onChanged,
  onStatus,
  onCurrentRenamed,
  onCurrentDeleted,
}: ManageProjectsModalProps) {
  // Deleting can't be undone and loading a layout replaces the screen's, so both ask once more on
  // the same row (human 2026-12-02: "a confirm button for the load layout").
  const [confirming, setConfirming] = useState<{
    id: string;
    action: 'delete' | 'layout';
  } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const currentName = current.id ? current.name : 'Untitled';

  async function remove(project: StoredProject) {
    try {
      await deleteProject(project.id);
    } catch {
      onStatus('The project could not be deleted.');
      return;
    }
    onCurrentDeleted(project.id);
    onStatus(`Deleted “${project.name}”.`);
    await onChanged();
  }

  async function commitRename() {
    if (!renaming) {
      return;
    }
    const target = renaming;
    setRenaming(null);
    const trimmed = target.name.trim();
    if (!trimmed) {
      return;
    }
    try {
      await renameProject(target.id, trimmed);
    } catch {
      onStatus('The project could not be renamed.');
      return;
    }
    onCurrentRenamed(target.id, trimmed);
    onStatus(`Renamed to “${trimmed}”.`);
    await onChanged();
  }

  return (
    <Modal
      opened={opened}
      onClose={() => {
        onClose();
        setConfirming(null);
        setRenaming(null);
      }}
      title="Manage projects"
      centered
    >
      <Stack gap="sm">
        <Text c="dimmed" truncate title={currentName}>
          Current project: {currentName}
          {current.dirty ? ' (unsaved changes)' : ''}
        </Text>
        {projects === null ? (
          <Text c="dimmed">Loading projects…</Text>
        ) : projects.length === 0 ? (
          <Text c="dimmed">No projects yet.</Text>
        ) : (
          <ScrollArea.Autosize mah={280} type="auto" offsetScrollbars>
            <Stack gap={6}>
              {projects.map((project) => {
                const asking = confirming?.id === project.id ? confirming.action : null;
                return (
                  <div key={project.id}>
                    {renaming?.id === project.id ? (
                      <TextInput
                        aria-label={`Rename ${project.name}`}
                        value={renaming.name}
                        autoFocus
                        onChange={(event) =>
                          setRenaming({ id: project.id, name: event.currentTarget.value })
                        }
                        onBlur={() => void commitRename()}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            void commitRename();
                          } else if (event.key === 'Escape') {
                            setRenaming(null);
                          }
                        }}
                      />
                    ) : (
                      <Text size="sm" truncate title={project.name}>
                        {project.name}
                        {project.id === current.id ? ' (current)' : ''}
                      </Text>
                    )}
                    <Group gap={4} justify="space-between" wrap="nowrap">
                      {asking === 'layout' ? (
                        <Text size="sm" truncate>
                          Load layout into project?
                        </Text>
                      ) : (
                        <Text c="dimmed" truncate>
                          {formatSavedAt(project.savedAt)}
                          {project.hasDesk ? '' : ' · no desk'}
                        </Text>
                      )}
                      {asking === 'delete' ? (
                        <Group gap={4} wrap="nowrap">
                          <Button
                            color="red"
                            onClick={() => {
                              setConfirming(null);
                              void remove(project);
                            }}
                          >
                            Delete project
                          </Button>
                          <Button variant="default" onClick={() => setConfirming(null)}>
                            Cancel
                          </Button>
                        </Group>
                      ) : asking === 'layout' ? (
                        <Group gap={4} wrap="nowrap">
                          <Button
                            disabled={busy}
                            onClick={() => {
                              setConfirming(null);
                              onLoadLayout(project);
                            }}
                          >
                            Load layout
                          </Button>
                          <Button variant="default" onClick={() => setConfirming(null)}>
                            Cancel
                          </Button>
                        </Group>
                      ) : (
                        <Group gap={4} wrap="nowrap">
                          <Button
                            variant="light"
                            aria-label={`Open project ${project.name}`}
                            disabled={deskBusy || busy}
                            onClick={() => onOpen(project)}
                          >
                            Open
                          </Button>
                          <Button
                            variant="subtle"
                            aria-label={`Load workspace layout from ${project.name}`}
                            disabled={busy}
                            onClick={() => setConfirming({ id: project.id, action: 'layout' })}
                          >
                            Layout
                          </Button>
                          <Button
                            variant="subtle"
                            aria-label={`Rename ${project.name}`}
                            onClick={() => setRenaming({ id: project.id, name: project.name })}
                          >
                            Rename
                          </Button>
                          <Button
                            variant="subtle"
                            color="red"
                            aria-label={`Delete project ${project.name}`}
                            onClick={() => setConfirming({ id: project.id, action: 'delete' })}
                          >
                            Delete
                          </Button>
                        </Group>
                      )}
                    </Group>
                  </div>
                );
              })}
            </Stack>
          </ScrollArea.Autosize>
        )}
        <Group gap="xs" justify="space-between">
          <Button variant="default" disabled={!projects?.length} onClick={onBackUp}>
            Export all projects
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
