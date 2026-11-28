# PROGRESS

Orchestrator updates after every milestone step. After a compaction, resume from here. Size rule (`shell/CLAUDE.md` rule 4): cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: PianoRoll Fluidity, Tuning/Rhythm Rows, and Radial Ratio Menu (`arcs/workbench`)
- Current milestone: M6 Docs & Closeout (arc complete)
- State: done; zero active locks remaining

## C0 context scan (2026-11-27)
- **Other arcs:** `affine-focus`, `interval-placement`, `ratio-rhythm`, `pitch-output` (paused), `stage` & `structure` (done), `harmonic-field-lab` (no active arc). None edit `PianoRoll` or `composition-workbench/`.
- **Locks (`arcs/LOCKS.md`):** `src/components/PianoRoll/` (M1 `273d3da`, M2 `b4341d2`, M4 polish `8b0c5b2`, M5 `ca45f43`) and `shell/ARCHITECTURE.md` (M6 `523b701`) — all released; 0 active.
- **Cross-page & shared `PianoRoll` consumers:** `NotesEditor.tsx`, `RhythmRollEditor.tsx`, `MelodicizationModule.tsx`, `MixerNode.tsx`, `mixerRoll.ts`, `notesEdits.ts`, `noteKeyboard.ts`, `noteTransforms.ts`, `noteEditorPreferences.ts`, `src/pages/stage/spike/RollModule.tsx`.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Setup + C0 (2026-11-27) | Archived 2B; wrote `ARC.md`, `PROGRESS.md`, `DIGEST.md`; completed C0 scan. Commit `0ff41a6`. | `check:stage` (31, 391); `check:workbench` (144, 2,165) | Confirmed: `arcs/workbench/` (`W-`), Bitwig zoom + `invertZoomDrag`, School A prefs + `tabs.v1`, Rhythm mode on `Notes`, School B unfolded `mulNotes`. |
| M1 (2026-11-27) | Implemented M1a (`PianoRoll`, `toolCursors`) & M1b (`NotesEditor`, prefs); `W-90`. Commits `273d3da`, `86c9617`. | `PianoRoll` (15, 311); `check:stage`; `check:workbench` (144, 2,166) | Dropped `Space+drag`; ruler X-zoom & middle-drag preserve `time` band; `pitchZoomRange: 12..96` + `View > Invert zoom drag`. Human approved. |
| M2 (2026-11-27) | Added opt-in `RollRows`/`PitchAxis` (`rollRows.ts`), refactored `selection.ts`, `PianoRoll.tsx`, `VelocityLane.tsx`, `model.ts`; `W-91`. Commit `b4341d2`. | `PianoRoll` (17, 318); `check:stage`; `check:workbench` (144, 2,166) | `DEFAULT_12EDO_ROWS` preserves exact defaults; `createDiscreteRollRows` handles `'tuning'` interpolation & `'rhythm'` voice rows; `gutterWidth` synced. |
| M3 (2026-11-27) | School A tuning-aware Field/Subset rows (`tuningRows.ts`, `notesEdits.ts`, `noteEditorPreferences.ts`, `NotesEditor.tsx`); `W-92`. Commit `4cf6869`. | Spot test (4, 69); `check:workbench` 145/146 + `deskStorage.test.tsx` (1, 21) | Read-only `tabs.v1` exception; empty-subset fallback notice; vertical off-row snap vs horizontal off-row preserve; `ratio (+/- oct)` + `unfoldedRatioLabels`. |
| M4 + polish (2026-11-27) | Bitwig Rhythm Roll (`rhythmRollModel.ts`), `PianoRoll.snapQuarters` (`8b0c5b2`), `RhythmRollEditor`, Option A smart-default (`cf30580`); `W-93`, `W-94`. Commits `ba0244b`, `5f87337`. | `PianoRoll` (17, 319); `check:stage` (31, 391); spot test (12, 116) | Dual-guide `P:Q` snapping, `RhythmRollEditor` + `Convert to Notes`, non-12-EDO voice pitches, Option A melodicized-block `Pitch` default. |
| M5 (2026-11-28) | School B Additive Radial Ratio Menu (`radialRatioModel.ts`, `RadialRatioMenu.tsx`, `PianoRoll` `data-note-id` `ca45f43`, `NotesEditor.tsx`); `W-96`. Commits `2bf94e9`, `63f876c`. | `check:stage` (31, 391); spot tests (13, 236 & 13, 134) | Beside-column placement, offset flick, pinned multi-add, floating ratio bar, `Keep limit`, `Shift+Wheel/2/3` prime jumps, `Anchor as 1/1`. |
| M6 Docs & Closeout (2026-11-28) | Updated `shell/ARCHITECTURE.md` (`523b701`), retired `BACKLOG.md` items, finalized `ARC.md`/`DIGEST.md`/`PROGRESS.md`; 0 active locks. | `check:stage` (31, 391); workbench `typecheck`, `stylelint`, `vitest` (154, 2,256) | Unrelated pre-existing `oxfmt` (`DeveloperMenu`, `ProjectMenu`, `ScenePanels`) & `oxlint` (`DataBlockPreview`) untouched outside arc. |

## Shared touches (locks taken)
- `src/components/PianoRoll/` and `shell/ARCHITECTURE.md`: all committed & released cleanly (`0` active).

## Open questions for human
- None.

## Next action
None — arc closed cleanly with all gates and M6 documentation complete.
