import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { formatGainDb, GAIN_DB_MAX, GAIN_DB_MIN } from '../audio/audioSchema';
import classes from './VuGainPill.module.css';

const DB_SPAN = GAIN_DB_MAX - GAIN_DB_MIN;

function gainPct(db: number | null): number {
  if (db === null || !Number.isFinite(db) || db <= GAIN_DB_MIN) {
    return 0;
  }
  return Math.max(0, Math.min(100, ((db - GAIN_DB_MIN) / DB_SPAN) * 100));
}

/**
 * Compact Bitwig-style combined stereo VU meter + draggable tabular-numeral `-x.xx dB` gain pill
 * for Arranger Track and Collection headers. Uses pull-based `rAF` DOM updates (never React state).
 */
export function VuGainPill({
  busId,
  label,
  gainDb,
  audible = true,
  compact = false,
  disabled = false,
  onChange,
}: {
  busId: string;
  label: string;
  gainDb: number | null;
  audible?: boolean;
  compact?: boolean;
  disabled?: boolean;
  onChange: (nextGainDb: number | null) => void;
}) {
  const engine = useAudioEngine();
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startY: number; startDb: number } | null>(null);
  const barLRef = useRef<HTMLDivElement>(null);
  const barRRef = useRef<HTMLDivElement>(null);
  const peakRef = useRef<HTMLDivElement>(null);
  const smoothRef = useRef({ l: 0, r: 0, peak: 0 });

  useEffect(() => {
    const readMeter = engine.getChannelMeterDb;
    if (typeof readMeter !== 'function' || typeof requestAnimationFrame !== 'function') {
      return undefined;
    }
    let rafId = 0;
    const step = () => {
      const db = audible ? readMeter.call(engine, busId) : Number.NEGATIVE_INFINITY;
      const target = gainPct(db);
      const s = smoothRef.current;
      s.l = target > s.l ? target : Math.max(0, s.l * 0.86);
      s.r = target > s.r ? target * 0.98 : Math.max(0, s.r * 0.86);
      s.peak = s.l > s.peak ? s.l : Math.max(0, s.peak - 0.18);

      if (barLRef.current) {
        barLRef.current.style.width = `${s.l.toFixed(1)}%`;
      }
      if (barRRef.current) {
        barRRef.current.style.width = `${s.r.toFixed(1)}%`;
      }
      if (peakRef.current) {
        peakRef.current.style.left = `${s.peak.toFixed(1)}%`;
        peakRef.current.style.opacity = s.peak > 2 ? '0.85' : '0';
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [engine, busId, audible]);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragging(true);
    dragRef.current = {
      startY: event.clientY,
      startDb: gainDb === null ? GAIN_DB_MIN - 0.5 : gainDb,
    };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const current = dragRef.current;
    if (!current || disabled) {
      return;
    }
    const dy = current.startY - event.clientY;
    const rate = event.shiftKey ? 0.06 : 0.28;
    const candidate = current.startDb + dy * rate;
    if (candidate < GAIN_DB_MIN) {
      onChange(null);
      return;
    }
    const snapped = Math.max(GAIN_DB_MIN, Math.min(GAIN_DB_MAX, Math.round(candidate * 20) / 20));
    onChange(snapped);
  }

  function endDrag() {
    if (dragRef.current) {
      dragRef.current = null;
      setDragging(false);
    }
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (disabled) {
      return;
    }
    const base = gainDb ?? GAIN_DB_MIN;
    const delta = event.shiftKey ? 0.25 : 1;
    if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
      event.preventDefault();
      onChange(Math.min(GAIN_DB_MAX, Math.round((base + delta) * 20) / 20));
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const next = base - delta;
      onChange(next < GAIN_DB_MIN ? null : Math.round(next * 20) / 20);
    } else if (event.key === 'Home') {
      event.preventDefault();
      onChange(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      onChange(null);
    }
  }

  const pct = gainPct(gainDb);
  const formatted = formatGainDb(gainDb);
  const boost = gainDb !== null && gainDb > 0.005;

  return (
    <div
      className={classes.pill}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={`Gain ${label}`}
      aria-valuemin={GAIN_DB_MIN}
      aria-valuemax={GAIN_DB_MAX}
      aria-valuenow={gainDb ?? GAIN_DB_MIN}
      aria-valuetext={formatted}
      aria-disabled={disabled}
      data-compact={compact ? 'true' : undefined}
      data-dragging={dragging ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
      data-boost={boost ? 'true' : undefined}
      data-inf={gainDb === null ? 'true' : undefined}
      data-info="Drag up/down to adjust gain (-60 to +6 dB, <-60 = -∞). Double-click to reset to 0.00 dB."
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!disabled) {
          onChange(0);
        }
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
    >
      <div className={classes.fill} style={{ width: `${pct}%` }} />
      <div className={classes.unityTick} />
      <div className={classes.vuMeters}>
        <div className={classes.vuTrack}>
          <div ref={barLRef} className={classes.vuBar} />
          <div ref={peakRef} className={classes.vuPeak} />
        </div>
        <div className={classes.vuTrack}>
          <div ref={barRRef} className={classes.vuBar} />
        </div>
      </div>
      <span className={classes.readout}>{formatted}</span>
    </div>
  );
}
