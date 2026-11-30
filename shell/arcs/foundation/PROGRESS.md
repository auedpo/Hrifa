# PROGRESS

## Status
- Arc: foundation (`arcs/foundation`)
- Current milestone: M8 done (M0–M8 committed)
- State: **Closed.** Human, 2026-11-30: "the final checkpoint was held and approved by me so it does not need to own it anymore". `src/lib/core/`, `src/lib/commands/` are no longer owned by this arc (lock them like any unowned shared path). History: M2/M3 were ticked while `check:workbench` was red (M2: oxfmt on 8 dirty files; M3a: 170/171). Corrections from the 2026-11-30 audit are in `arcs/audit-fixes/` (AUDITFIXES-1..2): the boundary script missed `harmonic-field-lab/audio/engine.ts`'s `new Ctor()` AudioContext, its "ratchets" were per-file presence plus ceilings with 1.5–2 KB headroom, DECISIONS ids were never verified, and `MistStage`/`MixerNode`/`MelodicizationNode` still set React state every frame.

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
| M5 | Done (`905c9d5`) | `check:foundation` 10/42; audio pages 23/176 | Built `AudioContextHost` (`FOUNDATION-4`), promoted 7 pure audio/SoundFont/InsertFx modules to `src/lib/audio/`, shimmed workbench, updated `scale-explorer` & 4 page `AudioContext`s |
| M6a | Done (`5c54d17`) | `check:foundation` 10/42; `check:stage` 24/304; `desk` + `ChordLibrary` 2/36 | Retired `/stage` spike & Stage v1 (`FOUNDATION-5`), slimmed `Stage/stageOps.ts`/`icons.tsx`/`index.ts`, split `splitter.module.css`, delegated `Stage/persistence.ts` to `src/lib/core`, moved `stageOps.tree.test.ts` to `src/components/Stage/`, cleaned `ARCHITECTURE.md`/`BACKLOG.md` |
| M6b-1 | Done (`65672e4`) | `check:foundation` 10/42; `PianoRoll` 19/333 | Decomposed `PianoRoll.tsx` into pure `pianoRollController.ts` (+ 7 Node tests) and `PianoRollLayers.tsx`, wired `Terminator`/`listen` (`lifecycle.ts` 2-arg fix) |
| M6b-2 | Done (`ea491d1`) | `tsc`/`oxlint`/`oxfmt` 0; `NotesEditor` 11/241 | Extracted pure `notesEditorController.ts` (+ 6 Node tests) & `NotesEditorHeader.tsx`, wired `Terminator`/`listen` across 6 window effects |
| M6b-3 | Done (`4bb70be`) | `tsc`/`oxlint`/`oxfmt` 0; `ArrangerPanel` 5/55 | Extracted pure `arrangerController.ts` (+ 3 Node tests) & `ArrangerPlayhead.tsx`, wired `listen(globalThis, 'resize')` |
| M6b-4 | Done (`0f17a97`) | `tsc`/`oxlint`/`oxfmt` 0; `RelativeMenu` 3/34 | Extracted pure `relativeMenuMath.ts` (+ 4 Node tests) & `RelativeMenuLayers.tsx`, wired `Terminator`/`listen` |
| M6c | Done (`bcecb39`) | `typecheck` 0; `check:foundation` 10/42; `check:stage` 24/304; `npm run build` clean | Split `tsconfig.json` into `tsconfig.lib.json` (`src/lib/**`) and `tsconfig.app.json` (`FOUNDATION-6`), updated `package.json`, closed `arcs/foundation/` |
| M7a | Done (`25a3d92`) | `typecheck`/`oxlint`/`oxfmt` 0; `check:foundation` 11/44; audio/scale tests 18/138 | Eliminated last 4 cross-page imports (`forteCatalog` -> `lib/pitch-output`, `playbackTypes` -> `lib/audio`, `SecondsPlaybackContext`, `Router.tsx`), added `boundaries.test.ts` (`FOUNDATION-7`) |
| M7b | Done (`9193304`) | `typecheck`/`oxlint` (193 `src/lib` files) 0; `check:foundation` 11/44; lib tests 6/59 | Removed 18 `!` assertions in `closure.ts`, `voiceSlots.ts`, `sagittal.ts`; expanded strict `oxlint` rules across all non-test `src/lib/**/*.{ts,tsx}` (`FOUNDATION-7`) |
| M7c | Done (`5d4dee2`) | `typecheck`/`oxlint`/`oxfmt` 0; 71 files / 1084 tests + `check:foundation` 11/44 | Split `ScenePanels.tsx` (57.3 -> 0.2 KB barrel) into `SceneEditorContext`/`OutlinerPanel`/`PropertiesPanel`, and `labState.ts` (70.6 -> 29.6 KB) into `labTypes`/`labTabHelpers`/`labState` |
| M7d-1 | Done (`bb760aa`) | `typecheck`/`oxlint`/`oxfmt` 0; `PianoRoll` 19/333 | Extracted `PianoRollToolbar.tsx`, `PianoRollGutter.tsx`, `usePianoRollNavigation.ts` (`PianoRoll.tsx` 98.3 -> 72.0 KB) |
| M7d-2 | Done (`52957c7`) | `typecheck`/`oxlint`/`oxfmt` 0; `NotesEditor` 11/241 + `notesPropertiesPanel` 26 | Extracted `useRadialRatioSession.ts`, `useNotesEditorKeyboard.ts` (`NotesEditor.tsx` 70.6 -> 54.8 KB) |
| M7d-3 | Done (`ec7fac7`) | `typecheck`/`oxlint`/`oxfmt` 0; `ArrangerPanel` 4/52 DOM + 3 controller | Extracted `ArrangerRuler.tsx`, `ArrangerTrackHeader.tsx` (`ArrangerPanel.tsx` 73.2 -> 59.7 KB) |
| M7d-4 | Done (`aaf0805`) | `typecheck`/`oxlint`/`oxfmt` 0; `relative` 4/76 | Extracted `RelativeMetaPanel.tsx`, `RelativeFooter.tsx` (`RelativeMenu.tsx` 65.0 -> 56.2 KB) |
| M8 | Done | `check:foundation` 11/43; `check:stage` green; `build` 5.03s | Promoted boundary/ratchet checks to `scripts/check-boundaries.mjs`, wired into `check:fast`/`build`/all `check:<arc>`, enforced DECISIONS allowlist policy & agent Foundation Checklist (`FOUNDATION-8`) |

## Shared touches (locks taken)
- `package.json`: taken 2026-11-28, released 2026-11-28 (`a30fcc3` M0, M6a, M6c).
- `oxlint.config.mjs`: taken 2026-11-28, released 2026-11-28 (`5235b57`/`ab72dc7`, `FOUNDATION-1`).
- `src/pages/composition-workbench/`: taken 2026-11-28, released 2026-11-28 (M2, M3a, M4, M5, M6b-2, M6b-3).
- `shell/ARCHITECTURE.md`, `shell/UI-RULES.md`: taken 2026-11-28, released 2026-11-28 (`628311a`/`7d8c6bc`, M5, M6a, M6c).
- `src/ui/`: taken 2026-11-28, released 2026-11-28 (`565912e`/`4ec64e4`).
- `src/pages/harmonic-field-lab/`: taken 2026-11-28, released 2026-11-28 (M3b `adf9055`/`bc7f1f6`, M6b-4 `0f17a97`).
- `src/components/`: taken 2026-11-28, released 2026-11-28 (`d0d7ecd`/`5cc4bc5`).
- `src/lib/audio/`, `src/pages/scale-explorer/`, `src/pages/ScaleExplorer.page.tsx`, `src/pages/interval-placement/`, `src/pages/raga-explorer/`, `src/pages/segment-tangent-construction/`, `src/pages/affine-focus/`: taken 2026-11-28, released 2026-11-28 (M5 `FOUNDATION-4`).
- `src/components/Stage/`, `src/lib/stage/`, `src/pages/stage/`, `src/pages/Stage.page.tsx`, `src/Router.tsx`, `src/data/applets.ts`: taken 2026-11-28, released 2026-11-28 (`5c54d17`, M6a `FOUNDATION-5`).
- `src/components/PianoRoll/`: taken 2026-11-28, released 2026-11-28 (`65672e4`, M6b-1).
- `tsconfig.json`: taken 2026-11-28, committing/releasing 2026-11-28 (M6c `FOUNDATION-6`).

## Open questions for human
- M2/M4/M5/M6 visual & audio checkpoint: confirm playheads, focus shortcuts, shared `AudioContextHost` audition, and decomposed editors behave cleanly in browser before beginning Audio & DSP Arc 2.

## Next action
None (`arcs/foundation` closed). Ready for Audio & DSP Arc 2 when the human is ready.
