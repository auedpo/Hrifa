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

### M1: Global Spacebar Transport Law
- **Scope:** `audio/transportStore.ts`, `scene/useScenePlayback.ts`, `inputScope.ts`, `components/TransportBar.tsx`, `components/ArrangerPanel.tsx`, tests.
- **Work:**
  - Add `toggle()` to `TransportController` (`transportStore.registerController` + `requestToggle()`), keeping a controller registered even if Arranger is closed.
  - Update `workbench.transport.toggle` (`Space`) with `allowInInputs: true` and `when: !shouldYieldSpaceToControl(target)` (reusing `isTyping`/`hasOpenOverlay`, yielding ONLY to text inputs, open overlays, and `ScrubNumber`/`PositionScrub` per `UI-RULES.md` §3).
  - Guard `Space` `keyup` when `keydown` was consumed so focused `<button>`s (Mute, Solo, FX, Loop) never toggle on release.
  - Move node preview shortcut to `Shift+Space`, update tooltips, and remove Arranger's duplicate local `Space` handler (net-negative bytes in `ArrangerPanel.tsx`).
- **Acceptance:**
  - [ ] Clicking Mute/Solo/Switch/FX/Loop then pressing `Space` toggles Arranger playback without toggling the button; `ScrubNumber` Space-to-type and text inputs still work; `ArrangerPanel.seekLoop.test.tsx` + new regression tests pass.
- **Human checkpoint after:** no

### M2: Data-Block Length & Loop Inheritance + Arranger Loop Guide + Fit-to-Data
- **Scope:** `scene/notesWindow.ts` (new), `scene/evaluateScene.ts`, `dataBlocks/types/notes.ts`, `scene/arrangerLoopSeams.ts` (new), `components/ArrangerLoopOverlay.tsx` (new), `components/ArrangerPanel.tsx`, `components/ArrangerPanel.module.css`, `scene/objectCreationOps.ts` (new), `components/DataBlockMenu.tsx`, `components/PropertiesPanel.tsx`, tests.
- **Work:**
  - Apply Notes window (`loopStart..loopEnd` when `loopOn`, else `start..length`) in `notesWindow.ts` **before** modifiers, to the source block ONLY, and ONLY when `packet.metadata?.notes != null` (un-propertied/legacy phrases stay unrounded; empty windows return a silent cycle of `winEnd - winStart` without throwing).
  - Expose `cycleLengthQ` on `ObjectRealization`; render subtle left-to-right per-iteration gradient + subtle vertical dashed seam lines on looping Arranger objects via `arrangerLoopSeams.ts` + `ArrangerLoopOverlay.tsx`.
  - Add `defaultDurationOfBlock`, `fitObjectToData`, and `setPrimaryDataWithFit` in `objectCreationOps.ts`; auto-resize Object on link (`Alt`-click skips) + **Fit to data** button beside `Duration` in Object Properties and Arranger object context menu.
- **Acceptance:**
  - [ ] All 7 scenario-table cases in `evaluateScene.test.ts` pass (including unaligned 5-qn phrase, pre-modifier ×2 stretch, and empty window); `check:boundaries` stays at `0` violations.
- **Human checkpoint after:** yes (visual check of Arranger loop gradient/seams & Fit-to-data feel)

### M3: Streamlined Object + Data-Block Creation
- **Scope:** `scene/objectCreationOps.ts`, `scene/arrangerCreation.ts` (new), `components/ArrangerPanel.tsx`, `components/DeskView.tsx`, `components/OutlinerPanel.tsx`, `components/PropertiesPanel.tsx`, tests.
- **Work:**
  - `addPopulatedObject` (`'notes' | 'rhythm'`) in `objectCreationOps.ts` (atomic single undo step).
  - Double-click empty Arranger track lane → creates populated Notes object at snapped grid/bar and opens it.
  - Outliner toolbar: add `Add Notes` (and `Add Rhythm`) alongside `Add Empty`.
  - Properties Data `IdRow`: keep `+` as duplicate/make-single-user when linked; when Empty (`!primary`), show compact `New ▾` menu (`New Notes`, `New Rhythm`).
  - Desk → Arranger drag-and-drop with dedicated MIME `application/x-hrifa-datablock-id` (auto-sized unless `Alt` held).
- **Acceptance:**
  - [ ] Unit + UI tests pass; `ArrangerPanel.tsx <= 63,488 B` and `sceneOps.ts <= 49,152 B`.
- **Human checkpoint after:** no

### M4: Contract-Safe Rhythm Editor Fixes
- **Scope:** `rhythmPacketEdits.ts`, `rhythmRollModel.ts`, `components/RhythmRollEditor.tsx`, tests.
- **Work:**
  - Fix row-jumping bug in both `rhythmPacketToRoll` and `buildRhythmRollRows` (NotesEditor Rhythm mode) by sorting after filling default empty slots.
  - Fix pitch-by-insertion-index in `rhythmPacketEdits.ts` so a lane's pitch stays stable on first hit and in `Convert to Notes`.
  - Wire `PianoRoll`'s existing `onResizeNotes` / `onResizeNotesStart` in `RhythmRollEditor.tsx` (no `PianoRoll` edits/lock) and clarify `Convert to Notes` → Notes Rhythm mode for multi-voice polyrhythms (preserving `DATA-BLOCK-CONTRACT.md`, `W-60`, `W-94`).
- **Acceptance:**
  - [ ] `rhythmRollModel.test.ts` + `rhythmPacketEdits.test.ts` + `check:workbench` + `check:boundaries` (`0`) pass.
- **Human checkpoint after:** yes (test Rhythm editor feel + Arc A sign-off)

## Follow-Up (Arc B — Confirmed Design)
- **M5 (Object Library & Linked Aliases — confirmed 2026-11-29):** Dedicated `objects` dock panel (`W-68` untouched), project-wide library Objects (`trackRef: null`, `parentRef: null`, in no collection), one-level `sourceObjectRef` Aliases (`W-` decision row superseding `W-77`/`W-82` for aliases, `"Alias"` in `VOCABULARY.md`), `scene/libraryOps.ts`, `components/ObjectsPanel.tsx`, make-unique-on-delete, `M5a`–`M5d`.
- **M6 (After M5 + `src/ui/` lock):** Blender-philosophy Inspector & Properties audit rebased on `src/ui/Kit.tsx`'s existing `Row` and `Section` (static HTML mock first; restyles Properties once after M5).

## Stop-and-ask conditions
- Any edit would exceed `ArrangerPanel.tsx` (`63,488 B`) or `sceneOps.ts` (`49,152 B`), touch `src/ui/` or `src/components/`, or break `W-60`/`W-77`/`W-94`.
