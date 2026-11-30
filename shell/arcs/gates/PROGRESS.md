# PROGRESS

## Status
- Arc: gates (`arcs/gates`), worktree `.claude/worktrees/gates`, branch `worktree-gates`
- Current milestone: M3 (known-failures baseline)
- State: building

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Approval | ARC approved as drafted (D1 to D8 defaults confirmed), human 2026-11-30 | - | - |
| Setup | `check:gates` + `hooks:install` added; worktree `yarn install --immutable` (129 s); 980a0cd | `check:gates` exit 0, 26 s | hooks not installed yet (M1) |
| C0 | 9 gates snapshotted verbatim in `C0.gates-before.md`; no locks held anywhere; no `GATES` id collision; no existing hooks or `core.hooksPath`; FOUNDATION-8 / AUDITFIXES-1 read (boundaries prints `[tag] <rel>` lines); BACKLOG names the 14 workbench failures by file only (8 ArrangerPanel + 6 singles), so M3 takes exact names from a gate run; 3 to 4 page tests time out at 6 workers (flaky path, D5); nobody imports from gates paths | - | `DIGEST.md` written |
| M1 | pre-commit hook built (builder run 1: fresh, 96.9k tokens, 30 calls); orchestrator fix: hooks inherit `GIT_DIR`, so the first real run saw no staged files (4 of 13 scenarios wrongly passed) -> git runs from repo top + `toShellRelative`; GATES-1 | `check:gates` exit 0, 9 s, 12/12; 13/13 scratch scenarios OK | times: non-shell 0.3 s, docs-only 0.4 s, `src` 5.8 to 7.7 s (tsc ~4.7 s); `git commit -- <paths>` checks only named paths |
| M2 | `run-gate.mjs` + `gates.config.mjs` (exact C0 commands, test-guarded); 9 `check:<arc>` scripts switched; GATES-2 (builder run 2: resumed, 120k tokens over its 100k budget because the resumed context counts, 15 calls; summed ~217k, so M3 gets a fresh builder) | `check:gates` PASS 7.2 s, 25/25; planted `check:workbench` FAIL as intended: format 1 unformatted + vitest 21 failed / 2376 passed, 325 s | 20 real workbench failures in 9 files, not BACKLOG's 14 in 7 (list for M3) |

## Shared touches (locks taken)
- `package.json`: taken 2026-11-30, released 2026-11-30 after the setup commit. The harness blocks writes to the main checkout from this worktree session, so the lock row lived only in the worktree copy of `arcs/LOCKS.md` (sessions in the main checkout could not see it).
- `shell/.gitignore` (`.precommit-tmp/`): taken 2026-11-30 in M1, released after the M1 commit (same worktree-only caveat).
- `package.json` + `shell/.gitignore`: taken 2026-11-30 for M2, released after the M2 commit.

## Open questions for human
- Human to run `hooks:install` once (the harness blocks this session from setting shared git config): `git -C "C:\Data Files\Projects\Hrifa" config core.hooksPath shell/.githooks`.

## Next action
M3: fresh builder run 3a (baseline compare + flaky re-run in `run-gate.mjs`, seed `gate-baselines/`, tests); then run 3b (commit-msg hook, 60k); then the orchestrator runs `check:workbench` to seed/confirm the baseline, GATES-3, CLAUDE.md/ARCHITECTURE/template text (locks), commit, human checkpoint.
