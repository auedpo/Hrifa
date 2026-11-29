import type { PointerEvent as ReactPointerEvent } from 'react';
import { GAIN_DB_MAX, GAIN_DB_MIN } from '../audio/audioSchema';
import { resetMeterClip, type MeterChannelState } from './meterBallistics';
import classes from './MixerPanel.module.css';

export interface MixerMeterEntry {
  fillL: HTMLDivElement | null;
  fillR: HTMLDivElement | null;
  peakL: HTMLDivElement | null;
  peakR: HTMLDivElement | null;
  clipEl: HTMLButtonElement | null;
  l: MeterChannelState;
  r: MeterChannelState;
}

/**
 * Stereo L/R meter + clip-hold LED + draggable dB gain tick shared by Mixer tracks, groups,
 * return buses, and the master strip.
 */
export function MixerVuMeter({
  entry,
  ariaLabel,
  writable,
  gainDb,
  gainPct,
  onResetGain,
  onPointerDown,
}: {
  entry: MixerMeterEntry;
  ariaLabel: string;
  writable: boolean;
  gainDb: number | null;
  gainPct: number;
  onResetGain: () => void;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
}) {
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
      <button
        ref={(el) => {
          entry.clipEl = el;
        }}
        type="button"
        className={classes.clipLed}
        data-role="vu-clip"
        data-clipped={entry.l.clipped || entry.r.clipped ? 'true' : 'false'}
        aria-label={`Reset clip indicator for ${ariaLabel}`}
        title="Clip indicator — click to reset"
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          resetMeterClip(entry.l);
          resetMeterClip(entry.r);
          if (entry.clipEl) {
            entry.clipEl.dataset.clipped = 'false';
          }
        }}
      />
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
  );
}
