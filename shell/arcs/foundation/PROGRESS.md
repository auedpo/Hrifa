# PROGRESS

## Status
- Arc: foundation (`arcs/foundation`)
- Current milestone: M5 done -> ready for M6 planner review
- State: M5 verified & committing (awaiting M6 plan)

## C0 Scan Result (2026-11-28)
- `arcs/LOCKS.md`: 0 active locks at start; `workbench` M4 closed; `stage` finished; `pitch-output` paused; `affine-focus`, `interval-placement`, `ratio-rhythm` awaiting human.
- Cross-page import noted: `pages/scale-explorer/*` imports `pages/composition-workbench/audio/*` (SoundFont/instrument imports moved to `src/lib/audio/` in M5).

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| M0 | Done (`a30fcc3`) | `check:foundation` 1 file / 2 tests | Created `arcs/foundation/`, registered `FOUNDATION-1`, added `check:foundation` |
| M1 | Done (`5235b57`) | `check:foundation` 6 files / 19 tests | Built `src/lib/core/*` (pure TS + isolated `react.ts`) and `oxlint` pure-TS/no-any/no-! rules |
| M2 | Done (`628311a`) | `check:foundation` 6/19; workbench 5/52; `tsc` 0 | Migrated 7 hot paths onto `subscribeFrame` (`FOUNDATION-2`); `MelodicizationNode`/`MixerNode` finished in M3a |
| M3a | Done (`565912e`) | `check:foundation` 6/20; `check:stage` green; `check:workbench` 170/171 + `ArrangerPanel.test` 25/25 | Finished `MelodicizationNode`/`MixerNode`, added `createPersistedStore` external sync, migrated `src/ui/settings.ts` & 7 workbench stores, fixed 3 pre-existing test/lint mismatches |
| M3b | Done (`adf9055`) | `check:foundation` 6/20; `check:hfl` 157/2510 | Migrated `harmonic-field-lab` stores (`developerOptions.ts`, `impulseStore.ts`, `sendStore.ts`) onto `src/lib/core` |
| M4 | Done (`d0d7ecd`) | `check:foundation` 7/27; `check:stage` 31/390; workbench 3/49 | Built `src/lib/commands/` (`FOUNDATION-3`); wired `DockStage` + `TransportBar` onto `commandRouter` |
| M5 | Done | `check:foundation` 10/42; audio pages 23/176 | Built `AudioContextHost` (`FOUNDATION-4`), promoted 7 pure audio/SoundFont/InsertFx modules to `src/lib/audio/`, shimmed workbench, updated `scale-explorer` & 4 page `AudioContext`s |

## Shared touches (locks taken)
- `package.json`: taken 2026-11-28, released 2026-11-28 (`a30fcc3`, M0).
- `oxlint.config.mjs`: taken 2026-11-28, released 2026-11-28 (`5235b57`/`ab72dc7`, `FOUNDATION-1`).
- `src/pages/composition-workbench/`: taken 2026-11-28, released 2026-11-28 (M2, M3a, M4, M5).
- `shell/ARCHITECTURE.md`, `shell/UI-RULES.md`: taken 2026-11-28, released 2026-11-28 (`628311a`/`7d8c6bc`, M5 `ARCHITECTURE.md`).
- `src/ui/`: taken 2026-11-28, released 2026-11-28 (`565912e`/`4ec64e4`).
- `src/pages/harmonic-field-lab/`: taken 2026-11-28, released 2026-11-28 (`adf9055`/`bc7f1f6`).
- `src/components/`: taken 2026-11-28, released 2026-11-28 (`d0d7ecd`/`5cc4bc5`).
- `src/lib/audio/`, `src/pages/scale-explorer/`, `src/pages/ScaleExplorer.page.tsx`, `src/pages/interval-placement/`, `src/pages/raga-explorer/`, `src/pages/segment-tangent-construction/`, `src/pages/affine-focus/`: taken 2026-11-28, released 2026-11-28 (M5 `FOUNDATION-4`).

## Open questions for human
- M2/M4/M5 visual & audio checkpoint: confirm playheads, focus shortcuts, and shared `AudioContextHost` audition across pages work cleanly in browser.

## Next action
Plan and execute M6: retire `/stage` spike + Stage v1 (M6a), decompose top god files (M6b), and split `tsconfig` project references (M6c).
