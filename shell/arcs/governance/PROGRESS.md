# PROGRESS

## Status
- Arc: governance (`arcs/governance`)
- Current milestone: M3 (M2 built 2026-11-30, its human Antigravity check open)
- State: D0, Setup, C0, M1 closed; M2 built; next is M3 (ARC.md approved 2026-11-30; M8 in)
- Source: `_Ideas/Locked Decisions by Branch.md` (Gemini Q&A, 2026-11-30) is superseded by `ARC.md` "Decisions"; every R item there corrects a claim that did not match the code.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Draft | ARC.md, DIGEST.md, PROGRESS.md written in worktree `governance-arc` (`abfa2e9`) | - | Verified 2026-11-30: D2 counts (7 files), D4 zeros, commit-size history (D5), `reviewer.md:11` whole reads, `validateInsertFxList` has no range checks, no SynthPatch fixtures exist |
| Draft 2 | Added D16 (`Agent:` trailer), D17 (review order without Claude usage + gate receipts), M10b, AGENTS.md reading rules | - | Human OK 2026-11-30 for the four additions; causes from the Antigravity transcripts (46 KB read cap, non-recursive `**`, self-review) |
| D0 | 14 red workbench tests fixed (`8251d53`, `c3501c8`, and the "D0 step 4-5" commit): 5 stale after `4db43a2`/`e4c36e2`/W-114/`c616872`; 8 `ArrangerPanel` rewritten for the header transport; 1 real bug (header Stop did not cancel a pending start, human "Stop cancels": `PlaybackRuntime.clearAllRequests()`); 8 load flakes (first desk-load waits 5 s, `deskStorage` add before load, `scaleConstruction` cheaper loop) | `check:workbench` (6 workers): before 8 failed / 2384 passed / 3 skipped (exit 1); after 194 files, 2394 passed, 1 skipped, exit 0 (237 s) | Reviewed by: none, built, unreviewed (D17: batch review later; the Stop fix is the only source change). Skipped test = BACKLOG "Scene playback messages are shown nowhere" (human "Backlog it"). `yarn vitest` is already `vitest run`: never add `run` |
| C0 | Scan at `main` `49fad6c` (main checkout coordination files) | - | Locks: none. Other arcs: none active in our paths (affine-focus awaits human; interval-placement M3; pitch-output paused; ratio-rhythm research; stage, structure done; foundation closed; audit-fixes status line stale, merged in `6080a17`; workbench Arc C closed and archived on `main`). `main` gained 6 Arc C commits since our base `6080a17`; new DECISIONS row W-122 only (workbench-internal, none of our shared paths). Merge dry run (`git merge-tree`): 1 conflict, `NotesEditor.rhythmRoll.test.tsx` (Arc C fixed it the same way plus new row counts: take `main`'s). D2 at `main`: 7 files 9/8/7/3/2/1/1, unchanged. D4 at `main`: 0 / 0 / 0 (second way: any `pages` import line in ui/components/theme, 0). Importers of our paths: none (parity is new; `check-boundaries.mjs` runs in every gate, so M5 changes reach every arc) |
| Merge `main` | Human OK 2026-11-30: `main` `49fad6c` (Arc C) merged in; `NotesEditor.rhythmRoll.test.tsx` = `main`'s version plus the "opens on Pointer" check; `notesEdits.test.ts` stale after Arc C folded rhythm rows (red on `main` too): `extraVoices: 2` | `check:workbench` on the merged tree: 1 failed (`notesEdits`) / 2407 passed / 1 skipped (195 files, 215 s); then `notesEdits.test.ts` alone 45/45, `rhythmRoll` alone 3/3 | - |
| Setup | `check:governance` added to `package.json` exactly as ARC.md Parameters (lock taken and released; main checkout had no locks) | `check:governance`: typecheck ok, boundaries 1280 files / 0 violations, format ok, vitest 1 file 11 passed, exit 0 | - |
| M1 | `DECISIONS.md`: GOVERNANCE-1 to 13 (prefix registered in the registry table too; D-item to id map in ARC.md M1); `BACKLOG.md`: 12 governance follow-ups + D15 note on the Dual-Resonator item | `collectDecisionIds` finds all 13 ids (232 total); `check:governance`: typecheck ok, boundaries 1283 files / 0 violations, format ok, vitest 1 file 11 passed, exit 0 | Docs only, no builder; reviewed by: none (docs, batch review at M11). Every row claim checked against the code first; suppression count is 53 with the wider pattern (ARC.md's 47 used a narrower one), recorded with its pattern. `AUDITFIXES` is missing from the prefix registry table (not this arc's row; left for audit-fixes or the human) |
| M2 | Root `AGENTS.md` rewritten to stand alone (32 lines: read order, reading/counting rules, five safety rules, hook setup line, `Agent:` trailer, checks, D17 review order); `GEMINI.md` one line importing it; root `CLAUDE.md` item 3 greps `DECISIONS.md` by id (lock on root `CLAUDE.md` taken and released) | Scripted acceptance: 32 lines, both `DECISIONS.md` mentions say grep, 5/5 safety rules, hook line present, every named path exists. `check:governance`: boundaries 1283 files / 0 violations, format ok, vitest 1 file 11 passed, exit 0 | Reviewed by: none (docs, batch review at M11). Open: human asks Antigravity which context files it loaded; `.githooks/` does not exist until M10 (the setup line is harmless before) |

## Shared touches (locks taken)
- D0 locks (failing test files, `TransportBar.tsx`, `playbackRuntime.ts`): released after the D0 commit.

## Open questions for human
1. Extended typography tier: which font weights may it use (400 only, or 400 and 600)? Look decision; it only affects the M1 row text.
2. `uiFonts` picker: keep or remove? Not needed for this arc; it stays a follow-up until you say.

## Next action
M3 (orchestrator, docs; locks `src/theme/`, `UI-RULES.md`, `shell/ARCHITECTURE.md`, `shell/CLAUDE.md`, `WORKFLOW_HANDOFF.md`): D10, D11, D12, D13 text and the D6 setup line, per ARC.md M3. Pending from M2: the human's answer from Antigravity ("which context files did you load?"); if it did not load `AGENTS.md`/`GEMINI.md`, fix the entry before M3's commit.
