import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { subscribeFrame } from '../../../lib/core';
import { listenHeldWheel, SHIFT_FINE } from '../../../ui/heldWheel';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { formatGainDb, GAIN_DB_MAX, GAIN_DB_MIN } from '../audio/audioSchema';
import { useGainPreview } from './gainPreviewStore';
import {
  createMeterChannelState,
  readStereoMeterDb,
  resetMeterClip,
  stepMeterChannel,
} from './meterBallistics';
import { stepGainDb } from './mixerDrag';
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
  onPreview,
  onChange,
}: {
  busId: string;
  label: string;
  gainDb: number | null;
  audible?: boolean;
  compact?: boolean;
  disabled?: boolean;
  onPreview?: (nextGainDb: number | null) => void;
  onChange: (nextGainDb: number | null) => void;
}) {
  const engine = useAudioEngine();
  const sharedPreviewGainDb = useGainPreview(busId);
  const [dragging, setDragging] = useState(false);
  const [previewGainDb, setPreviewGainDb] = useState<number | null | undefined>(undefined);
  const dragRef = useRef<{
    lastY: number;
    startGainDb: number | null;
    lastGainDb: number | null;
    currentDb: number;
    moved: boolean;
    stopWheel: () => void;
  } | null>(null);

  useEffect(() => () => dragRef.current?.stopWheel(), []);
  const barLRef = useRef<HTMLDivElement>(null);
  const barRRef = useRef<HTMLDivElement>(null);
  const peakLRef = useRef<HTMLDivElement>(null);
  const peakRRef = useRef<HTMLDivElement>(null);
  const clipRef = useRef<HTMLButtonElement>(null);
  const smoothRef = useRef({
    l: createMeterChannelState(),
    r: createMeterChannelState(),
  });

  useEffect(() => {
    if (
      typeof engine.getChannelMeterStereoDb !== 'function' &&
      typeof engine.getChannelMeterDb !== 'function'
    ) {
      return undefined;
    }
    let lastNow: number | null = null;
    const sub = subscribeFrame((nowMs) => {
      const dtMs = lastNow === null ? 16.67 : nowMs - lastNow;
      lastNow = nowMs;
      const [lDb, rDb] = readStereoMeterDb(engine, busId, audible);
      const s = smoothRef.current;
      const changedL = stepMeterChannel(s.l, gainPct(lDb), dtMs, lDb);
      const changedR = stepMeterChannel(s.r, gainPct(rDb), dtMs, rDb);
      if (!changedL && !changedR) {
        return;
      }
      if (barLRef.current) {
        barLRef.current.style.clipPath = `inset(0 ${(100 - s.l.level).toFixed(1)}% 0 0)`;
      }
      if (barRRef.current) {
        barRRef.current.style.clipPath = `inset(0 ${(100 - s.r.level).toFixed(1)}% 0 0)`;
      }
      if (peakLRef.current) {
        peakLRef.current.style.left = `${s.l.peak.toFixed(1)}%`;
        peakLRef.current.style.opacity = s.l.peak > 2 ? '0.85' : '0';
      }
      if (peakRRef.current) {
        peakRRef.current.style.left = `${s.r.peak.toFixed(1)}%`;
        peakRRef.current.style.opacity = s.r.peak > 2 ? '0.85' : '0';
      }
      if (clipRef.current) {
        clipRef.current.dataset.clipped = String(s.l.clipped || s.r.clipped);
      }
    });
    return () => sub.terminate();
  }, [engine, busId, audible]);

  useEffect(() => {
    if (!dragging) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !dragRef.current) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const revertTo = dragRef.current.startGainDb;
      dragRef.current.stopWheel();
      dragRef.current = null;
      setDragging(false);
      setPreviewGainDb(undefined);
      if (onPreview) {
        onPreview(revertTo);
      } else {
        onChange(revertTo);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [dragging, onChange, onPreview]);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragging(true);
    const startDb = gainDb === null ? GAIN_DB_MIN - 0.5 : gainDb;
    dragRef.current?.stopWheel();
    const hold: NonNullable<typeof dragRef.current> = {
      lastY: event.clientY,
      startGainDb: gainDb,
      lastGainDb: gainDb,
      currentDb: startDb,
      moved: false,
      stopWheel: () => undefined,
    };
    // Held wheel (M10): each notch steps 1 dB (Shift 0.2 dB, M10 c) while the button is down; previewed like the
    // drag and committed once on release; wheel and drag in one press both count.
    hold.stopWheel = listenHeldWheel((notches, fine) => {
      if (dragRef.current !== hold) {
        return;
      }
      const next = stepGainDb(hold.lastGainDb, notches, fine);
      hold.moved = true;
      hold.currentDb = next === null ? GAIN_DB_MIN - 0.5 : next;
      if (next !== hold.lastGainDb) {
        hold.lastGainDb = next;
        if (onPreview) {
          setPreviewGainDb(next);
          onPreview(next);
        } else {
          onChange(next);
        }
      }
    });
    dragRef.current = hold;
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const current = dragRef.current;
    if (!current || disabled) {
      return;
    }
    const dy = current.lastY - event.clientY;
    current.lastY = event.clientY;
    current.moved = true;
    const rate = 0.28 * (event.shiftKey ? SHIFT_FINE : 1);
    const candidate = current.currentDb + dy * rate;
    current.currentDb = Math.max(GAIN_DB_MIN - 1, Math.min(GAIN_DB_MAX, candidate));
    const snappedDb =
      !event.shiftKey && Math.abs(current.currentDb) <= 0.45 ? 0 : current.currentDb;
    const nextGain: number | null =
      snappedDb < GAIN_DB_MIN
        ? null
        : Math.max(GAIN_DB_MIN, Math.min(GAIN_DB_MAX, Math.round(snappedDb * 20) / 20));
    if (nextGain !== current.lastGainDb) {
      current.lastGainDb = nextGain;
      if (onPreview) {
        setPreviewGainDb(nextGain);
        onPreview(nextGain);
      } else {
        onChange(nextGain);
      }
    }
  }

  function onPointerUp() {
    const current = dragRef.current;
    if (!current) {
      return;
    }
    dragRef.current = null;
    current.stopWheel();
    setDragging(false);
    setPreviewGainDb(undefined);
    if (onPreview && current.moved && current.lastGainDb !== current.startGainDb) {
      onChange(current.lastGainDb);
    }
  }

  function onPointerCancel() {
    const current = dragRef.current;
    if (!current) {
      return;
    }
    dragRef.current = null;
    current.stopWheel();
    setDragging(false);
    setPreviewGainDb(undefined);
    if (onPreview && current.moved) {
      onPreview(current.startGainDb);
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

  const displayedGainDb =
    previewGainDb !== undefined
      ? previewGainDb
      : sharedPreviewGainDb !== undefined
        ? sharedPreviewGainDb
        : gainDb;
  const pct = gainPct(displayedGainDb);
  const formatted = formatGainDb(displayedGainDb);
  const boost = displayedGainDb !== null && displayedGainDb > 0.005;

  return (
    <div
      className={classes.pill}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={`Gain ${label}`}
      aria-valuemin={GAIN_DB_MIN}
      aria-valuemax={GAIN_DB_MAX}
      aria-valuenow={displayedGainDb ?? GAIN_DB_MIN}
      aria-valuetext={formatted}
      aria-disabled={disabled}
      data-compact={compact ? 'true' : undefined}
      data-dragging={dragging ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
      data-boost={boost ? 'true' : undefined}
      data-inf={displayedGainDb === null ? 'true' : undefined}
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
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={() => {
        if (dragRef.current) {
          onPointerUp();
        }
      }}
      onKeyDown={onKeyDown}
    >
      <div className={classes.fill} style={{ width: `${pct}%` }} />
      <div className={classes.unityTick} />
      <div className={classes.vuMeters}>
        <div className={classes.vuTrack}>
          <div ref={barLRef} className={classes.vuBar} />
          <div ref={peakLRef} className={classes.vuPeak} />
        </div>
        <div className={classes.vuTrack}>
          <div ref={barRRef} className={classes.vuBar} />
          <div ref={peakRRef} className={classes.vuPeak} />
        </div>
      </div>
      <button
        ref={clipRef}
        type="button"
        className={classes.vuClip}
        data-role="vu-clip"
        data-clipped="false"
        aria-label={`Reset clip indicator for ${label}`}
        title="Clip indicator — click to reset"
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          const s = smoothRef.current;
          resetMeterClip(s.l);
          resetMeterClip(s.r);
          if (clipRef.current) {
            clipRef.current.dataset.clipped = 'false';
          }
        }}
      />
      <span className={classes.readout}>{formatted}</span>
    </div>
  );
}
