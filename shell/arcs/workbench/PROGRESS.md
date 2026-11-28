# PROGRESS

Orchestrator updates after every milestone step. After a compaction, resume from here. Size rule (`shell/CLAUDE.md` rule 4): cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: Rolling Playback, Persistent Channels & Tone.js Synthesis (`arcs/workbench`)
- Current milestone: M2b (Transport, Arranger & PianoRoll UI)
- State: M2a complete; starting M2b (lock taken on `src/components/PianoRoll/`)

## C0 context scan (2026-11-28)
- **Other arcs:** `affine-focus` (M3+M4 awaiting human), `interval-placement` (M3 layout question), `pitch-output` (paused, 0 locks), `ratio-rhythm` (M3 not started), `stage` & `structure` (done), `harmonic-field-lab` (no active arc). None edit `composition-workbench/` or `src/components/PianoRoll/`.
- **Locks (`arcs/LOCKS.md`):** `src/components/PianoRoll/` (held for M2b).
- **Cross-page `ScaleExplorer` touchpoints:** `ScaleExplorer.page.tsx` (`AudioEngineProvider`, `soundfontLibrary`), `playback.ts` (`sampledInstruments`, `audio/types`), `settings.ts` (`InstrumentId`), `usePlayback.ts` (`useAudioEngine`, `PlaybackSession`), `useSoundfont.ts` (`soundfontLibrary`, `soundfontStore`), tests `soundfontVoices.test.ts` & `useSoundfont.test.ts`.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Setup + C0 (2026-11-28) | Archived old arc; promoted `ARC.md`; refreshed `DIGEST.md`; C0 scan. Commits `dc1594a`, `02518da`. | Baseline `tsc --noEmit` exit 0; M6 154/154 files, 2,256/2,256. | `ScaleExplorer` touchpoints documented; 0 active locks. |
| M1a (2026-11-28) | Added `PersistentAudioGraph` (`audioGraph.ts`), extended `types.ts` + `ToneAudioEngine.ts`, preserved `play()`. Commit `14e5874`. | `tsc`, `oxfmt`, `oxlint` 0 errors; 4 files, 49/49 tests. | `ChannelStrip -> GroupBus -> Master -> Limiter(-1)`, Preview bus, `ScaleExplorer` crossfade preserved. |
| M1b (2026-11-28) | Added `liveAudition.ts`; wired `ChordAudition.tsx` + `NotesEditor.tsx` onto `PREVIEW_BUS_ID`; logged `W-97`. Commit `7b27df1`. | `tsc`, `oxfmt`, `oxlint` 0 errors; 5 files, 161/161 tests. | Non-transport auditioning on persistent channels; fallback preserved for partial mocks. |
| M2a (2026-11-28) | Added `transportStore.ts` (`useSyncExternalStore`) + `rollingScheduler.ts` (25 ms tick, 150 ms lookahead). | `tsc`, `oxfmt`, `oxlint` 0 errors; `rollingScheduler.test.ts` 4/4. | Seek, loop wrap, and live-plan pickup mid-playback verified. |

## Shared touches (locks taken)
- `src/components/PianoRoll/`: taken 2026-11-28 (M2b opt-in ruler seek and loop drag props).

## Open questions for human
- None.

## Next action
Finish M2b: add opt-in `onSeek`/`onLoopChange` on `PianoRoll`, wire `useScenePlayback` + `ArrangerPanel` ruler seek/loop/Spacebar + `NotesEditor`, log `W-98`, verify `check:stage` + workbench tests, commit, and release `PianoRoll` lock.
