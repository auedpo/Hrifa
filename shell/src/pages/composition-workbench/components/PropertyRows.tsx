import type { ReactNode } from 'react';
import { Button } from '../../../ui';
import type { Rational } from '../musicalTime';
import { PositionScrub } from './PositionScrub';
import classes from './ScenePanels.module.css';

export interface TimeFieldProps {
  /** Resets the scrub box when it changes (the field and the meter it reads in). */
  fieldKey: string;
  label: string;
  ariaLabel: string;
  kind: 'position' | 'length';
  meter: string;
  value: Rational;
  disabled: boolean;
  info: string;
  /** Returns the problem, or null when the edit landed; a refused entry leaves the last valid value (W-148). */
  onCommit: (value: Rational) => string | null;
}

/** One labelled time row of a data-block's Properties panel (Notes and Rhythm share it). */
export function TimeField({
  fieldKey,
  label,
  ariaLabel,
  kind,
  meter,
  value,
  disabled,
  info,
  onCommit,
}: TimeFieldProps): ReactNode {
  return (
    <div className={`${classes.field} ${classes.fieldWide}`}>
      <span className={classes.fieldLabel}>{label}</span>
      <div className={classes.controls}>
        <PositionScrub
          key={`${fieldKey}:${meter}`}
          aria-label={ariaLabel}
          className={classes.grow}
          kind={kind}
          meter={meter}
          value={value}
          disabled={disabled}
          info={info}
          onCommit={onCommit}
        />
      </div>
    </div>
  );
}

/** The Looping toggle: on is the accent fill (a switch-class control); off is the plain outlined button. */
export function LoopingButton({
  on,
  disabled,
  onToggle,
}: {
  on: boolean;
  disabled: boolean;
  onToggle: () => void;
}): ReactNode {
  return (
    <Button
      variant={on ? 'filled' : 'default'}
      aria-pressed={on}
      disabled={disabled}
      onClick={onToggle}
    >
      Looping
    </Button>
  );
}
