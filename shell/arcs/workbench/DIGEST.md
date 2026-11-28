# DIGEST — Workbench Audio Playback, Persistent Channels & Tone.js Synthesis

## Current Status
- **Arc:** Rolling Playback, Persistent Channels & Tone.js Synthesis (`arcs/workbench`)
- **Milestone:** M3c pre-build mocks ready for human visual review (paused before React/CSS UI build)
- **Active locks:** None (`arcs/LOCKS.md` clean)

## Completed Milestones
- **M1a (`14e5874`):** `audio/audioGraph.ts` (`PersistentAudioGraph` — `ChannelStrip`, nested `GroupBus`, `Preview`, `Master -> Limiter(-1)`), extended `audio/types.ts` & `ToneAudioEngine.ts`; `ScaleExplorer` `play()` path preserved.
- **M1b (`7b27df1`, `W-97`):** `audio/liveAudition.ts` (`LiveAuditionController`), wired `ChordAudition.tsx` & `NotesEditor.tsx` to `PREVIEW_BUS_ID` without starting Transport.
- **M2a (`5bfeb24`):** `audio/transportStore.ts` (`useSyncExternalStore`, `W-7`) and `audio/rollingScheduler.ts` (`RollingScheduler`, 25 ms tick / 150 ms lookahead).
- **M2b (`ebf107b`, `W-98`):** Opt-in `PianoRoll` `onSeek`/`onLoopChange` (`W-11`), refactored `scene/useScenePlayback.ts`, wired `ArrangerPanel.tsx` ruler seek + loop band + Spacebar play/pause, wired `NotesEditor.tsx` seek/playhead; released `src/components/PianoRoll/` lock.
- **M3a (`3147445`):** M3 Consumer Check in `ARC.md`; pure backend-agnostic `audio/insertFxRegistry.ts`, `audio/audioSchema.ts`, `scene/sceneTypes.ts`, `scene/sceneMigration.ts`, `scene/sceneOps.ts` (`gainDb` `-60..+6` + `null` `-∞`, `pan`, `mute`, `solo`, `inserts`, `sends`, `synthPatch`, Master `masterGainDb`/`masterMute`).
- **M3b (`84d4e9d`, `W-99`):** Promoted pure `src/lib/audio/reverb.ts`; added async-ready `insertFxFactory.ts` (`InsertFxInstance`, spliced `input -> inserts -> panner`, `insert:<slotId>:<paramKey>`); `+6 dB` clamp behind Master `Limiter(-1)`; pull-based `Tone.Meter` readers (`getChannelMeterDb`, `getMasterMeterDb`); `curveAutomation.ts`; `scene/mixRouting.ts` (nested additive/exclusive solo + inherited mute); `SoloButton` (`S`) in `src/ui/LetterToggle.tsx` wired into `ScenePanels.tsx` & `ArrangerPanel.tsx`; released `src/lib/audio/` & `src/ui/` locks.

## Pending M3c (Awaiting Mock Approval)
- `arcs/workbench/MOCK.arranger-header.html`: Arranger DAW Track/Collection header + compact combined VU meter and `-x.xx dB` drag control.
- `arcs/workbench/MOCK.mixer.html`: New `DockStage` `mixer` panel (default home `Bottom`, separate from legacy `MixerNode.tsx`/`mixer.ts`) with nested Collection grouping/folding, stereo VU meters, backend-agnostic insert slots, reverb send, pan, `S`/`M`, and pinned `Master` strip.
- Next after human OK: M3c React/CSS/tests -> M4 docs & closeout.
