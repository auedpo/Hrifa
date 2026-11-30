# PROGRESS

Orchestrator updates after every milestone step. Cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: Workbench Ergonomics Arc C (`arcs/workbench`)
- Current milestone: **M1 implemented & verified — at M1 Human Checkpoint**
- State: **C0** + **M1** complete; awaiting human browser check before **M2** consumer check & scenario confirmation.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Arc B closeout (2026-11-30) | Archived Arc B (`M5`–`M6`) + mock/audit files to `old/` (`ab97142`). | — | All 7 Arc C decisions confirmed by human (2026-11-30). |
| C0 (2026-11-30) | Context scan: `arcs/LOCKS.md` 0 locks; other arcs paused/awaiting human (`audit-fixes` merged at `6080a17`); cross-page imports clean (`AUDITFIXES-8`); noted `AUDITFIXES-9(d)` & `BACKLOG.md` lines 250–251 (`a543983`). | `typecheck` + `check:boundaries` (`1280/0`) green. | `BACKLOG.md` notes 14 pre-existing `check:workbench` test failures from `main` `74f3140` unrelated to Arc C. |
| M1 (2026-11-30) | Added `scene/editorPlayheadMap.ts` + `scene/useEditorPlayhead.ts`; wired Option A object-anchored playhead & ruler seek into `NotesEditor.tsx` & `RhythmRollEditor.tsx`. | `editorPlayheadMap` 6/6, `RhythmRollEditor` 1/1, `NotesEditor` 116/116, `typecheck`, `check:boundaries` (`1283/0`), `oxfmt`/`oxlint` (0/0). | Pure mapping handles `loop`, `stretch`, `one-shot`, `contentOffset`, aliases, parent chains, and Desk-opened active-placement fallback. |

## Shared touches (locks taken)
- None.

## Open questions for human
- **M1 Human Checkpoint:** verify object-anchored playhead & ruler seek in `NotesEditor` and `RhythmRollEditor` in the browser before starting **M2**.

## Next action
Pause at **M1 Human Checkpoint** for user verification of editor playhead alignment & ruler seek; once approved, draft & confirm the **M2** consumer check table and `SCENARIOS.rhythm-realization.md`.
