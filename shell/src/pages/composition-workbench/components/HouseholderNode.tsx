import { useState } from 'react';
import { Alert, Badge, Slider, Stack, Text, Tooltip } from '@mantine/core';
import {
  Button,
  Checkbox,
  ScrubNumber,
  Radio,
  SegmentedControl,
  Select,
  TextInput,
} from '../../../ui';
import {
  compositionOutputOptions,
  outputRefKey,
  parseOutputRef,
  type CompositionOutputRef,
  type PublishedCompositionOutput,
} from '../compositionRouting';
import {
  useCompositionSettingsSelector,
  useCompositionSettingsStore,
} from '../compositionSettings';
import type { NodeRouteState } from '../compositionWorkspace';
import {
  metricAxisLabels,
  reflectAxisLabels,
  type HouseholderCandidate,
  type HouseholderMode,
  type MetricAxisKey,
  type ReflectAxisPreset,
} from '../householder';
import type { DataPacket } from '../model';
import { rhythmOrigin } from '../rhythmFrame';
import {
  createRhythmPreviewPlan,
  musicalPlanSeconds,
  transportRhythmContext,
  type RhythmPreviewLayer,
} from '../rhythmRealization';
import { rhythmInterpretableDomains } from '../routeTreatments';
import { useNodeEvaluationResult } from '../runtime/evaluationStore';
import {
  defaultHouseholderSettings,
  type HouseholderSettings,
} from '../runtime/evaluators/householder';
import { useNodeState } from '../runtime/nodeState';
import { householderState } from '../runtime/nodeState/householder';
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
import { InspectorSection, NodeInspectorContent, NodeOutputsSection } from './NodeHost';
import { SoundOverrideControl } from './SoundControls';
import { SourceMenu } from './SourceMenu';
import { usePulseSecondsNow } from './usePulseSecondsNow';
import { VolumeControl } from './VolumeControl';
import classes from '../CompositionWorkbench.module.css';

function compatibleRhythm(packet: DataPacket) {
  return packet.kind === 'list' && rhythmInterpretableDomains.has(packet.domain);
}

const numericAxisDomains = new Set([
  'integer',
  'rational',
  'duration',
  'onset',
  'interval',
  'cycleLength',
  'pulseCount',
  'phaseOffset',
]);

function compatibleAxis(packet: DataPacket) {
  return (
    (packet.kind === 'list' || packet.kind === 'value') && numericAxisDomains.has(packet.domain)
  );
}

const coefficientMarks = [
  { value: -1, label: 'Reflect' },
  { value: 0, label: 'Neutral' },
  { value: 1, label: 'Keep' },
];

const gridOptions = [1, 2, 3, 4, 6, 8].map((grid) => ({
  value: String(grid),
  label: grid === 1 ? 'Whole units' : `1/${grid} unit`,
}));

const reflectPresetOptions = (Object.keys(reflectAxisLabels) as ReflectAxisPreset[]).map(
  (preset) => ({
    value: preset,
    label: reflectAxisLabels[preset],
  })
);

function candidateDescription(candidate: HouseholderCandidate, mode: HouseholderMode) {
  if (mode === 'reflect') {
    return `coefficient ${candidate.coefficient!.toFixed(2)} → realized ${candidate.realizedCoefficient!.toFixed(2)}`;
  }
  const axes = (candidate.axes ?? [])
    .map((axis) => `${axis.label} ${axis.realized.toFixed(2)} (target ${axis.target.toFixed(2)})`)
    .join(' · ');
  const identity =
    candidate.identityChange === undefined
      ? ''
      : ` · ${Math.round(candidate.identityChange * 100)}% of intervals changed`;
  return `${axes} · moved ${candidate.movement}${identity}`;
}

function CoefficientSlider({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange(value: number): void;
}) {
  return (
    <div>
      <Text mb={2}>
        {label}:{' '}
        <Text span ff="monospace">
          {value.toFixed(2)}
        </Text>
      </Text>
      <Slider
        aria-label={label}
        min={-1.5}
        max={1.5}
        step={0.25}
        marks={coefficientMarks}
        value={value}
        onChange={onChange}
        mb="lg"
      />
    </div>
  );
}

export interface HouseholderNodeProps {
  instanceId: string;
  instanceLabel: string;
  outputs: PublishedCompositionOutput[];
  routeState: NodeRouteState;
  onBind(port: string, source: CompositionOutputRef | null): void;
}

interface HouseholderSounds {
  input: SoundOverride | null;
  candidate: SoundOverride | null;
}

export function HouseholderNode({
  instanceId,
  instanceLabel,
  outputs,
  routeState,
  onBind,
}: HouseholderNodeProps) {
  const settingsStore = useCompositionSettingsStore();
  const rhythmVoices = useCompositionSettingsSelector((settings) => settings.sounds.rhythm);
  const pulseSecondsNow = usePulseSecondsNow();
  const stateKey = (key: string) => compositionInstanceStateKey(key, instanceId);
  const [{ settings }, { settings: setSettings, selectedIndex: setSelectedIndex }] = useNodeState(
    householderState,
    instanceId
  );
  const [previewVolume, setPreviewVolume] = usePersistentState(
    stateKey(compositionStateKeys.householderVolume),
    30,
    acceptsFiniteNumber
  );
  // Input plays on the primary rhythm voice and candidates on the secondary, unless set here.
  const [layerOverrides, setLayerOverrides] = usePersistentState<HouseholderSounds>(
    stateKey(compositionStateKeys.householderSounds),
    { input: null, candidate: null },
    (value): value is HouseholderSounds =>
      Boolean(value) &&
      typeof value === 'object' &&
      [(value as HouseholderSounds).input, (value as HouseholderSounds).candidate].every(
        (sound) => sound === null || isSoundOverride(sound)
      )
  );
  // Which strips the current preview is sounding, so only their playheads move.
  const [playingLayers, setPlayingLayers] = useState<string[]>([]);

  const update = (patch: Partial<HouseholderSettings>) =>
    setSettings((current) => ({ ...current, ...patch }));

  // Inputs: the rhythm to alter, and an optional routed axis contour (Reflect mode).
  const bindingRhythm = routeState.rhythm;
  const bindingAxis = routeState.axis;
  const axisRouted = Boolean(bindingAxis?.source);
  const identityWeight = settings.identity ?? defaultHouseholderSettings.identity!;
  const {
    rhythm,
    cyclic,
    computed,
    clampedIndex,
    selected,
    outputs: publishedOutputs,
  } = useNodeEvaluationResult('rhythm-householder', instanceId);

  const preview = useNodePreview({
    instanceId,
    volume: previewVolume,
    followTransport: true,
    transportPlay: () =>
      selected
        ? playPreview([candidateLayer(selected)], `candidate ${clampedIndex + 1}`)
        : playPreview([inputLayer()], 'the input'),
    onEnd: () => setPlayingLayers([]),
  });

  const inputLayer = (): RhythmPreviewLayer => ({
    layerId: 'input',
    steps: inputDurations.map((duration) => ({ duration })),
    origin: inputOrigin,
    sound: layerSound(rhythmVoices, 0, layerOverrides.input),
  });
  const candidateLayer = (candidate: HouseholderCandidate): RhythmPreviewLayer => ({
    layerId: 'candidate',
    steps: candidate.durations.map((duration) => ({ duration })),
    origin: candidate.origin ?? inputOrigin,
    sound: layerSound(rhythmVoices, 1, layerOverrides.candidate),
  });

  function playPreview(layers: RhythmPreviewLayer[], what: string) {
    if (!layers.some((layer) => layer.steps.length)) {
      preview.setStatus('Nothing to preview yet.');
      return;
    }
    const plan = createRhythmPreviewPlan({
      sourceId: instanceId,
      ...transportRhythmContext(settingsStore.get().transport),
      layers,
    });
    void preview.play(plan, `Playing ${what} for ${musicalPlanSeconds(plan).toFixed(1)} seconds.`);
    // After play(): its opening stop() clears the previous layers.
    setPlayingLayers(layers.map((layer) => layer.layerId));
  }

  function resetNode() {
    preview.stop('');
    setSettings(defaultHouseholderSettings);
    setSelectedIndex(0);
    setPreviewVolume(30);
    setLayerOverrides({ input: null, candidate: null });
    preview.setStatus('Rhythm Householder reset.');
  }

  const rhythmOptions = compositionOutputOptions(outputs, instanceId, compatibleRhythm);
  const axisOptions = compositionOutputOptions(outputs, instanceId, compatibleAxis);
  const inputDurations = rhythm?.items.map((item) => Number(item.value)) ?? [];
  const inputOrigin = rhythmOrigin(rhythm);

  const view = computed.error ? (
    <Alert color="red" title="No candidates">
      {computed.error}
    </Alert>
  ) : (
    <>
      <DurationStrip
        label="Input"
        durations={inputDurations}
        origin={inputOrigin}
        cyclic={cyclic}
        playhead={{
          sourceId: instanceId,
          unitSeconds: pulseSecondsNow,
          visible: playingLayers.includes('input'),
        }}
      />
      {selected && (
        <DurationStrip
          label={`Candidate ${clampedIndex + 1}`}
          durations={selected.durations}
          origin={selected.origin ?? inputOrigin}
          cyclic={cyclic}
          playhead={{
            sourceId: instanceId,
            unitSeconds: pulseSecondsNow,
            visible: playingLayers.includes('candidate'),
          }}
        />
      )}
      {computed.warnings.length > 0 && (
        <Alert color="yellow" title="Householder report" p="xs">
          <Stack gap={4}>
            {computed.warnings.map((warning) => (
              <Text key={warning}>{warning}</Text>
            ))}
          </Stack>
        </Alert>
      )}
      {/* A fixed-height list with its own scroll: many candidates never lengthen the panel. */}
      <div className={classes.candidateList}>
        <Radio.Group
          label="Candidates"
          description={
            settings.mode === 'reflect'
              ? 'Full requested reflection first, then steps back toward the input.'
              : 'Best match first: closest to each axis target, then least movement.'
          }
          value={String(clampedIndex)}
          onChange={(value) => setSelectedIndex(Number(value))}
        >
          <Stack gap={6} mt="xs">
            {computed.candidates.map((candidate, index) => (
              <Radio
                key={index}
                value={String(index)}
                label={
                  <Text ff="monospace">
                    {candidate.durations.join(' ')}
                    {(candidate.origin ?? inputOrigin) > 0
                      ? ` · starts +${candidate.origin ?? inputOrigin}`
                      : ''}
                    {candidate.isInput ? ' (input)' : ''}
                  </Text>
                }
                description={candidateDescription(candidate, settings.mode)}
              />
            ))}
          </Stack>
        </Radio.Group>
      </div>
    </>
  );

  return (
    <NodeDevice
      name={instanceLabel}
      badges={
        <>
          <Badge variant="outline">{computed.candidates.length} candidates</Badge>
          {computed.search && <Badge variant="outline">{computed.search} search</Badge>}
        </>
      }
      actions={
        <>
          <Button
            disabled={!selected}
            onClick={() =>
              selected && playPreview([candidateLayer(selected)], `candidate ${clampedIndex + 1}`)
            }
          >
            ▶ Candidate
          </Button>
          <Button
            variant="default"
            disabled={!inputDurations.length}
            onClick={() => playPreview([inputLayer()], 'the input')}
          >
            ▶ Input
          </Button>
          <Tooltip label="Input and candidate together, each on its own sound">
            <Button
              variant="default"
              disabled={!selected || !inputDurations.length}
              onClick={() =>
                selected &&
                playPreview(
                  [inputLayer(), candidateLayer(selected)],
                  `the input against candidate ${clampedIndex + 1}`
                )
              }
            >
              ▶ A/B
            </Button>
          </Tooltip>
          <Button variant="default" onClick={() => preview.stop()}>
            ■
          </Button>
        </>
      }
      onReset={resetNode}
      footer={
        <Text c="dimmed" truncate aria-live="polite">
          {preview.status ||
            (settings.mode === 'reflect'
              ? 'Reflects the duration vector along an axis, keeping attack count and total span.'
              : 'Re-places attacks on the slot grid to change where they land, keeping attack count and total span.')}
        </Text>
      }
      controls={
        <>
          <InspectorSection label="Mode">
            <SegmentedControl
              fullWidth
              aria-label="Householder mode"
              data={[
                { value: 'reflect', label: 'Reflect' },
                { value: 'metric', label: 'Metric' },
              ]}
              value={settings.mode}
              onChange={(value) => {
                update({ mode: value as HouseholderMode });
                setSelectedIndex(0);
              }}
            />
            {settings.mode === 'reflect' ? (
              <>
                <Select
                  label="Axis"
                  data={reflectPresetOptions}
                  value={settings.reflectPreset}
                  allowDeselect={false}
                  disabled={axisRouted}
                  onChange={(value) =>
                    value && update({ reflectPreset: value as ReflectAxisPreset })
                  }
                />
                {settings.reflectPreset === 'custom' && !axisRouted && (
                  <TextInput
                    label="Custom contour"
                    description="One value per attack, cycled."
                    value={settings.customAxis}
                    onChange={(event) => update({ customAxis: event.currentTarget.value })}
                  />
                )}
                <CoefficientSlider
                  label="Axis coefficient"
                  value={settings.reflectCoefficient}
                  onChange={(value) => update({ reflectCoefficient: value })}
                />
                <ScrubNumber
                  label="Morph steps"
                  range={[1, 8]}
                  value={settings.reflectSteps}
                  onChange={(value) =>
                    update({
                      reflectSteps: Math.max(1, Math.min(8, Math.floor(value))),
                    })
                  }
                />
              </>
            ) : (
              <>
                {(['accent', 'position'] as MetricAxisKey[]).map((key) => (
                  <Stack gap={4} key={key}>
                    <Checkbox
                      label={metricAxisLabels[key]}
                      checked={settings[key].enabled}
                      onChange={(event) =>
                        update({
                          [key]: { ...settings[key], enabled: event.currentTarget.checked },
                        })
                      }
                    />
                    {settings[key].enabled && (
                      <>
                        {key === 'accent' && (
                          <TextInput
                            label="Accent pattern"
                            description="Weight per grid slot, repeating."
                            value={settings.accentPattern}
                            onChange={(event) =>
                              update({ accentPattern: event.currentTarget.value })
                            }
                          />
                        )}
                        <CoefficientSlider
                          label={`${metricAxisLabels[key]} coefficient`}
                          value={settings[key].coefficient}
                          onChange={(value) =>
                            update({ [key]: { ...settings[key], coefficient: value } })
                          }
                        />
                        <ScrubNumber
                          label="Weight"
                          clamp={[0, 100]}
                          step={0.25}
                          value={settings[key].weight}
                          onChange={(value) =>
                            update({
                              [key]: {
                                ...settings[key],
                                weight: Math.max(0, value),
                              },
                            })
                          }
                        />
                      </>
                    )}
                  </Stack>
                ))}
                <Checkbox
                  label="Keep the start where the input's is"
                  description="Off lets candidates begin off the beat."
                  checked={settings.pinStart ?? false}
                  onChange={(event) => update({ pinStart: event.currentTarget.checked })}
                />
                <ScrubNumber
                  label="Keep identity"
                  description="Penalty for changing the distances between attacks. Favours displacing the whole rhythm over reshaping it."
                  clamp={[0, 100]}
                  step={0.25}
                  value={identityWeight}
                  onChange={(value) => update({ identity: Math.max(0, value) })}
                />
                <ScrubNumber
                  label="Stay close"
                  description="Penalty for moving attacks away from the input."
                  clamp={[0, 100]}
                  step={0.05}
                  value={settings.closeness}
                  onChange={(value) => update({ closeness: Math.max(0, value) })}
                />
              </>
            )}
          </InspectorSection>

          <NodeInspectorContent>
            <InspectorSection label="Inputs">
              <SourceMenu
                label="Rhythm source"
                placeholder="Connect a rhythm"
                options={rhythmOptions}
                value={bindingRhythm?.source ? outputRefKey(bindingRhythm.source) : null}
                onChange={(value) => onBind('rhythm', value ? parseOutputRef(value) : null)}
              />
              {settings.mode === 'reflect' && (
                <SourceMenu
                  label="Axis source"
                  description="Optional. A connected axis replaces the preset."
                  placeholder="Use the preset below"
                  options={axisOptions}
                  value={bindingAxis?.source ? outputRefKey(bindingAxis.source) : null}
                  onChange={(value) => onBind('axis', value ? parseOutputRef(value) : null)}
                />
              )}
            </InspectorSection>

            <InspectorSection label="Grid">
              <Select
                label="Resolution"
                data={gridOptions}
                value={String(settings.grid)}
                allowDeselect={false}
                onChange={(value) => value && update({ grid: Number(value) })}
              />
              <ScrubNumber
                label="Minimum duration (grid steps)"
                clamp={[1, 64]}
                value={settings.minUnits}
                onChange={(value) => update({ minUnits: Math.max(1, Math.floor(value)) })}
              />
            </InspectorSection>

            <InspectorSection label="Preview">
              <div className={classes.nodeParameterRow}>
                <Text>Input (A)</Text>
                <SoundOverrideControl
                  label="Input"
                  set={rhythmVoices}
                  voiceIndex={0}
                  value={layerOverrides.input}
                  onChange={(input) => setLayerOverrides({ ...layerOverrides, input })}
                />
              </div>
              <div className={classes.nodeParameterRow}>
                <Text>Candidate (B)</Text>
                <SoundOverrideControl
                  label="Candidate"
                  set={rhythmVoices}
                  voiceIndex={1}
                  value={layerOverrides.candidate}
                  onChange={(candidate) => setLayerOverrides({ ...layerOverrides, candidate })}
                />
              </div>
              <VolumeControl
                accessibleLabel="Householder preview volume"
                label="Volume"
                value={previewVolume}
                onChange={setPreviewVolume}
              />
            </InspectorSection>

            <NodeOutputsSection instanceLabel={instanceLabel} outputs={publishedOutputs} />
          </NodeInspectorContent>
        </>
      }
    >
      {view}
    </NodeDevice>
  );
}
