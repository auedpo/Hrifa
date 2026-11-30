# PROGRESS

Orchestrator updates after every milestone step. Cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: Workbench Ergonomics Arc B (`arcs/workbench`)
- Current milestone: **M6 implemented & verified — at M6 Human Checkpoint** (Blender-Philosophy Inspector & Properties Audit live in workbench)
- State: **M5 (`M5a`–`M5d`) + M6 (`M6a` mock + M6 implementation)** complete & verified; locks on `src/ui/` & `src/theme/` released after commit.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Arc A closeout (2026-11-29) | Archived Arc A (`M1`–`M4`) + header transport & audio fixes (`566d932`, `4f8c061`, `aa17689`) to `old/`. | `typecheck`, `check:boundaries` (`1266/0`), targeted audio tests green. | All 9 M5 human decisions locked in `ARC.md`. |
| M5a (2026-11-29) | Static mock (`old/mock-object-library.html`) + scenarios (`old/SCENARIOS.object-library.md`, `b7e58c5`). | `check:boundaries` (`1266/0`). | Human confirmed: Alias gets clean icon; non-alias W-79 gets muted data-block dots icon + sibling highlight; Bitwig-style hot-swap menu added. |
| M5b (2026-11-29) | `W-121` in `DECISIONS.md`, `Alias` in `VOCABULARY.md`, `sourceObjectRef` + one-level validation + `source-object` ref slot & make-unique-on-delete (`sceneTypes.ts`, `504988c`). | `sceneTypes` 18/18, `trackMigration` 9/9, `typecheck`, `oxfmt`, `oxlint` (0/0), `check:boundaries` (`1266/0`). | Optional field preserves old projects with zero migration. |
| M5c (2026-11-29) | Alias resolution + `auditionObjectPlan` (`evaluateScene.ts`), `scene/libraryOps.ts`, duplicate rules (`sceneOps.ts`, `trackOps.ts`), 8 scenario tests + save/load round-trip (`eadb004`). | `libraryOps` 9/9, `evaluateScene` 38/38, `sceneOps` 14/14, `trackOps` 24/24, `typecheck`, `check:boundaries` (`1268/0`). | `sceneOps.ts` stayed well under `49,152 B` ceiling. |
| M5d (2026-11-29) | `ObjectsPanel` (`Library`/`All` split, live `DataBlockPreview` thumbnails, auto-promote on drag / `Duplicate as Alias`), Solid Stacked Cards alias icon + open 3-dot shared-data icon (`old/mock-link-icons.html`), right-click `Data-block ▸` & `Source object ▸` preview-card submenus (`c4ca7c0`, `c28dbb8`). | `libraryOps` 10/10, `ObjectsPanel` 1/1, `ArrangerPanel.seekLoop` 4/4, `ArrangerPanel.relations` 7/7, `typecheck`, `stylelint`, `oxfmt`, `oxlint` (0/0), `check:boundaries` (`1271/0`). | Human signed off on M5 ("looks good. lets move on"). |
| M6 (2026-11-29) | Static mock (`old/mock-inspector-blender.html`), `Kit.tsx` (`SectionGroup`, collapsible divider `Section`, `propertySplit` 38/62 `Row`), `ActionGlyphs.tsx` (`CloseIconButton`, `DragGrip`, Lucide `CopyPlus` & `Unlink`), Blender 2-tier backgrounds + flush `SegmentedControl` (`global.css`), rebased `PropertiesPanel` (+ `PropertiesModifiersSection.tsx`), `ChannelStripInspector`, `CompositionInspector`, `DeviceChainPanel`. | `check:stage` 24/24 (309/309), `ScenePanels` 26/26, `ChannelStripInspector` 1/1, `DeviceChainPanel` 1/1, `ObjectsPanel` 1/1, `CompositionSettingsPanel` 4/4, `m2a.inspectorParity` 3/3, `uiPolish.p2` 3/3, `theme` 2/2, `typecheck`, `stylelint` (0/0), `oxlint` (0/0), `check:boundaries` (`1273/0`). | Human confirmed Blender 2-tier backgrounds, horizontal-divider accordions, `Mapping` dropdown, boxed `[×]`, shared 8-dot grabber, and Lucide `CopyPlus` + `Unlink`. |
| Post-M6, unlogged (audit 2026-11-30) | Nine theme/icon/font commits after `0038c34` ran outside any arc (`96c1be3`, `11301aa`, `64d63d0`, `3f3bff8`, `aef0b7c`, `7c46b4a`, `e2165cd`, `4db43a2`, `74f3140`): `src/theme/`, `src/components/`, `harmonic-field-lab/`, `index.html`, `public/`, with no lock rows. `aef0b7c` broke `PropertiesPanel.tsx` formatting (fixed `arcs/audit-fixes` M1). Font changes recorded as AUDITFIXES-3. | - | M6 also edited `src/theme/global.css`, outside its declared shared paths; the `src/ui/`/`src/theme/` lock rows this file says were released never appear in any LOCKS.md commit. |

## Shared touches (locks taken)
- None (`src/ui/` and `src/theme/` released after M6 commit).

## Open questions for human
- M6 Human Checkpoint: inspect the live Properties panel (Object, Track, Modifiers, Data), Composition Inspector, and Device Chain in the workbench; once approved, archive Arc B.

## Next action
Pause at **M6 Human Checkpoint** for user verification of the Blender-aligned Properties, Channel Strip, Composition Inspector, and Device Chain; once approved, archive Arc B to `old/`.
