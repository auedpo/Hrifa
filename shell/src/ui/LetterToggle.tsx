/**
 * The small square letter switches of a DAW: `MuteButton` (M) today, `SoloButton` (S) when solo lands. One look
 * everywhere (Outliner rows, Arranger headers, Properties, Mixer): a 1 rem square, quiet while off, accent fill while
 * on. `inherited` is "off here but silenced by something around it": the accent outline without the fill.
 * It lives in rows that are themselves clickable, so a click never reaches the row.
 */
import type { MouseEvent } from 'react';
import classes from './letterToggle.module.css';

export type LetterToggleProps = {
  pressed: boolean;
  /** Called with the new state. */
  onToggle: (next: boolean) => void;
  /** Accessible name, for example "Mute Piano". */
  label: string;
  /** Hover help (the `data-info` line). */
  info?: string;
  /** On only because something around it is on. */
  inherited?: boolean;
  disabled?: boolean;
  /** Rows that are not tab stops themselves (the Outliner) pass -1. */
  tabIndex?: number;
};

function LetterToggle({
  letter,
  pressed,
  onToggle,
  label,
  info,
  inherited,
  disabled,
  tabIndex,
}: LetterToggleProps & { letter: string }) {
  return (
    <button
      type="button"
      className={classes.letter}
      aria-label={label}
      aria-pressed={pressed}
      data-inherited={inherited && !pressed ? 'true' : undefined}
      data-info={info}
      disabled={disabled}
      tabIndex={tabIndex}
      onClick={(event: MouseEvent) => {
        event.stopPropagation();
        onToggle(!pressed);
      }}
    >
      {letter}
    </button>
  );
}

export function MuteButton(props: LetterToggleProps) {
  return <LetterToggle letter="M" {...props} />;
}
