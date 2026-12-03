# PROGRESS: Workbench File menu (`file-menu`)

## Status
- Arc: workbench, topic `file-menu` (`arcs/workbench`); previous arc archived as `old/ARC.horizon-1.md`, `old/PROGRESS.horizon-1.md`
- Current milestone: M1
- State: building
- Worktree: `.claude/worktrees/file-menu`, branch `worktree-file-menu`

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Setup (2026-12-02) | Archived `horizon-1`; `ARC.md` approved | - | human: "A: keep settings+layout", "New arc, archive horizon-1" |
| C0 (2026-12-02) | Locks: none. Other arcs unchanged since horizon-1 C0 (same day). Next `W-` id `W-153`. | - | No other page imports `ProjectMenu`/`ExportWavModal` |
| Tooling fix (2026-12-02) | Pre-commit size baseline was empty in a worktree (`GIT_DIR` exported to hooks) → `gitEnvForShell` in `check-boundaries.mjs` | `boundaries.test.ts` 18/18 | commit `320ffc1`; lock taken and released |

## Shared touches (locks taken)
- `src/pages/composition-workbench/`, `src/pages/CompositionWorkbench.page.tsx`: taken 2026-12-02 for M1.

## Open questions for human
- None.

## Next action
M1 builder run, then STOP for the human's look.
