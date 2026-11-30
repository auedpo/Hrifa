# ARC: Gates that cannot be skipped (`arcs/gates/`)

## Goal
Make the shell's checks block bad commits mechanically instead of relying on sessions to follow written rules. The 2026-11-30 audit (`arcs/audit-fixes/`) found that almost every failure broke a rule that already existed: format slips committed (`aef0b7c`), lint errors reported as "0/0", and `check:workbench` red at `main` for days because it stopped at its first failing step and never reached the 16 failing tests. When this arc is done: (1) a fast pre-commit hook rejects staged files that fail format, lint, boundaries or types; (2) every `check:<arc>` gate runs all its steps, prints one summary line per step and writes a stamp of what it checked; (3) each gate has a known-failures baseline that can only shrink, so "no new red" holds even while old failures remain.

## Parameters
- DECISIONS prefix: `GATES` (registered in `GATES-1`).
- Owned paths: `arcs/gates/`, `shell/.githooks/` (new), `scripts/precommit.mjs`, `scripts/run-gate.mjs`, `scripts/gates.config.mjs`, `scripts/commit-msg.mjs` (all new), `gate-baselines/` (new), `src/lib/gates/` (new; tests only, because vitest collects `src/**` only, like `src/lib/core/boundaries.test.ts`).
- Shared paths it may touch (lock rows in `arcs/LOCKS.md`): `package.json` (rewrite the `check:<arc>` scripts to call `run-gate.mjs`; add `hooks:install`), `shell/CLAUDE.md` ("Checks" section), `.gitignore` (the stamp folder). Not touched: `scripts/check-boundaries.mjs`, `scripts/check-fast.mjs`, `vite.config.mjs`, the oxfmt/oxlint configs.
- Check command: `corepack yarn check:gates` = `npm run typecheck && npm run check:boundaries && vitest run --passWithNoTests src/lib/gates` (created at setup under the `package.json` lock).
- Concurrency: worktree `.claude/worktrees/gates` on branch `worktree-gates`; human merges. Path-scoped commits only.
- Hooks are git hooks (`git config core.hooksPath shell/.githooks`, set once per clone by `corepack yarn hooks:install`; the config is shared by all worktrees). They apply to every session and to the human. `--no-verify` stays banned.
- Hook runtime: the hook shell script prepends the portable Node 24 (`%USERPROFILE%\tools\node-v24.18.1-win-x64`) when it exists, and does nothing (exit 0) when no file under `shell/` is staged.

## Orchestrator decisions (recommended defaults; confirm or change at approval)
- D1 Pre-commit runs, on staged `shell/src/**` files only: `oxfmt -c oxfmt.config.mjs --check`, `oxlint -c oxlint.config.mjs`, stylelint on staged `.css`, `check-boundaries.mjs` (about 1 s) and `typecheck` (about 5 s incremental). Typecheck and boundaries run project-wide but **fail the commit only for errors in staged files**; errors elsewhere print as a warning naming the file, because another session's unfinished edit in the shared checkout must not block this commit (CLAUDE.md "Several arcs at once" rule 14). Target under 15 s; measured in M1. No tests (tests stay in the gates).
- D2 Partially staged files are checked as their staged content (`git show :<path>` into a temp copy for format and lint); typecheck runs on the working tree (known limit, written in the hook's message).
- D3 Gates run every step even after a failure; exit code is non-zero if any step failed. Step lists move into `scripts/gates.config.mjs` (one entry per arc: typecheck, boundaries, format globs, lint paths, stylelint globs, vitest paths) so each `check:<arc>` script becomes `node scripts/run-gate.mjs <arc>`. Output stays the same commands; only the order of failure reporting changes.
- D4 The stamp is `.gate/<arc>.json` (gitignored): HEAD commit, whether the tree was dirty, per-step result, timestamp. Nothing reads it yet; item 4 of the audit plan (commit-msg arc checks) will.
- D5 Baseline entries are `file :: full test name`, one per line, in `gate-baselines/<arc>.txt`. The gate fails on: a failure not listed (new red); a listed test that passed (print "remove this line"); a listed test that no longer exists (print "stale entry"). Before comparing, each failing test file is re-run once alone (one process per file); failures that pass alone are reported as FLAKY (to fix, BACKLOG) and never enter the baseline.
- D6 Baseline growth needs a `Baseline-grow: <BACKLOG item>` line in the commit message that quotes the human's OK; a `commit-msg` hook rejects any added baseline line without it. Deletions are always allowed.
- D7 Seed baselines: `workbench` with the 14 failures recorded in BACKLOG ("check:workbench tests were already red at main 74f3140"); `foundation` empty (99/99 green). Other gates (`hfl`, `stage`, `pitch-output`, `affine-focus`, `interval-placement`, `ratio-rhythm`) get no baseline file yet: run-gate treats a missing file as "empty", so their first run either passes or lists their red for the human to seed (one human OK per gate, D6).
- D8 Format, lint, typecheck and boundaries have no baseline: they must be fully green.
- Checkpoint decision (human, 2026-11-30): ARC approved as drafted; D1 to D8 stand as written.

## Non-goals
- Commit-msg arc prefix / lock / stamp / sign-off checks (audit plan item 4), the `oxfmt -c` Claude Code hook (item 5) and the written non-negotiables: a later arc.
- Fixing the 14 existing workbench test failures (BACKLOG).
- Changing `check:fast`, the boundary rules, or the test files of other arcs.

## Milestones

### C0: Context scan
- Read `shell/ARCHITECTURE.md` (Checks), `DECISIONS.md` (FOUNDATION-8, AUDITFIXES-1), `BACKLOG.md` (audit leftovers), every arc's Status, `arcs/LOCKS.md`; list every `check:<arc>` script and its steps verbatim into PROGRESS.
- Acceptance:
  - [ ] PROGRESS lists all gates and their steps, locks, and relevant decisions
- Human checkpoint after: no

### Setup (after approval, before C0)
- Lock `package.json`; add `check:gates` and `hooks:install`; commit with `arcs/gates/`; release.

### M1: Pre-commit hook
- Scope: `shell/.githooks/pre-commit` (sh), `scripts/precommit.mjs`, `src/lib/gates/precommit.test.ts` (pure functions: staged-file filtering, which tool gets which file, message text), `hooks:install` script.
- Acceptance:
  - [x] `check:gates` passes
  - [x] Staging a file with a format error, a lint error, a type error and a boundary violation is each rejected with the tool's message and the exact fix command (manual run recorded in PROGRESS; scratch commits on a throwaway branch, then deleted)
  - [x] A docs-only commit and a commit with no `shell/` files pass in under 1 s; a typical 3-file `src` commit passes in under 15 s (times recorded)
  - [x] A partially staged file is checked as staged
  - [x] A type error in an unstaged file elsewhere prints a warning and does not block the commit
  - [x] `GATES-1` (prefix + D1, D2) in `DECISIONS.md`
- Human checkpoint after: yes (try a commit; is the wait acceptable?)

### M2: Gates run every step
- Scope: `scripts/run-gate.mjs`, `scripts/gates.config.mjs`, `src/lib/gates/runGate.test.ts`, the `check:<arc>` entries in `package.json`, `.gitignore`.
- Acceptance:
  - [ ] `check:gates` passes
  - [ ] Every `check:<arc>` runs the same commands as before (diffed against the C0 list)
  - [ ] With one format error and one failing test planted, `check:workbench` reports both and exits non-zero (today it stops at format)
  - [ ] Summary prints one line per step (step, pass/fail, counts, seconds); `.gate/<arc>.json` is written
  - [ ] `GATES-2` (D3, D4) in `DECISIONS.md`
- Human checkpoint after: no

### M3: Known-failures baseline
- Scope: baseline compare and flaky re-run in `run-gate.mjs` (vitest JSON reporter), `gate-baselines/workbench.txt` (14 lines), `gate-baselines/foundation.txt` (empty), `shell/.githooks/commit-msg` + `scripts/commit-msg.mjs` (D6), tests in `src/lib/gates/`.
- Acceptance:
  - [ ] `check:gates` passes
  - [ ] `check:workbench` passes on `main` with the 14-line baseline (and reports FLAKY files separately)
  - [ ] Unit tests: new failure fails; listed-but-passing fails with "remove this line"; listed-but-missing fails with "stale entry"; a failure that passes alone is FLAKY, not new
  - [ ] Adding a baseline line without `Baseline-grow:` is rejected by `commit-msg`; deleting one is accepted
  - [ ] `GATES-3` (D5..D8) in `DECISIONS.md`; `shell/CLAUDE.md` "Checks" updated (gate output, baseline rules, hooks install)
- Human checkpoint after: yes (read the baseline file and the gate summary)

### M4: Claims audit and close
- Scope: one fresh read-only reviewer compares this ARC, PROGRESS and the GATES rows against the diff (the close-out audit from the audit plan, rule 4); fixes; archive.
- Acceptance:
  - [ ] Reviewer verdict PASS, or findings fixed
  - [ ] `check:gates`, `check:workbench`, `check:foundation` pass on the branch
- Human checkpoint after: yes (merge)

## Stop-and-ask conditions
- The pre-commit hook takes over 15 s on a typical commit (choose: drop typecheck, or accept).
- A `check:<arc>` command list cannot be kept identical in `gates.config.mjs`.
- Vitest cannot report per-test results in a form the baseline can match.
- A shared path needed is locked by another arc.

## Budget
- Builders (one concern per run, rule 7): M1 100k, M2 100k, M3 100k (the commit-msg hook may be a second 60k run). Reviewer: M4 one run, 100k. Expected total about 400 to 460k tokens.
- Max 2 builder attempts per milestone; then stop and report.
