import { useEffect, useSyncExternalStore } from 'react';
import { Group, Popover, Stack, Text, Tooltip } from '@mantine/core';
import { commandRouter } from '../../../lib/commands';
import { Terminator } from '../../../lib/core';
import { ScrubNumber, Select, Switch, ActionIcon } from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { transportStore } from '../audio/transportStore';
import { useCompositionSettings } from '../compositionSettings';
import { useHistory } from '../history';
import { shouldYieldSpaceToControl } from '../inputScope';
import { useRegisteredPreview } from '../previewRegistry';
import {
  MAX_TEMPO,
  MIN_TEMPO,
  transportMeterOptions,
  transportPulseOptions,
  type TransportSettings,
} from '../transport';
import { VolumeControl } from './VolumeControl';

function PlayIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M7 4.5v15l13-7.5z" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="4" y="4" width="16" height="16" rx="1.5" />
    </svg>
  );
}

function LoopIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M17 2l4 4-4 4" />
      <path d="M3 11v-1a4 4 0 014-4h14" />
      <path d="M7 22l-4-4 4-4" />
      <path d="M21 13v1a4 4 0 01-4 4H3" />
    </svg>
  );
}

function UndoIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10a6 6 0 010 12h-3" />
    </svg>
  );
}

function RedoIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M15 14l5-5-5-5" />
      <path d="M20 9H10a6 6 0 000 12h3" />
    </svg>
  );
}

function MetronomeIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M9 3h6l4 18H5z" />
      <path d="M12 16l6-9" />
      <path d="M7.5 14h9" />
    </svg>
  );
}

const meterData = transportMeterOptions.map((value) => ({ value, label: value }));
const pulseData = transportPulseOptions.map(({ value, label }) => ({
  value,
  label: `Pulse = ${label.toLowerCase()}`,
}));

function MeterAndPulse({
  transport,
  update,
  inPopover = false,
}: {
  transport: TransportSettings;
  update(patch: Partial<TransportSettings>): void;
  /** Inside the popover the option list must not portal out, or picking one closes the popover. */
  inPopover?: boolean;
}) {
  return (
    <>
      <Select
        w={76}
        aria-label="Meter"
        data={meterData}
        value={transport.meter}
        allowDeselect={false}
        onChange={(value) => value && update({ meter: value })}
        comboboxProps={{ withinPortal: !inPopover }}
      />
      <Select
        w={186}
        aria-label="Pulse value"
        data={pulseData}
        value={transport.pulse}
        allowDeselect={false}
        onChange={(value) => value && update({ pulse: value })}
        comboboxProps={{ withinPortal: !inPopover }}
      />
    </>
  );
}

/**
 * The header transport: Play/Stop for the selected node's preview, tempo, meter, pulse value,
 * and the metronome. Also keeps the audio engine's copy of the transport settings current.
 */
export function TransportBar({ selectedInstanceId }: { selectedInstanceId: string | null }) {
  const { settings, updateTransport } = useCompositionSettings();
  const transport = settings.transport;
  const engine = useAudioEngine();
  const enginePlaying = useSyncExternalStore(
    (listener) => engine.subscribe(listener),
    () => engine.playing
  );
  const coarseTransport = useSyncExternalStore(
    transportStore.subscribeCoarse,
    transportStore.getCoarseSnapshot
  );
  const playing = enginePlaying || coarseTransport.playing;
  const playSelected = useRegisteredPreview(selectedInstanceId);
  const { undo, redo, canUndo, canRedo } = useHistory();

  const metronomeSounds = settings.sounds.metronome;
  useEffect(() => {
    engine.setTransport(transport, metronomeSounds);
  }, [engine, transport, metronomeSounds]);

  // Space ALWAYS toggles Arranger/Scene playback (except in text inputs, open menus/dialogs, or
  // focused ScrubNumber/PositionScrub controls), Shift+Space auditions the selected node, and
  // Ctrl/Cmd+Z / Ctrl/Cmd+Shift+Z / Ctrl+Y drive workbench undo/redo from anywhere.
  useEffect(() => {
    const bag = new Terminator();
    let consumedSpaceKeyDown = false;
    const onKeyUp = (event: KeyboardEvent) => {
      if ((event.key === ' ' || event.code === 'Space') && consumedSpaceKeyDown) {
        event.preventDefault();
        consumedSpaceKeyDown = false;
      }
    };
    const onBlur = () => {
      consumedSpaceKeyDown = false;
    };
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    bag.own({
      terminate: () => {
        window.removeEventListener('keyup', onKeyUp, true);
        window.removeEventListener('blur', onBlur);
      },
    });
    bag.own(commandRouter.attach(window));
    bag.own(
      commandRouter.registerAll([
        {
          id: 'workbench.transport.toggle',
          label: 'Play / Stop Arranger',
          scope: 'global',
          chords: [{ code: 'Space' }],
          allowInInputs: true,
          when: (event) => !shouldYieldSpaceToControl(event.target),
          run: () => {
            consumedSpaceKeyDown = true;
            if (engine.playing || transportStore.getCoarseSnapshot().playing) {
              transportStore.requestStop();
              engine.stopAll();
            } else {
              transportStore.requestToggle();
            }
          },
        },
        {
          id: 'workbench.preview.toggle',
          label: 'Play / Stop Selected Node',
          scope: 'global',
          chords: [{ code: 'Space', shift: true }],
          allowInInputs: true,
          when: (event) => !shouldYieldSpaceToControl(event.target),
          run: () => {
            consumedSpaceKeyDown = true;
            if (engine.playing) {
              engine.stopAll();
            } else {
              playSelected?.();
            }
          },
        },
        {
          id: 'workbench.history.undo',
          label: 'Undo',
          scope: 'global',
          chords: [{ key: 'z', mod: true }],
          allowInInputs: true,
          allowRepeat: true,
          run: () => {
            undo();
          },
        },
        {
          id: 'workbench.history.redo',
          label: 'Redo',
          scope: 'global',
          chords: [
            { key: 'z', mod: true, shift: true },
            { key: 'y', ctrl: true, meta: false },
          ],
          allowInInputs: true,
          allowRepeat: true,
          run: () => {
            redo();
          },
        },
      ])
    );
    return () => bag.terminate();
  }, [engine, playSelected, undo, redo]);

  return (
    <Group gap={6} wrap="nowrap" role="toolbar" aria-label="Transport">
      <Group gap={6} wrap="nowrap" role="group" aria-label="History" mr="sm">
        <Tooltip label="Undo the last change (Ctrl+Z)">
          <ActionIcon
            variant="default"
            size="sm"
            aria-label="Undo"
            data-info="Undo the last change to the node tree, a node or the desk. History lasts until the page is reloaded."
            disabled={!canUndo}
            onClick={undo}
          >
            <UndoIcon />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Redo the undone change (Ctrl+Shift+Z)">
          <ActionIcon
            variant="default"
            size="sm"
            aria-label="Redo"
            data-info="Redo the change you just undid."
            disabled={!canRedo}
            onClick={redo}
          >
            <RedoIcon />
          </ActionIcon>
        </Tooltip>
      </Group>
      <Tooltip label={playing ? 'Playing (Space to stop)' : 'Play arranger (Space)'}>
        <ActionIcon
          variant={playing ? 'filled' : 'default'}
          size="sm"
          aria-label="Play"
          aria-pressed={playing}
          style={
            playing
              ? {
                  background: 'var(--mark-green)',
                  borderColor: 'var(--mark-green)',
                  color: 'var(--roll-note-colored-text)',
                }
              : undefined
          }
          onClick={() => {
            if (!playing) {
              if (!transportStore.requestToggle()) {
                playSelected?.();
              }
            }
          }}
        >
          <PlayIcon />
        </ActionIcon>
      </Tooltip>
      <Tooltip label="Stop playback (Space)">
        <ActionIcon
          variant="default"
          size="sm"
          aria-label="Stop"
          onClick={() => {
            transportStore.requestStop();
            engine.stopAll();
          }}
        >
          <StopIcon />
        </ActionIcon>
      </Tooltip>
      <Tooltip label="Toggle transport loop region">
        <ActionIcon
          variant={coarseTransport.loop.enabled ? 'filled' : 'default'}
          size="sm"
          aria-label="Loop"
          aria-pressed={coarseTransport.loop.enabled}
          data-info="Toggle transport loop region"
          onClick={() => transportStore.toggleLoop()}
        >
          <LoopIcon />
        </ActionIcon>
      </Tooltip>
      <ScrubNumber
        style={{ width: 92 }}
        aria-label="Tempo"
        suffix=" BPM"
        clamp={[MIN_TEMPO, MAX_TEMPO]}
        defaultValue={120}
        value={transport.tempo}
        onChange={(value) => updateTransport({ tempo: Math.trunc(value) })}
      />
      <Group gap={6} wrap="nowrap" visibleFrom="sm">
        <MeterAndPulse transport={transport} update={updateTransport} />
      </Group>
      <Tooltip label={transport.metronome ? 'Metronome on' : 'Metronome off'}>
        <ActionIcon
          variant={transport.metronome ? 'filled' : 'default'}
          size="sm"
          aria-label="Metronome"
          aria-pressed={transport.metronome}
          onClick={() => updateTransport({ metronome: !transport.metronome })}
        >
          <MetronomeIcon />
        </ActionIcon>
      </Tooltip>
      <Popover position="bottom" withArrow={false} shadow="sm" width={260}>
        <Popover.Target>
          <ActionIcon variant="subtle" size="sm" aria-label="Metronome options">
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              aria-hidden
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </ActionIcon>
        </Popover.Target>
        <Popover.Dropdown>
          <Stack gap="sm">
            <VolumeControl
              accessibleLabel="Metronome volume"
              label="Click volume"
              value={transport.metronomeVolume}
              onChange={(value) => updateTransport({ metronomeVolume: value })}
            />
            <Switch
              label="Count in one bar"
              checked={transport.countIn}
              onChange={(event) => updateTransport({ countIn: event.currentTarget.checked })}
            />
            <Stack gap={6} hiddenFrom="sm">
              <MeterAndPulse transport={transport} update={updateTransport} inPopover />
            </Stack>
            <Text c="dimmed">
              The click marks the meter's beats, accenting each downbeat. One rhythm pulse lasts one{' '}
              {transportPulseOptions
                .find((option) => option.value === transport.pulse)
                ?.label.toLowerCase() ?? 'pulse'}
              .
            </Text>
          </Stack>
        </Popover.Dropdown>
      </Popover>
    </Group>
  );
}
