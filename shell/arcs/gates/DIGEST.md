# DIGEST: gates arc (builders read this + their milestone section of `ARC.md`)

## Contracts and shapes
- Hook entry points (sh, LF, executable): `shell/.githooks/pre-commit`, later `shell/.githooks/commit-msg`. Git runs them with cwd = repo top level (NOT `shell/`); staged paths from `git diff --cached --name-only --diff-filter=ACMR` look like `shell/src/...`. Activated per clone by `corepack yarn hooks:install` (`git config core.hooksPath shell/.githooks`, already in `package.json`). Until the human OKs install, test with `git -c core.hooksPath=shell/.githooks commit ...`.
- Hook shell script: prepend portable Node 24 when present (`$USERPROFILE\tools\node-v24.18.1-win-x64`; in Git's sh convert with `cygpath -u` if available), exit 0 at once when no staged path starts with `shell/`, else `cd shell && node scripts/precommit.mjs`.
- `scripts/precommit.mjs`: exports pure functions (tested) + a `main()` guarded like `scripts/check-boundaries.mjs:714` (`process.argv[1]` equals this file). Built in M1 (GATES-1).
- HOOK TRAP (found in M1): git exports `GIT_DIR` (and `GIT_INDEX_FILE`) to hooks; with `GIT_DIR` set git treats the cwd as the work tree root, so git commands run from `shell/` return `shell/...` paths and diff the wrong tree. Run every git command from the repo top (`REPO_DIR` in `precommit.mjs`) and map paths with `toShellRelative`; keep `GIT_INDEX_FILE` (path-scoped `git commit -- <paths>` uses a temp index). Unit tests cannot catch this: verify hooks with real scratch commits (`git -c core.hooksPath=shell/.githooks commit ...`).
- Pre-commit steps (D1) on staged `shell/src/**` files only: `oxfmt -c oxfmt.config.mjs --check`, `oxlint -c oxlint.config.mjs`, `stylelint` on staged `.css`, `node scripts/check-boundaries.mjs`, typecheck (`tsc -b tsconfig.lib.json` and `tsc -p tsconfig.app.json --noEmit`, both always run, `--pretty false`). Boundaries and typecheck are project-wide: an error whose path is a staged file BLOCKS; any other error prints `WARNING (not blocking, not in your staged files): ...`. No tests. Target < 15 s.
- Partial staging (D2): a file whose index content differs from the working tree is checked as staged content (`git show :<path>`): oxfmt via `--stdin-filepath`; oxlint via a temp copy that keeps its `src/...` relative path (overrides in `oxlint.config.mjs` are path globs). Typecheck uses the working tree; the message says so.
- Every failure message names the tool, the file, and the exact fix command (`node_modules/.bin/oxfmt -c oxfmt.config.mjs <file>` for format; never a bulk/glob write).
- Gate runner (M2, GATES-2): `scripts/run-gate.mjs <arc>` reads `GATES[arc] = [{ name, cmd }]` from `scripts/gates.config.mjs` (exact former commands; `src/lib/gates/runGate.test.ts` diffs them against `arcs/gates/C0.gates-before.md`). Runs every step (`spawn`, `shell: true`, `node_modules/.bin` on PATH), streams + captures output, `parseCounts(name, out)`, `formatSummary`, `buildStamp` -> `shell/.gate/<arc>.json`; exit 1 on any failed step, 2 on unknown arc. Each `check:<arc>` in `package.json` is `node scripts/run-gate.mjs <arc>`.
- Baselines (M3): `gate-baselines/<arc>.txt`, lines `file :: full test name`; compare via the vitest JSON reporter (the vitest step's `cmd` gets reporter args added by the runner, not in the config, so the C0 test stays exact).

## Boundaries
- Owned: `arcs/gates/`, `shell/.githooks/`, `scripts/precommit.mjs`, `scripts/run-gate.mjs`, `scripts/gates.config.mjs`, `scripts/commit-msg.mjs`, `gate-baselines/`, `src/lib/gates/` (tests only).
- Shared, lock first (orchestrator): `package.json`, `shell/CLAUDE.md`, `.gitignore`. Never: `scripts/check-boundaries.mjs`, `scripts/check-fast.mjs`, `vite.config.mjs`, oxfmt/oxlint configs, other arcs' tests.
- Tests in `src/lib/gates/*.test.ts` run in plain Node and are typechecked by `tsconfig.lib.json` (types: node only; import from `vitest`). Load `.mjs` scripts like `src/lib/core/boundaries.test.ts:1-40` (`pathToFileURL` + dynamic import, local interfaces for types).
- Never run oxfmt in write mode on globs; a format-guard hook blocks bulk writes. Name exact files.

## Key files
- `scripts/check-boundaries.mjs:650-716` main(): violations print as `  [tag] <rel path> ...` on stderr, exit 1.
- `scripts/check-fast.mjs:1-99`: Node-24 warning, `spawnSync` helpers, git file listing: copy its style.
- `arcs/gates/C0.gates-before.md`: verbatim step list of all 9 `check:<arc>` gates (M2 must match it).
- Check command: `corepack yarn check:gates` (orchestrator only). Builders: `corepack yarn vitest src/lib/gates/<file>` + `corepack yarn typecheck`.
