import { HARMONIZE_ID, harmonizeModifier } from './defs/harmonize';
import { INVERT_ID, invertModifier } from './defs/invert';
import { MELODICIZE_ID, melodicizeModifier } from './defs/melodicize';
import { REVERSE_ID, reverseModifier } from './defs/reverse';
import { ROTATE_ID, rotateModifier } from './defs/rotate';
import { SCALE_TIME_ID, scaleTimeModifier } from './defs/scaleTime';
import { SNAP_TO_PITCH_SET_ID, snapModifier } from './defs/snapToPitchSet';
import { TRANSPOSE_ID, transposeModifier } from './defs/transpose';
import { registerModifier } from './registry';

export {
  HARMONIZE_ID,
  INVERT_ID,
  MELODICIZE_ID,
  REVERSE_ID,
  ROTATE_ID,
  SCALE_TIME_ID,
  SNAP_TO_PITCH_SET_ID,
  TRANSPOSE_ID,
};

/** Registers all built-in modifiers in canonical order; returns a cleanup function. */
export function registerBuiltinModifiers(): () => void {
  const removers = [
    melodicizeModifier,
    snapModifier,
    harmonizeModifier,
    transposeModifier,
    invertModifier,
    scaleTimeModifier,
    rotateModifier,
    reverseModifier,
  ].map(registerModifier);
  return () => removers.forEach((remove) => remove());
}
