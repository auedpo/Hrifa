# PROGRESS: Workbench fixes, part 2

## Status
- Arc: workbench, topic `fixes-2` (`arcs/workbench`); previous arc archived as `old/ARC.fixes.md`, `old/PROGRESS.fixes.md`
- Current milestone: M4b
- State: building (builder)
- No gate until the arc's end, and only on the human's yes (GOVERNANCE-14); that gate also covers the ungated M4d to M4g work

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Draft (2026-12-01) | `ARC.md` drafted from the fixes arc's open items; M6 to M9 added | - | human: archive, then draft, M4b first; approved "yes go ahead" |
| C0 (2026-12-01) | scan done | - | other arcs: interval-placement paused at M3 (no M4b hits in its tests), pitch-output paused, ratio-rhythm research, the rest closed; no locks held; 30 click-to-type test uses in 11 files (6 workbench/ui, 5 lab): list in the M4b brief |
| M4b build (2026-12-01, uncommitted) | `Kit.tsx:760`, `PositionScrub.tsx:200` open typing only on Ctrl/Meta; table rows tested; 11 test files moved | 11 files green, run singly (Kit 18/18 re-run by orchestrator); typecheck clean; lint 0 errors, format clean on 13 files (orchestrator) | builder fresh, 99.9k tokens measured (self-reported ~60k), 31 calls; one whole-project lint from the orchestrator's wrong brief line (`yarn oxlint` script appends `.`) |
| M4b review (2026-12-01) | FAIL: 2 helpers still plain-clicked (`notesPropertiesPanel.test.tsx:136`, `HarmonicFieldLab.audio.test.tsx:335`; the scan missed helpers taking the field as a parameter), 2 stale comments, no Ctrl+double-click row; all fixed by the orchestrator | notesPropertiesPanel 26/26 (12 failed before), HFL.audio 20/20, Kit 18/18; lint 0 errors, format clean | reviewer 53k measured. Wider scan found no other helper |
| M4b closed (2026-12-01, "W-138 M4b") | human tried it: "yes, that works" | no gate (arc end) | - |
| GOVERNANCE-17 (2026-12-01, cf55b77, 5010ea4) | formatter hook follows tool-named package scripts (`yarn oxlint <files>` = whole project) | hook test 29/29; the old hook fails 7 | human: "no you'll fix the hooks gap now" |

## Shared touches (locks taken)
- `redrawGuard.page.test.tsx` (2026-12-01, comment points at `old/ARC.fixes.md`), committed 3891aea, released
- M4b (2026-12-01): `src/ui/Kit.tsx` + test, `PositionScrub.tsx` and workbench tests, 6 harmonic-field-lab test files; released after the "W-138 M4b" commit

## Open questions for human
- M4b table confirmed ("table looks good"). M6 to M9 added with the human's answers (readout format, Ctrl+click entry, loop and playhead saved, count-in). Open: approve `ARC.md`; the M8 parsing table (before M8); double-click Stop read as "double-click only, bar 1 even with the loop on" (unconfirmed).

## Next action
Human's new request (2026-12-01): scrubbers keep the cursor where the drag began. Answer, add it as a milestone with the human's placement in the order, then build.
