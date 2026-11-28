# PROGRESS

Orchestrator updates after every milestone step. After a compaction, resume from here. Size rule (`shell/CLAUDE.md` rule 4): cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: PianoRoll Fluidity, Tuning/Rhythm Rows, and Radial Ratio Menu (`arcs/workbench`)
- Current milestone: M5 built (awaiting M5 Human Checkpoint -> M6 Docs & Closeout)
- State: M5 built & verified; ready for M5 human review

## C0 context scan (2026-11-27)
- **Other arcs:** `affine-focus`, `interval-placement`, `ratio-rhythm`, `pitch-output` (paused), `stage` & `structure` (done), `harmonic-field-lab` (no active arc). None edit `PianoRoll` or `composition-workbench/`.
- **Locks (`arcs/LOCKS.md`):** `src/components/PianoRoll/` taken & released in M1 (`273d3da`), M2 (`b4341d2`), M4 polish (`8b0c5b2`), M5 (`ca45f43`); none active.
- **Cross-page & shared `PianoRoll` consumers:** `NotesEditor.tsx`, `RhythmRollEditor.tsx`, `MelodicizationModule.tsx`, `MixerNode.tsx`, `mixerRoll.ts`, `notesEdits.ts`, `noteKeyboard.ts`, `noteTransforms.ts`, `noteEditorPreferences.ts`, `src/pages/stage/spike/RollModule.tsx`.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Setup + C0 (2026-11-27) | Archived 2B; wrote `ARC.md`, `PROGRESS.md`, `DIGEST.md`; completed C0 scan. Commit `0ff41a6`. | `check:stage` (31, 391); `check:workbench` (144, 2,165) | Confirmed: `arcs/workbench/` (`W-`), Bitwig zoom + `invertZoomDrag`, School A prefs + `tabs.v1`, Rhythm mode on `Notes`, School B unfolded `mulNotes`. |
| M1 (2026-11-27) | Implemented M1a (`PianoRoll`, `toolCursors`) & M1b (`NotesEditor`, prefs); `W-90`. Commits `273d3da`, `86c9617`. | `PianoRoll` (15, 311); `check:stage`; `check:workbench` (144, 2,166) | Dropped `Space+drag`; ruler X-zoom & middle-drag preserve `time` band; `pitchZoomRange: 12..96` + `View > Invert zoom drag`. Human approved. |
| M2 (2026-11-27) | Added opt-in `RollRows`/`PitchAxis` (`rollRows.ts`), refactored `selection.ts`, `PianoRoll.tsx`, `VelocityLane.tsx`, `model.ts`; `W-91`. Commit `b4341d2`. | `PianoRoll` (17, 318); `check:stage`; `check:workbench` (144, 2,166) | `DEFAULT_12EDO_ROWS` preserves exact defaults; `createDiscreteRollRows` handles `'tuning'` interpolation & `'rhythm'` voice rows; `gutterWidth` synced. |
| M3 (2026-11-27) | School A tuning-aware Field/Subset rows (`tuningRows.ts`, `notesEdits.ts`, `noteEditorPreferences.ts`, `NotesEditor.tsx`); `W-92`. Commit `4cf6869`. | Spot test (4, 69); `check:workbench` 145/146 + `deskStorage.test.tsx` (1, 21) | Read-only `tabs.v1` exception; empty-subset fallback notice; vertical off-row snap vs horizontal off-row preserve; `ratio (+/- oct)` + `unfoldedRatioLabels`. |
| M4 + polish (2026-11-27) | Bitwig Rhythm Roll (`rhythmRollModel.ts`), `PianoRoll.snapQuarters` (`8b0c5b2`), tuning voice pitches, `RhythmRollEditor` (`editorId: 'rhythm-roll'`); `W-93`, `W-94`. Commit `ba0244b`. | `PianoRoll` (17, 319); `check:stage` (31, 391); workbench spot test (7, 79) | Dual-guide `P:Q` snapping (`{ i/P } U { j/Q }`), `RhythmRollEditor` + `Convert to Notes`, non-12-EDO default voice pitches (`monzo`/`edo`). |
| M5 (2026-11-28) | School B Additive Radial Ratio Menu (`radialRatioModel.ts`, `RadialRatioMenu.tsx`, `PianoRoll` `data-note-id` `ca45f43`, `NotesEditor.tsx`); `W-96`. | `check:stage` (31, 391); workbench spot test (13, 236 incl. `NotesEditor.test.tsx` 116) | Beside-column placement + leader, offset flick (>20 px), click-to-pin multi-add, floating ratio bar, scroll-up complex, radial labels <36 px, Pitch-mode only. |

## Shared touches (locks taken)
- `src/components/PianoRoll/`: M1 (`273d3da`, `W-90`), M2 (`b4341d2`, `W-91`), M4 polish (`8b0c5b2`, `W-94`), M5 (`ca45f43`, `W-96`) — all committed & released.

## Open questions for human
- M5 Human Checkpoint: verify in live browser (`Ratio` tool `8` / `R+pointerdown`, beside-column placement, offset flick, pinned multi-add, floating ratio box, `Alt` flip, scroll up = more complex).

## Next action
Await M5 human checkpoint approval, then execute M6 (Docs & Closeout + full `check:workbench` and `check:stage`).
