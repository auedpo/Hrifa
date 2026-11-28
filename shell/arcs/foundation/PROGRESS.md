# PROGRESS

## Status
- Arc: foundation (`arcs/foundation`)
- Current milestone: M1 done -> ready for M2 planner review
- State: M1 verified & committed (awaiting M2 plan)

## C0 Scan Result (2026-11-28)
- `arcs/LOCKS.md`: 0 active locks at start; `workbench` M4 closed; `stage` finished; `pitch-output` paused; `affine-focus`, `interval-placement`, `ratio-rhythm` awaiting human.
- Cross-page import noted: `pages/scale-explorer/*` imports `pages/composition-workbench/audio/*` (targeted in M5).

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| M0 | Done (`a30fcc3`) | `check:foundation` 1 file / 2 tests | Created `arcs/foundation/`, registered `FOUNDATION-1`, added `check:foundation` |
| M1 | Done | `check:foundation` 6 files / 19 tests | Built `src/lib/core/*` (pure TS + isolated `react.ts`) and `oxlint` pure-TS/no-any/no-! rules |

## Shared touches (locks taken)
- `package.json`: taken 2026-11-28, released 2026-11-28 (`a30fcc3`, M0 `check:foundation`).
- `oxlint.config.mjs`: taken 2026-11-28, released 2026-11-28 (`FOUNDATION-1`, pure-TS + no-any/no-non-null overrides).

## Open questions for human
- None.

## Next action
Plan and execute M2: migrate 60fps hot paths (`Playhead.tsx`, `VuGainPill.tsx`, and workbench RAF consumers) onto `subscribeFrame` + imperative DOM ref writes.
