# ARC: Workbench Ergonomics Arc B — Object Library, Aliases & Inspector Audit (workbench)

## Goal
Deliver **M5 (Object Library & Linked Aliases)** — project-wide library Objects in a dedicated `objects` dock panel with one-level `sourceObjectRef` linked Aliases, confirmed share/keep semantics, and make-unique-on-delete — followed by **M6 (Blender-Philosophy Inspector & Properties Audit)** rebased on `src/ui/Kit.tsx`'s existing `Row` and `Section`.

## Parameters
- **Workstream & prefix:** `arcs/workbench/`, `DECISIONS.md` prefix `W-`.
- **Owned paths:** `src/pages/composition-workbench/**`, `arcs/workbench/`.
- **Shared paths:**
  - M5: None (`src/ui/` and `src/components/` stay untouched; `0` locks needed).
  - M6: `src/ui/` (must take a lock in `arcs/LOCKS.md` before editing `Kit.tsx`, run `check:stage` + `check:workbench`, commit, then release lock).
- **Check command:** `npm run typecheck && npm run check:boundaries` + targeted `vitest` per edit; full `check:workbench` gate per milestone.
- **File-size ratchets (hard rule):** Never grow `components/ArrangerPanel.tsx` (`63,488 B` ceiling) or `scene/sceneOps.ts` (`49,152 B` ceiling). Put M5 operations in new `scene/libraryOps.ts`, Arranger drop & menu items in a new helper/hook file, and the panel in new `components/ObjectsPanel.tsx`.
- **Concurrency:** Same checkout/branch; path-scoped `git add` / `git commit -- <paths>` only.

## Preconditions
- Workbench Ergonomics Arc A (`M1`–`M4`) + header transport single source of truth + audio playback fixes (`566d932`, `4f8c061`, `aa17689`) committed and archived in `old/ARC.ergonomics-a.md`, `old/PROGRESS.ergonomics-a.md`.
- All 9 M5 human design decisions confirmed (2026-11-29; do not re-open or re-propose alternatives).
- `arcs/LOCKS.md` has `0` open locks; `typecheck` and `check:boundaries` (`1266/0`) green.

## Confirmed M5 Human Decisions (2026-11-29)
1. **Library Object** = ordinary `ObjectData` with `trackRef: null`, `parentRef: null`, in no collection's `memberRefs`. Project-wide, not per scene; survives load (`migrateTracks` only claims trackless objects listed by a collection) and never plays (evaluator walks scene root only).
2. **Own dock panel:** `OBJECTS_PANEL = 'objects'` in `layout/workbenchWorkspaces.ts` (`WORKBENCH_PANEL_IDS` + default workspace next to `desk`) and `layout/workbenchPanels.tsx`. Desk (`W-68`) stays packet-only; NOT a tab or filter inside Desk.
3. **Drag from Objects panel onto Arranger lane** = linked **Alias** (Bitwig clip aliases / FL pattern clips). **Alt-drag** = independent copy.
4. **Alias storage:** optional `sourceObjectRef?: Ref | null` on `ObjectData`. One level only (source must be a library Object, never another alias; validated in `sceneTypes.ts`, no chains/cycles).
5. **Share/keep table:**
   - **Shared from source:** `primaryDataRef`, `modifiers`, `registerSpan`, `registerMapping`, `mapping`, future object automation.
   - **Per alias:** `trackRef`, `parentRef`, `lane`, `timeSpan.start`, `timeSpan.duration`, `contentOffset`, `mute`.
   - Library Object's duration is default on drop; **Fit to source** resets one alias's duration.
6. **Operations:** **Make Unique** (copy shared fields, clear `sourceObjectRef`); **Add to Library** (new library Object takes shared fields, placed Object becomes its first alias); **Duplicate** of an alias = another alias of same source; **Deleting a library Object with aliases** makes each alias unique first so timeline stays intact.
7. **Editing:** Double-click Arranger block or Objects card opens data-block editor (unchanged). Selecting shows Properties → Object/Modifiers tabs. Aliases show top strip `"Shared Object · N uses · Make Unique"`; shared fields edit the source, per-alias fields edit only that alias. Trackless library Objects hide Track tab/path segment.
8. **Alias marker** on Arranger blocks (and Outliner rows), distinct from `W-79`'s shared-data badge.
9. **Vocabulary & Decision:** Add `"Alias"` to `VOCABULARY.md` (Bitwig authority per `UI-RULES.md`); add `DECISIONS.md` (`W-`) row recording the decision and superseding `W-77`/`W-82` "Object = one placement" for aliases.

## Milestones

### M5a: Object Library & Aliases static mock + scenarios — **done**
- `arcs/workbench/old/mock-object-library.html`: Objects panel cards, Alias marker vs W-79 shared-data badge, Properties shared strip & trackless view (`b7e58c5`).
- `arcs/workbench/old/SCENARIOS.object-library.md`: 8 behavioral scenarios + consumer table (human-confirmed 2026-11-29: Alias takes clean chain-link icon, non-alias W-79 takes muted data-block dots icon + sibling highlight, Bitwig hot-swap context menu).

### M5b: Schema, validation & ref slots — **done**
- Added `W-121` in `DECISIONS.md` and `Alias` / `Objects panel` in `VOCABULARY.md`.
- Added optional `sourceObjectRef?: Ref | null` on `ObjectData`, one-level validation (`validateAliasLink`, `isLibraryObject`, `resolvedObjectFields`), and hand-written `source-object` slot in `refs`/`mapRefs`/`onRefDeleted` (make-unique-on-delete) in `scene/sceneTypes.ts` (`504988c`).

### M5c: Evaluator, `libraryOps.ts` & duplicate rules — **done**
- Resolved shared fields from `sourceObjectRef` in `scene/evaluateScene.ts` (sharing cycle cache across aliases) and exported `auditionObjectPlan`.
- Created `scene/libraryOps.ts` (`addLibraryObject`, `addToLibrary`, `placeAlias`, `placeCopy`, `makeUnique`, `fitToSource`, `setAliasSource`).
- Preserved aliases across `copyObject`, `duplicateObject`, `duplicateObjectLinked` (`sceneOps.ts`), and `duplicateTrack` (`trackOps.ts`).
- Verified all 8 M5a scenarios + `projects.ts` save/load round-trip in `scene/libraryOps.test.ts` (`eadb004`).

### M5d: UI (`ObjectsPanel`, Arranger drop/menus, Alias marker, Properties strip) — **done (Human checkpoint)**
- Added `components/ObjectsPanel.tsx` + registered `OBJECTS_PANEL = 'objects'` in `layout/workbenchWorkspaces.ts` (beside `desk`) & `layout/workbenchPanels.tsx`.
- Added `LIBRARY_OBJECT_DRAG_MIME` drop (`placeAlias` / `Alt` `placeCopy`) in `scene/arrangerCreation.ts`, Alias chain-link & muted W-79 data-dots badges + Bitwig hot-swap context menu in `components/ArrangerTrackHeader.tsx`, Outliner alias marker in `scene/outlinerRows.ts` & `components/OutlinerPanel.tsx`, and Properties shared strip + source/alias routing + trackless view in `components/PropertiesPanel.tsx` + `components/PropertiesObjectExtras.tsx`.

### M6: Blender-Philosophy Inspector & Properties Audit — **done (Human checkpoint)**
- Approved static mock (`arcs/workbench/old/mock-inspector-blender.html`).
- Extended `src/ui/Kit.tsx` (`SectionGroup`, collapsible horizontal-divider `Section` with Ctrl+click solo-accordion, opt-in `propertySplit` 38/62 right-aligned `Row`, uniform UI-font (`var(--mantine-font-family)`; Figtree at the time, IBM Plex Sans since `74f3140`) + `tabular-nums` `ScrubNumber` with `line-height: 1.3`), added `src/ui/ActionGlyphs.tsx` (`CloseIconButton`, shared 8-dot `DragGrip` vertical/horizontal, Lucide `DuplicateCopyIcon`, Lucide `UnlinkIcon`), and aligned `src/theme/global.css` to Blender's 2-tier interaction backgrounds + flush joined `SegmentedControl`.
- Rebased `PropertiesPanel` (+ extracted `PropertiesModifiersSection.tsx`), `PropertiesObjectExtras`, `ChannelStripInspector`, `CompositionInspector`, and `DeviceChainPanel`.

## Stop-and-ask conditions
- Any edit would exceed `ArrangerPanel.tsx` (`63,488 B`) or `sceneOps.ts` (`49,152 B`), break `W-68` (Desk packet-only), or touch `src/ui/` before M6 lock.
