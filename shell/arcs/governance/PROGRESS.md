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
| D0 step 3 | `ArrangerPanel.test.tsx` rewritten against the header `TransportBar` (exact `Play`/`Stop`, `aria-pressed`, `transportStore.reset()`) | Alone, twice: 21 passed, 3 skipped (24) | Two playhead tests merged into one; its frame check is `frameLoop.size` (raw rAF count includes Mantine tooltip frames). 3 tests skipped pending the human. Also W-77 sub-row failed once alone: the first-load `findByRole` waits now use 5 s like `renderArranger()` (3 places). Commit `8251d53` |
| D0 Stop fix | Human: "Stop cancels" (a pending start), "Backlog it" (playback messages shown nowhere). `PlaybackRuntime.clearAllRequests()`; header Stop button and Space-stop call it before `requestStop()`/`stopAll()` | `ArrangerPanel` 23 passed, 1 skipped; `TransportBar.refusal` 3/3 (alone) | The 2 Stop tests failed before the fix, pass after. Lock row added for `TransportBar.tsx` + `playbackRuntime.ts`. BACKLOG item for the messages; its test stays skipped |
| D0 gate 1 (before Stop fix) | `check:workbench`, 6 workers | 8 failed, 2384 passed, 3 skipped (194 files, 261 s), exit 1 | All 8 load-only: 6 `findBy` 1 s waits on the async desk (`ScenePanels` x3, `workbenchSessions.page`, `chordPanel.page`, `m2a.inspectorParity`), `deskStorage` save count read before the write settled, `scaleConstruction` 5 s test timeout (node) |

## Shared touches (locks taken)
- `src/pages/composition-workbench/` failing test files (D0): taken 2026-11-30 on this branch (`arcs/LOCKS.md`), human OK.

## Open questions for human
1. Extended typography tier: which font weights may it use (400 only, or 400 and 600)? Look decision; it only affects the M1 row text.
2. `uiFonts` picker: keep or remove? Not needed for this arc; it stays a follow-up until you say.

## Next action
D0 step 4: fix the 8 load-only failures from gate 1 (wait on settled state, split heavy suites by `describe`; never raise timeouts), each file alone, then step 5 (gate once, commit, release both lock rows, update BACKLOG).
