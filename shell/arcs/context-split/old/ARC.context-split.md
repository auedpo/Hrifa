# ARC: Context split

Workstream `arcs/context-split` (one-off, docs only). Rules: `shell/CLAUDE.md` (until this arc moves them to `shell/WORKFLOW.md`).

## Goal
`shell/CLAUDE.md` is loaded by every session and every agent working in `shell/` (26 KB, about 6.5k tokens), but two-thirds of it is orchestrator workflow (arcs, locks, commits, budgets) that builders, reviewers and scouts never use. Move those rules, verbatim, into a new `shell/WORKFLOW.md` that only the orchestrator reads, so every agent run and every non-arc session loads about a third as much. Human: "yes split the rules out" (2026-11-30).

## Parameters
- Stays in `shell/CLAUDE.md` (everyone needs it): the preamble, "Layout" (the file map, minus the arc-folder bullet), "Checks" (minus the "Delegation" bullet), "Environment notes". About 8 KB. A new bold line at the top: the orchestrator (the main session running or resuming an arc) reads `shell/WORKFLOW.md` first and after every compaction; builders, reviewers and scouts do not (their rules are in `.claude/agents/`).
- Moves to `shell/WORKFLOW.md`, verbatim and with the same section names and rule numbers (so "rule 7", "rule 16", "cost rules 7 to 9" keep meaning the same thing): "Multi-milestone tasks", "Workflow cost rules", "Several arcs at once", "Per-checkout files", the Layout bullet on `arcs/<name>/` folders, the "Delegation" bullet. About 18 KB.
- No rule is reworded, added or dropped. Only in-file pointers change ("see Layout" across files, "rule 1 above").
- Live references updated from `shell/CLAUDE.md` to `shell/WORKFLOW.md` where they cite a moved rule: `ARC.template.md`, `shell/ARCHITECTURE.md:153`, `BACKLOG.md:231`, `arcs/ci-green/ARC.md:3`, `arcs/pitch-output/ARC.md`, `arcs/pitch-output/AUDIT.md`, `arcs/interval-placement/crystal/HANDOFF.md`, `arcs/workbench/PROPOSAL.derivation-graph.md`; read orders in root `CLAUDE.md` and root `AGENTS.md` gain `shell/WORKFLOW.md` for orchestrating. Archived files (`arcs/*/old/`, `arcs/structure/`) and `DECISIONS.md` rows stay as written (history).
- Owned paths: `arcs/context-split/`, `shell/WORKFLOW.md` (new).
- Shared paths (lock rows): `shell/CLAUDE.md`, root `CLAUDE.md`, root `AGENTS.md`, `ARC.template.md`, the live reference files above.
- Check command: borrowed `corepack yarn check:ci-green` (docs cannot turn it red; it exists so the gate receipt works). No `package.json` script for a docs-only arc.
- DECISIONS prefix: `CONTEXTSPLIT`.

## Non-goals
- No rewording or trimming of any rule (a separate pass, if the human wants one).
- `.claude/agents/*.md` unchanged.

## Milestones

### M1: Split (orchestrator, docs)
- Scope: as Parameters. A script proves the move is lossless: every non-blank line of the old `shell/CLAUDE.md` appears exactly once in the new `CLAUDE.md` + `WORKFLOW.md`, except the listed pointer edits.
- Acceptance:
  - [x] `check:ci-green` passes
  - [x] the lossless-move script reports 0 missing lines
  - [x] `shell/CLAUDE.md` is at most about 9 KB
  - [x] `git grep` finds no live file (outside `old/`, `arcs/structure/`, `DECISIONS.md`) citing a moved rule as `shell/CLAUDE.md`
  - [x] `CONTEXTSPLIT-1` in `DECISIONS.md` (prefix, what moved, who reads which file)
- Human checkpoint after: no
- Checkpoint decisions:
  - 2026-11-30, human: "add workflow.md to the protected list". `shell/WORKFLOW.md` joins the standing shared paths in `WORKFLOW.md` rule 10, `arcs/LOCKS.md` and `ARC.template.md`. This is the one rule change in an otherwise verbatim move, so the lossless check now reports 6 changed lines (5 pointer edits + rule 10).

## Stop-and-ask conditions
- A rule fits both files (needed by builders and by the orchestrator): ask, do not duplicate it.
- A live reference cannot be updated without rewording the rule it cites.

## Budget
Orchestrator only; one reviewer pass with the diff and the script output inlined.
