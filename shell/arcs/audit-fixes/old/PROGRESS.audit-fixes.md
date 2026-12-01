# PROGRESS

## Status
- Arc: audit-fixes (`arcs/audit-fixes`), built on branch `audit-fixes` (worktree removed)
- Current milestone: none. Arc COMPLETE: merged into `main` (`6080a17`), pushed 2026-12-01 (`c44cb81`)
- State: finished; archived into `arcs/audit-fixes/old/`

## Log
| Milestone | Result | Test status | Notes |
| --- | --- | --- | --- |
| C0 | Scan = the 2026-11-30 audit; LOCKS empty; Arc B paused at its M6 checkpoint | - | Overlap with `arcs/workbench` ownership flagged for human |
| M1 #2 | PropertiesPanel.tsx formatting restored (`19bcb95`) | oxfmt clean | |
| M2 #1 | Rhythm resize kept across edits (`6c4f7ce`, fixed further in `6b7f69f`) | rhythmPacketEdits 10/10 | AUDITFIXES-9(d) |
| M3 #5 #6 | Worker cold-boot ticks, 8 s warm timeout (`8798ab3`), livePlan (`24667d2`) | workerTicker 5/5, ToneAudioEngine 34/34, livePlan 3/3 | AUDITFIXES-9(a-c) |
| M4 #7 | One-level aliases enforced, chains repaired on load (`dcb6f64`) | libraryOps + sceneMigration 137 | repair, not reject (reject loses the desk) |
| M5 #8 #10 | check-boundaries counts, exact ceilings, id check, keydown ratchet (`86521b0`, strings `6b7f69f`) | boundaries 11/11; 0 violations | HFL engine allowlisted (AUDITFIXES-2) |
| M6 #9 | MelodicizationNode via PlayheadSource (`0f08884`) | page suites | MistStage/MixerNode = AUDITFIXES-7 exceptions |
| M7 #13 #14 | Airwindows MIT, Csound, font OFL notices (`3473675`) | build keeps `/*!` (7 hits per worklet) | |
| M8 #3 #4 | One Play, in the top bar; refusal hover text (`24667d2`) | TransportBar 3/3, transportStore 3/3, perf guard 3/3 | Human: no Outliner Play |
| M9 #11 #12 #15-17 | Arc docs corrected, AUDITFIXES-3..8, BACKLOG (`b836444`) | - | |
| M10 | Review fixes (`6b7f69f`), gate debt (`a00f0b2`) | check:foundation 99/99; check:workbench 2376 pass / 20 fail = 14 pre-existing at main + 6 load timeouts that pass alone | BACKLOG "already red at main" |

## Open questions for human
Resolved at close (2026-12-01, human: "close out audit-fixes"):
- Merge and push: done (`6080a17`, pushed with `c44cb81`).
- Outliner without Play: settled earlier (human: no Outliner Play; Play lives only in the top bar).
- Header Play disabled state and hover text: kept as built.
- Hit drawn after the cycle end (`[2,3]` + hit at 6 = `[2,3,-1,2]`): moved to `BACKLOG.md` as a "Confirm" item.
- KeysPanel glyphs and "Play selected node": already in `BACKLOG.md` ("Audit fixes: leftovers").
- The 14 pre-existing workbench test failures: gone. The full CI vitest run on `c44cb81` (run 46580745973) passed 475 of 476 files; the one failure was the affine-focus paging timeout, fixed in `a83ef2e`.

## Next action
None: arc closed.
