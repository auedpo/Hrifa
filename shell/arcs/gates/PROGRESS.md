# PROGRESS

## Status
- Arc: gates (`arcs/gates`), worktree `.claude/worktrees/gates`, branch `worktree-gates`
- Current milestone: M1 (pre-commit hook)
- State: awaiting human (M1 checkpoint: try a commit; is the wait acceptable? OK to run `hooks:install`?)

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Approval | ARC approved as drafted (D1 to D8 defaults confirmed), human 2026-11-30 | - | - |
| Setup | `check:gates` + `hooks:install` added; worktree `yarn install --immutable` (129 s); 980a0cd | `check:gates` exit 0, 26 s | hooks not installed yet (M1) |
| C0 | 9 gates snapshotted verbatim in `C0.gates-before.md`; no locks held anywhere; no `GATES` id collision; no existing hooks or `core.hooksPath`; FOUNDATION-8 / AUDITFIXES-1 read (boundaries prints `[tag] <rel>` lines); BACKLOG names the 14 workbench failures by file only (8 ArrangerPanel + 6 singles), so M3 takes exact names from a gate run; 3 to 4 page tests time out at 6 workers (flaky path, D5); nobody imports from gates paths | - | `DIGEST.md` written |
| M1 | pre-commit hook built (builder run 1: fresh, 96.9k tokens, 30 calls); orchestrator fix: hooks inherit `GIT_DIR`, so the first real run saw no staged files (4 of 13 scenarios wrongly passed) -> git runs from repo top + `toShellRelative`; GATES-1 | `check:gates` exit 0, 9 s, 12/12; 13/13 scratch scenarios OK | times: non-shell 0.3 s, docs-only 0.4 s, `src` 5.8 to 7.7 s (tsc ~4.7 s); `git commit -- <paths>` checks only named paths |

## Shared touches (locks taken)
- `package.json`: taken 2026-11-30, released 2026-11-30 after the setup commit. The harness blocks writes to the main checkout from this worktree session, so the lock row lived only in the worktree copy of `arcs/LOCKS.md` (sessions in the main checkout could not see it).
- `shell/.gitignore` (`.precommit-tmp/`): taken 2026-11-30 in M1, released after the M1 commit (same worktree-only caveat).

## Open questions for human
- M1: is ~6 to 8 s per `src` commit acceptable (typecheck is ~4.7 s of it)? May the orchestrator run `hooks:install`?

## Next action
M1 human checkpoint: on the human's OK run `corepack yarn hooks:install` (shared repo config: the hook goes live in every worktree whose branch has `shell/.githooks`, i.e. this branch until merge), record the answer in ARC M1 "Checkpoint decisions", collapse M1 to one line, then start M2 (fresh or resumed builder, 100k).
