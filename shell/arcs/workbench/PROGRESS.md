# PROGRESS: Hybrid drag snap

## Status
- Arc: workbench, topic `drag-snap` (`arcs/workbench`)
- Current milestone: M1 done; M2 (grid lines follow the chosen grid) proposed, awaiting the human's OK on its table
- State: M1 committed; the human accepted the feel at the checkpoint

## C0 scan (2026-12-01, drafting session)
- Other arcs: none active. Closed and archived 2026-12-01: context-split, audit-fixes, affine-focus, ci-green. Paused: pitch-output (no locks), interval-placement (M3 layout question), ratio-rhythm (open questions). None touches `src/components/PianoRoll/` or the rolls.
- Locks: `arcs/LOCKS.md` empty.
- Decisions: W-124 (this arc's rule, `268e875`); W-94 (polyrhythm `snapQuarters`, Shift bypass); W-123 (a drawn Rhythm hit keeps its length: unaffected, it is about drawing, not dragging). The grid-lines-only drag snap came from `e4c36e2` (no row; superseded by W-124).
- Consumers: `PianoRoll` is imported only inside `src/pages/composition-workbench/`, so `check:workbench` (widened in Setup) covers every consumer.
- Backlog: `[workbench] Hybrid drag snap (W-124)` is this arc.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Draft (2026-12-01) | `ARC.md` drafted and approved | - | W-124 `268e875` |
| Setup + C0 (2026-12-01) | `check:workbench` now also covers `src/components/PianoRoll` | gate green: 215 files, 2744 passed, 1 skipped (receipt `2c8a3610`) | PianoRoll format/lint clean, no exposed debt |
| M1 (2026-12-01) | hybrid drag snap (W-124) built; human: "looks and works great" | gate green: 215 files, 2753 passed, 1 skipped (receipt `7df79af6`) | builder 87k/31 calls (fresh); reviewer 47k/10; orchestrator fixed the old edge-zone test (case 3), trimmed `PianoRoll.tsx` under its byte ceiling, and passed the shown Auto grid step |

## Shared touches (locks taken)
- `package.json` (setup, released); `src/components/PianoRoll/`, `rhythmRollModel.ts`, `NotesEditor.tsx`, `RhythmRollEditor.tsx` (M1, released after its commit)

## Open questions for human
- none

## Next action
The human reported grid lines mixing: a menu grid finer than a beat also draws beat lines (1/4 triplet), and a grid coarser than a beat is not drawn at all (1/2, 1/1, 1/2 triplet show beat lines), in `gridDensity.ts` `gridLevel`/`gridDensity`. A proposed table (menu grid: its lines plus bar lines, beats only where they land on one; menu-name corner label; Auto, polyrhythm and Arranger unchanged) awaits the human's OK; then add M2 to `ARC.md` and a `DECISIONS.md` row, retake the locks and build it as a thin look slice by the orchestrator.
