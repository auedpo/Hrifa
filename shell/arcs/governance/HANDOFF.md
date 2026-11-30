# HANDOFF: governance arc (written at the start of M1, 2026-11-30)

**M1 is DONE (commit "governance M1").** M2 is built too (its human Antigravity check is open). Resume from `PROGRESS.md` "Next action"; the M1 steps below are history. The "Where the work is" and "Rules that bite here" sections still hold.

For a fresh session. Read this, then `ARC.md` ("Decisions", "Non-goals", the next milestone) and `PROGRESS.md`. Nothing else up front.

## Where the work is
- Worktree: `C:\Data Files\Projects\Hrifa\.claude\worktrees\governance-arc`, branch `worktree-governance-arc`, pushed, in sync with origin. Work and run from `shell/` inside it.
- Done: D0 (14 red workbench tests fixed; header Stop now cancels a pending start), Setup (`check:governance`), C0 (scan), merge of `main` `49fad6c` (Arc C) into the branch (`1df7df3`). The branch merges into `main` with no conflict (checked with `git merge-tree`). The human merges it (`git merge worktree-governance-arc` from the main checkout); never merge into `main` yourself.
- Locks: none held. Main checkout `arcs/LOCKS.md` had none at C0.
- Dependencies are installed in this worktree (`shell/node_modules`, Node 24.18.1). Before any run: `export PATH="/c/Users/apoor/tools/node-v24.18.1-win-x64:$PATH"` (bash) and check `node -v`.
- Last full gate (`check:workbench`, 6 workers, merged tree): 1 failed (`notesEdits.test.ts`, fixed after, 45/45 alone) / 2407 passed / 1 skipped. Not re-run after that one-line fix; the next gate covers it.

## M1 steps (done; kept for reference)
1. `DECISIONS.md` (columns: `| id | date | arc | decision | why | affects | status | source |`). It is about 270 KB: NEVER read it whole; grep by id (`grep -n "^| W-122 " DECISIONS.md`), append rows at the end with the Edit tool. No `GOVERNANCE` row exists yet.
   - `GOVERNANCE-1` registers the prefix (first row).
   - One row per D-item that touches shared code: D1, D2, D4, D5, D6, D7, D8, D11, D13, D14, D16, D17 (wording from ARC.md "Decisions"; source: the Q&A, ARC.md approval 2026-11-30). Pick the ids now: M5 cites them in `scripts/check-boundaries.mjs` `reason` fields (the script checks that a cited id exists, e.g. `FOUNDATION-2`).
2. `BACKLOG.md` items (tag `[governance]` or `[shared]` / `[workbench]` as fits): every Non-goal follow-up in ARC.md (lock-guard hook, `Slider`, suppression-count and SVG-size checks, `CHAINS.md`, DECISIONS index/archive split, validator tightening, AuditionPlayer, `uiFonts`, `packet.metadata`/`RecordBlock` typing, `ToneAudioEngine` move), D12's missing recipes, and a D15 note on the Dual-Resonator item (`BACKLOG.md:10`).
3. Acceptance: every id that `check-boundaries.mjs` will cite exists; `node scripts/check-boundaries.mjs` still ok. Then `corepack yarn check:governance` once (about 1 min), log one PROGRESS line, collapse M1 in ARC.md to one line, commit path-scoped (`git add -- <paths>`, `git commit -F <msg file> -- <paths>`), push.
4. Then M2 (agent entry: `AGENTS.md`, `GEMINI.md`, root `CLAUDE.md` read order, lock root `CLAUDE.md`).

## Human decisions this session (all in ARC.md / PROGRESS.md)
- "Stop cancels" a pending scene start (done, `c3501c8`). "Backlog it": scene playback messages are shown nowhere (BACKLOG item; one `ArrangerPanel` test skipped for it).
- Merge `main` into the branch: yes, keep Arc C's `NotesEditor.rhythmRoll.test.tsx` plus the "opens on Pointer" check (done).
- Still open (not blocking M1): Extended typography tier font weights; keep or remove the `uiFonts` picker.

## Rules that bite here
- Every commit message ends with `Agent: claude-code` and the co-author line (D16). Commit messages via a file in the job tmp folder (`git commit -F`); this session's worktree guard refuses compound git commands, so run plain, separate git commands.
- `corepack yarn vitest <file>` only (the script is already `vitest run`; adding `run` pulls in unrelated files). One test file at a time; the full gate once per milestone, in the background.
- Never bulk `oxfmt`/`format:write`/`--fix`; check with `oxfmt -c oxfmt.config.mjs --check <file>`.
- No PowerShell `Set-Content`/`WriteAllText`; use the Read/Write/Edit tools.
- Coordination files (`LOCKS.md`, `DECISIONS.md`, `BACKLOG.md`): ARC.md says read and write them in the main checkout, but this session's isolation blocks edits there, so they are edited on this branch and reach `main` with the merge. Read the main checkout's `arcs/LOCKS.md` before taking a lock.
- Review order (D17): Claude reviewer, else a fresh session in another tool with `shell/.claude/agents/reviewer.md`, else "built, unreviewed". D0's Stop fix is built, unreviewed (batch review later).
