import { useState } from 'react';
import { Popover, Stack, Text } from '@mantine/core';
import { SegmentedControl, Switch, Button } from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { exactPitchTestPlan, type ExactPitchTestKind } from '../audio/exactPitchTest';
import { useDeveloperOptions } from '../developerOptions';

/** Top-bar menu for options that are for working on the workbench, not for composing in it. */
export function DeveloperMenu() {
  const [opened, setOpened] = useState(false);
  const [options, update] = useDeveloperOptions();
  const engine = useAudioEngine();
  const play = async (kind: ExactPitchTestKind) => {
    try {
      await engine.play({ plan: exactPitchTestPlan(kind) });
    } catch {
      // A rejected play must not crash the page.
    }
  };
  const stop = () => engine.stopSource('dev:exact-pitch-test');
  return (
    <Popover
      position="bottom-end"
      withArrow
      shadow="md"
      width={300}
      opened={opened}
      onChange={setOpened}
    >
      <Popover.Target>
        <Button variant="default" onClick={() => setOpened((value) => !value)}>
          Developer
        </Button>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="sm">
          <Text fw={600} size="sm">
            Developer
          </Text>
          <Switch
            label="Open transport and sounds too"
            description="Off keeps your current tempo, metronome, and voices."
            checked={options.openIncludesSettings}
            onChange={(event) => update({ openIncludesSettings: event.currentTarget.checked })}
          />
          <Stack gap={4}>
            <Text fw={500}>Chord anchor note name</Text>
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
            <Text fw={500}>Chord preview</Text>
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
          <Stack gap={4}>
            <Text fw={500}>Exact pitch test (temporary)</Text>
            <Text c="dimmed">
              Plays two notes at once from exact ratios. Press Stop when you are done.
            </Text>
            <Button variant="default" fullWidth onClick={() => play('comma-81-80')}>
              81/80 pair (clear beat)
            </Button>
            <Button variant="default" fullWidth onClick={() => play('slow-10001')}>
              10001/10000 pair, high (one slow beat every 10 s)
            </Button>
            <Button variant="default" fullWidth onClick={() => play('control-rounded')}>
              Same pair, whole semitones (no beat)
            </Button>
            <Button variant="default" fullWidth onClick={stop}>
              Stop
            </Button>
          </Stack>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
