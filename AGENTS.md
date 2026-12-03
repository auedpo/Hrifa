# Agent instructions (every tool: Claude, Antigravity, Gemini, Codex, ...)

All active work happens in `shell/` (React + Vite + Mantine, TypeScript, Yarn Berry: `corepack yarn` from inside `shell/`). `legacy/` is archived: never read, edit or copy conventions from it unless the user asks.

## Read order
1. `CLAUDE.md` (repo root), section "Repo layout" only.
2. `shell/CLAUDE.md`: file map, checks, environment notes. If you are orchestrating an arc (planning milestones, delegating, committing), also `shell/WORKFLOW.md`: arc, lock, commit and budget rules.
3. The active arc: `shell/arcs/<name>/DIGEST.md` plus your milestone's section of its `ARC.md`, and its `PROGRESS.md` "Next action".
4. `shell/DECISIONS.md` and every `ARCHITECTURE.md`: by grep only (`grep -n "^| GOVERNANCE-3 " shell/DECISIONS.md`, or grep a heading), never whole. `shell/UI-RULES.md` before any UI work.

## Reading and counting
- Your file reader may truncate (one cut `DECISIONS.md` at 46,080 of 272,045 bytes): grep large files by id or heading, never read them whole.
- Count with `git grep -c` (PowerShell `Select-String -Path "src\**\*.ts"` does not recurse), and check any count you report a second way.

## Safety rules
- Node 24, not the system Node 26: prepend `C:\Users\apoor\tools\node-v24.18.1-win-x64` to `PATH` and check `node -v` before any `corepack yarn`, vitest or build run.
- Never bulk-format: no bare `oxfmt`, `format:write` or `--fix`. Fix format by hand in the files you changed; check with `oxfmt -c oxfmt.config.mjs --check <file>`.
- Never write or read files with PowerShell 5.1 `Set-Content`, `Get-Content` or `WriteAllText`: they corrupt UTF-8. Use your editor tools.
- Never play audio (Play buttons, previews) without asking: it sounds on the user's real machine.
- Never `git commit --no-verify`.

## Git
- Once per checkout or worktree: `git config core.hooksPath .githooks` (GOVERNANCE-6).
- Commit with path-scoped `git add -- <paths>` and `git commit -- <paths>`; never `git add -A`, `git add .` or a bare `git commit`. Take a row in `shell/arcs/LOCKS.md` before editing a shared path.
- Every commit message ends with `Agent: <tool>` (`claude-code`, `antigravity`, `codex`, `human`, ...) (GOVERNANCE-12).

## Checks (from `shell/`)
- After an edit, run only the test file that covers it: `corepack yarn vitest <file>` (the script already runs `vitest run`; never add `run`). Never pass a barrel or widely imported file (`index.ts`, `texts.ts`, `ui.tsx`, `labState.ts`, anything in `src/lib/harmonic-field`) to `check:fast`, `test:related` or `vitest related`: they follow imports into dozens of heavy page suites.
- The arc's gate (`corepack yarn check:<arc>`, in its `ARC.md`) runs only at the END of the arc, with the human's explicit permission (GOVERNANCE-14); never per milestone or per commit. `check:boundaries` runs inside every gate.
- Before ticking an `ARC.md` acceptance box, from `shell/` run `node scripts/gate-receipt.mjs check:<arc> --arc <name>` and stage `arcs/<name>/RECEIPTS.md` with the tick; the pre-commit hook refuses the tick without a passing receipt for the staged code (GOVERNANCE-13).

## Review (GOVERNANCE-13)
Highest available wins: (1) the Claude `reviewer` agent; (2) a fresh session in another tool with `shell/.claude/agents/reviewer.md` as its prompt, given only the diff and the milestone's criteria, never the builder's report; (3) none: log "built, unreviewed" in `PROGRESS.md`, keep the work off `main`, batch-review later. A session never reviews its own work. Log `reviewed by: <tool>`.

## Antigravity specifics
- **Model names & subagent tiers (matching `.claude/agents/*.md`):** The UI names models **Carbon** (~Opus), **Neon** (~Sonnet), and **Hydrogen** (~Haiku), whereas `invoke_subagent`'s internal `Model` parameter still uses legacy enum strings (`"pro"` = Carbon, `"flash"` = Neon, `"flash_lite"` = Hydrogen). Pass `"pro"` for `reviewer`, `"flash"` for `builder`, and `"flash_lite"` for `scout`. Always say **Carbon / Neon / Hydrogen** to the human, never `"flash"` or `"pro"`.
- **Read full source before proposing:** Before drafting any scenario table or brief that wraps or extends existing code, read the full implementation of the functions, operators, and UI panels being wrapped (never draft from `git grep` export lists) and check existing folder conventions (`dataBlocks/types/`, `scene/modifiers/defs/`).
- **Plain English to the human:** Ask choices in plain musician/user English with one concrete example where the options differ — never dump code identifiers, field names, or file paths into user questions.
