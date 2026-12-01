# DIGEST: workbench, drag-snap arc

Builders: read this plus your milestone section in `ARC.md`. Nothing else up front. (The previous digest, Arc C, is `old/DIGEST.ergonomics-c.md`.)

## Contract (W-124, built in M1)
- A dragged right edge, left edge or whole note snaps to the nearest of: the shown grid lines, and the anchor note's drag-start positions repeated every grid step. A whole-note move lets its start OR its end catch either kind of target. Nearest to the unsnapped position wins; a grid line wins a tie against an offset target; in a move, the start's catch wins a tie against the end's. Offset targets below 0 are skipped. Shift (`bypassSnap`) bypasses all of it. The six confirmed cases are the table in `ARC.md`.
- Offset steps: `PianoRoll` prop `snapSteps?: readonly number[]` (controller context field of the same name; non-positive steps ignored; default `[snapUnit]` of the roll). The editors always pass the SHOWN grid step: `ratioGrid?.snapSteps ?? [snapUnit]` in `NotesEditor`, `?? [gridUnit ?? autoGridSpacing]` in `RhythmRollEditor` (the roll's own fallback `adaptiveSubdivision` never exceeds 1 quarter, while the Auto grid shown can be a bar). A `P:Q` grid gives `[span / P, span / Q]` (`ratioGridSourceFor`).

## Grid lines (W-125, built in M2)
- A menu grid (`gridUnit` set) draws its own lines plus every bar line; a beat line only where it lands on a grid line; too dense: beats only if the beat is a whole multiple of the unit, else bars. Only exactly one bar takes the bar level. Auto unchanged. Corner label = `GRID_OPTIONS[].guide` (`1/2`, `1/2 3t`). `gridDensity.ts` `gridLevel`/`gridDensity`.

## Boundaries
- Shared paths, locked by the orchestrator: `src/components/PianoRoll/`, the named workbench files. Builders never take locks or edit `ARC.md`/`PROGRESS.md`, and never commit.
- No change to draw (paint) snapping, grid lines, Shift, or the Arranger.
- Group moves keep ONE delta for the group and the existing clamp (`computeGesturePreview`, the `if (current.kind === 'move')` block after the snap block).
- `PianoRoll.tsx` sits at its FOUNDATION-7 byte ceiling (75596, `scripts/check-boundaries.mjs`): any addition must trim as much elsewhere in the file.

## Key files
- `src/components/PianoRoll/pianoRollController.ts`: `hybridSnap` (~line 244), the snap block in `computeGesturePreview` (~395 to 413).
- `src/components/PianoRoll/PianoRoll.tsx`: the `snapQuarters` and `snapSteps` props (~266) and where they reach the controller (~745).
- `src/pages/composition-workbench/rhythmRollModel.ts:99`: `ratioGridSourceFor` (returns `gridLines`, `gridUnit`, `snapQuarters`, `snapSteps`).
- `src/pages/composition-workbench/components/NotesEditor.tsx:593` and `RhythmRollEditor.tsx:159`: `effectiveSnapQuarters`; the `PianoRoll` usage at `NotesEditor.tsx:1288`, `RhythmRollEditor.tsx:602`.
- Tests: `pianoRollController.test.ts`, describe "hybrid drag snap (W-124)"; Shift-drag tests in `PianoRoll.fluidity.test.tsx` (~334); edge zones in `PianoRoll.resize.test.tsx` (~85).
