# PROGRESS

Orchestrator updates after every milestone step. Cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: Workbench Ergonomics Arc B (`arcs/workbench`)
- Current milestone: **M6a (Blender-Philosophy Inspector & Properties Audit — static HTML mock)**
- State: **M5 (`M5a`–`M5d` + polish) COMPLETE & signed off by human**; `0` open locks (will lock `src/ui/` after M6a mock sign-off).

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Arc A closeout (2026-11-29) | Archived Arc A (`M1`–`M4`) + header transport & audio fixes (`566d932`, `4f8c061`, `aa17689`) to `old/`. | `typecheck`, `check:boundaries` (`1266/0`), targeted audio tests green. | All 9 M5 human decisions locked in `ARC.md`. |
| M5a (2026-11-29) | Static mock (`mock-object-library.html`) + scenarios (`SCENARIOS.object-library.md`, `b7e58c5`). | `check:boundaries` (`1266/0`). | Human confirmed: Alias gets clean icon; non-alias W-79 gets muted data-block dots icon + sibling highlight; Bitwig-style hot-swap menu added. |
| M5b (2026-11-29) | `W-121` in `DECISIONS.md`, `Alias` in `VOCABULARY.md`, `sourceObjectRef` + one-level validation + `source-object` ref slot & make-unique-on-delete (`sceneTypes.ts`, `504988c`). | `sceneTypes` 18/18, `trackMigration` 9/9, `typecheck`, `oxfmt`, `oxlint` (0/0), `check:boundaries` (`1266/0`). | Optional field preserves old projects with zero migration. |
| M5c (2026-11-29) | Alias resolution + `auditionObjectPlan` (`evaluateScene.ts`), `scene/libraryOps.ts`, duplicate rules (`sceneOps.ts`, `trackOps.ts`), 8 scenario tests + save/load round-trip (`eadb004`). | `libraryOps` 9/9, `evaluateScene` 38/38, `sceneOps` 14/14, `trackOps` 24/24, `typecheck`, `check:boundaries` (`1268/0`). | `sceneOps.ts` stayed well under `49,152 B` ceiling. |
| M5d (2026-11-29) | `ObjectsPanel` (`Library`/`All` split, live `DataBlockPreview` thumbnails, auto-promote on drag / `Duplicate as Alias`), Solid Stacked Cards alias icon + open 3-dot shared-data icon (`mock-link-icons.html`), right-click `Data-block ▸` & `Source object ▸` preview-card submenus (`c4ca7c0` + polish). | `libraryOps` 10/10, `ObjectsPanel` 1/1, `ArrangerPanel.seekLoop` 4/4, `ArrangerPanel.relations` 7/7, `typecheck`, `stylelint`, `oxfmt`, `oxlint` (0/0), `check:boundaries` (`1271/0`). | Human signed off on M5 ("looks good. lets move on"). |

## Shared touches (locks taken)
- None (`0` open locks; will lock `src/ui/` in `arcs/LOCKS.md` before editing `Kit.tsx` after M6a mock sign-off).

## Open questions for human
- None yet — building **M6a** static HTML wireframe (`arcs/workbench/mock-inspector-blender.html`).

## Next action
Audit `Kit.tsx`, `PropertiesPanel.tsx`, `ChannelStripInspector.tsx`, and `CompositionInspector.tsx`, then build `arcs/workbench/mock-inspector-blender.html` for **M6a Human Checkpoint**.
