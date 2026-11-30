# ARC: Workbench Ergonomics Arc A (workbench)

## Goal
Deliver four contract-safe daily-workflow fixes in the Composition Workbench without breaking stored schemas, `DATA-BLOCK-CONTRACT.md`, `W-60`/`W-94`, or `check:boundaries` file-size ratchets: global Spacebar transport law, pre-modifier Notes data-block length/loop inheritance + Arranger loop visual guide + Fit-to-data, one-step Object + Data-block creation, and Rhythm editor row-stability + resize wiring.

## Parameters
- **Workstream & prefix:** `arcs/workbench/`, `DECISIONS.md` prefix `W-`.
- **Owned paths:** `src/pages/composition-workbench/**`, `arcs/workbench/`.
- **Shared paths:** None planned in Arc A (`src/ui/` and `src/components/PianoRoll/` stay untouched; `0` locks needed).
- **Check command:** `npm run typecheck && npm run check:boundaries` + targeted `vitest` per edit; `corepack yarn check:workbench` (or `npm run` equivalent) once per milestone before commit.
- **File-size ratchets (hard rule):** Never grow `ArrangerPanel.tsx` (`63,271 / 63,488 B`) or `sceneOps.ts` (`48,022 / 49,152 B`). Extract new logic into `scene/notesWindow.ts`, `scene/arrangerLoopSeams.ts`, `scene/objectCreationOps.ts`, `scene/arrangerCreation.ts`, and `components/ArrangerLoopOverlay.tsx`.
- **Concurrency:** Same checkout/branch; path-scoped `git add` / `git commit -- <paths>` only.

## Preconditions
- Audio & DSP Arc 2 checkpoints passed and archived to `old/ARC.audio-dsp-2.md`, `old/PROGRESS.audio-dsp-2.md`, `old/HANDOFF.dsp-arc-2.md`.
- `W-114` typography sweep committed (`0f9e685`), `0` open locks in `arcs/LOCKS.md`, `typecheck` and `check:boundaries` (`1259` files, `0` violations) green.

## Milestones

### C0: Context scan — **done**
- Verified `shell/ARCHITECTURE.md`, `DECISIONS.md` (`W-60`, `W-68`, `W-77`, `W-79`, `W-82`, `W-94`, `W-114`–`W-120`), `arcs/LOCKS.md` (`0` locks), `DATA-BLOCK-CONTRACT.md`, `router.ts`, `transportStore.ts`, and `check-boundaries.mjs` ceilings.

### M1: Global Spacebar Transport Law — **done**
- Unified global `Space` in `TransportBar` + `transportStore.registerToggle` + `shouldYieldSpaceToControl` (`allowInInputs: true`, `ScrubNumber` yield, `keyup` guard, `Shift+Space` node preview); removed duplicate handler from `ArrangerPanel.tsx`.

### M2: Data-Block Length & Loop Inheritance + Arranger Loop Guide + Fit-to-Data — **done**
- Added `scene/notesWindow.ts` (pre-modifier source-only windowing when `metadata.notes` is stored, silent empty windows, unaligned phrases preserved), `cycleLengthQ` on `ObjectRealization`, `arrangerLoopSeams.ts` + `ArrangerLoopOverlay.tsx` (gradient + dashed seams), `objectCreationOps.ts` (`defaultDurationOfBlock`, `fitObjectToData`, `setPrimaryDataWithFit`), `Alt`-skip in `DataBlockMenu`, and **Fit to data** in Properties & Arranger context menu.
- **Human checkpoint:** awaiting visual check of Arranger loop gradient/seams & Fit-to-data feel.

### M3: Streamlined Object + Data-Block Creation — **done**
- Added `addPopulatedObject`, `createAndLinkDataBlock`, and `dropDataBlockOnTrack` (`scene/objectCreationOps.ts`), `buildLaneCreationHandlers` + `DESK_DATABLOCK_DRAG_MIME` (`scene/arrangerCreation.ts`), Arranger double-click & Desk drag-and-drop, Outliner `Add Notes`/`Add Rhythm`, and Properties `New ▾` on Empty.

### M4: Contract-Safe Rhythm Editor Fixes — **done**
- Fixed row-jumping sort in `rhythmPacketEdits.ts` and `rhythmRollModel.ts` (sort after filling empty slots), fixed pitch-by-insertion-index (assign by final sorted index), wired `onResizeNotes` / `onResizeNotesStart` + Pencil duration in `RhythmRollEditor.tsx` (preserving `list | duration`, `W-60`, `W-94`, `DATA-BLOCK-CONTRACT.md`).
- **Human checkpoint:** awaiting final Arc A sign-off before transitioning to Arc B (M5 Object Library & Linked Aliases → M6 Blender Inspector Audit).
- **Audit 2026-11-30:** Arc A was archived (`b7e58c5`) with no recorded sign-off for M2 (this file says "awaiting", PROGRESS says "passed") or M4; M3 and M4 were committed 4 and 2 minutes apart with no `check:workbench` run recorded. M4 lost resized Rhythm hits on the next edit (fixed `arcs/audit-fixes` M2). The Space/Shift+Space law, fit-to-data on pick and the header transport consolidation had no W- rows (recorded as AUDITFIXES-4..6).

## Follow-Up (Arc B — Confirmed Design)
- **M5 (Object Library & Linked Aliases — confirmed 2026-11-29):** Dedicated `objects` dock panel (`W-68` untouched), project-wide library Objects (`trackRef: null`, `parentRef: null`, in no collection), one-level `sourceObjectRef` Aliases (`W-` decision row superseding `W-77`/`W-82` for aliases, `"Alias"` in `VOCABULARY.md`), `scene/libraryOps.ts`, `components/ObjectsPanel.tsx`, make-unique-on-delete, `M5a`–`M5d`.
- **M6 (After M5 + `src/ui/` lock):** Blender-philosophy Inspector & Properties audit rebased on `src/ui/Kit.tsx`'s existing `Row` and `Section` (static HTML mock first; restyles Properties once after M5).

## Stop-and-ask conditions
- Any edit would exceed `ArrangerPanel.tsx` (`63,488 B`) or `sceneOps.ts` (`49,152 B`), touch `src/ui/` or `src/components/`, or break `W-60`/`W-77`/`W-94`.
