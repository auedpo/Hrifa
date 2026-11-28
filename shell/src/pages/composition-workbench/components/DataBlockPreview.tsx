import { useMemo } from 'react';
import { pitchToMidicents } from '../../../lib/pitch-output/pitch';
import type { NoteEventValue } from '../melodicization';
import type { DataPacket } from '../model';
import { rationalToNumber } from '../musicalTime';
import { categoryOfPacket, signalCategoryColor } from '../signalCategories';
import classes from './DeskView.module.css';

const WIDTH = 200;
const HEIGHT = 56;
const MIN_SEMITONES = 12;

/** A short text for any item value: numbers as typed, chords and groups in brackets. */
export function valueText(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(valueText).join(' ')}]`;
  }
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'object' && value !== null && 'pitchClasses' in value) {
    // A pitch-class event: show its pitch classes, as a group when there is more than one.
    const { pitchClasses } = value as { pitchClasses: unknown };
    if (Array.isArray(pitchClasses)) {
      return pitchClasses.length === 1 ? valueText(pitchClasses[0]) : valueText(pitchClasses);
    }
  }
  return '…';
}

function eventExtent(packet: DataPacket<NoteEventValue>) {
  const frame = packet.frame?.extent;
  if (typeof frame === 'number' && Number.isFinite(frame) && frame > 0) {
    return frame;
  }
  let maxEnd = 1;
  for (const item of packet.items) {
    const end =
      rationalToNumber(item.value.onset.quarterNotes) +
      rationalToNumber(item.value.duration.quarterNotes);
    if (Number.isFinite(end) && end > maxEnd) {
      maxEnd = end;
    }
  }
  return maxEnd;
}

const BAR_GAP = 1;

/**
 * A rhythm (`list | duration` of plain numbers) as proportional blocks: one per item, as wide as its
 * length, with a rest drawn as an outline. Null when the packet is not that shape, so anything else
 * falls through to the text view.
 */
export function rhythmBars(packet: DataPacket) {
  if (packet.kind !== 'list' || packet.domain !== 'duration' || packet.items.length === 0) {
    return null;
  }
  const lengths = packet.items.map((item) => item.value);
  if (
    !lengths.every((value) => typeof value === 'number' && Number.isFinite(value) && value !== 0)
  ) {
    return null;
  }
  const spans = (lengths as number[]).map(Math.abs);
  const total = spans.reduce((sum, span) => sum + span, 0);
  let at = 0;
  return packet.items.map((item, index) => {
    const x = (at / total) * WIDTH;
    at += spans[index];
    return {
      key: item.id,
      x,
      width: Math.max(1, (spans[index] / total) * WIDTH - BAR_GAP),
      rest: (lengths as number[])[index] < 0,
    };
  });
}

/**
 * Thumbnail `<rect>` geometry for `events | note` packets, ignoring non-finite pitches or timings so
 * malformed items never poison the thumbnail's scale or emit `NaN` SVG attributes.
 */
export function notePreviewRects(packet: DataPacket) {
  if (packet.kind !== 'events' || packet.domain !== 'note') {
    return null;
  }
  const events = packet as DataPacket<NoteEventValue>;
  const extent = eventExtent(events);
  const safeMidicents = (pitch: unknown) => {
    if (!pitch || typeof pitch !== 'object' || !('kind' in pitch)) {
      return NaN;
    }
    const mc = pitchToMidicents(pitch as NoteEventValue['pitches'][number]);
    return Number.isFinite(mc) ? mc : NaN;
  };
  let minPitch = Infinity;
  let maxPitch = -Infinity;
  for (const item of events.items) {
    if (!item?.value?.pitches) {
      continue;
    }
    for (const pitch of item.value.pitches) {
      const mc = safeMidicents(pitch);
      if (Number.isFinite(mc)) {
        if (mc < minPitch) {
          minPitch = mc;
        }
        if (mc > maxPitch) {
          maxPitch = mc;
        }
      }
    }
  }
  const hasPitch = Number.isFinite(minPitch) && Number.isFinite(maxPitch);
  const centre = hasPitch ? (minPitch + maxPitch) / 200 : 60;
  const span = Math.max(MIN_SEMITONES, hasPitch ? (maxPitch - minPitch) / 100 + 2 : 0);
  const rowHeight = Math.max(2, Math.min(6, HEIGHT / span));
  return events.items.flatMap((item) => {
    if (!item?.value?.onset || !item?.value?.duration || !Array.isArray(item.value.pitches)) {
      return [];
    }
    const onset = rationalToNumber(item.value.onset.quarterNotes);
    const dur = rationalToNumber(item.value.duration.quarterNotes);
    if (!Number.isFinite(onset) || !Number.isFinite(dur)) {
      return [];
    }
    const x = (onset / extent) * WIDTH;
    const width = Math.max(2, (dur / extent) * WIDTH);
    return item.value.pitches.flatMap((pitch, index) => {
      const midicents = safeMidicents(pitch);
      if (!Number.isFinite(midicents)) {
        return [];
      }
      const y = HEIGHT / 2 - ((midicents / 100 - centre) / span) * HEIGHT - rowHeight / 2;
      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(width) ||
        !Number.isFinite(rowHeight)
      ) {
        return [];
      }
      return [
        {
          key: `${item.id}:${index}`,
          x,
          width,
          y,
          height: rowHeight,
        },
      ];
    });
  });
}

/**
 * A data-block's thumbnail: its notes drawn small for events, and its values as text for everything
 * else. The renderer follows the packet's signal category, so a new kind only needs a branch here.
 */
export function DataBlockPreview({ packet }: { packet: DataPacket }) {
  const category = categoryOfPacket(packet);
  const color = signalCategoryColor(category);

  const notes = useMemo(() => notePreviewRects(packet), [packet]);

  const bars = useMemo(() => rhythmBars(packet), [packet]);

  if (notes) {
    return (
      <svg
        className={classes.thumb}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${notes.length} notes`}
        style={{ color }}
      >
        {notes.map((note) => (
          <rect
            key={note.key}
            x={note.x}
            y={note.y}
            width={note.width}
            height={note.height}
            fill="currentColor"
          />
        ))}
      </svg>
    );
  }

  if (bars) {
    return (
      <svg
        className={classes.thumb}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${bars.length} durations`}
        style={{ color }}
      >
        {bars.map((bar) => (
          <rect
            key={bar.key}
            x={bar.x}
            y={HEIGHT / 2 - 8}
            width={bar.width}
            height={16}
            fill={bar.rest ? 'none' : 'currentColor'}
            stroke="currentColor"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
    );
  }

  const shown = packet.items.slice(0, 16).map((item) => valueText(item.value));
  return (
    <div className={classes.values} style={{ color }}>
      {shown.join('  ')}
      {packet.items.length > shown.length ? '  …' : ''}
    </div>
  );
}
