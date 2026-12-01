# ARC: CI green

Workstream `arcs/ci-green` (one-off). Setup and rules: `shell/CLAUDE.md`, "Several arcs at once"; template `ARC.template.md`.

## Goal
CI's `Shell checks` job runs every shell check on every push: `typecheck`, `check:boundaries`, `lint`, `format:test`, `vitest` and `build`. Today it skips `lint`, `format:test` and `vitest` (GOVERNANCE-7) because they are red. Two failing tests sit outside every arc's gate, so nothing but the full suite runs them, and nobody runs that. When this arc is done, a broken test, lint error or unformatted file anywhere in `shell/` shows up red on GitHub after the push.

## Parameters
Measured 2026-11-30 (CI run 46542670235, at `d343efb`; local `main` at `632a718` gives the same counts):
- `lint`: oxlint 330 errors and 202 warnings (only errors fail the step), stylelint green. 240 errors are in scratch scripts under `arcs/interval-placement/` (`m2b/`, `m2c/`, `required/`). The other 90 are in 5 app files: `src/pages/point-construction/PointConstructionEngine.ts` 78 (curly 72, no-param-reassign 2, no-unused-vars, no-multi-assign, operator-assignment, prefer-const), `src/pages/PointConstruction.page.tsx` 6 (curly 5, no-duplicate-imports), `src/theme/contrast.ts` 4 (curly), `src/pages/ThemeEditor.page.tsx` 1 (curly), `src/pages/UsernameSeeds.page.tsx` 1 (no-duplicate-imports).
- `format:test`: 15 files. 14 are the same arc scratch scripts; the only app file is `PointConstructionEngine.ts`.
- `vitest`: 2 of 475 files fail on CI and locally, every run: `src/components/PianoRoll/PianoRoll.resize.test.tsx` ("edge zones are min(6 px, a third of the width) ...": `expected "vi.fn()" to be called with arguments: [ [ 's' ], 1 ]`) and `src/pages/CompositionWorkbench.page.test.tsx` ("keeps a node's setup controls in the inspector, and reachable when it is hidden": `Expected container to be an Element ... but got null`). A full CI vitest run takes about 11 minutes.

Human decisions (2026-11-30): skip `arcs/**` in lint and format ("skip arcs/**"); Point Construction may be touched for lint and format fixes only ("ok to touch point construction"); vitest runs on every push ("run on every push").

- Owned paths: `arcs/ci-green/`.
- Shared paths it may touch (each under an `arcs/LOCKS.md` row while edited): `oxlint.config.mjs`, `oxfmt.config.mjs` (or the oxfmt ignore file it reads), `package.json` (setup only), the 5 app files above (`src/pages/point-construction/` has no active arc; human OK above), `src/components/PianoRoll/` (shared component), `src/pages/CompositionWorkbench.page.test.tsx` and, only if the test shows a real regression, the code it tests, `../.github/workflows/verify.yml`, `BACKLOG.md` (remove the three "CI: ..." items).
- Check command: `corepack yarn check:ci-green` = `npm run typecheck && npm run check:boundaries && npm run format:test && npm run lint`. It is red at setup by design (that is the goal); M1 turns it green. The two failing test files are run by name in M2. The full vitest suite is never run on the PC: CI runs it after the push (M3).
- DECISIONS prefix: `CIGREEN`.
- Concurrency: path-scoped commits per milestone, locks released after the commit (template rules).

## Non-goals
- No behavior change in Point Construction, the theme or the PianoRoll beyond what M2 proves is a regression.
- Lint warnings stay (they do not fail the step); no rule is turned off to make the count drop.
- Arc scratch scripts are not cleaned up or moved.
- No repo-wide `format:write` or `oxlint --fix`: fixes are on named files only (format guard hook).

## Milestones

### C0: Context scan
- Template C0. Also confirm no other arc's check passes `arcs/` paths to oxlint or oxfmt (a grep of `package.json` and `scripts/` found none on 2026-11-30).
- Acceptance:
  - [ ] PROGRESS.md notes the scan result
- Human checkpoint after: no

### M1: Lint and format green
- Scope: add `arcs/**` to the oxlint `ignorePatterns` and to oxfmt's ignore list; fix the 90 errors in the 5 app files and format `PointConstructionEngine.ts`. `curly` may be fixed with `oxlint -c oxlint.config.mjs --fix <the named files>`; the other rules are fixed by hand, each keeping the same behavior (Point Construction has no tests, so the reviewer checks the non-curly edits line by line). Formatting is fixed by hand, checked with `oxfmt -c oxfmt.config.mjs --check <file>`.
- Acceptance:
  - [ ] `check:ci-green` passes (lint 0 errors, format 0 files)
  - [ ] the diff of the 5 app files changes no behavior: braces, the merged duplicate imports and the 6 hand-fixed lines only (reviewer)
  - [ ] `CIGREEN-1` in `DECISIONS.md`: registers the prefix and records "arc folders are not linted or format-checked" (amends GOVERNANCE-7)
- Human checkpoint after: no

### M2: The two failing tests
- Scope: for each test, find whether the test is out of date (the behavior changed on purpose: find the commit and its `DECISIONS.md` row) or the code regressed. Out of date: update the test to the current intended behavior. Regression: stop and ask before changing code (PianoRoll is shared; workbench code belongs to the paused workbench arc).
- Acceptance:
  - [ ] `check:ci-green` passes
  - [ ] `corepack yarn vitest src/components/PianoRoll/PianoRoll.resize.test.tsx src/pages/CompositionWorkbench.page.test.tsx` passes, 3 runs in a row
  - [ ] PROGRESS.md names the cause of each failure (commit and why)
  - [ ] if PianoRoll code changed: `check:workbench` passes (consumer check)
- Human checkpoint after: only if a regression was found

### M3: Turn the checks on in CI
- Scope: add `Lint`, `Format` and `Vitest` steps to the `shell` job in `../.github/workflows/verify.yml` (replace the comment about the M9 baseline); remove the three "CI: ..." items from `BACKLOG.md`; update GOVERNANCE-7's status note through `CIGREEN-2`.
- Acceptance:
  - [ ] `check:ci-green` passes
  - [ ] after the human pushes: the `Shell checks` job on GitHub is green with all six steps (run id in PROGRESS.md)
- Human checkpoint after: yes (the push is the human's)

## Stop-and-ask conditions
- Template conditions.
- A lint error can only be fixed by changing behavior.
- A failing test is a real regression (M2).
- CI shows a failure that does not reproduce on the PC.

## Budget
One builder run per milestone (M1 100k tokens, M2 100k), max 2 attempts each; M3 is done by the orchestrator directly (one workflow file, one BACKLOG edit).
