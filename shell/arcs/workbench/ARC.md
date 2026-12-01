# ARC: Hybrid drag snap (`arcs/workbench`, topic `drag-snap`)

Rules: `shell/WORKFLOW.md`. Decision: `W-124` (human, 2026-12-01).

## Goal
A note dragged in the Notes roll or the Rhythm roll (right edge, left edge or the whole note) snaps to the nearest of two target sets: the shown grid lines, and the note's own drag-start positions repeated every grid step, like Bitwig. Today a drag snaps to grid lines only (`e4c36e2`), so off-grid material (triplets, 1/8 offsets) cannot be moved by whole steps, and a whole note can never snap by its end.

## Parameters
- Confirmed cases (W-124; 1-beat grid; "released near" = where the dragged edge would land unsnapped):

| # | Note before | Drag | Released near | Now | W-124 |
| --- | --- | --- | --- | --- | --- |
| 1 | 1/3 to 2/3 | right edge | end 1.6 | end 2 | end 1 2/3 |
| 2 | 1/3 to 2/3 | right edge | end 1.95 | end 2 | end 2 |
| 3 | 1 to 2.125 | right edge | end 3.1 | end 3 | end 3.125 |
| 4 | 1 to 2.125 | right edge | end 2.95 | end 3 | end 3 |
| 5 | 0.125 to 1.5 | whole note | start 1.1 | 1 to 2.375 | 1.125 to 2.5 |
| 6 | 0.125 to 1.5 | whole note | end 2.05 | 1 to 2.375 | 0.625 to 2 |

- Rules: the nearest target to the unsnapped position wins; Shift bypasses all snap (W-94, unchanged); offsets come from the anchor note at drag start; a group move uses the anchor note's start and end, and keeps one delta for the group (existing clamp unchanged). Left-edge resize is the mirror of the right edge (start targets only).
- Offset spacing: the plain grid uses `snapUnit`. A `P:Q` polyrhythm grid repeats offsets at both guide spacings, `span / P` and `span / Q`: `ratioGridSourceFor` (`rhythmRollModel.ts:99`) also returns those steps, and `PianoRoll` takes them as a new optional prop (default `[snapUnit]`).
- Owned paths: `arcs/workbench/`.
- Shared paths (lock rows): `src/components/PianoRoll/` (shared component, used only by the workbench), `src/pages/composition-workbench/` (no active arc; human OK 2026-12-01, `W-124`): `rhythmRollModel.ts`, `components/NotesEditor.tsx`, `components/RhythmRollEditor.tsx` and their tests; `package.json` (setup only).
- Check command: `corepack yarn check:workbench`. Setup widens it to also format-check, lint and test `src/components/PianoRoll` (today it covers only `src/pages/composition-workbench`, so a PianoRoll change would pass the gate untested).

## Non-goals
- No change to draw (paint) snapping, the grid lines shown, the Auto grid choice, or Shift.
- No change to the Arranger's clip snapping.

## Milestones
Approved by the human 2026-12-01 ("arc is approved"), including the `check:workbench` widening.

### Setup (orchestrator): done 2026-12-01
- Lock `package.json`; append ` src/components/PianoRoll` to the vitest, oxfmt and oxlint parts of `check:workbench`; run it once green; commit with `arcs/workbench/`; release the lock.

### C0: Context scan (orchestrator)
- Done in the drafting session (2026-12-01), notes in `PROGRESS.md`. Ticked with the setup commit (a tick needs a gate receipt).
- Acceptance:
  - [x] `PROGRESS.md` notes the scan result (other arcs, locks, relevant decisions and backlog)
- Human checkpoint after: no

### M1: Hybrid snap in the controller (builder)
- Scope: `src/components/PianoRoll/pianoRollController.ts` (`computeGesturePreview`, the `snapAbsolute` block near line 366), the `PianoRoll` prop for offset steps, `ratioGridSourceFor` steps, passing them through `NotesEditor.tsx:1288` and `RhythmRollEditor.tsx:602`.
- Acceptance:
  - [ ] `corepack yarn check:workbench` passes
  - [ ] `pianoRollController.test.ts` has the six W-124 cases above, each asserting the committed start and end
  - [ ] a `P:Q` case: on a 3:2 grid a note at a 1/3 guide offset moved by one 1/2 step keeps its offset
  - [ ] Shift still bypasses: a controller case with `bypassSnap` lands exactly where released, and the Shift-drag tests in `PianoRoll.fluidity.test.tsx` (around line 334) stay green
- Human checkpoint after: yes (feel: try the six cases in the Notes roll and a triplet in the Rhythm roll)

## Stop-and-ask conditions
- A case in the table cannot hold together with another (two targets equally near: ask, do not pick).
- The change needs a file outside the Scope above.
- A shared path needed is locked by another arc.

## Budget
One builder run, 100k tokens, tool-call target 50; max 2 attempts. One reviewer pass, about 40k.
