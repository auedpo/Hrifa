import { useState } from 'react';
import { Popover, Stack, Text } from '@mantine/core';
import { ScrubNumber, Select, Button } from '../../../ui';
import { useCompositionSettingsSelector } from '../compositionSettings';
import type { PacketBlock } from '../dataBlock';
import {
  MAX_DATA_BLOCK_BARS,
  MIN_DATA_BLOCK_BARS,
  useDataBlockDefaults,
  writeDataBlockDefaults,
} from '../dataBlockPreferences';
import { barsLength, creatableDataBlockTypes } from '../dataBlockTypes';
import { useDeskActions, useDeskStatus } from '../desk';

/**
 * The desk's "New data-block" split button. The main button adds an empty data-block of the default type and
 * length at once (one undo step) and hands it to `onCreated` so it can be opened; the chevron beside
 * it sets those defaults. The defaults are a per-viewer preference (see dataBlockPreferences.ts).
 */
export function NewDataBlockPopover({ onCreated }: { onCreated?(dataBlock: PacketBlock): void }) {
  const { addBlankDataBlock } = useDeskActions();
  const { loading, locked } = useDeskStatus();
  const meter = useCompositionSettingsSelector((settings) => settings.transport.meter);
  const subdivision = useCompositionSettingsSelector(
    (settings) => settings.transport.subdivision ?? null
  );
  const [defaults] = useDataBlockDefaults();
  const [opened, setOpened] = useState(false);
  // Only user-creatable types with an editor appear in "New data-block" (generic catch-alls are excluded).
  const types = creatableDataBlockTypes();
  const typeId = types.some((type) => type.id === defaults.typeId)
    ? defaults.typeId
    : (types[0]?.id ?? '');
  const refusal = loading
    ? 'The desk is still loading, so a data-block cannot be added yet.'
    : locked
      ? 'The saved desk could not be read, so changes to it are turned off.'
      : null;

  function create() {
    const dataBlock = addBlankDataBlock(typeId, barsLength(meter, defaults.bars), {
      timeSignature: meter,
      subdivision,
    });
    if (dataBlock) {
      onCreated?.(dataBlock);
    }
  }

  return (
    <Button.Group>
      <Button
        variant="default"
        disabled={refusal !== null}
        data-info={
          refusal ??
          'Add an empty data-block of the default type and length and open it in the panel.'
        }
        onClick={create}
      >
        New data-block
      </Button>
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
            px={4}
            aria-label="New data-block defaults"
            disabled={refusal !== null}
            data-info={refusal ?? 'Set the type and length that New data-block starts with.'}
            onClick={() => setOpened((current) => !current)}
          >
            <span aria-hidden>▾</span>
          </Button>
        </Popover.Target>
        <Popover.Dropdown>
          <Stack gap="xs" w={200}>
            <Select
              label="Type"
              allowDeselect={false}
              comboboxProps={{ withinPortal: false }}
              data={types.map((type) => ({ value: type.id, label: type.label }))}
              value={typeId}
              onChange={(value) => value && writeDataBlockDefaults({ typeId: value })}
            />
            <ScrubNumber
              label="Length (bars)"
              range={[MIN_DATA_BLOCK_BARS, MAX_DATA_BLOCK_BARS]}
              value={defaults.bars}
              onChange={(value) => writeDataBlockDefaults({ bars: Math.trunc(value) })}
            />
            <Text c="dimmed">Bars of {meter}.</Text>
          </Stack>
        </Popover.Dropdown>
      </Popover>
    </Button.Group>
  );
}
