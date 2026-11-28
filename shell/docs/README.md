# Hrifa Reference Manual

Central reference for Hrifa's user-facing behavior: modifiers, data-blocks, processes, and standards.

## Layout

| Folder | Contents |
| --- | --- |
| `modifiers/` | Composition Workbench object modifiers (one file per registered modifier ID, plus stack rules) |
| `data-blocks/` | Data-block types, packet contracts, and encodings *(planned)* |
| `processes/` | Evaluators, realization, and audio pipelines *(planned)* |
| `standards/` | Pitch, time, naming, and UI conventions *(planned)* |

## Keeping Docs Evergreen (Without Bogging Down Builders)

1. **One page per item:** Keep each reference page small (~40–80 lines) and focused on one modifier, data-block, or process.
2. **Code is the source of truth for facts:** Labels, IDs, defaults, ranges, accepted types, and tooltips live in code registries (e.g. `ModifierDef` in `src/pages/composition-workbench/scene/modifiers/`).
3. **Builders don't maintain `docs/`:** During normal build milestones, builders only keep code-level registries, validation messages, and tooltips accurate.
4. **Update at milestone end only on behavior changes:** When a milestone adds, removes, or changes user-visible behavior or parameters, update only the affected `docs/` page(s).
5. **Automated drift guards:** Fast unit tests (such as `scene/modifiers/docs.test.ts`) verify that every registered item has a matching doc page and that its ID, reference slots, and default parameter keys are documented.

## Page Template (Blender + Max/MSP Style)

Each item page follows this structure:

1. **Title & Flow Header:** Name, registry `id`, and `Input -> Output` signal flow.
2. **Summary:** One-sentence description of what it does.
3. **Reference Slots:** Table of `Slot | UI Label | Accepts | Notes` (omit if none).
4. **Parameters:** Table of `UI Label | Key | Type | Default | Range / Options | Description`.
5. **Behavior & Modes:** Clear explanation of modes, math, or worked examples.
6. **Edge Cases & Limits:** Caps, tie-breaking, unit/period rules, and error conditions.
