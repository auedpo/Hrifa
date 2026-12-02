import { useState } from 'react';
import { Popover, Stack, Text } from '@mantine/core';
import { Button, SegmentedControl, Select } from '../../../ui';
import { useCompositionSettingsSelector } from '../compositionSettings';
import type { PacketBlock } from '../dataBlock';
import { isPacketBlock } from '../dataBlocks/registry';
import { barsLength } from '../dataBlockTypes';
import { newDataBlockId, useDeskActions, useDeskStatus } from '../desk';
import {
  buildNotesBlockFromLabChord,
  readLabChordShelf,
  type LabChordFrame,
  type LabShelfChord,
} from '../labHandoff';

/**
 * Desk toolbar popover to import a chord from Harmonic Field Lab's chord shelf
 * (`hrifa.harmonic-field-lab.chordshelf.v1`, read-only) as a `Notes` data-block with exact
 * canonical `Pitch` values preserved.
 */
export function ImportLabChordPopover({
  onImported,
}: {
  onImported?(dataBlock: PacketBlock): void;
}) {
  const { addDataBlock, latestDataBlockList } = useDeskActions();
  const { loading, locked } = useDeskStatus();
  const meter = useCompositionSettingsSelector((settings) => settings.transport.meter);
  const subdivision = useCompositionSettingsSelector(
    (settings) => settings.transport.subdivision ?? null
  );
  const [opened, setOpened] = useState(false);
  const [chords, setChords] = useState<LabShelfChord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [frame, setFrame] = useState<LabChordFrame>('parallel');

  const refusal = loading
    ? 'The desk is still loading, so a data-block cannot be added yet.'
    : locked
      ? 'The saved desk could not be read, so changes to it are turned off.'
      : null;

  const selectedChord = chords.find((chord) => chord.id === selectedId) ?? chords[0] ?? null;

  function toggleOpen() {
    if (opened) {
      setOpened(false);
      return;
    }
    const nextChords = readLabChordShelf();
    const initial = nextChords.find((chord) => chord.id === selectedId) ?? nextChords[0] ?? null;
    setChords(nextChords);
    setSelectedId(initial?.id ?? null);
    setFrame(initial?.frame ?? 'parallel');
    setOpened(true);
  }

  function handleSelectChord(id: string | null) {
    if (!id) {
      return;
    }
    setSelectedId(id);
    const match = chords.find((chord) => chord.id === id);
    if (match) {
      setFrame(match.frame);
    }
  }

  function handleImport() {
    if (!selectedChord || refusal !== null) {
      return;
    }
    const block = buildNotesBlockFromLabChord(selectedChord, {
      id: newDataBlockId(),
      frame,
      timeSignature: meter,
      subdivision,
      durationQuarters: barsLength(meter, 1),
      existingNames: latestDataBlockList()
        .filter(isPacketBlock)
        .map((entry) => entry.name),
    });
    addDataBlock(block);
    setOpened(false);
    onImported?.(block);
  }

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="bottom-start"
      withArrow
      trapFocus
      returnFocus
    >
      <Popover.Target>
        <Button
          variant="default"
          disabled={refusal !== null}
          data-info={refusal ?? 'Import a stashed Harmonic Field Lab chord as a Notes data-block.'}
          onClick={toggleOpen}
        >
          Import from Lab...
        </Button>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs" w={240}>
          {selectedChord === null ? (
            <>
              <Text c="dimmed">No chords on the Harmonic Field Lab shelf.</Text>
              <Button
                variant="default"
                disabled
                data-info="No chords are stashed on the Harmonic Field Lab shelf."
              >
                Import as Notes
              </Button>
            </>
          ) : (
            <>
              <Select
                label="Chord"
                allowDeselect={false}
                comboboxProps={{ withinPortal: false }}
                data={chords.map((chord) => ({
                  value: chord.id,
                  label: `${chord.name} (${chord.pitches.length} pitches)`,
                }))}
                value={selectedChord.id}
                onChange={handleSelectChord}
              />
              <Stack gap={4}>
                <Text>Frame</Text>
                <SegmentedControl
                  aria-label="Import frame"
                  data={[
                    { value: 'parallel', label: 'Parallel' },
                    { value: 'relative', label: 'Relative' },
                  ]}
                  value={frame}
                  onChange={(value) => setFrame(value === 'relative' ? 'relative' : 'parallel')}
                />
              </Stack>
              <Button
                variant="default"
                disabled={refusal !== null}
                data-info={
                  refusal ?? 'Create a Notes data-block from the selected Harmonic Field Lab chord.'
                }
                onClick={handleImport}
              >
                Import as Notes
              </Button>
            </>
          )}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
