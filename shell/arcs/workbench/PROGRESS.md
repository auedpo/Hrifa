# PROGRESS

Orchestrator updates after every milestone step. Cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: Workbench Ergonomics Arc B (`arcs/workbench`)
- Current milestone: **M5d complete — at M5d Human Checkpoint** (Object Library & Linked Aliases live in workbench)
- State: `M5a`, `M5b` (`504988c`), `M5c` (`eadb004`), and `M5d` all implemented, verified, and committed; `0` open locks.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Arc A closeout (2026-11-29) | Archived Arc A (`M1`–`M4`) + header transport & audio fixes (`566d932`, `4f8c061`, `aa17689`) to `old/`. | `typecheck`, `check:boundaries` (`1266/0`), targeted audio tests green. | All 9 M5 human decisions locked in `ARC.md`. |
| M5a (2026-11-29) | Static mock (`mock-object-library.html`) + scenarios (`SCENARIOS.object-library.md`, `b7e58c5`). | `check:boundaries` (`1266/0`). | Human confirmed: Alias gets clean chain-link icon; non-alias W-79 gets muted data-block dots icon + sibling highlight; Bitwig-style hot-swap menu added. |
| M5b (2026-11-29) | `W-121` in `DECISIONS.md`, `Alias` in `VOCABULARY.md`, `sourceObjectRef` + one-level validation + `source-object` ref slot & make-unique-on-delete (`sceneTypes.ts`, `504988c`). | `sceneTypes` 18/18, `trackMigration` 9/9, `typecheck`, `oxfmt`, `oxlint` (0/0), `check:boundaries` (`1266/0`). | Optional field preserves old projects with zero migration. |
| M5c (2026-11-29) | Alias resolution + `auditionObjectPlan` (`evaluateScene.ts`), `scene/libraryOps.ts`, duplicate rules (`sceneOps.ts`, `trackOps.ts`), 8 scenario tests + save/load round-trip (`eadb004`). | `libraryOps` 9/9, `evaluateScene` 38/38, `sceneOps` 14/14, `trackOps` 24/24, `typecheck`, `check:boundaries` (`1268/0`). | `sceneOps.ts` stayed well under `49,152 B` ceiling. |
| M5d (2026-11-29) | `ObjectsPanel` + `OBJECTS_PANEL` dock tab beside Desk, custom drag MIME (`placeAlias`/`Alt` `placeCopy`), Alias chain-link & muted W-79 data-dots badges, Bitwig hot-swap context menu, Outliner alias marker, Properties shared strip + trackless view. | `ObjectsPanel` 1/1, `ArrangerPanel.seekLoop` 4/4, `workbenchWorkspaces` 8/8, `outlinerRows` 6/6, `sharedData` 4/4, `typecheck`, `stylelint`, `oxfmt`, `oxlint` (0/0), `check:boundaries` (`1271/0`). | Extracted `PropertiesObjectExtras.tsx`; `ArrangerPanel.tsx`, `PropertiesPanel.tsx`, and `sceneOps.ts` all under ceilings. |

## Shared touches (locks taken)
- None (`0` open locks; M6 will lock `src/ui/` before starting).

## Open questions for human
- M5d Human Checkpoint: walk the live Object Library & Aliases workflow in the workbench (Objects panel, drag Alias / Alt-drag Copy, right-click Add to Library / Make Unique / Fit to source / hot-swap, Properties shared strip & trackless Library Object view) before starting **M6 (Blender-Philosophy Inspector & Properties Audit)**.

## Next action
Pause at **M5d Human Checkpoint** for user verification of Object Library & Linked Aliases; once approved, take a lock on `src/ui/` and start **M6a** (`mock-inspector-blender.html`).
