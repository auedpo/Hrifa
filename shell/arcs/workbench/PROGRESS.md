# PROGRESS: Workbench fixes, part 2

## Status
- Arc: workbench, topic `fixes-2` (`arcs/workbench`); previous arc archived as `old/ARC.fixes.md`, `old/PROGRESS.fixes.md`
- Current milestone: none (ARC.md is a DRAFT)
- State: awaiting the human's approval of `ARC.md` (incl. the M4b scenarios table)
- No gate until the arc's end, and only on the human's yes (GOVERNANCE-14); that gate also covers the ungated M4d to M4g work

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Draft (2026-12-01) | `ARC.md` drafted from the fixes arc's open items | - | human: archive, then draft, M4b first |

## Shared touches (locks taken)
- `redrawGuard.page.test.tsx` (2026-12-01, comment points at `old/ARC.fixes.md`), released after the archive commit

## Open questions for human
- Approve `ARC.md` as drafted? Confirm the M4b scenarios table (Ctrl+drag still scrubs; Cmd+click on Mac).

## Next action
On approval: C0 scan (list the test files that plain-click a number field), then the M4b builder brief.
