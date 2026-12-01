import { Badge, Text } from '@mantine/core';
import { Button, Switch, TextInput } from '../../../ui';
import {
  useCompositionSettingsSelector,
  useCompositionSettingsStore,
} from '../compositionSettings';
import { formatPulses } from '../rhythmNotation';
import {
  createRhythmPreviewPlan,
  musicalPlanSeconds,
  transportRhythmContext,
} from '../rhythmRealization';
import { useNodeEvaluationResult } from '../runtime/evaluationStore';
import { useNodeState } from '../runtime/nodeState';
import { rhythmListInitialText, rhythmListState } from '../runtime/nodeState/rhythmList';
import { isSoundOverride, layerSound, type SoundOverride } from '../sounds';
import { useNodePreview } from '../useNodePreview';
import {
  acceptsFiniteNumber,
  compositionInstanceStateKey,
  compositionStateKeys,
  usePersistentState,
} from '../usePersistentState';
import { DurationStrip } from './DurationStrip';
import { NodeDevice } from './NodeDevice';
import {
  HelpTip,
  InspectorSection,
  NodeInspectorContent,
  NodeNotices,
  NodeOutputsSection,
  type NodeNotice,
} from './NodeHost';
import { SoundOverrideControl } from './SoundControls';
import { usePulseSecondsNow } from './usePulseSecondsNow';
import { VolumeControl } from './VolumeControl';
import classes from '../CompositionWorkbench.module.css';

export interface RhythmListNodeProps {
  instanceId: string;
  instanceLabel: string;
}

/**
 * Authors an inter-onset rhythm by typing it, with rests and ties: `3 r1 2~ 2 1`. `r1` is a
 * one-pulse rest; `2~` is tied into the next item, so `2~ 2` is one four-pulse note. The output is
 * an ordinary `list | duration | inter-onset` packet whose rests are negative durations and whose
 * tie markers sit on the item that starts the tie (see ARCHITECTURE.md, "Rests and ties").
 */
export function RhythmListNode({ instanceId, instanceLabel }: RhythmListNodeProps) {
  const stateKey = (key: string) => compositionInstanceStateKey(key, instanceId);
  const [{ text, loop }, { text: setText, loop: setLoop }] = useNodeState(
    rhythmListState,
    instanceId
  );
  const [soundSetting, setSoundSetting] = usePersistentState<SoundOverride | null>(
    stateKey(compositionStateKeys.rhythmListSound),
    null,
    (value): value is SoundOverride | null => value === null || isSoundOverride(value)
  );
  const [previewVolume, setPreviewVolume] = usePersistentState(
    stateKey(compositionStateKeys.rhythmListVolume),
    30,
    acceptsFiniteNumber
  );
  const settingsStore = useCompositionSettingsStore();
  const rhythmSounds = useCompositionSettingsSelector((settings) => settings.sounds.rhythm);
  const pulseSecondsNow = usePulseSecondsNow();

  const { parsed, resolved, outputPacket, outputs } = useNodeEvaluationResult(
    'rhythm-list',
    instanceId
  );

  const preview = useNodePreview({
    instanceId,
    volume: previewVolume,
    followTransport: true,
    transportPlay: playPreview,
  });

  function playPreview() {
    if (!outputPacket) {
      preview.setStatus('Enter a rhythm to preview.');
      return;
    }
    const settings = settingsStore.get();
    const plan = createRhythmPreviewPlan({
      sourceId: instanceId,
      ...transportRhythmContext(settings.transport),
      layers: [
        {
          layerId: 'rhythm',
          steps: parsed.steps,
          // The preview plays the list once from the top, so a wrapping tie is heard as written.
          sound: layerSound(settings.sounds.rhythm, 0, soundSetting),
        },
      ],
    });
    void preview.play(
      plan,
      `Playing the rhythm for ${musicalPlanSeconds(plan).toFixed(1)} seconds.`
    );
  }

  function resetRhythmList() {
    preview.stop('');
    setText(rhythmListInitialText);
    setLoop(true);
    setSoundSetting(null);
    setPreviewVolume(30);
    preview.setStatus('Rhythm List node reset.');
  }

  const restCount = parsed.steps.filter((step) => step.duration < 0).length;
  const tieCount = parsed.steps.filter((step) => step.tie).length;

  // Errors and warnings go to the controls panel in small type, not above the strip.
  const notices: NodeNotice[] = [
    ...parsed.errors.map((text): NodeNotice => ({ tone: 'error', text })),
    ...(parsed.errors.length === 0
      ? resolved.warnings.map((text): NodeNotice => ({ tone: 'warning', text }))
      : []),
  ];

  const view = (
    <>
      {parsed.steps.length > 0 && parsed.errors.length === 0 && (
        <DurationStrip
          label="Rhythm"
          durations={parsed.steps.map((step) => Math.abs(step.duration))}
          steps={parsed.steps}
          cyclic={loop}
          showSum
          blockTitle={(index, duration) =>
            parsed.steps[index].tie
              ? `Item ${index + 1}: ${duration} pulses, tied into the next item`
              : `Item ${index + 1}: ${duration} pulses`
          }
          playhead={{ sourceId: instanceId, unitSeconds: pulseSecondsNow }}
        />
      )}
    </>
  );

  return (
    <NodeDevice
      name={instanceLabel}
      status={parsed.errors.length ? 'Needs a readable rhythm' : 'Reading the typed rhythm'}
      badges={
        parsed.errors.length === 0 &&
        parsed.steps.length > 0 && (
          <>
            <Badge variant="outline">{resolved.attacks.length} attacks</Badge>
            <Badge variant="outline">{restCount} rests</Badge>
            <Badge variant="outline">{tieCount} ties</Badge>
            <Badge variant="outline">{formatPulses(resolved.spanPulses)} pulses</Badge>
          </>
        )
      }
      actions={
        <>
          <Button onClick={playPreview}>▶ Preview</Button>
          <Button variant="default" onClick={() => preview.stop()}>
            ■ Stop
          </Button>
        </>
      }
      onReset={resetRhythmList}
      footer={
        <Text c="dimmed" truncate aria-live="polite">
          {preview.status || 'Plays at the transport tempo; volume stays live.'}
        </Text>
      }
      controls={
        <>
          <NodeNotices items={notices} />
          <InspectorSection label="Values">
            <TextInput
              label={
                <HelpTip help="Pulses separated by spaces. r1 is a rest, 2~ is tied into the next item: 3 r1 2~ 2. A length can be a fraction such as 6/5.">
                  Rhythm
                </HelpTip>
              }
              aria-label="Rhythm values"
              value={text}
              error={parsed.errors.length > 0}
              onChange={(event) => setText(event.currentTarget.value)}
            />
            <Switch
              label="Loop"
              aria-label="Treat the rhythm as a loop"
              checked={loop}
              onChange={(event) => setLoop(event.currentTarget.checked)}
            />
          </InspectorSection>

          <NodeInspectorContent>
            <InspectorSection label="Preview">
              <div className={classes.nodeParameterRow}>
                <Text>Sound</Text>
                <SoundOverrideControl
                  label="Preview"
                  set={rhythmSounds}
                  voiceIndex={0}
                  value={soundSetting}
                  onChange={setSoundSetting}
                />
              </div>
              <VolumeControl
                accessibleLabel="Rhythm List preview volume"
                label="Volume"
                value={previewVolume}
                onChange={setPreviewVolume}
              />
            </InspectorSection>
            <NodeOutputsSection instanceLabel={instanceLabel} outputs={outputs} />
          </NodeInspectorContent>
        </>
      }
    >
      {view}
    </NodeDevice>
  );
}
