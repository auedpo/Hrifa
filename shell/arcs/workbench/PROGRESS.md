# PROGRESS

Orchestrator updates after every milestone step. After a compaction, resume from here. Size rule (`shell/CLAUDE.md` rule 4): cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: Rolling Playback, Persistent Channels & Tone.js Synthesis (`arcs/workbench`)
- Current milestone: M3a (Consumer check + Schema, validation & migration)
- State: M2 complete (checkpoint waived for overnight run); M3a in progress; zero active locks after M2b commit

## C0 context scan (2026-11-28)
- **Other arcs:** `affine-focus` (M3+M4 awaiting human), `interval-placement` (M3 layout question), `pitch-output` (paused, 0 locks), `ratio-rhythm` (M3 not started), `stage` & `structure` (done), `harmonic-field-lab` (no active arc). None edit `composition-workbench/` or `src/components/PianoRoll/`.
- **Locks (`arcs/LOCKS.md`):** 0 active (`src/components/PianoRoll/` released after M2b commit).
- **Cross-page `ScaleExplorer` touchpoints:** `ScaleExplorer.page.tsx` (`AudioEngineProvider`, `soundfontLibrary`), `playback.ts` (`sampledInstruments`, `audio/types`), `settings.ts` (`InstrumentId`), `usePlayback.ts` (`useAudioEngine`, `PlaybackSession`), `useSoundfont.ts` (`soundfontLibrary`, `soundfontStore`), tests `soundfontVoices.test.ts` & `useSoundfont.test.ts`.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Setup + C0 (2026-11-28) | Archived old arc; promoted `ARC.md`; refreshed `DIGEST.md`; C0 scan. Commits `dc1594a`, `02518da`. | Baseline `tsc --noEmit` exit 0; M6 154/154, 2,256/2,256. | `ScaleExplorer` touchpoints documented; 0 active locks. |
| M1a–M1b (2026-11-28) | Persistent `ChannelStrip`/`GroupBus`/`Preview`/`Master` graph + `liveAudition.ts` + `W-97`. Commits `14e5874`, `7b27df1`. | `tsc`, `oxfmt`, `oxlint` 0 errors; 5 files, 161/161 tests. | `ScaleExplorer` `play()` preserved; non-transport auditions live. |
| M2a–M2b (2026-11-28) | `transportStore.ts`, `rollingScheduler.ts`, `useScenePlayback.ts`, `ArrangerPanel` seek/loop/Space, opt-in `PianoRoll` seek/loop; `W-98`. Commit `5bfeb24` + M2b. | `tsc`, `oxfmt`, `oxlint`, `stylelint` 0 errors; 10 files, 118/118 tests (`PianoRoll`, `stage`, `ArrangerPanel`, `ScenePanels`). | `src/components/PianoRoll/` lock released cleanly after commit. |

## Shared touches (locks taken)
- `src/components/PianoRoll/`: taken 2026-11-28, committed & released 2026-11-28 (M2b opt-in `onSeek`/`onLoopChange`).

## Open questions for human
- None.

## Next action
Finish M3a: update `sceneTypes.ts`, `sceneMigration.ts`, and `sceneOps.ts` using `insertFxRegistry.ts` + `audioSchema.ts`, verify tests, and commit M3a.
