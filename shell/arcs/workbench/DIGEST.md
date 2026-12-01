# DIGEST: workbench, drag-snap arc

Builders: read this plus your milestone section in `ARC.md`. Nothing else up front. (The previous digest, Arc C, is `old/DIGEST.ergonomics-c.md`.)

## Contract (W-124)
- A dragged right edge, left edge or whole note snaps to the nearest of: the shown grid lines, and the anchor note's drag-start positions repeated every grid step. A whole-note move lets its start OR its end catch either kind of target. Nearest to the unsnapped position wins. Shift (`bypassSnap`) bypasses all of it. The six confirmed cases are the table in `ARC.md`.
- Offset steps: `[snapUnit]` for the Auto and fixed grids; `[span / P, span / Q]` for a `P:Q` polyrhythm grid (`ratioGridSourceFor`).

## Boundaries
- Shared paths, locked by the orchestrator: `src/components/PianoRoll/`, the named workbench files. Builders never take locks or edit `ARC.md`/`PROGRESS.md`, and never commit.
- No change to draw (paint) snapping, grid lines, Shift, or the Arranger.
- Group moves keep ONE delta for the group and the existing clamp (`computeGesturePreview`, the `if (current.kind === 'move')` block after the snap block).

## Key files
- `src/components/PianoRoll/pianoRollController.ts`: `snapTime` (~line 224), `computeGesturePreview` (~244); the snap block to replace is the `snapAbsolute` one (~366 to 380).
- `src/components/PianoRoll/PianoRoll.tsx`: the `snapQuarters` prop (line 266) and where it reaches the controller (~745).
- `src/pages/composition-workbench/rhythmRollModel.ts:99`: `ratioGridSourceFor` (returns `gridLines`, `gridUnit`, `snapQuarters`; `span`, `ratio.numerator` = P, `ratio.denominator` = Q).
- `src/pages/composition-workbench/components/NotesEditor.tsx:593` and `RhythmRollEditor.tsx:159`: `effectiveSnapQuarters`; the `PianoRoll` usage at `NotesEditor.tsx:1288`, `RhythmRollEditor.tsx:602`.
- Tests: `src/components/PianoRoll/pianoRollController.test.ts` (`BASE_CTX` at line 19, `snapUnit: 1`); Shift-drag tests in `PianoRoll.fluidity.test.tsx` (~334).
