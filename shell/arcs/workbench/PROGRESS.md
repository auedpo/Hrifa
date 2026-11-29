# PROGRESS

Orchestrator updates after every milestone step. Cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: Workbench Ergonomics Arc A (`arcs/workbench`)
- Current milestone: Ready to start M1 (Global Spacebar Transport Law)
- State: Preconditions cleared (`W-114` typography sweep committed at `0f9e685`; Audio & DSP Arc 2 archived to `old/`); `0` open locks.

## C0 context scan (2026-11-29)
- **Active arcs:** `workbench` (Workbench Ergonomics Arc A); Audio & DSP Arc 2 closed & archived (`old/ARC.audio-dsp-2.md`).
- **Locks (`arcs/LOCKS.md`):** None (`0` open locks; Arc A stays inside `src/pages/composition-workbench/**`).
- **Ratchets & contracts:** `ArrangerPanel.tsx <= 63,488 B` (`63,271 B`), `sceneOps.ts <= 49,152 B` (`48,022 B`); preserve `DATA-BLOCK-CONTRACT.md`, `W-60`, `W-68`, `W-77`, `W-79`, `W-82`, `W-94`.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Pre-M1 + C0 (2026-11-29) | Committed `W-114` typography sweep (`0f9e685`, 61 files), closed & archived Audio & DSP Arc 2 (`old/ARC.audio-dsp-2.md`), initialized Arc A (`M1`–`M4`). | `typecheck` + `check:boundaries` (`1259/0`) green. | M5 held pending `W-77`/`W-68` decision; M6 deferred to Arc B rebased on `src/ui/Kit.tsx`. |

## Shared touches (locks taken)
- None.

## Open questions for human
- None for Arc A (`M1`–`M4`). (M5 `W-77`/`W-68` decision deferred to Arc B.)

## Next action
Begin **M1 (Global Spacebar Transport Law)**: wire `TransportController.toggle()` in `transportStore.ts` / `useScenePlayback.ts`, update `TransportBar.tsx` + `inputScope.ts` (`allowInInputs: true`, `ScrubNumber` yield, `keyup` guard, `Shift+Space` node preview), remove duplicate Space handler in `ArrangerPanel.tsx`, and add regression tests.
