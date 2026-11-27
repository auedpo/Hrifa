# PROGRESS

Orchestrator updates after every milestone step. After a compaction, resume from here. Size rule (`shell/CLAUDE.md` rule 4): cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: PianoRoll Fluidity, Tuning/Rhythm Rows, and Radial Ratio Menu (`arcs/workbench`)
- Current milestone: M1 (scenarios checkpoint)
- State: awaiting human (M1 gesture scenario table)

## C0 context scan (2026-11-27)
- **Other arcs:** `affine-focus` (awaiting human at M3+M4), `interval-placement` (awaiting M3 layout), `ratio-rhythm` (research D1 done, M3 not started), `pitch-output` (PAUSED after M4t), `stage` & `structure` (finished), `harmonic-field-lab` (no active arc). None edit `PianoRoll` or `composition-workbench/`.
- **Locks (`arcs/LOCKS.md`):** Empty at C0.
- **Cross-page & shared `PianoRoll` consumers:** `NotesEditor.tsx`, `MelodicizationModule.tsx`, `MixerNode.tsx`, `mixerRoll.ts`, `notesEdits.ts`, `noteKeyboard.ts`, `noteTransforms.ts`, `noteEditorPreferences.ts`, and `src/pages/stage/spike/RollModule.tsx` (`check:stage` required on `src/components/PianoRoll/` edits).
- **Verified `src/lib/harmonic-field/` read-only exports:** `relativeRingAt`, `landingPitch`, `monzoLanding`, `mulNotes`, `oddLimit` (`relativePitches.ts`); `buildField` (`field.ts`); `fmtRatio`, `mulNotes`, `reduceInto` (`intervals.ts`).
- **Relevant decisions & backlog:** `W-3`, `W-10`, `W-11`, `W-15`..`W-20`, `W-22`, `W-87`..`W-89`, `H-1`, `H-2`; `BACKLOG.md` ("Tuning-aware pitch axis", "Microtonal mouse editing", "Non-12-EDO and non-EDO pitch").

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Setup + C0 (2026-11-27) | Archived 2B (`old/ARC.pitch-stream.md`, `old/PROGRESS.pitch-stream.md`); wrote `ARC.md`, `PROGRESS.md`, `DIGEST.md`; completed C0 scan. | `check:stage` green (31 files, 391 tests); `check:workbench` green (144 files, 2,165 tests) | Confirmed: `arcs/workbench/` (`W-`), Bitwig zoom drag + `invertZoomDrag`, School A prefs + `tabs.v1` exception, Rhythm mode on `Notes` in `NotesEditor`, School B unfolded `mulNotes` + `R`+pointerdown + `Ratio` tool (`8`). |

## Shared touches (locks taken)
- None yet (`src/components/PianoRoll/` lock will be taken before M1a after M1 scenarios are confirmed).

## Open questions for human
- Confirm M1 gesture scenario table before locking `src/components/PianoRoll/` and starting M1a.

## Next action
Await user confirmation of the M1 gesture scenario table, then lock `src/components/PianoRoll/` and build M1a.
