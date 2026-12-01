# PROGRESS: CI green

## Status
COMPLETE 2026-12-01. All milestones done; M3 ticked after the first all-green GitHub run; archived into `arcs/ci-green/old/`.

## C0 scan (2026-11-30)
- No arc is active on M1/M2 paths: workbench has no active arc (Arc C closed, `49fad6c`), so `src/pages/composition-workbench/` and `CompositionWorkbench.page.test.tsx` are unowned (human OK via the approved ARC.md); nothing owns PianoRoll or Point Construction. Interval Placement is at M3 (layout question); its scratch scripts under `arcs/interval-placement/` are what M1 stops linting.
- Paused or waiting: affine-focus (M3+M4 human review), pitch-output, ratio-rhythm. `audit-fixes` PROGRESS still says "not merged", but it was merged in `6080a17` (stale status, not this arc's to edit).
- No locks held by others. No `package.json` or `scripts/` entry passes `arcs/` paths to oxlint or oxfmt.
- Relevant rows: GOVERNANCE-7 (CI steps left out), GOVERNANCE-5 (pre-commit oxfmt check on staged files). BACKLOG "CI: ..." items x3.
- The C0 box is ticked with M1's commit: a tick needs a passing gate receipt, and the gate is red until M1.

## Shared touches (locks taken)
- Setup: `package.json` (add `check:ci-green`), released after the setup commit `d835f83`.
- M1: `oxlint.config.mjs`, `oxfmt.config.mjs`, the 5 app files, `scripts/check-boundaries.mjs`; released after the M1 commit `03a7377`.
- M2: `src/components/PianoRoll/`, `src/pages/CompositionWorkbench.page.test.tsx`; released after the M2 commit.

- M3: `../.github/workflows/verify.yml`; released after the M3 commit.

## Next action
None: arc closed.

## Log
- Setup: `check:ci-green` added (`d835f83`); red by design until M1 (lint 330 errors, format 15 files).
- C0: scan above.
- M1: `arcs/**` ignored in oxlint/oxfmt, 90 app-file lint errors fixed, engine formatted (one oxfmt -c run, human OK, esbuild-identical), ThemeEditor ceiling +14 B (human OK "1"). Gate `check:ci-green` exit 0: typecheck ok, boundaries 0 violations, format 0 files, oxlint 0 errors / 202 warnings, stylelint ok (receipt 07905218b2408bb8). Reviewed by: claude-code reviewer (opus), approve plus the ceiling scope finding. Runs: builder fresh, sonnet, 79k tokens / 23 calls (budget 100k; used oxfmt via stdin on 3 files against the brief, disclosed); reviewer fresh, opus, 80k / 13 calls (budget 60k, over).
- M2: both tests out of date, test-only fixes. PianoRoll resize: right-edge resize snaps the note's END to the grid since `e4c36e2` (2026-11-29, default Auto grid too; no DECISIONS row, BACKLOG item added), expected delta 1 -> 0.875; human: "yes keep it". Workbench page test: `0038c34` rebuilt the inspector on `Section` (`data-kit="section"`, `src/ui/Kit.tsx:210`), selector updated. The two files: 41/41 passed 4 runs (builder) + 1 (orchestrator). Gate `check:ci-green` exit 0 (receipt 0f2356f4d3bed5ee). Reviewed by: claude-code reviewer (opus), out of date x2; fixed its finding (comment cited W-94). Runs: builder fresh, sonnet, 93k / 28 calls (budget 100k); reviewer fresh, opus, 65k / 6 calls (budget 30k, over: the base read cost is about that).
- M3 closed: GitHub run 46582516458 on `66c20a3` green, all six Shell checks steps (Typecheck, Import boundaries, Lint, Format, Vitest 477/477 files, Build); `check:ci-green` exit 0 (receipt e3b0c44298fc1c14). The run before it (46580745973) failed only on the affine-focus paging timeout, fixed in `a83ef2e`.
