# PROGRESS

Orchestrator updates after every milestone step. After a compaction, resume from here. Size rule (`shell/CLAUDE.md` rule 4): cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: Rolling Playback, Persistent Channels & Tone.js Synthesis (`arcs/workbench`)
- Current milestone: M3b (Synths, FX factory, reverb, curves, metering, solo/mute & SoloButton)
- State: M3a complete; M3b in progress (locks held on `src/lib/audio/` and `src/ui/`)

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
| M3a (2026-11-28) | Added M3 Consumer Check (`ARC.md`), backend-agnostic `insertFxRegistry.ts` + `audioSchema.ts`, updated `sceneTypes.ts`/`sceneMigration.ts`/`sceneOps.ts`. | `tsc`, `oxfmt`, `oxlint` 0 errors; 6 files, 60/60 tests (`audioSchema`, `audioMixOps`, `sceneMigration`, `sceneOps`, `sceneTypes`, `trackMigration`). | `gainDb` `-60..+6` (`null` = `-∞`), flat numeric FX params, additive/exclusive `setSolo`. |

## Shared touches (locks taken)
- `src/components/PianoRoll/`: taken & released 2026-11-28 (`ebf107b`).
- `src/lib/audio/`: taken 2026-11-28 (M3b shared pure reverb helper).
- `src/ui/`: taken 2026-11-28 (M3b `SoloButton` in `LetterToggle.tsx`).

## Open questions for human
- None.

## Next action
Finish M3b: update `audio/types.ts`, `audioGraph.ts`, `ToneAudioEngine.ts`, `curveAutomation.ts`, `evaluateScene.ts`, `outlinerRows.ts`, `src/ui/LetterToggle.tsx`, `ScenePanels.tsx`, `ArrangerPanel.tsx`, log `W-99`, verify, commit, and release locks.
