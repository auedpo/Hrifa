# ARC: Node trees as data-blocks (workbench, successor of the objects arc)

**Status: DRAFT 2026-11-26, awaiting the human's approval before C0.** The previous arc ("Timeline: material lanes and realizations in time", really the objects, lanes, modifiers and Tracks phase) is archived as `old/ARC.objects.md` / `old/PROGRESS.objects.md`; everything in it is done except what is listed here. Its binding rules are in `DIGEST.md` and `DECISIONS.md` (W-66 to W-86).

## Goal
The workbench's node graph stops being React-bound and unsaved: a node tree is a data-block (saved, undoable, shared by reference like any other), a headless evaluator runs it without the canvas, and an object can use a tree as a modifier. The direct path (data-block, Outliner, Arranger, modifiers, no wiring) keeps working and stays first (W-67 and the "direct path first" rule).

## Working agreement
Unchanged from the objects arc (`old/ARC.objects.md`, "Working agreement"): the orchestrator proposes and decides, the human steers; look, sound, feel and contract changes are the human's call; baseline reset (no saved-project compatibility); Blender vocabulary (`VOCABULARY.md`); two reviews per milestone at most. Standing size rule for this arc's files: `shell/CLAUDE.md` rule 4 ("Keep the arc files small").

## Parameters
- Owned paths: `src/pages/composition-workbench/**` (tests and `ARCHITECTURE.md` included), `arcs/workbench/`.
- Shared paths it may touch (lock row first): `src/pages/CompositionWorkbench.page.tsx`, `src/ui/`, `src/components/`, `src/theme/`, `package.json`, `vite.config.mjs`, `.claude/agents/`, the `CLAUDE.md` files.
- Check command: `corepack yarn check:workbench` (exists), once per milestone before the commit, in PowerShell with Node 24 on PATH and `VITEST_MAX_WORKERS=4`. The load failures seen earlier came from a stray Python search process, not from workers or Defender.
- Concurrency: same checkout and branch; path-scoped `git add` and `git commit -- <paths>`; DECISIONS prefix `W-` (next free id).

## Preconditions
- `check:workbench` green before each code milestone (if red only because of another arc's files: shell rule 14).
- The human's dev server is http://127.0.0.1:5174 (builders never start or stop it).

## Non-goals
- No full U9 (Data tab with the data-block's own properties), no Solo [S], no U5: all in `BACKLOG.md` ("Deferred from the objects arc").
- No rolling scheduler, no tempo or meter changes over time.
- No change to the Mixer, the harmonic lab, or the contracts in `DIGEST.md` item 8.

## Milestones

### Done in the setup of this arc (2026-11-26)
- Shared `MuteButton` (W-86) used in the Outliner, Arranger bands and tracks, Properties, modifier cards and the Mixer.
- "Edit data" button in Properties > Data (opens the object's data-block in the Data-block editor).
- Docs: arc archived, standing size rule, U5 removed, deferred items in BACKLOG, stale stage doc row removed.

### X1: Modifiers tuning by ear (human, any time)
- The human listens to `Harmonize`, `Melodicize` and `Snap to Pitch Set` on real material and says what to change. Orchestrator applies small tweaks directly. No gate until a code change.
- Human checkpoint: **yes** (listen). Not blocking O4a.

### C0: Context scan
- Read `shell/ARCHITECTURE.md`, `DECISIONS.md`, `BACKLOG.md`, the Status of every other arc and `arcs/LOCKS.md`; note who imports from `runtime/` (Scale Explorer imports `composition-workbench/audio/*` and `forteCatalog.ts` only). Record the result in PROGRESS.md.
- Human checkpoint: no.

### O4a: Headless graph evaluator
- Scope: extract from `runtime/NodeEvaluationRunner.tsx` and `runtime/useNodeEvaluation.ts` a non-React function that evaluates a node tree (instances, routes, per-node state) into outputs; the canvas keeps using it with no visible change.
- Acceptance: [ ] `check:workbench` passes [ ] node tests evaluate a tree headless and equal the runner's outputs [ ] DECISIONS row.
- Human checkpoint: no.

### O4b: Node trees as data-blocks
- Scope: `node-tree` record (instances, routes and each node's persisted state), the canvas edits the active tree, a header bar (picker, New, Make single user, users), unattached scratch trees stay alive (the playground). Changes a stored record: consumer table first (`Panel or op | Reads | Shows or does`), split into (a) types, validation, migration and (b) evaluator hook-up, ops and scenario tests, then the UI thin slice.
- Human checkpoint: **yes** (look).

### O4c: Group Input and Output, and the Node tree modifier
- Scope: Group Input and Output nodes, a Node tree modifier on objects (the tree outputs one cycle; mapping after).
- Human checkpoint: **yes** (listen).

### End of arc: review
- The human reviews the BACKLOG leftovers ("L2 review leftovers", typing-mode centering in scrub boxes, deferred items) and decides which become the next arc. Then archive this arc.

## Stop-and-ask conditions
- A criterion can't be met after 2 builder attempts.
- A change is needed outside Owned or Shared paths, or to the contracts in `DIGEST.md` item 8.
- A shared path needed is locked by another arc.
- Any decision about look, sound or musical behavior not settled by confirmed scenarios.

## Budget
Max 2 builder attempts per milestone; then stop and report. Builder briefs follow `shell/CLAUDE.md` cost rules 7 to 9 (hard token cap, named files, one concern).
