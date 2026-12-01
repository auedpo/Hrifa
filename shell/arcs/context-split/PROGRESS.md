# PROGRESS: Context split

## Status
`ARC.md` approved by the human 2026-11-30 ("2": approve, and restart Claude Code in `shell/` before the review so the built-in `reviewer` is used). M1 building.

## Shared touches (locks taken)
- M1: `CLAUDE.md` (shell), root `CLAUDE.md`, root `AGENTS.md`, `ARC.template.md`, the live reference files in ARC.md Parameters.

## Next action
M1: build the split, run the lossless-move script and the gate receipt, then hand off for review in a fresh session started in `shell/`.

## Log
- Setup: arc approved; no `package.json` script (docs only, borrows `check:ci-green`).
