import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Group, Popover, Stack, Text, Tooltip } from '@mantine/core';
import { commandRouter } from '../../../lib/commands';
import { listen, Terminator } from '../../../lib/core';
import {
  ActionIcon,
  ChevronDownGlyph,
  ScrubNumber,
  SegmentedField,
  Select,
  Switch,
  TextInput,
} from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { usePlaybackRuntimeFor } from '../audio/playbackRuntime';
import { transportStore } from '../audio/transportStore';
import {
  useCompositionSettingsActions,
  useCompositionSettingsSelector,
} from '../compositionSettings';
import { useHistory } from '../history';
import {
  installEnterLeavesField,
  installNoPointerFocus,
  shouldYieldSpaceToControl,
} from '../inputScope';
import { usePositionFormat, writePositionFormat } from '../positionFormatPreference';
import { useRegisteredPreview } from '../previewRegistry';
import {
  MAX_TEMPO,
  MIN_TEMPO,
  formatMeterText,
  parseMeterText,
  transportPulseOptions,
  type TransportSettings,
} from '../transport';
import { PositionReadout } from './PositionReadout';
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
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ display: 'block', flex: 'none' }}
    >
      <path d="M2 7.5V5.8A2.3 2.3 0 0 1 4.3 3.5H12" />
      <path d="M11.2 1.2L14.8 3.5L11.2 5.8Z" fill="currentColor" stroke="none" />
      <path d="M14 8.5v1.7a2.3 2.3 0 0 1-2.3 2.3H4" />
      <path d="M4.8 10.2L1.2 12.5L4.8 14.8Z" fill="currentColor" stroke="none" />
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
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ display: 'block', flex: 'none' }}
    >
      <path d="M5.8 2.4L1.5 5.8L5.8 9.2Z" fill="currentColor" stroke="none" />
      <path d="M5 5.8h5.3a3.7 3.7 0 0 1 0 7.4H7.2" />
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
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ display: 'block', flex: 'none' }}
    >
      <path d="M10.2 2.4L14.5 5.8L10.2 9.2Z" fill="currentColor" stroke="none" />
      <path d="M11 5.8H5.7a3.7 3.7 0 0 0 0 7.4h3.1" />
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
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ display: 'block', flex: 'none' }}
    >
      <path d="M5.6 1.5h4.8l3.4 13H2.2z" fill="currentColor" fillOpacity="0.24" />
      <path d="M3.2 11.2h9.6l.9 3.3H2.3z" fill="currentColor" stroke="none" />
      <path d="M8 11.2l4.8-7.4" strokeWidth="1.5" />
      <circle cx="11.6" cy="5.6" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

const pulseData = transportPulseOptions.map(({ value, label }) => ({
  value,
  label: `Pulse = ${label.toLowerCase()}`,
}));

interface TransportFieldProps {
  transport: TransportSettings;
  update(patch: Partial<TransportSettings>): void;
}

/**
 * The Meter box: a plain text field, no list. Type `4/4` or `4/4,5` (meter, then parts per
 * beat) and press Enter. Text that is not a meter goes back to the current one (no error dialog).
 */
function MeterSelect({ transport, update }: TransportFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  // Valid text sets the meter; text that is not a meter reverts to the current one. Enter and Escape
  // also leave the box: the shared installEnterLeavesField rule blurs it (blur commits the same value again).
  const commit = (text: string) => {
    const parsed = parseMeterText(text);
    if (parsed) {
      update(parsed);
    }
    setDraft(null);
  };
  return (
    <TextInput
      w={96}
      aria-label="Meter"
      value={draft ?? formatMeterText(transport)}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => draft !== null && commit(draft)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          if (draft !== null) {
            commit(draft);
          }
        } else if (event.key === 'Escape') {
          setDraft(null);
        }
      }}
    />
  );
}

/** Ticks or Subdivision for the bars readout: the viewer's choice, not the project's. */
function PositionFormatToggle() {
  const format = usePositionFormat();
  return (
    <SegmentedField
      aria-label="Position format"
      data={['Ticks', 'Subdivision']}
      value={format === 'ticks' ? 'Ticks' : 'Subdivision'}
      onChange={(value) => writePositionFormat(value === 'Ticks' ? 'ticks' : 'subdivision')}
    />
  );
}

/** The rhythm pulse lives only in the metronome options popover (M7, human 2026-12-01). */
function PulseSelect({ transport, update }: TransportFieldProps) {
  return (
    <Select
      aria-label="Pulse value"
      data={pulseData}
      value={transport.pulse}
      allowDeselect={false}
      onChange={(value) => value && update({ pulse: value })}
      comboboxProps={{ withinPortal: false }}
    />
  );
}

/**
 * The header transport: Play/Stop for the selected node's preview, tempo, meter, pulse value,
 * and the metronome. Also keeps the audio engine's copy of the transport settings current.
 */
export function TransportBar({ selectedInstanceId }: { selectedInstanceId: string | null }) {
  const { updateTransport } = useCompositionSettingsActions();
  const transport = useCompositionSettingsSelector((settings) => settings.transport);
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
  const playInfo = playing
    ? 'Pause playback and keep the place: the next Play continues from here.'
    : 'Play the Arranger from the play start.';
  const playSelected = useRegisteredPreview(selectedInstanceId);
  const { undo, redo, canUndo, canRedo } = useHistory();

  const metronomeSounds = useCompositionSettingsSelector((settings) => settings.sounds.metronome);
  useEffect(() => {
    engine.setTransport(transport, metronomeSounds);
  }, [engine, transport, metronomeSounds]);

  // One start/stop path for Space and the header Play button, so they always decide the same.
  const stopTransport = useCallback(() => {
    // Stop also cancels a start still loading (human 2026-11-30: "Stop cancels").
    runtime.clearAllRequests();
    transportStore.requestStop();
    engine.stopAll();
  }, [engine, runtime]);
  const startTransport = useCallback(() => {
    if (transportStore.getCoarseSnapshot().refusal !== null) {
      return;
    }
    // Plain Space and the header Play only ever start the Arranger, never a node preview (W-128,
    // human 2026-12-01: "DAW law is that spacebar start arranger playback"); Shift+Space plays nodes.
    transportStore.requestToggle();
  }, []);
  // The Stop button: stops (back to the play start); clicked again while nothing plays or loads, goes to bar 1
  // (Bitwig's Global Stop). A click that cancels a loading start only cancels (M11 review).
  const stopButton = useCallback(() => {
    const idle =
      !transportStore.getCoarseSnapshot().playing && !engine.playing && !runtime.hasAnyStarting();
    if (idle) {
      transportStore.requestSeek(0);
      return;
    }
    stopTransport();
  }, [engine, runtime, stopTransport]);
  // Pause keeps the place: the play start moves to the playhead, then it stops (fixes-2 M11).
  const pauseTransport = useCallback(() => {
    runtime.clearAllRequests();
    transportStore.requestPause();
    engine.stopAll();
  }, [engine, runtime]);
  const toggleTransport = useCallback(() => {
    if (transportStore.getCoarseSnapshot().playing) {
      stopTransport();
    } else if (engine.playing) {
      // A node preview is running: Space ends it and leaves the play start alone.
      runtime.clearAllRequests();
      engine.stopAll();
    } else {
      startTransport();
    }
  }, [engine, runtime, stopTransport, startTransport]);

  // Space ALWAYS toggles playback (only a field in text entry keeps it), Shift+Space auditions the
  // selected node, and Ctrl/Cmd+Z / Ctrl/Cmd+Shift+Z / Ctrl+Y drive workbench undo/redo from anywhere.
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
    // Clicking a button, toggle or number field never takes the keyboard (W-129).
    bag.own(installNoPointerFocus(window));
    // Enter or Escape in a text field confirms or cancels and leaves it, so Space plays again (M13).
    bag.own(installEnterLeavesField(window));
    // Space is routed at the window CAPTURE phase, the first stop of every key press, so no panel's
    // own key listener (stopPropagation on document, preventDefault on an element) can swallow it
    // (W-129; the human's project: the key reached document but the window-bubble router never ran).
    // The router runs a binding once per event, so the bubble attach above does not run it twice.
    // Only Space goes through this early dispatch: undo/redo and other keys keep the bubble attach,
    // so panels that handle their own Ctrl+Z still see it first.
    bag.own(
      listen(
        window,
        'keydown',
        (event) => {
          if (event instanceof KeyboardEvent && (event.code === 'Space' || event.key === ' ')) {
            // A handled Space belongs to playback alone: it must not also open a focused Select or
            // press a focused button (M13). The keyup is swallowed by onKeyUp.
            if (commandRouter.dispatch(event)) {
              event.stopPropagation();
            } else if (event.repeat && !shouldYieldSpaceToControl(event.target)) {
              // A held Space repeats; the router turns repeats down, so stop them here too, or each repeat
              // flips a focused Select open and shut (M13 review).
              event.preventDefault();
              event.stopPropagation();
            }
          }
        },
        true
      )
    );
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
            toggleTransport();
          },
        },
        {
          id: 'workbench.transport.pause',
          label: 'Pause Arranger',
          scope: 'global',
          chords: [{ code: 'Space', ctrl: true }],
          allowInInputs: true,
          when: (event) => !shouldYieldSpaceToControl(event.target),
          run: () => {
            consumedSpaceKeyDown = true;
            pauseTransport();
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
  }, [engine, toggleTransport, pauseTransport, playSelected, undo, redo]);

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
      <Tooltip label={playing ? 'Pause (Ctrl+Space)' : (playRefusal ?? 'Play arranger (Space)')}>
        <ActionIcon
          disabled={playRefused}
          title={playRefused ? (playRefusal ?? undefined) : undefined}
          data-info={playRefusal ?? playInfo}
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
            if (playing) {
              pauseTransport();
            } else {
              startTransport();
            }
          }}
        >
          <PlayIcon />
        </ActionIcon>
      </Tooltip>
      <Tooltip label="Stop and return to the play start (Space); click again to go to bar 1">
        <ActionIcon
          variant="default"
          size="sm"
          aria-label="Stop"
          data-info="Stop playback and return to the play start. Click again while stopped to go to bar 1, also with the loop on."
          onClick={stopButton}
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
      <Group gap={0} wrap="nowrap" visibleFrom="sm">
        <PositionReadout />
      </Group>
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
        <MeterSelect transport={transport} update={updateTransport} />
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
              <MeterSelect transport={transport} update={updateTransport} />
            </Stack>
            <PositionFormatToggle />
            <PulseSelect transport={transport} update={updateTransport} />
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
