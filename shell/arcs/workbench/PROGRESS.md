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
| C0 (2026-12-01) | scan done | - | other arcs: interval-placement paused at M3 (no M4b hits in its tests), pitch-output paused, ratio-rhythm research, the rest closed; no locks held; 30 click-to-type test uses in 11 files (8 workbench/ui, 5 lab): list in the M4b brief |

## Shared touches (locks taken)
- `redrawGuard.page.test.tsx` (2026-12-01, comment points at `old/ARC.fixes.md`), committed 3891aea, released
- M4b (2026-12-01, held): `src/ui/Kit.tsx` + test, `PositionScrub.tsx` and workbench tests, 5 harmonic-field-lab test files

## Open questions for human
- M4b table confirmed ("table looks good"). M6 to M9 added with the human's answers (readout format, Ctrl+click entry, loop and playhead saved, count-in). Open: approve `ARC.md`; the M8 parsing table (before M8); double-click Stop read as "double-click only, bar 1 even with the loop on" (unconfirmed).

## Next action
M4b builder running; on its report: read it, spot-check one claim, then reviewer, then the human tries Ctrl+click.
