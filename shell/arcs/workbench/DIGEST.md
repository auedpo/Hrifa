# DIGEST — Workbench Ergonomics Arc A

## Current Status
- **Arc:** Workbench Ergonomics Arc A (`arcs/workbench`, `M1`–`M4`). Predecessor Audio & DSP Arc 2 closed & archived in `old/`.
- **Baseline:** `0f9e685` (`W-114` committed), `typecheck` + `check:boundaries` (`1259/0`) green, `0` open locks.

## Active Contracts & Hard Limits
- **File-size ratchets (`scripts/check-boundaries.mjs`):**
  - `ArrangerPanel.tsx <= 63,488 B` (currently `63,271 B` — never grow; extract to `scene/arrangerLoopSeams.ts`, `scene/arrangerCreation.ts`, `components/ArrangerLoopOverlay.tsx`).
  - `sceneOps.ts <= 49,152 B` (currently `48,022 B` — never grow; put new ops in `scene/objectCreationOps.ts`).
- **Keyboard router (`src/lib/commands/router.ts`):** `isEditableTarget` runs before `binding.when` unless `allowInInputs: true`. `ScrubNumber` (`src/ui/Kit.tsx:730`) and `PositionScrub` use `Space` to enter typing mode (`UI-RULES.md` §3).
- **Data-block & Scene contracts:**
  - `DATA-BLOCK-CONTRACT.md` + `W-60` + `W-94`: `rhythm` is `sequence` (`list | duration` / `rhythmPattern`); multi-voice rhythms live in `events | note` (`NotesEditor` Rhythm mode).
  - `W-77` / `W-82` / `W-79` / `W-68`: Object = one placement; `duplicateObjectLinked` shares data-block only; Desk shows packet blocks only (M5 parked for Arc B).
- **Shared boundaries:** Arc A does NOT edit `src/ui/` or `src/components/` (`0` locks).

## Key File Map
- M1 Spacebar: `audio/transportStore.ts`, `scene/useScenePlayback.ts`, `inputScope.ts`, `components/TransportBar.tsx`, `components/ArrangerPanel.tsx`.
- M2 Window/Loop/Fit: `scene/notesWindow.ts` (new), `scene/evaluateScene.ts`, `dataBlocks/types/notes.ts`, `scene/arrangerLoopSeams.ts` (new), `components/ArrangerLoopOverlay.tsx` (new), `scene/objectCreationOps.ts` (new), `components/DataBlockMenu.tsx`, `components/PropertiesPanel.tsx`.
- M3 Creation: `scene/objectCreationOps.ts`, `scene/arrangerCreation.ts` (new), `components/ArrangerPanel.tsx`, `components/DeskView.tsx`, `components/OutlinerPanel.tsx`, `components/PropertiesPanel.tsx`.
- M4 Rhythm: `rhythmPacketEdits.ts`, `rhythmRollModel.ts`, `components/RhythmRollEditor.tsx`.
