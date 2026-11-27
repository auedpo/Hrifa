# PROGRESS

Orchestrator updates after every milestone step. After a compaction, resume from here. Size rule (`shell/CLAUDE.md` rule 4): cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: PianoRoll Fluidity, Tuning/Rhythm Rows, and Radial Ratio Menu (`arcs/workbench`)
- Current milestone: M1 (human checkpoint)
- State: awaiting human (M1 look & feel verification in browser)

## C0 context scan (2026-11-27)
- **Other arcs:** `affine-focus`, `interval-placement`, `ratio-rhythm`, `pitch-output` (paused), `stage` & `structure` (done), `harmonic-field-lab` (no active arc). None edit `PianoRoll` or `composition-workbench/`.
- **Locks (`arcs/LOCKS.md`):** `src/components/PianoRoll/` taken and released in M1.
- **Cross-page & shared `PianoRoll` consumers:** `NotesEditor.tsx`, `MelodicizationModule.tsx`, `MixerNode.tsx`, `mixerRoll.ts`, `notesEdits.ts`, `noteKeyboard.ts`, `noteTransforms.ts`, `noteEditorPreferences.ts`, and `src/pages/stage/spike/RollModule.tsx`.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Setup + C0 (2026-11-27) | Archived 2B (`old/ARC.pitch-stream.md`, `old/PROGRESS.pitch-stream.md`); wrote `ARC.md`, `PROGRESS.md`, `DIGEST.md`; completed C0 scan. Commit `0ff41a6`. | `check:stage` green (31 files, 391 tests); `check:workbench` green (144 files, 2,165 tests) | Confirmed: `arcs/workbench/` (`W-`), Bitwig zoom drag + `invertZoomDrag`, School A prefs + `tabs.v1` exception, Rhythm mode on `Notes`, School B unfolded `mulNotes` + `R`+pointerdown + `Ratio` (`8`). |
| M1 (2026-11-27) | Implemented M1a (`PianoRoll.tsx`, `toolCursors.ts`, `PianoRoll.module.css`, `PianoRoll.fluidity.test.tsx`) & M1b (`NotesEditor.tsx`, `noteEditorPreferences.ts`); logged `W-90`. | `PianoRoll` (15 files, 311 tests), `check:stage` (green), `check:workbench` (144 files, 2,166 tests) all green | Dropped `Space+drag`; ruler X-zoom & middle-drag keep `time` selection; `NotesEditor` sets `pitchZoomRange: 12..96` and `View > Invert zoom drag`. |

## Shared touches (locks taken)
- `src/components/PianoRoll/`: taken 2026-11-27, released 2026-11-27 (pending commit), `W-90`.

## Open questions for human
- Try M1 navigation in `NotesEditor` (middle-mouse 2D pan, ruler vertical X-zoom, gutter horizontal Y-zoom up to 96 px, `View > Invert zoom drag`, and mid-drag `Shift` snap bypass) before we proceed to M2 (`RollRows`).

## Next action
Await human M1 checkpoint confirmation, then lock `src/components/PianoRoll/` and start M2 (`RollRows` / `PitchAxis`).
