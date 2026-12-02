import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { subscribeFrame } from '../../../lib/core';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { transportStore } from '../audio/transportStore';
import { useCompositionSettingsStore } from '../compositionSettings';
import { positionFormatStore } from '../positionFormatPreference';
import {
  formatBars,
  formatTime,
  parseBars,
  parseTime,
  type ParsedPosition,
  type PositionSettings,
} from '../transportPosition';
import classes from './PositionReadout.module.css';

type Kind = 'bars' | 'time';

const KINDS: Record<
  Kind,
  {
    label: string;
    info: string;
    className: string;
    format: (q: number, s: PositionSettings) => string;
    parse: (text: string, s: PositionSettings) => ParsedPosition;
  }
> = {
  bars: {
    label: 'Position in bars',
    info: 'Show the playhead as bar.beat.sub.percent (or bar.beat.tick, set in Metronome options). Ctrl+click to type a position and press Enter to jump there.',
    className: classes.bars,
    format: formatBars,
    parse: parseBars,
  },
  time: {
    label: 'Position in time',
    info: 'Show the playhead as minutes:seconds:milliseconds. Ctrl+click to type a position and press Enter to jump there.',
    className: classes.time,
    format: formatTime,
    parse: parseTime,
  },
};

/**
 * One readout of the playhead. Its text is written straight to the element (a frame callback while
 * playing, the playhead subscription while stopped), never through React state, so steady playback
 * redraws nothing. Ctrl+click (Cmd+click) opens typing; Enter or blur with valid text jumps there.
 */
function Readout({ kind }: { kind: Kind }) {
  const spec = KINDS[kind];
  const engine = useAudioEngine();
  const settingsStore = useCompositionSettingsStore();
  const textRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState(false);
  const doneRef = useRef(false);

  const settingsNow = useCallback((): PositionSettings => {
    const { tempo, meter, subdivision } = settingsStore.get().transport;
    return { tempo, meter, subdivision, format: positionFormatStore.get() };
  }, [settingsStore]);

  useLayoutEffect(() => {
    const element = textRef.current;
    if (!element) {
      return undefined;
    }
    const paint = (q: number) => {
      const text = spec.format(q, settingsNow());
      if (element.textContent !== text) {
        element.textContent = text;
      }
    };
    const paintStatic = () => paint(transportStore.getSnapshot().playheadQuarters);
    let frame: { terminate: () => void } | null = null;
    const follow = () => {
      const playing = transportStore.getCoarseSnapshot().playing;
      if (playing && !frame) {
        frame = subscribeFrame(() =>
          paint(transportStore.getInterpolatedPlayheadQuarters(engine.getAudioTime?.()))
        );
      } else if (!playing && frame) {
        frame.terminate();
        frame = null;
      }
      paintStatic();
    };
    follow();
    const unsubCoarse = transportStore.subscribeCoarse(follow);
    const unsubPlayhead = transportStore.subscribePlayhead(paintStatic);
    const unsubSettings = settingsStore.subscribe(paintStatic);
    const unsubFormat = positionFormatStore.subscribe(paintStatic);
    return () => {
      frame?.terminate();
      unsubCoarse();
      unsubPlayhead();
      unsubSettings.terminate();
      unsubFormat.terminate();
    };
  }, [engine, settingsStore, spec, editing, settingsNow]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  /** Jump and close when the text is valid; otherwise mark it (Enter) or close without moving (blur). */
  const finish = (reason: 'enter' | 'blur') => {
    if (doneRef.current) {
      return;
    }
    const quarters = spec.parse(draft, settingsNow());
    if (quarters === null) {
      if (reason === 'enter') {
        setInvalid(true);
        return;
      }
      doneRef.current = true;
      setEditing(false);
      setInvalid(false);
      return;
    }
    doneRef.current = true;
    transportStore.requestSeek(quarters);
    setEditing(false);
    setInvalid(false);
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        className={`${classes.input} ${spec.className}`}
        value={draft}
        aria-label={spec.label}
        aria-invalid={invalid ? 'true' : undefined}
        data-info={spec.info}
        onChange={(e) => {
          setDraft(e.currentTarget.value);
          setInvalid(false);
        }}
        onBlur={() => finish('blur')}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            finish('enter');
          } else if (e.key === 'Escape') {
            e.preventDefault();
            doneRef.current = true;
            setEditing(false);
            setInvalid(false);
          }
        }}
      />
    );
  }

  return (
    <button
      ref={textRef}
      type="button"
      className={`${classes.readout} ${spec.className}`}
      aria-label={spec.label}
      data-info={spec.info}
      onPointerUp={(e) => {
        if (e.detail < 2 && (e.ctrlKey || e.metaKey)) {
          setDraft(textRef.current?.textContent ?? '');
          setInvalid(false);
          doneRef.current = false;
          setEditing(true);
        }
      }}
    />
  );
}

/** The bars and time readouts of the playhead, side by side, each clickable on its own. */
export function PositionReadout() {
  return (
    <div className={classes.group} data-testid="position-readout">
      <Readout kind="bars" />
      <Readout kind="time" />
    </div>
  );
}
