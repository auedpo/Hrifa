# HANDOFF: governance arc, start of D0 (2026-11-30)

For a fresh session. Read this, then `ARC.md` (Decisions, Dependency D0, Milestones) and `PROGRESS.md`. Nothing else up front.

## Where the work is
- Worktree: `C:\Data Files\Projects\Hrifa\.claude\worktrees\governance-arc` (branch `worktree-governance-arc`, pushed). Work and run everything from `shell/` inside it. `main` does not have these files until the human runs `git merge worktree-governance-arc` from the main checkout.
- Commits so far: `abfa2e9` (arc draft), `f8f988e` (D16 `Agent:` trailer, D17 review order and gate receipts), `804a868` (approval recorded, M8 in, D0 taken by this arc, foundation arc closed).
- Dependencies: installed in the worktree's `shell/node_modules` with Node 24.18.1 (`node .yarn/releases/yarn-4.18.0.cjs install --immutable`, done 2026-11-30, 3 min 8 s, only peer-dependency warnings). No reinstall needed.
- Every commit message ends with `Agent: claude-code` (or the tool used), plus the co-author line (D16).

## Human decisions (2026-11-30, all recorded in ARC.md "Checkpoint decisions")
- ARC.md approved. M8 (DataBlock and Modifier breakage tests) is in.
- "If we can fix the 14 failing test I would like to just get that done": this arc runs D0 now, before Setup. Lock row is in this branch's `arcs/LOCKS.md`.
- `src/lib/core/boundaries.test.ts` may be edited; the foundation arc is closed and owns nothing.
- Still open (not blocking): Extended typography tier font weights; keep or remove the `uiFonts` picker.

## Next action: D0, fix the 14 failing workbench tests
Source: `BACKLOG.md` "check:workbench tests were already red at main" (14 failures in 7 files, plus 3 to 4 suites that time out only at 6 workers).

1. Before running anything: `$env:PATH="$env:USERPROFILE\tools\node-v24.18.1-win-x64;$env:PATH"` (PowerShell) or `export PATH="/c/Users/apoor/tools/node-v24.18.1-win-x64:$PATH"` (bash), then `node -v` must say v24.18.1. Run ONE test file at a time: `node .yarn/releases/yarn-4.18.0.cjs vitest <file>` (never the folder, never the whole suite).
2. Triage the 6 single failures (orchestrator, one run each, classify: stale test after the font/icon/transport commits, or a real bug): `DeveloperMenu.test.tsx`, `NotesEditor.rhythmRoll.test.tsx`, `NotesEditor.tuningRows.test.tsx`, `ReadyLine.test.tsx`, `m2a.inspectorParity.test.tsx`, `notesPanel.page.test.tsx` (all under `src/pages/composition-workbench/`; find exact paths with `git ls-files | grep`). Record the classes in PROGRESS before fixing.
3. Rewrite the 8 failures in `components/ArrangerPanel.test.tsx`, describes "the playhead and the shared Play controller" (line 134) and "Play while the engine is still starting" (line 285). They assume two Play buttons (Outliner and Arranger); since `c616872` and AUDITFIXES-6 the only Play is the header `TransportBar`. Keep every behavior, change only where Play and Stop come from:
   - Render `<TransportBar selectedInstanceId={null} />` next to the panels in `renderArranger()` and in the scene-change test (it needs `DeskProvider` and `CompositionSettingsProvider`, both already there).
   - Query `getByRole('button', { name: 'Play' })` and `{ name: 'Stop' }` (exact names; the header has one of each). Playing state is `aria-pressed` on Play, not a Play/Stop label swap.
   - Header behavior (`TransportBar.tsx:318-361`): Play does nothing while playing; Stop calls `transportStore.requestStop()` then `engine.stopAll()`. The mock (`components/sceneEngineMock.ts`) `stopAll` calls `stopSource` per live session, which increments `mockEngineState.stopped`.
   - The two playhead tests (Outliner Play / Arranger Play) become one: header Play draws the line, it follows the clock, header Stop ends it.
   - "the Arranger Play is disabled with a reason": now the header Play's `title`/`data-info` (`TransportBar.refusal.test.tsx` covers the store-level refusal; keep this one because it checks the real desk-derived reason "Add an object with data").
   - Add `transportStore.reset()` to `beforeEach` (as `TransportBar.refusal.test.tsx` does) so a pending start never leaks between tests.
   - If a pending-start test fails because header Stop does not cancel a pending start, that is a real behavior question: stop and report, do not change `useScenePlayback`.
4. Timeouts at 6 workers (`ScenePanels`, `ArrangerPanel` sub-row, `deskStorage`, `scaleConstruction`): flaky tests are defects. Split heavy suites by `describe` into separate files; do not raise timeouts.
5. Close D0: run `corepack yarn check:workbench` once (the orchestrator, not a builder), record the exact pass/fail counts in PROGRESS, commit path-scoped with `Agent:` trailer, release the lock row only after the commit, update the BACKLOG item.

Then: Setup (lock `package.json`, add `check:governance` exactly as in ARC.md Parameters), C0, M1 onward.

## Rules that bite here
- Never run bulk `oxfmt`, `format:write` or `--fix` (a hook blocks it); fix format by hand in named files; check with `oxfmt -c oxfmt.config.mjs --check <file>`.
- No PowerShell 5.1 `Set-Content`/`WriteAllText` for files; use the Read/Write/Edit tools.
- Builders get a token budget and named files in the brief (`shell/CLAUDE.md` workflow cost rule 7). D0 step 3 fits one builder run at 100k, or the orchestrator directly.
- Review order (D17): Claude reviewer, else a fresh session in another tool with `shell/.claude/agents/reviewer.md`, else leave it "built, unreviewed" on the branch.
- No audio, no Play clicks in a real browser without asking.
