import { useEffect, useSyncExternalStore } from 'react';
import { Group, Popover, Stack, Text, Tooltip } from '@mantine/core';
import { commandRouter } from '../../../lib/commands';
import { Terminator } from '../../../lib/core';
import { ActionIcon, ChevronDownGlyph, ScrubNumber, Select, Switch } from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { usePlaybackRuntimeFor } from '../audio/playbackRuntime';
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
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden
      style={{ display: 'block', flex: 'none' }}
    >
      <path d="M3.5 1.5v13l11-6.5z" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden
      style={{ display: 'block', flex: 'none' }}
    >
      <rect x="2" y="2" width="12" height="12" rx="1.5" />
    </svg>
  );
}

function LoopIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ display: 'block', flex: 'none' }}
    >
      <path d="M12.5 0.5l2.5 2.5-2.5 2.5" />
      <path d="M1.5 7.5V5.5a2.5 2.5 0 0 1 2.5-2.5h11" />
      <path d="M3.5 15.5L1 13l2.5-2.5" />
      <path d="M14.5 8.5v2a2.5 2.5 0 0 1-2.5 2.5H1" />
    </svg>
  );
}

function UndoIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ display: 'block', flex: 'none' }}
    >
      <path d="M5 9.5l-3.5-3.5L5 2.5" />
      <path d="M1.5 6h9a4 4 0 0 1 0 8h-3" />
    </svg>
  );
}

function RedoIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ display: 'block', flex: 'none' }}
    >
      <path d="M11 9.5l3.5-3.5L11 2.5" />
      <path d="M14.5 6h-9a4 4 0 0 0 0 8h3" />
    </svg>
  );
}

function MetronomeIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ display: 'block', flex: 'none' }}
    >
      <path d="M5.5 0.5h5l3.5 15H2z" />
      <path d="M8 11.5l5-7.5" />
      <path d="M4 9.5h8" />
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
  const runtime = usePlaybackRuntimeFor(engine);
  const enginePlaying = useSyncExternalStore(
    (listener) => engine.subscribe(listener),
    () => engine.playing
  );
  const coarseTransport = useSyncExternalStore(
    transportStore.subscribeCoarse,
    transportStore.getCoarseSnapshot
  );
  const playing = enginePlaying || coarseTransport.playing;
  const playRefusal = playing ? null : coarseTransport.refusal;
  const playRefused = playRefusal !== null;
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
              runtime.clearAllRequests();
              transportStore.requestStop();
              engine.stopAll();
            } else if (transportStore.getCoarseSnapshot().refusal === null) {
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
  }, [engine, runtime, playSelected, undo, redo]);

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
      <Tooltip
        label={playing ? 'Playing (Space to stop)' : (playRefusal ?? 'Play arranger (Space)')}
      >
        <ActionIcon
          disabled={playRefused}
          title={playRefused ? (playRefusal ?? undefined) : undefined}
          data-info={playRefused ? (playRefusal ?? undefined) : undefined}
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
            // Stop also cancels a start still loading (human 2026-11-30: "Stop cancels").
            runtime.clearAllRequests();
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
            <ChevronDownGlyph size={12} />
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
