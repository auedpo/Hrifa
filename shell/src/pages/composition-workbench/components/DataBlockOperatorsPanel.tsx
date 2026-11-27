import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { Accordion, Group, Stack, Text } from '@mantine/core';
import { Button, SegmentedControl, TextInput } from '../../../ui';
import type { PacketBlock } from '../dataBlock';
import { runOperator } from '../dataBlockOperatorRunner';
import type { Operator, OperatorParams } from '../dataBlockOperators';
import { operatorById, operatorsOf } from '../dataBlockTypes';
import { useDesk } from '../desk';
import { useNoteClipboard } from '../noteClipboard';
import { readNoteEditor, useNoteEditorState } from '../noteEditorChannel';
import {
  ACTION_SECTION_IDS,
  useNoteEditorPreferences,
  type ActionSectionId,
} from '../noteEditorPreferences';
import classes from './DataBlockOperatorsPanel.module.css';

const TIME_TRANSFORM_IDS = new Set([
  'scale',
  'reverse-time',
  'reverse-order',
  'rotate-values',
  'rotate-durations',
  'rotate-time',
  'legato',
  'quantize',
]);
const PITCH_TRANSFORM_IDS = new Set(['transpose', 'invert', 'equal-pitch']);
const VALUE_TRANSFORM_IDS = new Set(['equal-duration', 'equal-velocity', 'offset']);

/** The rotation amount field stepped by one (a field that is not a whole number steps from 0). */
function stepRotation(text: string, delta: number): number {
  const current = Number(text.trim());
  return (Number.isSafeInteger(current) ? current : 0) + delta;
}

/**
 * The data-block's actions (transforms) in the inspector while it is open. Sections and controls
 * derive directly from the registered `operatorsOf(dataBlock)` for its type; each button delegates to
 * `runOperator` using the open editor's selection channel (`readNoteEditor`) and commits as a
 * single undoable version (`transform-<id>`).
 */
export function DataBlockOperatorsPanel({ dataBlock }: { dataBlock: PacketBlock }) {
  const { commitDataBlockEditById, latestDataBlockById, loading, locked } = useDesk();
  const editor = useNoteEditorState(dataBlock.id);
  const [notice, setNotice] = useState<{ text: string; refused: boolean } | null>(null);
  const [mode, setMode] = useState<'whole' | 'individual'>('whole');
  const [factor, setFactor] = useState('2');
  const [rotation, setRotation] = useState('1');
  const [semitones, setSemitones] = useState('1');
  const [offsetAmount, setOffsetAmount] = useState('1');
  const [equalLength, setEqualLength] = useState('');
  const [equalVelocity, setEqualVelocity] = useState('');
  const clipboard = useNoteClipboard();
  // Which sections are open is a per-viewer setting (outside history and projects).
  const [preferences, updatePreferences] = useNoteEditorPreferences();
  const disabled = loading || locked;

  // A notice is about the selection it was made with: drop it when the editor's selection changes.
  const selectionKey = editor
    ? JSON.stringify([editor.selection.ids, editor.selection.range, editor.selection.kind])
    : '';
  useEffect(() => {
    setNotice(null);
  }, [selectionKey]);

  const ops = operatorsOf(dataBlock);
  const opById = new Map<string, Operator>(ops.map((op) => [op.id, op]));

  const hasOp = (id: string, groups?: readonly string[]) => {
    const op = opById.get(id);
    if (!op) {
      return false;
    }
    return groups ? groups.includes(op.group) : true;
  };

  /** Whether this data-block's type implements the action and it applies to the packet. */
  function available(id: string) {
    const action = operatorById(dataBlock, id);
    return action !== undefined && action.applies(dataBlock.payload.packet);
  }

  /** Runs an action through the shared runner and shows what happened. Never throws. */
  function run(id: string, params: OperatorParams = {}) {
    // Any other action ends a pitch pick that is waiting (the selection stays as it is).
    readNoteEditor(dataBlock.id)?.cancelPick?.();
    const outcome = runOperator({
      dataBlockId: dataBlock.id,
      fallback: dataBlock,
      actionId: id,
      params,
      desk: { commitDataBlockEditById, latestDataBlockById },
    });
    switch (outcome.status) {
      case 'committed':
        setNotice(outcome.message ? { text: outcome.message, refused: false } : null);
        break;
      case 'unchanged':
        setNotice({ text: outcome.message, refused: false });
        break;
      default:
        setNotice({ text: outcome.message, refused: true });
    }
  }

  /**
   * The two-part gestures: pressing the button puts the editor into pick-pitch mode, and the editor
   * calls back with the picked row (or Enter for the default). Without an open editor or pitch-row
   * picker, Invert applies its default axis and pick-required ops explain why.
   */
  function pick(
    id: string,
    hint: string,
    apply: (midi: number) => OperatorParams,
    withDefault: boolean
  ) {
    const channel = readNoteEditor(dataBlock.id);
    if (!channel?.beginPick) {
      if (withDefault) {
        run(id);
      } else {
        setNotice({ text: 'Open the data-block in the editor to pick a pitch.', refused: true });
      }
      return;
    }
    setNotice(null);
    channel.beginPick({
      actionId: id,
      hint,
      onPick: (midi) => run(id, apply(midi)),
      onDefault: withDefault ? () => run(id) : undefined,
    });
  }

  // Keep focus where it is (and so the editor's selection and keyboard scope) when a button or the
  // mode toggle is pressed; the text fields take focus as usual.
  function keepFocus(event: MouseEvent) {
    if (!(event.target as HTMLElement).closest('input')) {
      event.preventDefault();
    }
  }

  const button = (id: string, label: string, aria: string, onClick: () => void) => (
    <Button
      variant="default"
      aria-label={aria}
      disabled={disabled || !available(id)}
      onClick={onClick}
    >
      {label}
    </Button>
  );

  const selection = editor?.selection;
  const noun = editor?.itemLabel ?? { singular: 'note', plural: 'notes' };
  const scope =
    selection?.kind === 'time'
      ? 'the selected time'
      : selection && selection.ids.length > 0
        ? `${selection.ids.length} selected ${selection.ids.length === 1 ? noun.singular : noun.plural}`
        : 'the whole data-block';

  const section = (id: ActionSectionId, title: string, children: ReactNode) => (
    <Accordion.Item key={id} value={id} data-section={id}>
      <Accordion.Control>{title}</Accordion.Control>
      <Accordion.Panel>
        <Stack gap="xs">{children}</Stack>
      </Accordion.Panel>
    </Accordion.Item>
  );

  const scaleControl = (includeMode: boolean) => {
    const scaleOp = opById.get('scale');
    const hasMode = includeMode && scaleOp?.params.some((param) => param.id === 'mode');
    const scaleParams = (nextFactor: string | number): OperatorParams =>
      hasMode ? { factor: nextFactor, mode } : { factor: nextFactor };
    return (
      <Stack key="scale" gap={4} role="group" aria-label="Scale">
        <Group gap={4} wrap="wrap">
          <Text size="xs">Scale</Text>
          {button('scale', '×2', 'Scale by 2', () => run('scale', scaleParams(2)))}
          {button('scale', '÷2', 'Scale by one half', () => run('scale', scaleParams(0.5)))}
        </Group>
        {hasMode && (
          <SegmentedControl
            aria-label="Scale mode"
            disabled={disabled}
            value={mode}
            onChange={(value) => setMode(value === 'individual' ? 'individual' : 'whole')}
            data={[
              { value: 'whole', label: 'Whole' },
              { value: 'individual', label: 'Individually' },
            ]}
          />
        )}
        <Group gap={4} wrap="nowrap">
          <TextInput
            aria-label="Scale factor"
            placeholder="2, 0.5 or 3/2"
            value={factor}
            disabled={disabled}
            onChange={(event) => setFactor(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                run('scale', scaleParams(factor));
              }
            }}
          />
          {button('scale', 'Apply', 'Apply scale', () => run('scale', scaleParams(factor)))}
        </Group>
      </Stack>
    );
  };

  const rotateControl = (group: readonly string[]) => {
    const showValues = hasOp('rotate-values', group);
    const showDurations = hasOp('rotate-durations', group);
    const showTime = hasOp('rotate-time', group);
    if (!showValues && !showDurations && !showTime) {
      return null;
    }
    const rotateDisabled =
      disabled ||
      (!available('rotate-values') && !available('rotate-durations') && !available('rotate-time'));
    return (
      <Stack key="rotate" gap={4} role="group" aria-label="Rotate">
        <Text size="xs">Rotate</Text>
        <Group gap={4} wrap="wrap">
          <TextInput
            aria-label="Rotate amount"
            placeholder="1 or -1"
            value={rotation}
            disabled={disabled}
            onChange={(event) => setRotation(event.currentTarget.value)}
          />
          <Button
            variant="default"
            aria-label="Rotate one step back"
            disabled={rotateDisabled}
            onClick={() => setRotation(String(stepRotation(rotation, -1)))}
          >
            −1
          </Button>
          <Button
            variant="default"
            aria-label="Rotate one step forward"
            disabled={rotateDisabled}
            onClick={() => setRotation(String(stepRotation(rotation, 1)))}
          >
            +1
          </Button>
        </Group>
        <Group gap={4} wrap="wrap">
          {showValues &&
            button(
              'rotate-values',
              showDurations || showTime ? 'Values' : 'Rotate',
              'Rotate values',
              () => run('rotate-values', { amount: rotation })
            )}
          {showDurations &&
            button('rotate-durations', 'Durations', 'Rotate durations', () =>
              run('rotate-durations', { amount: rotation })
            )}
          {showTime &&
            button('rotate-time', 'Time', 'Rotate in time', () =>
              run('rotate-time', { amount: rotation })
            )}
        </Group>
      </Stack>
    );
  };

  const showTime = ops.some(
    (op) => op.group === 'Time' || (op.group === 'Transform' && TIME_TRANSFORM_IDS.has(op.id))
  );
  const showPitch = ops.some(
    (op) => op.group === 'Pitch' || (op.group === 'Transform' && PITCH_TRANSFORM_IDS.has(op.id))
  );
  const showValues = ops.some(
    (op) => op.group === 'Values' || (op.group === 'Transform' && VALUE_TRANSFORM_IDS.has(op.id))
  );
  const showClipboard = ops.some((op) => op.group === 'Clipboard');

  const transposeOp = opById.get('transpose');
  const invertOp = opById.get('invert');
  const offsetOp = opById.get('offset');
  const isSemitoneTranspose = transposeOp?.params[0]?.label === 'Semitones';
  const invertUsesPicker = invertOp?.params.some((param) => param.type === 'pick-pitch') ?? false;

  const sections: ReactNode[] = [];
  if (showTime) {
    const timeGroups = ['Time', 'Transform'] as const;
    const hasRevTime = hasOp('reverse-time', timeGroups);
    const hasRevOrder = hasOp('reverse-order', timeGroups);
    const hasLegato = hasOp('legato', timeGroups);
    const hasQuantize = hasOp('quantize', timeGroups);
    sections.push(
      section(
        'time',
        'Time',
        <>
          {hasOp('scale', timeGroups) && scaleControl(true)}
          {(hasRevTime || hasRevOrder) && (
            <Group gap={4} wrap="wrap" role="group" aria-label="Reverse">
              <Text size="xs">Reverse</Text>
              {hasRevTime &&
                button('reverse-time', 'In time', 'Reverse in time', () => run('reverse-time'))}
              {hasRevOrder &&
                button('reverse-order', 'Order', 'Reverse order', () => run('reverse-order'))}
            </Group>
          )}
          {rotateControl(timeGroups)}
          {(hasLegato || hasQuantize) && (
            <Group gap={4} wrap="wrap" role="group" aria-label="Shape">
              {hasLegato && button('legato', 'Legato', 'Legato', () => run('legato'))}
              {hasQuantize && button('quantize', 'Quantize', 'Quantize', () => run('quantize'))}
            </Group>
          )}
        </>
      )
    );
  }

  if (showPitch) {
    const pitchGroups = ['Pitch', 'Transform'] as const;
    const hasPitchRevOrder = hasOp('reverse-order', ['Pitch']);
    sections.push(
      section(
        'pitch',
        'Pitch',
        <>
          {transposeOp && (
            <Stack gap={4} role="group" aria-label="Transpose">
              <Text size="xs">Transpose</Text>
              <Group gap={4} wrap="wrap">
                <TextInput
                  aria-label={isSemitoneTranspose ? 'Transpose semitones' : 'Transpose steps'}
                  placeholder={isSemitoneTranspose ? 'semitones' : 'steps'}
                  value={semitones}
                  disabled={disabled}
                  onChange={(event) => setSemitones(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      run('transpose', { semitones });
                    }
                  }}
                />
                {button('transpose', 'Apply', 'Transpose by semitones', () =>
                  run('transpose', { semitones })
                )}
              </Group>
              <Group gap={4} wrap="wrap">
                {isSemitoneTranspose ? (
                  <>
                    {button('transpose', 'Octave −', 'Octave down', () =>
                      run('transpose', { semitones: -12 })
                    )}
                    {button('transpose', 'Octave +', 'Octave up', () =>
                      run('transpose', { semitones: 12 })
                    )}
                  </>
                ) : (
                  <>
                    {button('transpose', '−1', 'Step down', () =>
                      run('transpose', { semitones: -1 })
                    )}
                    {button('transpose', '+1', 'Step up', () => run('transpose', { semitones: 1 }))}
                  </>
                )}
              </Group>
            </Stack>
          )}
          {invertOp && (
            <Stack gap={4} role="group" aria-label="Invert">
              <Group gap={4} wrap="wrap">
                <Text size="xs">Invert</Text>
                {button('invert', 'Invert', 'Invert', () =>
                  invertUsesPicker
                    ? pick(
                        'invert',
                        'Click a pitch to mirror the notes around it, or press Enter to mirror around the middle of the notes. Escape cancels.',
                        (midi) => ({ axis: midi * 100 }),
                        true
                      )
                    : run('invert')
                )}
              </Group>
            </Stack>
          )}
          {hasOp('equal-pitch', pitchGroups) && (
            <Group gap={4} wrap="wrap" role="group" aria-label="Make equal pitch">
              <Text size="xs">Make all equal</Text>
              {button('equal-pitch', 'Pitch', 'Make all pitches equal', () =>
                pick(
                  'equal-pitch',
                  'Click a pitch to give every note that pitch (a chord becomes that single pitch). Escape cancels.',
                  (midi) => ({ pitch: midi * 100 }),
                  false
                )
              )}
            </Group>
          )}
          {hasPitchRevOrder && (
            <Group gap={4} wrap="wrap" role="group" aria-label="Reverse">
              <Text size="xs">Order</Text>
              {button('reverse-order', 'Reverse order', 'Reverse order', () =>
                run('reverse-order')
              )}
            </Group>
          )}
          {rotateControl(['Pitch'])}
        </>
      )
    );
  }

  if (showValues) {
    const valueGroups = ['Values', 'Transform'] as const;
    const hasEqDuration = hasOp('equal-duration', valueGroups);
    const hasEqVelocity = hasOp('equal-velocity', valueGroups);
    const hasValScale = hasOp('scale', ['Values']);
    const hasValRev = hasOp('reverse-order', ['Values']);
    sections.push(
      section(
        'values',
        'Values',
        <>
          {hasValScale && scaleControl(false)}
          {offsetOp && (
            <Stack gap={4} role="group" aria-label="Offset">
              <Group gap={4} wrap="wrap">
                <Text size="xs">{offsetOp.label}</Text>
                {offsetOp.presets?.map((preset) => (
                  <span key={preset.label}>
                    {button('offset', preset.label, preset.ariaLabel ?? preset.label, () =>
                      run('offset', preset.params)
                    )}
                  </span>
                ))}
              </Group>
              <Group gap={4} wrap="nowrap">
                <TextInput
                  aria-label="Offset amount"
                  placeholder="1, -1 or 1/2"
                  value={offsetAmount}
                  disabled={disabled}
                  onChange={(event) => setOffsetAmount(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      run('offset', { amount: offsetAmount });
                    }
                  }}
                />
                {button('offset', 'Apply', 'Apply offset', () =>
                  run('offset', { amount: offsetAmount })
                )}
              </Group>
            </Stack>
          )}
          {(hasEqDuration || hasEqVelocity) && (
            <Stack gap={4} role="group" aria-label="Make equal">
              <Text size="xs">Make all equal</Text>
              {hasEqDuration && (
                <Group gap={4} wrap="nowrap">
                  <TextInput
                    aria-label="Equal duration"
                    placeholder="first note's: 1, 0.5 or 1/8"
                    value={equalLength}
                    disabled={disabled}
                    onChange={(event) => setEqualLength(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        run('equal-duration', { duration: equalLength });
                      }
                    }}
                  />
                  {button('equal-duration', 'Duration', 'Make all durations equal', () =>
                    run('equal-duration', { duration: equalLength })
                  )}
                </Group>
              )}
              {hasEqVelocity && (
                <Group gap={4} wrap="nowrap">
                  <TextInput
                    aria-label="Equal velocity"
                    placeholder="first note's: 1 to 100 %"
                    value={equalVelocity}
                    disabled={disabled}
                    onChange={(event) => setEqualVelocity(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        run('equal-velocity', { velocity: equalVelocity });
                      }
                    }}
                  />
                  {button('equal-velocity', 'Velocity', 'Make all velocities equal', () =>
                    run('equal-velocity', { velocity: equalVelocity })
                  )}
                </Group>
              )}
            </Stack>
          )}
          {hasValRev && (
            <Group gap={4} wrap="wrap" role="group" aria-label="Reverse">
              <Text size="xs">Order</Text>
              {button('reverse-order', 'Reverse order', 'Reverse order', () =>
                run('reverse-order')
              )}
            </Group>
          )}
          {rotateControl(['Values'])}
        </>
      )
    );
  }

  if (showClipboard) {
    sections.push(
      section(
        'clipboard',
        'Clipboard',
        <Group gap={4} wrap="wrap" role="group" aria-label="Clipboard">
          {hasOp('duplicate') &&
            button('duplicate', 'Duplicate', 'Duplicate selection', () => run('duplicate'))}
          {hasOp('copy') && button('copy', 'Copy', 'Copy notes', () => run('copy'))}
          {hasOp('paste') && (
            <Button
              variant="default"
              aria-label="Paste notes"
              disabled={disabled || !available('paste') || clipboard === null}
              onClick={() => run('paste')}
            >
              Paste
            </Button>
          )}
        </Group>
      )
    );
  }

  return (
    <Stack
      gap="xs"
      role="group"
      aria-label="Operators"
      data-note-editor-scope=""
      onMouseDown={keepFocus}
    >
      <div className={classes.headerRow}>
        <Text size="xs" fw={600}>
          Operators
        </Text>
        <Text className={classes.scopeText} c="dimmed" size="xs" aria-live="polite">
          Acts on {scope}.
        </Text>
      </div>
      {sections.length === 0 ? (
        <Text c="dimmed" size="xs">
          No operators for this data-block type.
        </Text>
      ) : (
        /* Labelled, collapsible sections; several can be open at once and the open ones are
            remembered per viewer (noteEditorPreferences), never in the history or a project. */
        <Accordion
          multiple
          chevronSize={11}
          chevronPosition="left"
          classNames={{
            item: classes.item,
            control: classes.control,
            label: classes.label,
            content: classes.content,
            chevron: classes.chevron,
          }}
          value={preferences.actionSections}
          onChange={(open) =>
            updatePreferences({
              actionSections: ACTION_SECTION_IDS.filter((id) => open.includes(id)),
            })
          }
        >
          {sections}
        </Accordion>
      )}
      {editor?.picking && (
        <Group gap={4} wrap="nowrap" role="status">
          <Text size="xs">Pick a pitch in the roll.</Text>
          <Button variant="default" aria-label="Cancel pick" onClick={() => editor.cancelPick?.()}>
            Cancel
          </Button>
        </Group>
      )}
      {notice && (
        <Text
          size="xs"
          c={notice.refused ? 'var(--mantine-color-error)' : 'dimmed'}
          role={notice.refused ? 'alert' : 'status'}
        >
          {notice.text}
        </Text>
      )}
    </Stack>
  );
}
