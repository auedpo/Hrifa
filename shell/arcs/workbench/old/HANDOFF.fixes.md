# HANDOFF: workbench fixes arc (2026-12-01, after the M4d close)

For the orchestrator of a fresh session started in `shell/`. Read `shell/WORKFLOW.md`, then this file, then `PROGRESS.md`.

## Standing rules (all enforced by hooks)
- GOVERNANCE-14: the gate (`check:<arc>`) runs ONLY at the END of the arc and ONLY on the human's explicit yes. Hook `.claude/hooks/guard_gate.py` asks.
- GOVERNANCE-15: a file over 40 KiB at `HEAD` may grow 1 KiB per commit; every other file is capped at 40 KiB.
- GOVERNANCE-16: no whole-project lint or format check; name the files literally (the hook cannot see a `$files` variable).
- After an edit: run only the one test file that covers it.

## State
- M4d closed: commit "W-137 M4d" (not pushed). No locks held. Gate not run for this arc (it runs once, at the end).

## Open items (for the new arc)
M3 (a) Arranger always present / Space with no scene, (c) playback messages (look); M4b Ctrl+click number fields; M1b clip warning (look); M2 rhythm edits (scenarios first); M4 Shift+Space plays the open data-block; M5 "(stylized)" labels. Backlog: Arranger/Outliner row-level redraws (Arranger 29 ms, Outliner 14 ms on a strip click), ms targets, the searchable Preset select's second commit.
