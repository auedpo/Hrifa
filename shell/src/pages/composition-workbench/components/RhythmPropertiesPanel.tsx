import { Stack } from '@mantine/core';
import { useCompositionSettingsSelector } from '../compositionSettings';
import type { PacketBlock } from '../dataBlock';
import { auditionBlock } from '../dataBlocks/audition';
import { defaultAuditionContext } from '../dataBlocks/auditionPlans';
import { notesLoopLengthChange } from '../dataBlocks/loopLength';
import { defaultAuditionSettings } from '../dataBlocks/registry';
import {
  editRhythmProperties,
  readRhythmProperties,
  type RhythmProperties,
} from '../dataBlocks/rhythmProperties';
import { RHYTHM_WINDOW_KEY } from '../dataBlocks/rhythmWindow';
import { rhythmFrameLength } from '../dataBlocks/types/rhythm';
import { registerDataBlockProperties } from '../dataBlockTypes';
import { useDeskActions, useDeskStatus } from '../desk';
import type { DataPacket } from '../model';
import { addRational, compareRational, subtractRational, type Rational } from '../musicalTime';
import { transportPulse } from '../transport';
import { LoopingButton, TimeField } from './PropertyRows';

/** The history operation name; the same one the Notes inspector writes its fields under. */
const RHYTHM_PROPERTIES_OPERATION = 'edit-properties';

/**
 * A Rhythm block's Properties panel: the Notes panel's rows for the fields a rhythm has (Length,
 * Playback start, Looping, Loop start, Loop length; no time signature, a rhythm has none, so the
 * project's meter shapes the boxes). Each edit is one undo step through the desk's edit path.
 */
export function RhythmPropertiesPanel({ dataBlock }: { dataBlock: PacketBlock }) {
  const { commitDataBlockEditById, latestDataBlockById } = useDeskActions();
  const { loading, locked } = useDeskStatus();
  const meter = useCompositionSettingsSelector((settings) => settings.transport.meter);
  const pulse = useCompositionSettingsSelector((settings) => settings.transport.pulse);
  const pulseUnit = transportPulse({ pulse }).duration;
  const disabled = loading || locked;

  /** The block's length: its frame's, else what its content plays whole (a block from before frames). */
  function lengthOf(packet: DataPacket): Rational | null {
    const framed = rhythmFrameLength(packet, pulseUnit);
    if (framed) {
      return framed;
    }
    const { [RHYTHM_WINDOW_KEY]: _window, ...metadata } = packet.metadata ?? {};
    const whole = auditionBlock(
      { ...dataBlock, payload: { kind: 'packet', packet: { ...packet, metadata } } },
      defaultAuditionSettings,
      undefined,
      { ...defaultAuditionContext, pulseUnit }
    );
    return whole.ok ? whole.cycleLength.quarterNotes : null;
  }

  const packet = dataBlock.payload.packet;
  const length = lengthOf(packet);
  if (!length) {
    return null;
  }
  const properties = readRhythmProperties(packet, length);

  /** The properties as the desk has them now, not as this render saw them. */
  function latest(): { packet: DataPacket; properties: RhythmProperties } | null {
    const now = latestDataBlockById(dataBlock.id)?.payload;
    const latestPacket = now?.kind === 'packet' ? now.packet : packet;
    const latestLength = lengthOf(latestPacket);
    return latestLength
      ? { packet: latestPacket, properties: readRhythmProperties(latestPacket, latestLength) }
      : null;
  }

  /** Applies a change; the problem as text when it was refused. */
  function apply(change: Partial<RhythmProperties>, coalesceKey?: string): string | null {
    const now = latest();
    if (!now) {
      return 'This rhythm has no length yet.';
    }
    const edit = editRhythmProperties(now.packet, now.properties.length, pulseUnit, change);
    if (!edit.ok) {
      return edit.error;
    }
    const result = commitDataBlockEditById(
      dataBlock.id,
      edit.packet,
      RHYTHM_PROPERTIES_OPERATION,
      coalesceKey === undefined ? undefined : { coalesceKey }
    );
    return result.ok ? null : result.error;
  }

  const row = (
    key: 'length' | 'start' | 'loopStart' | 'loopLength',
    label: string,
    ariaLabel: string,
    kind: 'position' | 'length',
    value: Rational,
    info: string,
    onCommit: (value: Rational) => string | null
  ) => (
    <TimeField
      fieldKey={key}
      label={label}
      ariaLabel={ariaLabel}
      kind={kind}
      meter={meter}
      value={value}
      disabled={disabled}
      info={info}
      onCommit={onCommit}
    />
  );

  return (
    <Stack gap="xs" aria-label="Rhythm properties" role="group">
      {row(
        'length',
        'Length',
        'Length',
        'length',
        properties.length,
        'Total length as bars.beats.ticks.%. Drag a part, or type 2, 0.1.2 or 1/4b.',
        (next) => apply({ length: next }, `${dataBlock.id}:length`)
      )}
      {row(
        'start',
        'Playback start',
        'Playback start',
        'position',
        properties.start,
        'Playback start as bar.beat.tick.%. Drag a part, or type 2, 1.3.5 or 1/4n.',
        (start) => apply({ start }, `${dataBlock.id}:start`)
      )}
      <Stack gap="xs" role="group" aria-label="Loop">
        <LoopingButton
          on={properties.loopOn}
          disabled={disabled}
          onToggle={() => apply({ loopOn: !(latest()?.properties.loopOn ?? properties.loopOn) })}
        />
        {row(
          'loopStart',
          'Start',
          'Loop start',
          'position',
          properties.loopStart,
          'Loop start as bar.beat.tick.%. The loop end moves with it.',
          (loopStart) => {
            // Same as Notes: the loop keeps its length (the end moves with the start), cut at the block's end.
            const now = latest()?.properties ?? properties;
            if (compareRational(loopStart, now.length) >= 0) {
              return 'The loop start must be before the end of the data-block.';
            }
            const end = addRational(loopStart, subtractRational(now.loopEnd, now.loopStart));
            return apply(
              { loopStart, loopEnd: compareRational(end, now.length) > 0 ? now.length : end },
              `${dataBlock.id}:loopStart`
            );
          }
        )}
        {row(
          'loopLength',
          'Length',
          'Loop length',
          'length',
          subtractRational(properties.loopEnd, properties.loopStart),
          'Loop length as bars.beats.ticks.%.',
          // A loop longer than the block makes the block that long too, in the same edit.
          (next) => {
            const change = notesLoopLengthChange(latest()?.properties ?? properties, next);
            return apply(change, `${dataBlock.id}:loopLength`);
          }
        )}
      </Stack>
    </Stack>
  );
}

registerDataBlockProperties('rhythm-properties', RhythmPropertiesPanel);
