import { useState } from 'react';
import { Popover, Stack, Text } from '@mantine/core';
import { getUiFontOption, isUiFontId, UI_FONT_OPTIONS } from '../../../theme/uiFonts';
import { Button, SegmentedControl, Select, Switch } from '../../../ui';
import { useDeveloperOptions } from '../developerOptions';

const UI_FONT_DATA = UI_FONT_OPTIONS.map((font) => ({
  value: font.id,
  label: font.label,
}));

/** Semi-filled 16×16 hardware plate with `< >` chevrons, matched to `FileMenuIcon`. */
function DeveloperMenuIcon() {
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
      <path d="M6.2 5.6L3.8 8l2.4 2.4M9.8 5.6L12.2 8l-2.4 2.4" />
    </svg>
  );
}

/** Top-bar menu for options that are for working on the workbench, not for composing in it. */
export function DeveloperMenu() {
  const [opened, setOpened] = useState(false);
  const [options, update] = useDeveloperOptions();
  const activeFont = getUiFontOption(options.uiFont);
  return (
    <Popover
      // The menu sits at the header's left end, so it opens to the right.
      position="bottom-start"
      withArrow={false}
      shadow="sm"
      width={300}
      opened={opened}
      onChange={setOpened}
    >
      <Popover.Target>
        <Button
          variant="default"
          leftSection={<DeveloperMenuIcon />}
          onClick={() => setOpened((value) => !value)}
        >
          Developer
        </Button>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="sm">
          <Text size="sm">Developer</Text>
          <Stack gap={4}>
            <Text>UI font</Text>
            <Select
              aria-label="UI font"
              allowDeselect={false}
              data={UI_FONT_DATA}
              value={options.uiFont}
              onChange={(value) => {
                if (isUiFontId(value)) {
                  update({ uiFont: value });
                }
              }}
              comboboxProps={{ withinPortal: false, transitionProps: { duration: 0 } }}
            />
            <Text c="dimmed">{activeFont.description}</Text>
          </Stack>
          <Switch
            label="Open transport and sounds too"
            description="Off keeps your current tempo, metronome, and voices."
            checked={options.openIncludesSettings}
            onChange={(event) => update({ openIncludesSettings: event.currentTarget.checked })}
          />
          <Stack gap={4}>
            <Text>Chord anchor note name</Text>
            <SegmentedControl
              aria-label="Chord anchor note name placement"
              data={[
                { value: 'on-note', label: 'On the note' },
                { value: 'side', label: 'Beside it' },
              ]}
              value={options.chordAnchorLabel}
              onChange={(value) =>
                update({ chordAnchorLabel: value === 'side' ? 'side' : 'on-note' })
              }
            />
            <Text c="dimmed">
              Where the Chords tool writes the clicked note's name on the roll.
            </Text>
          </Stack>
          <Stack gap={4}>
            <Text>Chord preview</Text>
            <SegmentedControl
              aria-label="Preview: on click / Ctrl+click"
              data={[
                { value: 'click', label: 'On click' },
                { value: 'ctrl-click', label: 'Ctrl+click' },
              ]}
              value={options.chordPreviewGate}
              onChange={(value) =>
                update({ chordPreviewGate: value === 'ctrl-click' ? 'ctrl-click' : 'click' })
              }
            />
            <Text c="dimmed">
              Preview: on click / Ctrl+click. Whether a chord, inversion or spread click sounds
              alone or needs Ctrl (Cmd on a Mac). Hover never sounds.
            </Text>
          </Stack>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
