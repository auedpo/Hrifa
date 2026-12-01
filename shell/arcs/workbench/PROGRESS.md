# PROGRESS: Hybrid drag snap

## Status
- Arc: workbench, topic `drag-snap` (`arcs/workbench`)
- Current milestone: all done (Setup, C0, M1, M2)
- State: arc COMPLETE 2026-12-01; archived to `old/`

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
| M2 (2026-12-01) | grid lines follow the chosen grid (W-125), `1/2 3t` label; human: "looks great" | gate green: 215 files, 2760 passed, 1 skipped (receipt `565fffe2`) | orchestrator look slice; reviewer 49k/7 found 1/1-in-2/4 missing bar lines (fixed); gate flake in `history.page.test.tsx` (500 ms burst window under load) fixed with a frozen `Date`, human OK |

## Shared touches (locks taken)
- `package.json` (setup, released); `src/components/PianoRoll/`, `rhythmRollModel.ts`, `NotesEditor.tsx`, `RhythmRollEditor.tsx` (M1, released after its commit); the same plus `noteEditorPreferences.ts`, `history.page.test.tsx` (M2, released after its commit)

## Open questions for human
- none

## Next action
None: arc complete. Open follow-up: `[workbench] Tuplet grids (5t, 7t)` in `BACKLOG.md`.
