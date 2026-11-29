# PROGRESS

Orchestrator updates after every milestone step. Cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: Workbench Ergonomics Arc A (`arcs/workbench`)
- Current milestone: M4 complete — Arc A ready for final Human Checkpoint & sign-off
- State: All 4 Arc A milestones (`M1`–`M4`) implemented, verified, and committed (`8c2a239`, `abeeb2b`, `b5cfe94`, `9372261`, M4); `0` open locks.

## C0 context scan (2026-11-29)
- **Active arcs:** `workbench` (Workbench Ergonomics Arc A); Audio & DSP Arc 2 closed & archived (`old/ARC.audio-dsp-2.md`).
- **Locks (`arcs/LOCKS.md`):** None (`0` open locks; Arc A stays inside `src/pages/composition-workbench/**`).
- **Ratchets & contracts:** `ArrangerPanel.tsx <= 63,488 B` (`63,271 B`), `sceneOps.ts <= 49,152 B` (`48,022 B`); preserve `DATA-BLOCK-CONTRACT.md`, `W-60`, `W-68`, `W-77`, `W-79`, `W-82`, `W-94`.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Pre-M1 + C0 (2026-11-29) | Committed `W-114` typography sweep (`0f9e685`, 61 files), closed & archived Audio & DSP Arc 2 (`old/ARC.audio-dsp-2.md`), initialized Arc A (`M1`–`M4`). | `typecheck` + `check:boundaries` (`1259/0`) green. | M5 held pending `W-77`/`W-68` decision; M6 deferred to Arc B rebased on `src/ui/Kit.tsx`. |
| M1 (2026-11-29) | Global Spacebar transport (`transportStore.registerToggle`, `shouldYieldSpaceToControl`, `keyup` guard, `Shift+Space` node preview, removed Arranger duplicate). | `ArrangerPanel.seekLoop` 4/4, `typecheck`, `oxfmt`, `oxlint` (0 errors), `check:boundaries` (`1259/0`). | `ArrangerPanel.tsx` shrunk by 17 lines. |
| M2 (2026-11-29) | Pre-modifier Notes window (`notesWindow.ts`), `cycleLengthQ`, `arrangerLoopSeams.ts` + `ArrangerLoopOverlay.tsx`, `objectCreationOps.ts` (`Fit to data` + `Alt`-skip link) + visual polish (`b5cfe94`). | `notesWindow` 8/8, `evaluateScene` 38/38, `typecheck`, `oxfmt`, `oxlint` (0/0), `stylelint`, `check:boundaries` (`1264/0`). | M2 Human Checkpoint passed. |
| M3 (2026-11-29) | One-step creation (`objectCreationOps.ts`, `arrangerCreation.ts`, Arranger double-click & Desk drop, Outliner `Add Notes`/`Add Rhythm`, Properties `New ▾` on Empty). | `objectCreationOps` 5/5, `typecheck`, `oxfmt`, `oxlint` (0/0), `check:boundaries` (`1266/0`). | `ArrangerPanel.tsx` & `sceneOps.ts` both under ceiling. |
| M4 (2026-11-29) | Rhythm editor row-sort stability (`rhythmPacketEdits.ts`, `rhythmRollModel.ts`), stable pitch-by-slot, `onResizeNotes`/`onResizeNotesStart` + Pencil duration wiring (`RhythmRollEditor.tsx`). | `rhythmPacketEdits` 4/4, `rhythmRollModel` 8/8, `typecheck`, `oxfmt`, `oxlint` (0/0), `check:boundaries` (`1266/0`). | Arc A complete; at M4 Human Checkpoint. |

## Shared touches (locks taken)
- None.

## Open questions for human
- None for Arc A (`M1`–`M4`). (M5 `W-77`/`W-68` decision deferred to Arc B.)

## Next action
Pause at **M4 Human Checkpoint** for user verification of M3 one-step creation and M4 Rhythm editor fixes; once approved, close Arc A and start **Arc B (M5a static mock & scenarios for Object Library & Linked Aliases → M6 Blender Inspector Audit)**.
