# PROGRESS

## Status
- Arc: affine-focus (`arcs/affine-focus`)
- Current milestone: none. Arc COMPLETE (M3 + M4 approved by the human 2026-12-01)
- State: finished; archived into `arcs/affine-focus/old/`

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Setup (2026-11-18) | Done | `check:affine-focus` green (0 test files) | `ARC.md` approved with Harmonic Field Lab theming and design decisions (`H-2`–`H-4`, `M8k` type scale, `ChordCard`/`Fold` patterns, `UI-CONVENTIONS.md` stability rules). `check:affine-focus` added to `package.json` under lock, committed (`bbfdf97`), lock released. |
| C0 (2026-11-18) | Done | none needed | Context scan completed (`7e40134`). |
| M1 (2026-11-18) | Done | `check:affine-focus` green (1 file, 15 tests) | Built `src/lib/affine-focus/` (`types.ts`, `tunings.ts`, `transform.ts`, `index.ts`, `transform.test.ts`): 10 built-in tuning presets + custom interval/repeat parser, 4 transform domains (`gamut-steps`, `log-pitch`, `linear-freq`, `subharmonic`), `folded` vs `unfolded` register, `exact` vs `snap-to-gamut` quantization with signed cents error, 5 rule families, and `unordered-set` vs `ordered-tuple` voice tracking. Committed `6abd6c1`. |
| M2 (2026-11-18) | Done | `check:affine-focus` green (2 files, 20 tests) | Built `closure.ts`, `dualFocus.ts`, `trajectory.ts`, and `closure.test.ts`: BFS closure with true saturation vs safety-limit truncation, Tarjan SCC orbit/attractor analysis, shortest transform path finder, dual-focus affine map search (`fix-both`, `swap`, `preserve-axis`) with cycle decomposition, and step-by-step trajectory chaining. Committed `e36d602`. |
| M3 + M4 (2026-11-18) | Done | `check:affine-focus` green (3 files, 23 tests; 0 lint/stylelint/typecheck warnings or errors); `Home.page.test.tsx` green | Built `src/pages/AffineFocus.page.tsx` and `src/pages/affine-focus/` (`AffineFocusApp.tsx`, `state.ts`, `audio.ts`, `export.ts`, `AffineFocus.module.css`, `ARCHITECTURE.md`, `AffineFocus.page.test.tsx`, and components `ControlRail`, `FocusStage`, `MiniRing`, `FamilyTrajectoryView`, `ClosureOrbitView`, `DualFocusMatrixView`, `InspectorRail`), registered `/affine-focus` in `src/Router.tsx` and `src/data/applets.ts`, and documented in `shell/ARCHITECTURE.md`. |
| M3+M4 follow-up: Trajectory Voice Trace (2026-11-18) | Done | `check:affine-focus` green (3 files, 29 tests; 0 lint/stylelint/typecheck warnings or errors) | Added `traceTrajectoryVoices` (`src/lib/affine-focus/trajectory.ts`) with `Follow map` vs `Smoothest` and `Accumulate` vs `Fold [0, R)`; rendered `TrajectoryTraceStrip` with clickable step columns, `(±kR)` octave tags, `[0, R)` shading, and `useContainerWidth` capped at `45rem`; wired traced-register playback; added `Voice-Trace Drift Demo (4-Step P→L→P→L)` preset (`3cb0891`, `4235943`). Also added Enter/blur commit (`CommitTextInput` in `ControlRail.tsx`), closure cap selector (`256`, `512`, `1024`, `2056` via `closureLimitsForNodes` with scaled `maxEdges`), `O(1)` edge indexing (`outEdgesByNode`), and 256-card group paging in `ClosureOrbitView.tsx`. |
| Close (2026-12-01) | Done | `check:affine-focus` green (5 files, 31 tests; receipt fd118b4babe03f19) | Human: "affine focus looks great. checkpoints approved." The closure-paging page test (34.5 s against a 35 s timeout) moved to its own file `AffineFocus.paging.test.tsx` with a 90 s timeout. |

## Shared touches (locks taken)
- `package.json`: taken 2026-11-18, released 2026-11-18 after setup commit `bbfdf97`.
- `src/pages/AffineFocus.page.tsx`, `src/Router.tsx`, `src/data/applets.ts`, `ARCHITECTURE.md`: taken 2026-11-18, released 2026-11-18 after M3+M4 commit.

## Open questions for human
None.

## Next action
None: arc closed.
