# PROGRESS

Orchestrator updates after every milestone step. After a compaction, resume from here. Size rule (`shell/CLAUDE.md` rule 4): about 60 lines, ONE Next action, one Log line per milestone; everything older is in `old/PROGRESS.objects.md` and git history.

## Status
- Arc: Node trees as data-blocks (`arcs/workbench`), successor of the objects arc (archived: `old/ARC.objects.md`, `old/PROGRESS.objects.md`). **ARC.md is a DRAFT awaiting the human's approval; C0 not started.**
- Last commit of the previous arc: TK2 `39f3a86` (gate green: 139 files, 2,133 tests, 4 workers). Dev server: http://127.0.0.1:5174.
- Setup work committed 2026-11-26 after the human's look and one green gate (139 files, 2,134 tests, 4 workers). No locks held.

## Where to look
- `ARC.md` (this arc), `DIGEST.md` (current contracts), `DECISIONS.md` W-66 to W-86, `VOCABULARY.md`, `shell/UI-RULES.md`, `BACKLOG.md` ("Deferred from the objects arc").

## Log (one line per finished milestone; the objects arc's log is in `old/PROGRESS.objects.md`)
| Milestone | Result |
| --- | --- |
| Setup 2026-11-26 | Arc archived into `arcs/workbench/old/` (same for the lab's finished arcs, scenarios, designs, mocks; references rewritten); size and `old/` rules in `shell/CLAUDE.md`; U5 dropped; W-86 shared `MuteButton` (M everywhere; modifier "On" switch is now Mute); "Edit data" button in Properties > Data (`OpenDataBlockContext`); two stale page tests fixed (scrub boxes are spinbuttons); stage doc `sub-group` row removed. Gate green. |

## Open questions for human
- Approve `ARC.md` (milestones X1, C0, O4a to O4c, end review), then C0 starts.

## Next action
1. The human approves `ARC.md` (X1, C0, O4a to O4c, end review), or changes it.
2. Then C0 (context scan, record here), then O4a (fresh builder, 100k token cap, named files: `runtime/NodeEvaluationRunner.tsx`, `runtime/useNodeEvaluation.ts`).

## Standing procedure
- Gate: `corepack yarn check:workbench` in PowerShell, Node 24 on PATH, `VITEST_MAX_WORKERS=4`, output to a file, read the real exit code. Run `tsc` and `corepack yarn oxlint src/pages/composition-workbench` BEFORE the gate (builders leave dead code).
- Format: `oxfmt -c oxfmt.config.mjs` with literal file names, check mode only; to see what it wants, format a copy in the job tmp folder and diff. Scripts are written with the Write tool; no inline Python or backslashes.
- Flaky tests are defects. Small look tweaks are done by the orchestrator; builders only for real milestones. Stale Vite cache can serve an empty module: touch the file.
