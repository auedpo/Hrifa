/**
 * The small square letter switches of a DAW: `MuteButton` (M) and `SoloButton` (S). One look
 * everywhere (Outliner rows, Arranger headers, Properties, Mixer): a 1 rem square, quiet while off,
 * accent fill while on. `inherited` is "off here but active/silenced by something around it": the
 * accent outline without the fill.
 * It lives in rows that are themselves clickable, so a click never reaches the row.
 */
import type { MouseEvent } from 'react';
import classes from './letterToggle.module.css';

export type LetterToggleProps = {
  pressed: boolean;
  /** Called with the new state and the click event (for Ctrl/Cmd additive and Alt solo-in-front modifiers). */
  onToggle: (next: boolean, event: MouseEvent<HTMLButtonElement>) => void;
  /** Accessible name, for example "Mute Piano". */
  label: string;
  /** Hover help (the `data-info` line). */
  info?: string;
  /** On only because something around it is on. */
  inherited?: boolean;
  /** Solo-in-front dimming mode active on this solo switch. */
  soloInFront?: boolean;
  disabled?: boolean;
  /** Rows that are not tab stops themselves (the Outliner) pass -1. */
  tabIndex?: number;
};

function LetterToggle({
  letter,
  kind,
  pressed,
  onToggle,
  label,
  info,
  inherited,
  soloInFront,
  disabled,
  tabIndex,
}: LetterToggleProps & { letter: string; kind: 'mute' | 'solo' }) {
  return (
    <button
      type="button"
      className={classes.letter}
      aria-label={label}
      aria-pressed={pressed}
      data-kind={kind}
      data-inherited={inherited && !pressed ? 'true' : undefined}
      data-solo-in-front={kind === 'solo' && soloInFront ? 'true' : undefined}
      data-info={info}
      disabled={disabled}
      tabIndex={tabIndex}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        onToggle(!pressed, event);
      }}
    >
      {letter}
    </button>
  );
}

export function MuteButton(props: LetterToggleProps) {
  return <LetterToggle letter="M" kind="mute" {...props} />;
}

export function SoloButton(props: LetterToggleProps) {
  return <LetterToggle letter="S" kind="solo" {...props} />;
}
