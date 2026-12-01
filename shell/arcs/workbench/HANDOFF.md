# HANDOFF: drag-snap arc (2026-12-01)

For the orchestrator of a fresh session started in `shell/` (so the `builder` and `reviewer` agent types exist; if either is "not found", stop and tell the human). Read `shell/WORKFLOW.md`, then `ARC.md` and `PROGRESS.md` here, then do these steps in order. Delete this file at the M1 commit.

## State
- `ARC.md` approved by the human 2026-12-01; decision W-124 (`268e875`); C0 scan in `PROGRESS.md`.
- `main` pushed and clean of this arc's work; CI green (run 46582516458, 477/477 files). `arcs/LOCKS.md` empty.
- Unrelated uncommitted files in the checkout belong to other work (e.g. `components/DataBlockMenu.*`, `dataBlocks/dataBlockMenuModel.ts`): never stage them; commit path-scoped only.

## 1. Setup (orchestrator, about 10 minutes)
1. Add a `package.json` row to `arcs/LOCKS.md` (arc `workbench`, reason "drag-snap setup: widen check:workbench"); re-read the file.
2. In `check:workbench` (`package.json` line 21) add `src/components/PianoRoll` to: the oxfmt glob (a second quoted glob `"src/components/PianoRoll/**/*.{ts,tsx}"`), the oxlint paths, and the `vitest run` paths. Nothing else in `package.json`.
3. Node 24 on PATH, `VITEST_MAX_WORKERS=6`, then `node scripts/gate-receipt.mjs check:workbench --arc workbench` (from Git Bash use `node .yarn/releases/yarn-4.18.0.cjs` if `corepack` fails). Expect about 5 to 7 minutes. If it is red only on files outside this arc's paths, stop and report (WORKFLOW "Several arcs at once", rule 14). If PianoRoll format or lint is red, that is pre-existing debt now exposed: report it to the human before fixing.
4. Stage `package.json` first, then run step 3 (the receipt hashes the staged non-Markdown diff), tick C0, log Setup in `PROGRESS.md`, commit `-- package.json arcs/workbench arcs/LOCKS.md`, then remove the lock row and commit `arcs/LOCKS.md`.

## 2. M1 builder (lock first)
Add lock rows for `src/components/PianoRoll/` and for `src/pages/composition-workbench/rhythmRollModel.ts`, `components/NotesEditor.tsx`, `components/RhythmRollEditor.tsx` (reason "drag-snap M1, W-124"). Then launch `builder` with this brief:

> Arc `arcs/workbench`, milestone M1 "Hybrid snap in the controller". Read `arcs/workbench/DIGEST.md` and the M1 section of `arcs/workbench/ARC.md` (the six-case table is in its Parameters). Nothing else up front.
> Budget: 100k tokens hard limit, tool-call target 50; at the budget or about 75 calls, stop and report what is done and what remains. Read each named file once, batch independent reads and edits, one test file per check, no re-reading after an edit.
> Do:
> 1. `src/components/PianoRoll/pianoRollController.ts`: replace the `snapAbsolute` block in `computeGesturePreview` (about lines 366 to 380) with the W-124 rule. Candidates for the dragged edge: grid targets (`snapQuarters(q, 'nearest')` when given, else `Math.round(q / snapUnit) * snapUnit`) and offset targets (the anchor's drag-start edge plus any whole multiple of each offset step). For `move`, try both the start and the end (`anchor.start + anchor.duration`) and keep the candidate delta nearest the unsnapped delta. `resizeStart` uses start targets only, `resize` end targets only. Keep `bypassSnap`, the `Math.max(0, ...)` floors and the group clamp below unchanged. Ties: keep the grid target (no table case ties; do not invent one).
> 2. Add an optional offset-steps input (e.g. `snapSteps?: readonly number[]`) to the controller context and to `PianoRoll`'s props next to `snapQuarters` (`PianoRoll.tsx:266`, passed on near line 745); default `[snapUnit]`.
> 3. `src/pages/composition-workbench/rhythmRollModel.ts:99`, `ratioGridSourceFor`: also return `snapSteps: [span / ratio.numerator, span / ratio.denominator]`. Pass `ratioGrid?.snapSteps` to `PianoRoll` in `NotesEditor.tsx` (usage at 1288, memo at 593) and `RhythmRollEditor.tsx` (602, memo at 159); undefined otherwise, so the default applies.
> 4. Tests in `src/components/PianoRoll/pianoRollController.test.ts` (use `BASE_CTX`, `snapUnit: 1`): the six cases from the ARC table, each asserting the resulting start and end; a 3:2 case (a note on a 1/3 guide moved by one 1/2 step keeps its offset); a `bypassSnap` case landing exactly where released. Convert "released near X" to a pointer delta from the anchor.
> Check: `corepack yarn check:fast src/components/PianoRoll/pianoRollController.ts src/components/PianoRoll/PianoRoll.tsx src/pages/composition-workbench/rhythmRollModel.ts` and `corepack yarn typecheck`, once each; also run `corepack yarn vitest src/components/PianoRoll/PianoRoll.fluidity.test.tsx` (Shift-drag tests). Never run the gate or a whole test folder; never run oxfmt in write mode (hand-fix format).
> Never edit `ARC.md`/`PROGRESS.md`, take locks or commit. Stop and report if a file outside this list needs a change, or if two confirmed cases cannot both hold.
> Report in at most 300 words: changed paths, exact commands with pass/fail counts, the acceptance checklist, open questions.

## 3. After the builder
Spot-check one case yourself, run `reviewer` (about 40k, inline the diff), then the gate receipt (stage the code first), tick M1, commit path-scoped, release the locks, and STOP at the human checkpoint: the human tries the six cases in the Notes roll and a triplet in the Rhythm roll on the dev server at http://127.0.0.1:5174. Update `docs/` only if a user-facing page covers drag snapping (none does today).
