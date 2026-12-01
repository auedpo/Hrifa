import { useCallback, useEffect, useState, type MouseEvent } from 'react';
import { Text } from '@mantine/core';
import type { NotationId, NotationRoot } from '../../../lib/pitch-output/notation';
import { isPitch, pitchToMidicents } from '../../../lib/pitch-output/pitch';
import { Button, TextInput } from '../../../ui';
import { useCompositionSettingsSelector } from '../compositionSettings';
import { dataBlockTypeOf } from '../dataBlocks/registry';
import { edoOf } from '../dataBlocks/types/pitchClasses';
import { registerDataBlockEditor, type DataBlockEditorProps } from '../dataBlockTypes';
import { useDeskActions, useDeskStatus } from '../desk';
import type { DataItem, DataPacket } from '../model';
import { rational, type Rational } from '../musicalTime';
import {
  publishEditorChannel,
  withdrawEditorChannel,
  type NoteEditorChannelState,
} from '../noteEditorChannel';
import { newNoteItemId } from '../notesEdits';
import { pitchClassGroupLabel, type PitchClassItemValue } from '../pitch';
import { pitchLabel } from '../routeTreatments';
import classes from './SequenceEditor.module.css';

const SEQUENCE_EDIT_OPERATION = 'edit-sequence';

function isRationalObj(value: unknown): value is Rational {
  const candidate = value as Partial<Rational> | null;
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    typeof candidate.numerator === 'number' &&
    typeof candidate.denominator === 'number'
  );
}

function formatScalar(value: unknown): string {
  if (isRationalObj(value)) {
    return value.denominator === 1
      ? String(value.numerator)
      : `${value.numerator}/${value.denominator}`;
  }
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(value);
}

/** Formats any sequence or nested-bank item value into an editable single-line string. */
export function formatSequenceItemValue(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map(formatSequenceItemValue).join(', ');
  }
  if (typeof value === 'object' && value !== null && 'pitchClasses' in value) {
    const { pitchClasses } = value as { pitchClasses?: unknown };
    if (Array.isArray(pitchClasses)) {
      return pitchClasses.map(formatScalar).join(', ');
    }
  }
  if (typeof value === 'object' && value !== null && 'bits' in value) {
    const { bits } = value as { bits?: unknown };
    if (Array.isArray(bits)) {
      return bits.map(formatScalar).join(', ');
    }
  }
  return formatScalar(value);
}

function parseNumberOrRational(
  text: string,
  domain: DataPacket['domain']
): number | Rational | null {
  const frac = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/.exec(text);
  if (frac) {
    const n = Number(frac[1]);
    const d = Number(frac[2]);
    if (d === 0 || !Number.isSafeInteger(n) || !Number.isSafeInteger(d)) {
      return null;
    }
    if (domain === 'integer') {
      return Math.round(n / d);
    }
    return domain === 'rational' ? rational(n, d) : n / d;
  }
  const num = Number(text);
  if (!Number.isFinite(num)) {
    return null;
  }
  if (domain === 'integer' || domain === 'pitchClass') {
    return Math.round(num);
  }
  if (domain === 'rational') {
    const scale = 1_000_000;
    return rational(Math.round(num * scale), scale);
  }
  return num;
}

function parseScalarForPacket(
  raw: string,
  packet: DataPacket,
  template: unknown
): { ok: true; value: unknown } | { ok: false; error: string } {
  const text = raw.trim();
  if (text === '') {
    return { ok: false, error: 'Enter a value (cannot be empty).' };
  }
  if (
    packet.domain === 'pitch' ||
    packet.domain === 'pitchClass' ||
    packet.domain === 'integer' ||
    packet.domain === 'rational' ||
    packet.domain === 'duration' ||
    packet.domain === 'interval' ||
    typeof template === 'number' ||
    isRationalObj(template)
  ) {
    const parsed = parseNumberOrRational(text, packet.domain);
    if (parsed === null) {
      return { ok: false, error: `Enter a valid number for ${packet.domain}.` };
    }
    return { ok: true, value: parsed };
  }
  if (typeof template === 'boolean' || packet.domain === 'boolean') {
    if (text === 'true' || text === '1') {
      return { ok: true, value: true };
    }
    if (text === 'false' || text === '0') {
      return { ok: true, value: false };
    }
    return { ok: false, error: 'Enter true or false.' };
  }
  return { ok: true, value: text };
}

/** Parses edited inline text back into a shape compatible with the item and packet domain. */
export function parseSequenceItemValue(
  raw: string,
  packet: DataPacket,
  template: unknown
): { ok: true; value: unknown } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: false, error: 'Enter a value (cannot be empty).' };
  }
  const isEventPitchClass =
    typeof template === 'object' && template !== null && 'pitchClasses' in template;
  const isBankOrList =
    packet.kind === 'bank' || Array.isArray(template) || isEventPitchClass || trimmed.includes(',');

  if (isBankOrList && !isRationalObj(template)) {
    const parts = trimmed
      .replace(/^\[|\]$/g, '')
      .split(/[\s,]+/)
      .filter(Boolean);
    if (parts.length === 0) {
      return { ok: false, error: 'Enter at least one entry in the group.' };
    }
    const sampleEntry = Array.isArray(template) ? template[0] : isEventPitchClass ? 0 : undefined;
    const values: unknown[] = [];
    for (const part of parts) {
      const parsed = parseScalarForPacket(part, packet, sampleEntry);
      if (!parsed.ok) {
        return parsed;
      }
      values.push(parsed.value);
    }
    if (isEventPitchClass) {
      return { ok: true, value: { ...(template as object), pitchClasses: values } };
    }
    if (
      packet.kind === 'list' &&
      (packet.domain === 'pitch' || packet.domain === 'pitchClass') &&
      values.length === 1 &&
      !Array.isArray(template)
    ) {
      return { ok: true, value: values[0] };
    }
    return { ok: true, value: values };
  }

  return parseScalarForPacket(trimmed, packet, template);
}

function defaultNewItemValue(packet: DataPacket): unknown {
  if (packet.kind === 'bank') {
    return [packet.domain === 'pitch' ? 6000 : 1];
  }
  if (packet.kind === 'events' && packet.domain === 'pitchClass') {
    return { pitchClasses: [0] };
  }
  switch (packet.domain) {
    case 'pitch':
      return 6000;
    case 'pitchClass':
      return 0;
    case 'rational':
      return rational(1, 1);
    case 'boolean':
      return true;
    case 'symbol':
    case 'text':
      return 'item';
    default:
      return 1;
  }
}

function rowDisplayHint(
  packet: DataPacket,
  item: DataItem,
  formatted: string,
  notation: NotationId = 'default',
  notationRoot: NotationRoot = 'C'
): string | null {
  if (packet.domain === 'pitch') {
    const entries = Array.isArray(item.value) ? item.value : [item.value];
    const labels = entries.map((entry) => {
      if (isPitch(entry)) {
        return pitchLabel(pitchToMidicents(entry), notation, notationRoot);
      }
      const mc = Number(entry);
      return Number.isFinite(mc) ? pitchLabel(mc, notation, notationRoot) : formatScalar(entry);
    });
    return labels.join(' ');
  }
  if (packet.domain === 'pitchClass') {
    const edo = edoOf(packet);
    if (
      typeof item.value === 'object' &&
      item.value !== null &&
      'pitchClasses' in item.value &&
      Array.isArray((item.value as { pitchClasses?: unknown }).pitchClasses)
    ) {
      return pitchClassGroupLabel(
        (item.value as { pitchClasses: PitchClassItemValue }).pitchClasses,
        edo,
        notation,
        notationRoot
      );
    }
    return pitchClassGroupLabel(item.value as PitchClassItemValue, edo, notation, notationRoot);
  }
  if (
    item.label &&
    item.label !== formatted &&
    item.label !== `[${formatted.replace(/,\s*/g, ' ')}]`
  ) {
    return item.label;
  }
  return null;
}

interface SequenceRowProps {
  index: number;
  item: DataItem;
  selected: boolean;
  packet: DataPacket;
  notation: NotationId;
  notationRoot: NotationRoot;
  disabled: boolean;
  onSelect(itemId: string, additive: boolean): void;
  onCommitValue(itemId: string, nextValue: unknown): string | null;
}

function SequenceRow({
  index,
  item,
  selected,
  packet,
  notation,
  notationRoot,
  disabled,
  onSelect,
  onCommitValue,
}: SequenceRowProps) {
  const formatted = formatSequenceItemValue(item.value);
  const [draft, setDraft] = useState(formatted);
  const [seen, setSeen] = useState(formatted);
  const [error, setError] = useState<string | null>(null);
  const hint = rowDisplayHint(packet, item, formatted, notation, notationRoot);

  if (seen !== formatted) {
    setSeen(formatted);
    setDraft(formatted);
    setError(null);
  }

  function commit() {
    if (draft.trim() === formatted) {
      setError(null);
      return;
    }
    const parsed = parseSequenceItemValue(draft, packet, item.value);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    const problem = onCommitValue(item.id, parsed.value);
    setError(problem);
    if (problem === null) {
      setDraft(formatSequenceItemValue(parsed.value));
    }
  }

  return (
    <div className={classes.row} data-selected={selected || undefined}>
      <button
        type="button"
        className={classes.rowIndex}
        aria-pressed={selected}
        aria-label={`Select item ${index + 1}`}
        onClick={(event: MouseEvent<HTMLButtonElement>) =>
          onSelect(item.id, event.shiftKey || event.ctrlKey || event.metaKey)
        }
      >
        #{index + 1}
      </button>
      <div className={classes.rowBody}>
        <TextInput
          className={classes.rowInput}
          aria-label={`Item ${index + 1} value`}
          value={draft}
          error={error ?? undefined}
          disabled={disabled}
          onChange={(event) => {
            setDraft(event.currentTarget.value);
            if (error) {
              setError(null);
            }
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              commit();
            } else if (event.key === 'Escape') {
              setDraft(formatted);
              setError(null);
            }
          }}
        />
        {hint && <span className={classes.rowSublabel}>{hint}</span>}
      </div>
    </div>
  );
}

/**
 * Universal editor for all `sequence` container packet blocks (`pitch-set`, `pitch-classes`,
 * `values`, `list`, and nested/ragged `bank` lists-of-lists). Supports row selection, inline edits,
 * adding/removing items, and live Inspector operator synchronization via `editorChannel`.
 */
export function SequenceEditor({ dataBlock }: DataBlockEditorProps) {
  const { commitDataBlockEditById, latestDataBlockById } = useDeskActions();
  const { loading, locked } = useDeskStatus();
  const notation = useCompositionSettingsSelector((settings) => settings.notation);
  const notationRoot = useCompositionSettingsSelector((settings) => settings.notationRoot);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const packet = dataBlock.payload.packet;
  const typeLabel = dataBlockTypeOf(dataBlock)?.label ?? dataBlock.typeId;
  const disabled = loading || locked;

  const validSelectedIds = selectedIds.filter((id) => packet.items.some((item) => item.id === id));

  const adopt = useCallback<NoteEditorChannelState['adopt']>(
    (result, committed, survivorOf) => {
      const present = new Set(committed.items.map((item) => item.id));
      const base = result.selection?.ids ?? selectedIds;
      const mapped = base
        .map((id) => survivorOf?.get(id) ?? id)
        .filter((id, index, all) => present.has(id) && all.indexOf(id) === index);
      setSelectedIds(mapped);
    },
    [selectedIds]
  );

  useEffect(() => {
    publishEditorChannel(dataBlock.id, {
      selection: { ids: validSelectedIds, range: null },
      gridUnit: undefined,
      snapUnit: 1,
      adopt,
      itemLabel: { singular: 'item', plural: 'items' },
    });
  }, [adopt, dataBlock.id, validSelectedIds]);

  useEffect(() => () => withdrawEditorChannel(dataBlock.id), [dataBlock.id]);

  function selectItem(itemId: string, additive: boolean) {
    setSelectedIds((current) => {
      if (!additive) {
        return current.length === 1 && current[0] === itemId ? [] : [itemId];
      }
      return current.includes(itemId)
        ? current.filter((id) => id !== itemId)
        : [...current, itemId];
    });
  }

  function commitPacket(nextPacket: DataPacket): string | null {
    const result = commitDataBlockEditById(dataBlock.id, nextPacket, SEQUENCE_EDIT_OPERATION);
    if (!result.ok) {
      setNotice(result.error);
      return result.error;
    }
    setNotice(null);
    return null;
  }

  function handleCommitValue(itemId: string, nextValue: unknown): string | null {
    const latest = latestDataBlockById(dataBlock.id)?.payload.packet ?? packet;
    const nextItems = latest.items.map((item) => {
      if (item.id !== itemId) {
        return item;
      }
      const next: DataItem = { ...item, value: nextValue };
      if (next.label !== undefined) {
        delete next.label;
      }
      return next;
    });
    return commitPacket({ ...latest, items: nextItems });
  }

  function handleAddItem() {
    const latest = latestDataBlockById(dataBlock.id)?.payload.packet ?? packet;
    const nextId = newNoteItemId(dataBlock.id);
    const nextItem: DataItem = {
      id: nextId,
      value: defaultNewItemValue(latest),
      provenance: [],
    };
    const error = commitPacket({ ...latest, items: [...latest.items, nextItem] });
    if (error === null) {
      setSelectedIds([nextId]);
    }
  }

  function handleDeleteSelected() {
    if (validSelectedIds.length === 0) {
      return;
    }
    const latest = latestDataBlockById(dataBlock.id)?.payload.packet ?? packet;
    const drop = new Set(validSelectedIds);
    const nextItems = latest.items.filter((item) => !drop.has(item.id));
    const error = commitPacket({ ...latest, items: nextItems });
    if (error === null) {
      setSelectedIds([]);
    }
  }

  return (
    <div className={classes.root} role="region" aria-label={`${typeLabel} sequence editor`}>
      <div className={classes.toolbar}>
        <div className={classes.meta}>
          <Text size="sm">{dataBlock.name}</Text>
          <span className={classes.shapeBadge}>
            {packet.kind} | {packet.domain}
          </span>
          <Text size="sm" c="dimmed">
            {packet.items.length} {packet.items.length === 1 ? 'item' : 'items'}
          </Text>
        </div>
        <div className={classes.actions}>
          {validSelectedIds.length > 0 && (
            <Button
              variant="default"
              size="compact-xs"
              disabled={disabled}
              onClick={() => setSelectedIds([])}
            >
              Clear selection
            </Button>
          )}
          <Button
            variant="default"
            size="compact-xs"
            disabled={disabled || validSelectedIds.length === 0}
            onClick={handleDeleteSelected}
          >
            Delete selected
          </Button>
          <Button variant="default" size="compact-xs" disabled={disabled} onClick={handleAddItem}>
            + Add item
          </Button>
        </div>
      </div>

      {notice && (
        <div className={classes.notice}>
          <Text size="sm" c="var(--mantine-color-error)" role="alert">
            {notice}
          </Text>
        </div>
      )}

      <div className={classes.list} role="list" aria-label="Sequence items">
        {packet.items.length === 0 ? (
          <div className={classes.empty}>Empty {packet.kind}. Use + Add item to populate it.</div>
        ) : (
          packet.items.map((item, index) => (
            <div key={item.id} role="listitem">
              <SequenceRow
                index={index}
                item={item}
                selected={validSelectedIds.includes(item.id)}
                packet={packet}
                notation={notation}
                notationRoot={notationRoot}
                disabled={disabled}
                onSelect={selectItem}
                onCommitValue={handleCommitValue}
              />
            </div>
          ))
        )}
      </div>
    </div>
  );
}

registerDataBlockEditor('sequence-editor', SequenceEditor);
