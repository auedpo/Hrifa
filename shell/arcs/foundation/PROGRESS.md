# PROGRESS

## Status
- Arc: foundation (`arcs/foundation`)
- Current milestone: M3b done -> ready for M4 planner review
- State: M3a & M3b verified & committed (awaiting M4 plan)

## C0 Scan Result (2026-11-28)
- `arcs/LOCKS.md`: 0 active locks at start; `workbench` M4 closed; `stage` finished; `pitch-output` paused; `affine-focus`, `interval-placement`, `ratio-rhythm` awaiting human.
- Cross-page import noted: `pages/scale-explorer/*` imports `pages/composition-workbench/audio/*` (targeted in M5).

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| M0 | Done (`a30fcc3`) | `check:foundation` 1 file / 2 tests | Created `arcs/foundation/`, registered `FOUNDATION-1`, added `check:foundation` |
| M1 | Done (`5235b57`) | `check:foundation` 6 files / 19 tests | Built `src/lib/core/*` (pure TS + isolated `react.ts`) and `oxlint` pure-TS/no-any/no-! rules |
| M2 | Done (`628311a`) | `check:foundation` 6/19; workbench 5/52; `tsc` 0 | Migrated 7 hot paths onto `subscribeFrame` (`FOUNDATION-2`); `MelodicizationNode`/`MixerNode` finished in M3a |
| M3a | Done (`565912e`) | `check:foundation` 6/20; `check:stage` green; `check:workbench` 170/171 + `ArrangerPanel.test` 25/25 | Finished `MelodicizationNode`/`MixerNode`, added `createPersistedStore` external sync, migrated `src/ui/settings.ts` & 7 workbench stores, fixed 3 pre-existing test/lint mismatches |
| M3b | Done | `check:foundation` 6/20; `check:hfl` 157/2510 | Migrated `harmonic-field-lab` stores (`developerOptions.ts`, `impulseStore.ts`, `sendStore.ts`) onto `src/lib/core` |

## Shared touches (locks taken)
- `package.json`: taken 2026-11-28, released 2026-11-28 (`a30fcc3`, M0).
- `oxlint.config.mjs`: taken 2026-11-28, released 2026-11-28 (`5235b57`/`ab72dc7`, `FOUNDATION-1`).
- `src/pages/composition-workbench/`: taken 2026-11-28, released 2026-11-28 (M2 `628311a`/`7d8c6bc`, M3a `565912e`/`4ec64e4`).
- `shell/ARCHITECTURE.md`, `shell/UI-RULES.md`: taken 2026-11-28, released 2026-11-28 (`628311a`/`7d8c6bc`).
- `src/ui/`: taken 2026-11-28, released 2026-11-28 (M3a `565912e`/`4ec64e4`).
- `src/pages/harmonic-field-lab/`: taken 2026-11-28, released 2026-11-28 (M3b).

## Open questions for human
- M2 visual checkpoint: confirm playheads/VU meters in Workbench Playback look smooth with zero flicker.

## Next action
Plan and execute M4: build focus-scoped `CommandRouter` (`src/lib/commands/`) and wire `DockStage` + Workbench/Lab shortcuts.
