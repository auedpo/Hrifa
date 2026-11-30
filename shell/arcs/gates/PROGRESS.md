# PROGRESS

## Status
- Arc: gates (`arcs/gates`), worktree `.claude/worktrees/gates`, branch `worktree-gates`
- Current milestone: M1 (pre-commit hook)
- State: building (builder run 1)

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Approval | ARC approved as drafted (D1 to D8 defaults confirmed), human 2026-11-30 | - | - |
| Setup | `check:gates` + `hooks:install` added; worktree `yarn install --immutable` (129 s); 980a0cd | `check:gates` exit 0, 26 s | hooks not installed yet (M1) |
| C0 | 9 gates snapshotted verbatim in `C0.gates-before.md`; no locks held anywhere; no `GATES` id collision; no existing hooks or `core.hooksPath`; FOUNDATION-8 / AUDITFIXES-1 read (boundaries prints `[tag] <rel>` lines); BACKLOG names the 14 workbench failures by file only (8 ArrangerPanel + 6 singles), so M3 takes exact names from a gate run; 3 to 4 page tests time out at 6 workers (flaky path, D5); nobody imports from gates paths | - | `DIGEST.md` written |

## Shared touches (locks taken)
- `package.json`: taken 2026-11-30, released 2026-11-30 after the setup commit. The harness blocks writes to the main checkout from this worktree session, so the lock row lived only in the worktree copy of `arcs/LOCKS.md` (sessions in the main checkout could not see it).

## Open questions for human
-

## Next action
M1: wait for builder run 1 (hook + precommit.mjs + tests), then the orchestrator's manual scratch-commit runs with `git -c core.hooksPath=shell/.githooks` on a throwaway branch, GATES-1, gate, commit, human checkpoint (hooks:install only after the human's OK: it is shared repo config).
