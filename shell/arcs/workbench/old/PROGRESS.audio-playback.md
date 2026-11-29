# PROGRESS

Orchestrator updates after every milestone step. After a compaction, resume from here. Size rule (`shell/CLAUDE.md` rule 4): cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: Rolling Playback, Persistent Channels & Tone.js Synthesis (`arcs/workbench`)
- Current milestone: M4 complete (arc closed)
- State: M1–M4 + M3c+ verified & committed; docs updated; 0 active locks in `arcs/LOCKS.md`.

## C0 context scan (2026-11-28)
- **Other arcs:** `affine-focus` (M3+M4 awaiting human), `interval-placement` (M3 layout question), `pitch-output` (paused, 0 locks), `ratio-rhythm` (M3 not started), `stage` & `structure` (done), `harmonic-field-lab` (no active arc). None edit `composition-workbench/` or `src/components/PianoRoll/`.
- **Locks (`arcs/LOCKS.md`):** `src/lib/audio/` and `src/ui/` (taken for M3b).
- **Cross-page `ScaleExplorer` touchpoints:** `ScaleExplorer.page.tsx` (`AudioEngineProvider`, `soundfontLibrary`), `playback.ts` (`sampledInstruments`, `audio/types`), `settings.ts` (`InstrumentId`), `usePlayback.ts` (`useAudioEngine`, `PlaybackSession`), `useSoundfont.ts` (`soundfontLibrary`, `soundfontStore`), tests `soundfontVoices.test.ts` & `useSoundfont.test.ts`.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Setup + C0 (2026-11-28) | Archived old arc; promoted `ARC.md`; refreshed `DIGEST.md`; C0 scan. Commits `dc1594a`, `02518da`. | Baseline `tsc --noEmit` exit 0; M6 154/154, 2,256/2,256. | `ScaleExplorer` touchpoints documented; 0 active locks. |
| M1a–M1b (2026-11-28) | Persistent `ChannelStrip`/`GroupBus`/`Preview`/`Master` graph + `liveAudition.ts` + `W-97`. Commits `14e5874`, `7b27df1`. | `tsc`, `oxfmt`, `oxlint` 0 errors; 5 files, 161/161 tests. | `ScaleExplorer` `play()` preserved; non-transport auditions live. |
| M2a–M2b (2026-11-28) | `transportStore.ts`, `rollingScheduler.ts`, `useScenePlayback.ts`, `ArrangerPanel` seek/loop/Space, opt-in `PianoRoll` seek/loop; `W-98`. Commits `5bfeb24`, `ebf107b`. | `tsc`, `oxfmt`, `oxlint`, `stylelint` 0 errors; 10 files, 118/118 tests. | `src/components/PianoRoll/` lock released cleanly after commit. |
| M3a (2026-11-28) | Added M3 Consumer Check (`ARC.md`), backend-agnostic `insertFxRegistry.ts` + `audioSchema.ts`, updated `sceneTypes.ts`/`sceneMigration.ts`/`sceneOps.ts`. Commit `3147445`. | `tsc`, `oxfmt`, `oxlint` 0 errors; 8 files, 68/68 tests. | `gainDb` `-60..+6` (`null` = `-∞`), flat numeric FX params, additive/exclusive `setSolo`. |
| M3b (2026-11-28) | Promoted `src/lib/audio/reverb.ts`, built `insertFxFactory.ts`, `Tone.Meter` readers, `+6 dB` limit, `curveAutomation.ts`, `mixRouting.ts`, `SoloButton` in `LetterToggle` + Outliner + Arranger (`W-99`). Commit `84d4e9d`. | `tsc`, `oxfmt`, `oxlint` 0 errors; 24/24 test files (247 tests). | `Solo` additive on click, Ctrl/Cmd+click exclusive; shared `wetGain` return feeds Master. |
| M3c (2026-11-28) | Approved `MOCK.arranger-header.html` & `MOCK.mixer.html`; built `VuGainPill` in Arranger, DockStage `mixer` panel (`MixerPanel`), generic `ChannelStripInspector` & live `useSceneAudioSync` (`W-100`). Commit `dafa548`. | `tsc`, `oxfmt`, `oxlint`, `stylelint` 0 errors; 15/15 test files (137 tests). | All UI panels pull rAF meters into DOM refs & sync edits live to `PersistentAudioGraph`. |
| M3c+ (2026-11-28) | Return Tracks right-aligned beside Master (`SceneData.returnBuses?`), horizontal `device-chain` DockStage panel, and cycle-safe Outliner/Arranger drag-reorder (`W-101`). Commit `5fdf318`. | `tsc`, `oxfmt`, `oxlint`, `stylelint` 0 errors; 18/18 test files (183 tests). | Return sends dynamic per scene; `device-chain` supports Track/Collection/`return:<id>`. |
| M4 (2026-11-28) | Updated `ARCHITECTURE.md`, `BACKLOG.md` (retired M3b/M3c+ items; logged DSP Arc 2 & Browser/Presets/Macros future arc), `ARC.md`, `DIGEST.md`. | `tsc`, `check:stage` & workbench/ScaleExplorer gates verified; 0 locks. | Ready to archive `ARC.md`/`PROGRESS.md` and begin planning DSP Arc 2. |

## Shared touches (locks taken)
- `src/components/PianoRoll/`: taken & released 2026-11-28 (`ebf107b`).
- `src/lib/audio/`: taken & released 2026-11-28 (`84d4e9d`).
- `src/ui/`: taken & released 2026-11-28 (`84d4e9d`).

## Open questions for human
- None.

## Next action
Ready to archive `ARC.md`/`PROGRESS.md` and plan DSP Arc 2 (`AudioWorklet` SF2 / Airwindows / microtonal custom DSP / `@csound/browser` WAV bounce).
