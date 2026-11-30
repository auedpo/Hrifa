# PROGRESS

## Status
- Arc: governance (`arcs/governance`)
- Current milestone: D0 (14 failing workbench tests), then Setup
- State: building D0 (ARC.md approved 2026-11-30; M8 in)
- Source: `_Ideas/Locked Decisions by Branch.md` (Gemini Q&A, 2026-11-30) is superseded by `ARC.md` "Decisions"; every R item there corrects a claim that did not match the code.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Draft | ARC.md, DIGEST.md, PROGRESS.md written in worktree `governance-arc` (`abfa2e9`) | - | Verified 2026-11-30: D2 counts (7 files), D4 zeros, commit-size history (D5), `reviewer.md:11` whole reads, `validateInsertFxList` has no range checks, no SynthPatch fixtures exist |
| Draft 2 | Added D16 (`Agent:` trailer), D17 (review order without Claude usage + gate receipts), M10b, AGENTS.md reading rules | - | Human OK 2026-11-30 for the four additions; causes from the Antigravity transcripts (46 KB read cap, non-recursive `**`, self-review) |
| D0 step 2 | 6 single failures run alone (Node 24.18.1): 5 stale tests fixed, 1 load-only, 0 product bugs | Alone: `DeveloperMenu` 3/3, `NotesEditor.rhythmRoll` 3/3, `.tuningRows` 6/6, `ReadyLine` 2/2, `notesPanel.page` 14/14; `m2a.inspectorParity` 3/3 unchanged | Causes: `4db43a2` added `uiFont` to stored options; `e4c36e2` default tool is Pointer (tests now pick Pencil); W-114 `0f9e685` removed `<b>` (test asserts no `<b>`); `c616872` removed "Play selected node" (2 lines dropped, the other assertions carry the behavior). `ReadyLine.tsx` JSDoc still says "shown bold" (BACKLOG). `yarn vitest` is already `vitest run`: never add `run` |
| D0 step 3 | `ArrangerPanel.test.tsx` rewritten against the header `TransportBar` (exact `Play`/`Stop`, `aria-pressed`, `transportStore.reset()`) | Alone, twice: 21 passed, 3 skipped (24) | Two playhead tests merged into one; its frame check is `frameLoop.size` (raw rAF count includes Mantine tooltip frames). 3 tests `it.skip` pending questions 3 and 4 below. Also W-77 sub-row failed once alone: the first-load `findByRole` waits now use 5 s like `renderArranger()` (3 places) |

## Shared touches (locks taken)
- `src/pages/composition-workbench/` failing test files (D0): taken 2026-11-30 on this branch (`arcs/LOCKS.md`), human OK.

## Open questions for human
1. Extended typography tier: which font weights may it use (400 only, or 400 and 600)? Look decision; it only affects the M1 row text.
2. `uiFonts` picker: keep or remove? Not needed for this arc; it stays a follow-up until you say.
3. (D0, blocks closing D0) Stop while the scene is still starting: header Stop does not cancel a pending start (it never clears the request in `useScenePlayback`), so the scene plays once loading ends; a second Play click during the wait cancels instead. Recommended: Stop always cancels. Fix sits in workbench paths (`TransportBar.tsx` or `useScenePlayback.ts`), needs a lock.
4. (D0) The scene playback messages ("Playing the scene.", "Preview complete.", "The scene could not start.") are shown nowhere since AUDITFIXES-6 moved Play to the header, and header Play does not light during a pending start. Recommended: BACKLOG item for the workbench arc (look decision), test stays skipped.

## Next action
Human answers question 3 (and 4). Meanwhile D0 step 4: gate run at 6 workers to list current timeouts, then split heavy suites by `describe` (`ArrangerPanel.test.tsx` takes 29 to 41 s alone).
