# PROGRESS

## Status
- Arc: governance (`arcs/governance`)
- Current milestone: Setup (not started)
- State: awaiting human: approve `ARC.md` (rule 16) and answer the open questions below.
- Source: `_Ideas/Locked Decisions by Branch.md` (Gemini Q&A, 2026-11-30) is superseded by `ARC.md` "Decisions"; every R item there corrects a claim that did not match the code.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Draft | ARC.md, DIGEST.md, PROGRESS.md written in worktree `governance-arc` (`abfa2e9`) | - | Verified 2026-11-30: D2 counts (7 files), D4 zeros, commit-size history (D5), `reviewer.md:11` whole reads, `validateInsertFxList` has no range checks, no SynthPatch fixtures exist |
| Draft 2 | Added D16 (`Agent:` trailer), D17 (review order without Claude usage + gate receipts), M10b, AGENTS.md reading rules | - | Human OK 2026-11-30 for the four additions; causes from the Antigravity transcripts (46 KB read cap, non-recursive `**`, self-review) |

## Shared touches (locks taken)
- None yet.

## Open questions for human
1. Approve `ARC.md`? The R decisions are orchestrator defaults you can overturn; the main ones: no lock-guard hook and no blocking file-count limit (D5), validator gaps listed, not fixed (D1), the larger icon sizes written into UI-RULES §6 (D11).
2. Dependency D0 (14 failing workbench tests): recommended to run as the workbench arc's first item before Arc C's C0, since that arc owns the files. Or let this arc take a lock on the test files?
3. OK to lock `src/lib/core/boundaries.test.ts` (owned by the code-closed foundation arc) for M5?
4. M8 (DataBlock and Modifier breakage tests, about 200k, workbench-owned): include or cut?
5. Extended typography tier: which font weights may it use (400 only, or 400 and 600)? Look decision; it only affects the M1 row text.
6. `uiFonts` picker: keep or remove? Not needed for this arc; it stays a follow-up until you say.

## Next action
Human approves `ARC.md` and answers 1 to 4; then the orchestrator runs Setup (lock `package.json`, add `check:governance`, commit, release).
