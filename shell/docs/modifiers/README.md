# Modifiers

Modifiers transform an object's primary data-block non-destructively in the Composition Workbench.

## Stack Rules

- **Top-to-bottom evaluation:** The modifier stack runs sequentially on **one cycle** of the object's primary data-block (`runModifierStack` in `src/pages/composition-workbench/scene/modifiers/stack.ts`).
- **Mute:** Muted modifiers are skipped without altering the data flow.
- **Validation & silence:** Every unmuted modifier is checked for valid parameters, resolved reference slots of an accepted data-block type, and a matching input kind (`Rhythm` or `Notes`). If any unmuted modifier has a problem, evaluation stops at the first break and the object produces no output (silent) until fixed.

## Built-in Modifiers

| Modifier | ID | Flow | Doc |
| --- | --- | --- | --- |
| **Melodicize** | `melodicize` | `Rhythm -> Notes` | [melodicize.md](./melodicize.md) |
| **Snap to Pitch Set** | `snap-to-pitch-set` | `Notes -> Notes` | [snap-to-pitch-set.md](./snap-to-pitch-set.md) |
| **Harmonize** | `harmonize` | `Notes -> Notes` | [harmonize.md](./harmonize.md) |
| **Transpose** | `transpose` | `Notes -> Notes` | [transpose.md](./transpose.md) |
| **Invert** | `invert` | `Notes -> Notes` | [invert.md](./invert.md) |
| **Scale Time** | `scale-time` | `Notes -> Notes` | [scale-time.md](./scale-time.md) |
| **Rotate** | `rotate` | `Notes -> Notes` | [rotate.md](./rotate.md) |
| **Reverse** | `reverse` | `Notes -> Notes` | [reverse.md](./reverse.md) |

## Adding a Modifier

1. Create `src/pages/composition-workbench/scene/modifiers/defs/<name>.ts` with `defaults`, `validateParams`, `controls`, and `run`.
2. Add it to the registration list in `src/pages/composition-workbench/scene/modifiers/builtins.ts` (and re-export its `*_ID` in `builtins.ts` and `index.ts`).
3. Add `docs/modifiers/<id>.md` documenting its flow, reference slots, parameters (matching every `defaults()` key and `controls` label), and edge cases, and link it in the table above.
4. Run `controls.test.ts`, `docs.test.ts`, and the modifier's own unit test.

There are no panel edits: `PropertiesModifiersSection.tsx` renders `def.controls` automatically through `ModifierControlField.tsx`. If a new modifier requires a widget kind not covered by `ModifierControl`, extend `ModifierControl` (with a `DECISIONS.md` row) rather than adding a per-type branch in the panel.
