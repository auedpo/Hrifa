# PROGRESS

## Status
- Arc: foundation (`arcs/foundation`)
- Current milestone: M2 done -> ready for M3 planner review
- State: M2 verified & ready to commit (awaiting M3 plan)

## C0 Scan Result (2026-11-28)
- `arcs/LOCKS.md`: 0 active locks at start; `workbench` M4 closed; `stage` finished; `pitch-output` paused; `affine-focus`, `interval-placement`, `ratio-rhythm` awaiting human.
- Cross-page import noted: `pages/scale-explorer/*` imports `pages/composition-workbench/audio/*` (targeted in M5).

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| M0 | Done (`a30fcc3`) | `check:foundation` 1 file / 2 tests | Created `arcs/foundation/`, registered `FOUNDATION-1`, added `check:foundation` |
| M1 | Done (`5235b57`) | `check:foundation` 6 files / 19 tests | Built `src/lib/core/*` (pure TS + isolated `react.ts`) and `oxlint` pure-TS/no-any/no-! rules |
| M2 | Done | `check:foundation` 6/19; workbench 5/52; `tsc` 0 | Migrated 7 hot paths onto `subscribeFrame` (`FOUNDATION-2`); `MelodicizationNode`/`MixerNode` deferred (dirty tree); `check:workbench` blocked only at `oxfmt` on 8 untouched dirty files |

## Shared touches (locks taken)
- `package.json`: taken 2026-11-28, released 2026-11-28 (`a30fcc3`, M0 `check:foundation`).
- `oxlint.config.mjs`: taken 2026-11-28, released 2026-11-28 (`5235b57` / `ab72dc7`, `FOUNDATION-1`).
- `src/pages/composition-workbench/`: taken 2026-11-28, released 2026-11-28 (M2 hot paths, `FOUNDATION-2`).
- `shell/ARCHITECTURE.md`: taken 2026-11-28, released 2026-11-28 (M2 `FOUNDATION-2`).
- `shell/UI-RULES.md`: taken 2026-11-28, released 2026-11-28 (M2 `FOUNDATION-2`).

## Open questions for human
- M2 visual checkpoint: confirm playheads/VU meters in Workbench Playback look smooth with zero flicker.

## Next action
Plan and execute M3a: unify `src/ui/settings.ts` and composition-workbench stores/preferences onto `src/lib/core/store` + `createPersistedStore` with 100% key compatibility.
