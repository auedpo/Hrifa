import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { GAIN_DB_MAX, GAIN_DB_MIN } from '../audio/audioSchema';
import { formatMeterDb, resetMeterClip, type MeterChannelState } from './meterBallistics';
import classes from './MixerPanel.module.css';

/** Module singleton so at most ONE Mixer meter hover card can ever be open at a time. */
let activeHoverCloser: (() => void) | null = null;

export interface MixerMeterEntry {
  fillL: HTMLDivElement | null;
  fillR: HTMLDivElement | null;
  peakL: HTMLDivElement | null;
  peakR: HTMLDivElement | null;
  clipEl: HTMLButtonElement | null;
  /** Live Bitwig-style hover telemetry DOM refs (updated directly in rAF only while hovered). */
  hovered: boolean;
  hoverPeakLEl: HTMLSpanElement | null;
  hoverPeakREl: HTMLSpanElement | null;
  hoverRmsLEl: HTMLSpanElement | null;
  hoverRmsREl: HTMLSpanElement | null;
  hoverHoldEl: HTMLSpanElement | null;
  l: MeterChannelState;
  r: MeterChannelState;
}

/** Exact top-% positions on the -60..+6 dB (66 dB span) meter scale so labels align with fader/VU. */
const DB_SCALE_TICKS: readonly { label: string; topPct: number; unity?: boolean }[] = [
  { label: '+6', topPct: 0 },
  { label: '0', topPct: 9.1, unity: true },
  { label: '-12', topPct: 27.3 },
  { label: '-24', topPct: 45.5 },
  { label: '-36', topPct: 63.6 },
  { label: '-48', topPct: 81.8 },
  { label: '-∞', topPct: 100 },
];

/**
 * Bitwig-style mixer meter bay:
 * - Top row: S/M controls on the left + full-legibility rolling Peak Hold dB readout on the right
 *   (hovering the readout shows live L/R Peak, RMS & Peak Hold; clicking resets clip & peak hold).
 * - Main bay: accurately calibrated dB scale beside wide direct-drag stereo L/R VU columns.
 */
export function MixerVuMeter({
  entry,
  ariaLabel,
  writable,
  gainDb,
  gainPct,
  controls,
  onResetGain,
  onPointerDown,
}: {
  entry: MixerMeterEntry;
  ariaLabel: string;
  writable: boolean;
  gainDb: number | null;
  gainPct: number;
  controls?: ReactNode;
  onResetGain: () => void;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  const [hoverPos, setHoverPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const peakHoldDb = Math.max(entry.l.peakHoldDb, entry.r.peakHoldDb);

  const closeHover = () => {
    entry.hovered = false;
    setHoverPos(null);
  };

  const openHover = (el: HTMLElement) => {
    if (activeHoverCloser && activeHoverCloser !== closeHover) {
      activeHoverCloser();
    }
    activeHoverCloser = closeHover;
    entry.hovered = true;
    const rect = el.getBoundingClientRect();
    const cardW = 196;
    const left = Math.max(
      8,
      Math.min(window.innerWidth - cardW - 8, rect.left + rect.width / 2 - cardW / 2)
    );
    const top = Math.max(8, rect.top - 88);
    setHoverPos({ top, left });
  };

  useEffect(() => {
    if (!hoverPos) {
      return undefined;
    }
    const onMove = (ev: PointerEvent) => {
      const el = triggerRef.current;
      if (!el) {
        closeHover();
        return;
      }
      const r = el.getBoundingClientRect();
      if (
        ev.clientX < r.left ||
        ev.clientX > r.right ||
        ev.clientY < r.top ||
        ev.clientY > r.bottom
      ) {
        closeHover();
      }
    };
    const onWindowBlur = () => closeHover();
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('blur', onWindowBlur);
      if (activeHoverCloser === closeHover) {
        activeHoverCloser = null;
      }
    };
    // closeHover only writes refs/setState for this strip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoverPos]);

  return (
    <div
      data-role="vu-pair"
      className={classes.vuPair}
      role="slider"
      tabIndex={writable ? 0 : -1}
      aria-label={ariaLabel}
      aria-valuemin={GAIN_DB_MIN}
      aria-valuemax={GAIN_DB_MAX}
      aria-valuenow={gainDb ?? GAIN_DB_MIN}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (writable) {
          onResetGain();
        }
      }}
      onPointerDown={onPointerDown}
    >
      <div
        className={classes.vuHeaderRow}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <div className={classes.smRow}>{controls}</div>
        <button
          ref={(el) => {
            triggerRef.current = el;
            entry.clipEl = el;
          }}
          type="button"
          className={classes.clipLed}
          data-role="vu-clip"
          data-clipped={entry.l.clipped || entry.r.clipped ? 'true' : 'false'}
          aria-label={`Reset clip indicator for ${ariaLabel}`}
          title="Rolling peak hold — click to reset"
          onPointerEnter={(e) => openHover(e.currentTarget)}
          onMouseEnter={(e) => openHover(e.currentTarget)}
          onPointerLeave={closeHover}
          onMouseLeave={closeHover}
          onBlur={closeHover}
          onClick={(e) => {
            e.stopPropagation();
            resetMeterClip(entry.l);
            resetMeterClip(entry.r);
            if (entry.clipEl) {
              entry.clipEl.dataset.clipped = 'false';
              entry.clipEl.textContent = '-∞ dB';
            }
            if (entry.hoverHoldEl) {
              entry.hoverHoldEl.textContent = '-∞ dB';
            }
          }}
        >
          {formatMeterDb(peakHoldDb, true)}
        </button>
      </div>
      <div className={classes.vuBody}>
        <div className={classes.dbScale} aria-hidden="true">
          {DB_SCALE_TICKS.map((tick) => (
            <span
              key={tick.label}
              className={tick.unity ? `${classes.dbTick} ${classes.dbUnity}` : classes.dbTick}
              style={{ top: `${tick.topPct}%` }}
            >
              {tick.label}
            </span>
          ))}
        </div>
        <div className={classes.vuTracks}>
          <div className={classes.unityRule} />
          <div className={classes.meterCol}>
            <div
              ref={(el) => {
                entry.fillL = el;
              }}
              className={classes.meterFill}
            />
            <div
              ref={(el) => {
                entry.peakL = el;
              }}
              className={classes.meterPeak}
            />
          </div>
          <div className={classes.meterCol}>
            <div
              ref={(el) => {
                entry.fillR = el;
              }}
              className={classes.meterFill}
            />
            <div
              ref={(el) => {
                entry.peakR = el;
              }}
              className={classes.meterPeak}
            />
          </div>
          <div
            data-role="gain-tick"
            className={classes.gainTick}
            data-inf={gainDb === null ? 'true' : undefined}
            style={{ bottom: `${gainPct}%` }}
          >
            <div className={classes.gainTickLine} />
          </div>
        </div>
      </div>
      {hoverPos && (
        <div
          className={classes.vuHoverCard}
          data-role="vu-hover-card"
          style={{ top: hoverPos.top, left: hoverPos.left }}
        >
          <div className={classes.vuHoverGrid}>
            <span />
            <span className={classes.vuHoverHead}>Left</span>
            <span className={classes.vuHoverHead}>Right</span>
            <span className={classes.vuHoverLabel}>Peak</span>
            <span
              ref={(el) => {
                entry.hoverPeakLEl = el;
              }}
              className={classes.vuHoverVal}
            >
              {formatMeterDb(entry.l.peakDb, true)}
            </span>
            <span
              ref={(el) => {
                entry.hoverPeakREl = el;
              }}
              className={classes.vuHoverVal}
            >
              {formatMeterDb(entry.r.peakDb, true)}
            </span>
            <span className={classes.vuHoverLabel}>RMS</span>
            <span
              ref={(el) => {
                entry.hoverRmsLEl = el;
              }}
              className={classes.vuHoverVal}
            >
              {formatMeterDb(entry.l.rmsDb, true)}
            </span>
            <span
              ref={(el) => {
                entry.hoverRmsREl = el;
              }}
              className={classes.vuHoverVal}
            >
              {formatMeterDb(entry.r.rmsDb, true)}
            </span>
          </div>
          <div className={classes.vuHoverHoldRow}>
            <span className={classes.vuHoverLabel}>Peak Hold</span>
            <span
              ref={(el) => {
                entry.hoverHoldEl = el;
              }}
              className={classes.vuHoverVal}
            >
              {formatMeterDb(peakHoldDb, true)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
