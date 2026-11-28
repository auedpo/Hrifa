# PROGRESS

Orchestrator updates after every milestone step. After a compaction, resume from here. Size rule (`shell/CLAUDE.md` rule 4): cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: Rolling Playback, Persistent Channels & Tone.js Synthesis (`arcs/workbench`)
- Current milestone: M1a (Persistent engine graph)
- State: C0 complete; ready to start M1a; zero active locks

## C0 context scan (2026-11-28)
- **Other arcs:** `affine-focus` (M3+M4 awaiting human), `interval-placement` (M3 layout question), `pitch-output` (paused, 0 locks), `ratio-rhythm` (M3 not started), `stage` & `structure` (done), `harmonic-field-lab` (no active arc). None edit `composition-workbench/` or `src/components/PianoRoll/`.
- **Locks (`arcs/LOCKS.md`):** 0 active.
- **Cross-page `ScaleExplorer` touchpoints:** `ScaleExplorer.page.tsx` (`AudioEngineProvider`, `soundfontLibrary`), `playback.ts` (`sampledInstruments`, `audio/types`), `settings.ts` (`InstrumentId`), `usePlayback.ts` (`useAudioEngine`, `PlaybackSession`), `useSoundfont.ts` (`soundfontLibrary`, `soundfontStore`), tests `soundfontVoices.test.ts` & `useSoundfont.test.ts`.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Setup + C0 (2026-11-28) | Archived `old/ARC.roll-fluidity.md`, `old/PROGRESS.roll-fluidity.md`, 3 mocks; promoted `ARC.md`; refreshed `DIGEST.md`; completed C0 scan. | Baseline `tsc --noEmit` passed (exit 0); M6 baseline 154/154 files, 2,256/2,256 tests (no code changed). | `ScaleExplorer` touchpoints documented; 0 active locks. |

## Shared touches (locks taken)
- None yet (0 active).

## Open questions for human
- None.

## Next action
Start M1a: inspect ToneAudioEngine.ts, audio/types.ts, and scene/useScenePlayback.ts to implement the persistent ChannelStrip / GroupBus / Preview / Master audio graph.
