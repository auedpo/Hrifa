import { fireEvent, render, screen, waitFor, within } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { LIBRARY_OBJECT_DRAG_MIME } from '../scene/arrangerCreation';
import { writeSceneSession } from '../scene/sceneSession';
import {
  collectionBlock,
  notesBlock,
  objectBlock,
  sceneBlock,
  trackBlock,
} from '../scene/sceneTestHelpers';
import { ObjectsPanel } from './ObjectsPanel';
import { PropertiesPanel } from './PropertiesPanel';
import { mockEngineState } from './sceneEngineMock';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

async function seedWithLibraryAndAliases() {
  const notes = notesBlock('notes-1', [{ at: 0, pitches: [6000] }], 'Verse Notes');
  const lib = objectBlock(
    'lib-verse',
    { trackRef: null, parentRef: null, primaryDataRef: { id: 'notes-1' }, duration: 8 },
    'Verse Chords'
  );
  const alias1 = objectBlock(
    'alias-1',
    { trackRef: { id: 't1' }, sourceObjectRef: { id: 'lib-verse' }, start: 0, duration: 8 },
    'Verse Chords'
  );
  const alias2 = objectBlock(
    'alias-2',
    { trackRef: { id: 't1' }, sourceObjectRef: { id: 'lib-verse' }, start: 8, duration: 4 },
    'Verse Short'
  );
  const plain = objectBlock(
    'plain-1',
    { trackRef: { id: 't1' }, primaryDataRef: { id: 'notes-1' }, start: 12, duration: 4 },
    'Plain Block'
  );
  await seedDesk([
    notes,
    lib,
    alias1,
    alias2,
    plain,
    trackBlock('t1', false, 'Piano RH'),
    collectionBlock('root', ['t1']),
    sceneBlock('scene-1', 'root', 'Song'),
  ]);
}

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
});

describe('ObjectsPanel and Properties alias/library views (M5d)', () => {
  it('lists only Library Objects, sets custom drag MIME, creates new Library Objects, and makes aliases unique on delete', async () => {
    await seedWithLibraryAndAliases();
    writeSceneSession({ activeSceneId: 'scene-1', selectedId: 'alias-1' });

    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <ObjectsPanel />
          <PropertiesPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );

    const card = await screen.findByTestId('library-object-card-lib-verse', undefined, {
      timeout: 5000,
    });
    expect(card).toHaveTextContent('Verse Chords');
    expect(card).toHaveTextContent('2 aliases');
    expect(card).toHaveTextContent('Verse Notes');
    // Visual note preview renders inside the card.
    expect(
      within(screen.getByTestId('object-preview-lib-verse')).getByRole('img')
    ).toBeInTheDocument();
    expect(screen.queryByTestId('library-object-card-plain-1')).toBeNull();
    expect(screen.queryByTestId('library-object-card-alias-1')).toBeNull();

    // Switching to "All" reveals deduplicated placed non-alias Objects (plain-1), never duplicate aliases.
    fireEvent.click(screen.getByRole('button', { name: 'All (2)' }));
    const plainCard = await screen.findByTestId('library-object-card-plain-1');
    expect(plainCard).toHaveTextContent('Plain Block');
    expect(plainCard).toHaveTextContent('Piano RH');
    expect(screen.queryByTestId('library-object-card-alias-1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Library (1)' }));
    expect(screen.queryByTestId('library-object-card-plain-1')).toBeNull();

    // Alias selected in Properties shows the shared strip with Make Unique.
    const strip = await screen.findByTestId('properties-shared-strip');
    expect(strip).toHaveTextContent('Shared Object · 2 uses');
    expect(screen.getByRole('button', { name: 'Make Unique' })).toBeInTheDocument();

    // Drag payload uses dedicated LIBRARY_OBJECT_DRAG_MIME (not text/plain).
    const setData = vi.fn();
    fireEvent.dragStart(card, { dataTransfer: { setData, effectAllowed: '' } });
    expect(setData).toHaveBeenCalledWith(LIBRARY_OBJECT_DRAG_MIME, 'lib-verse');

    // Clicking the Library Object card selects it in Properties in trackless mode (no Track field).
    fireEvent.click(card);
    await waitFor(() => {
      expect(screen.queryByTestId('properties-shared-strip')).toBeNull();
      expect(screen.getByText('Library Defaults')).toBeInTheDocument();
      expect(screen.getByText('2 aliases on the timeline')).toBeInTheDocument();
    });

    // Clicking "+ New Object" adds a fresh Library Object card.
    fireEvent.click(screen.getByRole('button', { name: '+ New Object' }));
    await waitFor(() => {
      expect(
        within(screen.getByTestId('objects-library-list')).getByText('Library Object')
      ).toBeInTheDocument();
    });

    // Deleting a Library Object with aliases prompts with make-unique confirmation.
    fireEvent.click(screen.getByRole('button', { name: 'Delete Verse Chords' }));
    const confirmBtn = screen.getByRole('button', { name: 'Make 2 unique & delete' });
    fireEvent.click(confirmBtn);
    await waitFor(() => {
      expect(screen.queryByTestId('library-object-card-lib-verse')).toBeNull();
    });
  });
});
