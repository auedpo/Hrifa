# DIGEST — Workbench Audio Playback, Persistent Channels & Tone.js Synthesis

## Current Status
- **Arc:** Rolling Playback, Persistent Channels & Tone.js Synthesis (`arcs/workbench`)
- **Milestone:** M1–M4 complete (arc closed, 0 active locks in `arcs/LOCKS.md`)
- **Active locks:** None (`arcs/LOCKS.md` clean)

## Completed Milestones
- **M1a (`14e5874`):** `audio/audioGraph.ts` (`PersistentAudioGraph` — `ChannelStrip`, nested `GroupBus`, `PREVIEW_BUS_ID`, `Master -> Limiter(-1)`), extended `audio/types.ts` & `ToneAudioEngine.ts`; `ScaleExplorer` `play()` path preserved.
- **M1b (`7b27df1`, `W-97`):** `audio/liveAudition.ts` (`LiveAuditionController`), wired `ChordAudition.tsx` & `NotesEditor.tsx` to `PREVIEW_BUS_ID` without starting Transport.
- **M2a (`5bfeb24`):** `audio/transportStore.ts` (`useSyncExternalStore`, `W-7`) and `audio/rollingScheduler.ts` (`RollingScheduler`, 25 ms tick / 150 ms lookahead).
- **M2b (`ebf107b`, `W-98`):** Opt-in `PianoRoll` `onSeek`/`onLoopChange` (`W-11`), refactored `scene/useScenePlayback.ts`, wired `ArrangerPanel.tsx` ruler seek + loop band + Spacebar play/pause, wired `NotesEditor.tsx` seek/playhead; released `src/components/PianoRoll/` lock.
- **M3a (`3147445`):** M3 Consumer Check in `ARC.md`; pure backend-agnostic `audio/insertFxRegistry.ts`, `audio/audioSchema.ts`, `scene/sceneTypes.ts`, `scene/sceneMigration.ts`, `scene/sceneOps.ts` (`gainDb` `-60..+6` + `null` `-∞`, `pan`, `mute`, `solo`, `inserts`, `sends`, `synthPatch`, Master `masterGainDb`/`masterMute`).
- **M3b (`84d4e9d`, `W-99`):** Promoted pure `src/lib/audio/reverb.ts`; added async-ready `insertFxFactory.ts` (`InsertFxInstance`, spliced `input -> inserts -> panner`, `insert:<slotId>:<paramKey>`); `+6 dB` clamp behind Master `Limiter(-1)`; pull-based `Tone.Meter` readers (`getChannelMeterDb`, `getMasterMeterDb`); `curveAutomation.ts`; `scene/mixRouting.ts` (nested additive/exclusive solo + inherited mute); `SoloButton` (`S`) in `src/ui/LetterToggle.tsx` wired into `ScenePanels.tsx` & `ArrangerPanel.tsx`; released `src/lib/audio/` & `src/ui/` locks.
- **M3c (`dafa548`, `W-100`):** Approved static mocks (`MOCK.arranger-header.html`, `MOCK.mixer.html`); built `VuGainPill.tsx`/`.module.css` in Arranger (`14rem` gutter), new `DockStage` `mixer` panel (`MixerPanel.tsx`, `mixerModel.ts`) with REAPER-style open `||` color tab + chamfered `)` end-tab + integrated Send FX fill scrubbers + stacked `S`/`M` beside skinny direct-drag VU meters + pinned `Master`, generic `ChannelStripInspector.tsx` + `MasterChannelInspector` in `ScenePanels.tsx`, and live `useSceneAudioSync.ts`.
- **M3c+ (`5fdf318`, `W-101`):** Added `SceneData.returnBuses?` + Return Track strips right-aligned beside `Master` (`MixerPanel.tsx`, `.rightDock`/`.returnDock`), dynamic Track/Collection Send racks mirroring Return Tracks, horizontal `DeviceChainPanel` (`device-chain` DockStage panel) with left-to-right Synth + drag-to-reorder `InsertFxSlot` cards, and cycle-safe Outliner & Arranger drag-and-drop track/collection/object reordering (`reorderMemberInScene`, `reorderObjectInScene`).
- **M4 (2026-11-28):** Closed out docs (`ARCHITECTURE.md`, `BACKLOG.md`, `ARC.md`, `PROGRESS.md`, `DIGEST.md`) with 0 active locks.

## Next Arc (Planned)
- **Audio & DSP Arc 2:** `AudioWorklet` live SF2 (`SpessaSynthProcessor`), Airwindows / microtonal custom DSP (JI modal resonator, granular) via `InsertFxSlot` / `insertFxFactory` (`W-99`), and `@csound/browser` WASM + offline WAV bounce.
- **Future UI Arc (`BACKLOG.md`):** Device/FX Browser, Instrument & FX Presets, Macros, and direct parameter-to-Curve automation wiring.
