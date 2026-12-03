import { registerBuiltinModifiers } from './builtins';

/** Registers the built-in modifiers once, when this module is first imported. */
registerBuiltinModifiers();

export {
  HARMONIZE_ID,
  INVERT_ID,
  MELODICIZE_ID,
  REVERSE_ID,
  ROTATE_ID,
  SCALE_TIME_ID,
  SNAP_TO_PITCH_SET_ID,
  TRANSPOSE_ID,
} from './builtins';
export { getModifierDef, modifierDefs, registerModifier } from './registry';
export type {
  ModifierControl,
  ModifierControlBase,
  ModifierDef,
  ModifierInputKind,
  ModifierRefSlot,
  ModifierRunContext,
  ModifierRunResult,
  ModifierShowWhen,
} from './registry';
export {
  resolveModifierRefs,
  runModifierStack,
  type StackProblem,
  type StackResult,
} from './stack';
