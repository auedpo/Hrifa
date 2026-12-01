# PROGRESS: Hybrid drag snap

## Status
- Arc: workbench, topic `drag-snap` (`arcs/workbench`)
- Current milestone: Setup (not started)
- State: `ARC.md` approved by the human 2026-12-01 ("arc is approved"); handed off for a fresh session (`HANDOFF.md`)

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

## Shared touches (locks taken)
- none yet

## Open questions for human
- none

## Next action
Fresh session started in `shell/`, read `shell/WORKFLOW.md`, then `arcs/workbench/HANDOFF.md` and do its steps in order: Setup, then launch the M1 builder with the brief there.
