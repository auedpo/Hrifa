# PROGRESS

Orchestrator updates after every milestone step. After a compaction, resume from here. Size rule (`shell/CLAUDE.md` rule 4): cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: Canonical Pitch stream (2B) and Lab handoff (`arcs/workbench`)
- Current milestone: M3b (Human checkpoint)
- State: M3b implementation verified and ready for human look & listen checkpoint

## C0 context scan (2026-11-26)
- **Other arcs:** `pitch-output` is PAUSED after M4t (`M4` proper waited on W-44, `M5` MPE parked); `affine-focus`, `interval-placement`, `ratio-rhythm` do not touch `composition-workbench` or `src/lib/pitch-output/`; `stage` and `structure` are finished.
- **Locks (`arcs/LOCKS.md`):** Empty at C0 start.
- **Cross-page consumers:** `src/pages/scale-explorer/` imports `composition-workbench/audio/*` (`playback.ts`, `instrumentRegistry`, `types`) and `forteCatalog.ts`.
- **Relevant decisions & backlog:** `W-1`, `W-3`, `W-44`, `W-51`, `W-60`, `H-1`, `H-7`, `PITCHOUTPUT-1`, `PITCHOUTPUT-2`; `BACKLOG.md` ("Items carry their ratio or monzo", "Non-12-EDO and non-EDO pitch").

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Setup + C0 (2026-11-26) | Parked node-trees draft (`old/DRAFT.node-trees.md`, `old/PROGRESS.node-trees-draft.md`); wrote approved `ARC.md` and C0 scan. | none | User approved `arcs/workbench/` + `W-` prefix, `0 = C4 (1/1)` origin (`REF_HZ_C4` audio-boundary-only), baseline reset, and `check:workbench`. Commit `9e77b9a`. |
| M1a (2026-11-26) | Added canonical `Pitch` union (`monzo` / `edo` / `cents`), pure helpers, `pitch.test.ts`, `README.md`, and `W-87`. | `check:pitch-output` green (3 files, 29 tests) | `0 = C4 (1/1)` origin across all 3 variants; `REF_HZ_C4` default at `pitchToHz` audio boundary only. Commit `712c382`. |
| M1b (2026-11-27) | Replaced `pitchMidicents` + `monzo?` with `pitch: Pitch` on `PerformanceEventBase` and `ChannelEvent`; updated all Consumer check 1 callers + `scale-explorer/playback.ts` (`W-88`). | `check:workbench` (142 files, 2,155 tests), `check:pitch-output` (3 files, 29 tests), `scale-explorer/playback.test.ts` (1 file, 3 tests) all green | SoundFont pre-renderer and roll views derive midicents via `pitchToMidicents`; `evaluateScene` register fold shifts octave via `pitchAddOctaves`. Commit `f326d5d`. |
| M2a+M2b (2026-11-27) | Migrated `NoteEventValue.pitches` to `Pitch[]`, updated note edits/transforms/keyboard/modifiers/chordInput/performancePlans/mixer, added `pitchStream.scenarios.test.ts` (`W-89`). | `check:workbench` green (143 files, 2,161 tests) | Midicents derived only at `PianoRoll`/label edges; time edits & octave shifts preserve `monzo` (`10001/10000`) & `edo`; bare numbers rejected. Commit `c970be8`. |
| M3a (2026-11-27) | Added read-only `chordshelf.v1` Lab -> Workbench `Notes` handoff pure core (`labHandoff.ts`, `labHandoff.test.ts`). | `check:workbench` green (144 files, 2,166 tests) | Supports `parallel` (root subtracted at `1/1`) & `relative`, exact `monzo` + cents fallback, defensive shelf parse. Commit `bb0a9d8`. |
| M3b (2026-11-27) | Added Desk `ImportLabChordPopover.tsx` + tests, updated `shell/ARCHITECTURE.md`, removed `exactPitchTest.*` + `DeveloperMenu` block. | `check:workbench` (144 files, 2,165 tests) & `check:pitch-output` (3 files, 29 tests) green | Ready for Human checkpoint (look & listen) in Desk -> `Import from Lab...` -> `Notes` / `Arranger`. Commit `8dff44e`. |

## Shared touches (locks taken)
- `src/lib/pitch-output/`: taken 2026-11-26, released 2026-11-26 (`712c382`), `W-87`.
- `src/pages/scale-explorer/playback.ts`: taken 2026-11-26, released 2026-11-27 (`f326d5d`), `W-88`.
- `shell/ARCHITECTURE.md`: taken 2026-11-27, released 2026-11-27 (`8dff44e`).

## Open questions for human
- Human look & listen check: stash a `10001/10000` or `81/80` chord in Harmonic Field Lab, import it via `Import from Lab...` on the Composition Workbench Desk, and listen for audible exact-ratio beating in `Notes` / `Arranger`.

## Next action
Human checkpoint (look & listen): verify UI and audible beating of imported Lab `monzo` chords in Workbench, then confirm to finish/archive the arc.
