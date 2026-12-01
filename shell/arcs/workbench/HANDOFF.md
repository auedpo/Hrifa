# HANDOFF: workbench fixes arc (2026-12-01)

For the orchestrator of a fresh session started in `shell/` (so the `builder`, `reviewer` and `scout` agent types exist; if one is "not found", stop and tell the human). Read `shell/WORKFLOW.md`, then `ARC.md` and `PROGRESS.md` here. Delete this file at the M1 commit.

## State
- `ARC.md` is a DRAFT. The human chose its scope on 2026-12-01 but has NOT approved the file: show the milestone list in plain words (one line each, WAV first) and ask for approval, plus the M4 question in `PROGRESS.md`. Write their answer into `ARC.md` (Checkpoint decisions) before C0.
- Previous arc (drag-snap, W-124/W-125) is closed and archived in `old/*.drag-snap.md`; `main` pushed at `dbbad45`, then this draft commit. `arcs/LOCKS.md` empty.
- Unrelated uncommitted files belong to other work (`components/DataBlockMenu.*`, `dataBlocks/dataBlockMenuModel.ts`): never stage them.
- No `package.json` change is needed: M1's extra gate is `check:foundation` (covers `src/lib/audio`).

## After approval
1. C0 (orchestrator): the scan in `ARC.md`; log it in `PROGRESS.md`.
2. M1: lock `src/lib/audio/wavEncoder.ts` and `wavEncoder.test.ts` (reason "workbench fixes M1"), re-read `LOCKS.md`, then launch `builder` with a brief that names: `arcs/workbench/ARC.md` M1 section only (no DIGEST yet: write a short `DIGEST.md` first if more than one builder milestone follows, WORKFLOW cost rule 6); the two files; budget 100k tokens, 50 calls target, stop at 75 calls; every rule with its reason; `corepack yarn vitest src/lib/audio/wavEncoder.test.ts` as its only test run, plus `corepack yarn typecheck` once; never oxfmt in write mode; no commits or locks; report in 300 words.
3. Reviewer (about 40k), then `check:workbench` and `check:foundation` via `node scripts/gate-receipt.mjs <check> --arc workbench` (Node 24 on PATH, `VITEST_MAX_WORKERS=6`, code staged first), commit path-scoped, release the locks, STOP for the human's Bitwig import test.
