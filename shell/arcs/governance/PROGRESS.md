# PROGRESS

## Status
- Arc: governance (`arcs/governance`)
- Current milestone: Setup (D0 done 2026-11-30)
- State: D0 closed, gate green; next is Setup (ARC.md approved 2026-11-30; M8 in)
- Source: `_Ideas/Locked Decisions by Branch.md` (Gemini Q&A, 2026-11-30) is superseded by `ARC.md` "Decisions"; every R item there corrects a claim that did not match the code.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Draft | ARC.md, DIGEST.md, PROGRESS.md written in worktree `governance-arc` (`abfa2e9`) | - | Verified 2026-11-30: D2 counts (7 files), D4 zeros, commit-size history (D5), `reviewer.md:11` whole reads, `validateInsertFxList` has no range checks, no SynthPatch fixtures exist |
| Draft 2 | Added D16 (`Agent:` trailer), D17 (review order without Claude usage + gate receipts), M10b, AGENTS.md reading rules | - | Human OK 2026-11-30 for the four additions; causes from the Antigravity transcripts (46 KB read cap, non-recursive `**`, self-review) |
| D0 | 14 red workbench tests fixed (`8251d53`, `c3501c8`, and the "D0 step 4-5" commit): 5 stale after `4db43a2`/`e4c36e2`/W-114/`c616872`; 8 `ArrangerPanel` rewritten for the header transport; 1 real bug (header Stop did not cancel a pending start, human "Stop cancels": `PlaybackRuntime.clearAllRequests()`); 8 load flakes (first desk-load waits 5 s, `deskStorage` add before load, `scaleConstruction` cheaper loop) | `check:workbench` (6 workers): before 8 failed / 2384 passed / 3 skipped (exit 1); after 194 files, 2394 passed, 1 skipped, exit 0 (237 s) | Reviewed by: none, built, unreviewed (D17: batch review later; the Stop fix is the only source change). Skipped test = BACKLOG "Scene playback messages are shown nowhere" (human "Backlog it"). `yarn vitest` is already `vitest run`: never add `run` |

## Shared touches (locks taken)
- D0 locks (failing test files, `TransportBar.tsx`, `playbackRuntime.ts`): released after the D0 commit.

## Open questions for human
1. Extended typography tier: which font weights may it use (400 only, or 400 and 600)? Look decision; it only affects the M1 row text.
2. `uiFonts` picker: keep or remove? Not needed for this arc; it stays a follow-up until you say.

## Next action
Setup: lock `package.json`, add `check:governance` exactly as in ARC.md Parameters, commit `arcs/governance/` + `package.json`, release; then C0.
