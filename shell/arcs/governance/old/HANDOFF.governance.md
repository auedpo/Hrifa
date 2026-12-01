# HANDOFF: governance arc (written at the start of M9, 2026-11-30; superseded by PROGRESS.md)

**M9 is done (see `PROGRESS.md` log); resume from `PROGRESS.md` "Next action" (M10). The "Where the work is" and "Rules that bite here" sections below still apply; "M9 in short" is history.**

For a fresh session. Read this, then `ARC.md` ("Decisions" D7, D16, D17; "### M9"; "Stop-and-ask conditions") and `PROGRESS.md` "Next action". Nothing else up front; grep `shell/DECISIONS.md` by id only (about 270 KB).

## Where the work is
- Worktree: `C:\Data Files\Projects\Hrifa\.claude\worktrees\governance-arc`, branch `worktree-governance-arc`, pushed and in sync with origin. Work from `shell/` inside it. The human merges into `main` (`git merge worktree-governance-arc` from the main checkout); never merge yourself. Unreviewed work stays off `main` (D17); D0's Stop fix and M1 to M4 (docs) are still "built, unreviewed" and go to the M11 review.
- Done: D0, Setup, C0, M1 to M7c (M5, M6, M7b+M7c reviewed by claude-code opus, PASS). M8 skipped by the human (see ARC.md M8 and BACKLOG "Saved-desk compatibility tests"). Left: M9 (CI), M10 (pre-commit + commit-msg hooks, builder), M10b (gate receipts, builder), M11 (one review over the whole branch, gate, human checkpoint).
- Locks: none held; the main checkout's `shell/arcs/LOCKS.md` had none at the last check. M9's paths (`.github/workflows/verify.yml`, `deploy-pages.yml` shell line, `shell/.github/workflows/npm_test.yml`) are owned or lock-free.
- Gate: `corepack yarn check:governance` (about 1 min): last run exit 0, boundaries 1287 files / 0 violations, vitest 4 files / 860 passed.
- Dependencies installed in this worktree (Node 24.18.1). Before any run (bash): `export PATH="/c/Users/apoor/tools/node-v24.18.1-win-x64:$PATH"`, check `node -v`.

## M9 in short (details in ARC.md M9 "Facts")
1. Add a `shell` job to the root `.github/workflows/verify.yml`: `actions/checkout`, `actions/setup-node` with `node-version-file: shell/.nvmrc`, `corepack enable`, then in `shell/`: `yarn install --immutable`, `yarn typecheck`, `yarn check:boundaries`, `yarn lint`, `yarn format:test`, `yarn build`. Push; read the run with `gh run list --branch worktree-governance-arc` and `gh run view <id> --log-failed`. Baselines run on GitHub, never on the PC.
2. Keep only the steps that are green on CI; each red step becomes a BACKLOG item (`lint` and `format:test` may be red from legacy debt; not measured on this branch, CI decides). Do not fix legacy debt here. A red step for reasons outside this arc is a stop-and-ask.
3. `deploy-pages.yml`: its single `setup-node` (Node 22) also serves the legacy custom-reader, so add a second `setup-node` (`node-version-file: shell/.nvmrc`) right before the shell build step instead of editing line 37.
4. Delete `shell/.github/workflows/npm_test.yml` (GitHub only reads root workflows; it never ran).
5. Acceptance: the `shell` job is green on the branch push (run link in PROGRESS); vitest step only if CI's own run of it is green, otherwise BACKLOG.

## Human decisions this session (recorded in ARC.md / PROGRESS.md / memory)
- Batch the M7b and M7c reviews (done). Builder runs: "a 100k floor is to be expected": cap builders at 100k and log measured usage from the task notification (agents under-report).
- Skip M8 while the models and the node/data-block system are being reworked; do it after the revamp (BACKLOG).
- Usual development happens in the main checkout; worktrees only for isolated work like this arc (memory). Antigravity loads only `AGENTS.md` automatically and follows none of its pointers (it reads the new one when opened on this worktree).
- Still open, not blocking: Extended typography tier font weights; keep or remove the `uiFonts` picker.

## Rules that bite here
- Every commit message ends with `Agent: claude-code` and the co-author line (D16). Write the message to a file in the job tmp folder and use `git commit -F <file> -- <paths>` after `git add -- <paths>`. The worktree guard refuses git in compound commands (and in the same command as a `PATH` export): run plain, separate git commands.
- `corepack yarn vitest <file>` only (never add `run`). One test file at a time; the gate once per milestone.
- Never bulk `oxfmt`/`format:write`/`--fix`. To see wanted formatting without writing: `node_modules/.bin/oxfmt -c oxfmt.config.mjs --stdin-filepath <file> < <file>`; fix by hand.
- No PowerShell `Set-Content`/`WriteAllText`; use the Read/Write/Edit tools.
- Coordination files (`LOCKS.md`, `DECISIONS.md`, `BACKLOG.md`) are edited on this branch (the session's isolation blocks the main checkout) and reach `main` with the merge. Read the main checkout's `shell/arcs/LOCKS.md` before taking a lock.
- Review order (D17): Claude reviewer (opus, `shell/.claude/agents/reviewer.md`; the `builder`/`reviewer` agent types are not loaded in a worktree-root session, so use a general-purpose agent told to follow those files), else a fresh session in another tool, else "built, unreviewed".
