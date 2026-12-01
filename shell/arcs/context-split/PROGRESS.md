# PROGRESS: Context split

## Status
COMPLETE 2026-11-30. M1 reviewed (built-in `reviewer`, 56k tokens, 8 tool calls) and committed; locks released; arc archived into `arcs/context-split/old/`.

## Shared touches (locks taken)
- M1 (released after the M1 commit): `CLAUDE.md` (shell), `../CLAUDE.md`, `../AGENTS.md`, `ARC.template.md`, `ARCHITECTURE.md`, `arcs/pitch-output/`, `arcs/interval-placement/crystal/HANDOFF.md`, `arcs/workbench/PROPOSAL.derivation-graph.md`, `arcs/ci-green/ARC.md`, `BACKLOG.md` (line 231).

## Next action
None: arc closed. `shell/WORKFLOW.md` is now a standing shared path (lock before editing).

## Log
- Setup: arc approved, `2353b4a`; no `package.json` script (docs only, borrows `check:ci-green`).
- M1 (orchestrator): split done, lossless check 76 old lines / 6 changed (5 pointer edits + rule 10 gains `shell/WORKFLOW.md`, human 2026-11-30); `shell/CLAUDE.md` 26,247 B to 8,075 B; live citations repointed (incl. `BACKLOG.md:231` after review); CONTEXTSPLIT-1; gate `check:ci-green` exit 0 (receipt e3b0c44298fc1c14, Markdown-only diff). Review: approve after bookkeeping fixes; its rule-14 concern was already covered by `builder.md:19`.
