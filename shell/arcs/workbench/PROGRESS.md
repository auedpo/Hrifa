# PROGRESS

Orchestrator updates after every milestone step. After a compaction, resume from here. Size rule (`shell/CLAUDE.md` rule 4): cap ~60 lines, ONE Next action, one Log line per finished milestone.

## Status
- Arc: DAW Hardening & OpenDAW Audit Alignment (`arcs/workbench`)
- Current milestone: M4 complete (arc closed)
- State: M1a–M4 + status bar diagnostics verified & committed (`b4071ed`, `a554648`, `ac04515`, `3f9feab`, `9ad897a`); 0 active locks in `arcs/LOCKS.md`.

## C0 context scan (2026-11-28)
- **Active arcs:** `foundation` closed (`M0`–`M8`); `workbench` M1a–M4 complete; `stage` & `structure` done; `affine-focus`/`interval-placement`/`ratio-rhythm` awaiting human; `pitch-output` paused.
- **Locks (`arcs/LOCKS.md`):** 0 open `workbench` locks (all 5 shared locks released after `b4071ed` & `a554648` committed).
- **Contracts & cross-page surface:** `ScaleExplorer` consumes `AudioEngine.play(PlaybackRequest)`, `SecondsPlaybackContext`, and `src/lib/audio/*` (`FOUNDATION-4`); preserve `W-2` `Rational` time, `W-87`–`W-89` `Pitch`, and `FOUNDATION-8` boundaries (`check-boundaries.mjs`).

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --- | --- | --- | --- |
| Baseline (`W-102`..`W-105`) | Uncommitted P0–P2 + live drag preview + `daw-mix-fx-stress` demo. | 95/95 UI/perf tests, `check:boundaries` 0 violations, `smoke-p0.mjs` 0 errors. | `audio-playback` archived to `old/ARC.audio-playback.md`, `old/PROGRESS.audio-playback.md`. |
| C0 + M1a (2026-11-28) | `scheduledVoiceQueue.ts`, `channelVoiceFactory.ts`, raw `currentTime` clock, cancelable lookahead, `noteOn` pool (`W-106`). | 10 files / 68 tests green (`m1a.playbackTiming.test.ts` 4/4, `ScaleExplorer` 6/6, `tsc`/`oxlint`/`check:boundaries` 0). | Extracted `channelVoiceFactory.ts` so `ToneAudioEngine.ts` stays under `48,128 B`. |
| M1b (2026-11-28) | `isReturn` Return Solo isolation, post-pan send tap, `SendConfig.preFader`, `lastAppliedGain` ramp skip, preset voice disposal + 12 ms click-guard, `subtractive.subLevel` sub-osc (`W-107`). | 14 files / 81 tests green (`m1b.routingAndPatch.test.ts` 3/3, `playbackPerf` 3/3, `ScaleExplorer` 6/6, `oxfmt`/`tsc`/`check:boundaries`/`oxlint` 0 errors). | Kept new `AudioEngine` / `GroupBusConfig` fields optional for mock compatibility. |
| M1c (2026-11-28) | `{ channelCount: 2 }` stereo meters + `getChannelMeterStereoDb`/`getMasterMeterStereoDb`, `readStereoMeterDb` (removed `0.98` fake), `MixerVuMeter.tsx` + clip-hold reset LEDs in Arranger & Mixer (`W-108`). | Full gate green: `oxfmt` (466), `tsc`, `check:boundaries` (1,195 / 0), `oxlint` (0 err), `stylelint`, `composition-workbench` + `ScaleExplorer` (`m1c.stereoMetering.test.tsx` 4/4; `ArrangerPanel` 25/25 & `ScenePanels` 26/26 verified at lower workers). | Extracted `MixerVuMeter.tsx` so `MixerPanel.tsx` stays well under `47,104 B`. |
| M2a (2026-11-28) | `busCommitHelpers.ts`, shared `SynthPatchControls.tsx` (`subLevel`), dynamic `effectiveReturnBuses` Sends in `ChannelStripInspector`, list-based commits across Inspector/DeviceChain/Mixer (`W-109`). | `m2a.inspectorParity.test.tsx` 3/3, `ScenePanels` 26/26, `MixerPanel`/`DeviceChain`/`uiPolish`/`playbackPerf` green. | Passed optional `scene` prop to `ChannelStripInspector` so standalone tests keep fallback. |
| M2b (2026-11-28) | `wheelScaling.ts`, 60 fps `createFrameLoop` cap, magnetic `0`/center detents + edge `requestPointerLock` + `lostpointercapture` cleanup in `ScrubNumber`/`VuGainPill`/`mixerDrag`, `NotesEditor` on `commandRouter` (`W-110`). | 34 files / 161 tests green (`Kit` 16/16, `m2b` 3/3, `wheelScaling` 2/2, `frameLoop` 3/3, `NotesEditor*` 4 files, `ArrangerPanel` 25/25, `ScenePanels` 26/26, `ScaleExplorer` 6/6, `oxfmt`/`tsc`/`check:boundaries` 1,201 / `oxlint` / `stylelint` 0 errors). | Removed all raw `window` keydown listeners in `NotesEditor.tsx` (`modal` + `panel` router scopes). |
| M3a (2026-11-28) | Vertical culling in `PianoRollLayers`/`PianoRoll` (`>128` rows) & `ArrangerPanel` (`arrangerVirtualization.ts` + `ArrangerBandRow`/`ArrangerObjectContextMenu`), plus `VelocityLane` Paint vertical-drag fix (`W-111`). | 20 `PianoRoll` suites (`VelocityLane` 56/56, `PianoRoll.virtualization` 2/2, `rows` 4/4, `panel` 36/36, `huge` 43/43), `m3a.arrangerVirtualization` 2/2, `ArrangerPanel` 25/25, `playbackPerf` 3/3 green; `check:boundaries` 1,204 files / 0 violations. | Extracted `ArrangerBandRow` + `ArrangerObjectContextMenu` into `ArrangerTrackHeader.tsx` to keep `ArrangerPanel.tsx` < `63,488 B`. |
| M3b (2026-11-28) | `AbortSignal` + `onProgress` in `soundfontSynth.ts`, `AudioContextHost.setSinkId` + `AudioOutputControl`, `ToneAudioEngine` latest-wins `AbortController` guards, `audioTelemetryStore` + `RollingScheduler.onUnderrun` + `WorkbenchStatusBar` badges (`W-112`). | 19 audio/foundation/ScaleExplorer files (149 tests) green (`contextHost` 6/6, `soundfontSynth` 13/13, `m3b` 5/5); `check:boundaries` 1,207 files / 0 violations; `tsc`/`oxlint`/`stylelint` 0 errors. | Kept `ToneAudioEngine.ts` at `43,697 B` (< `48,128 B` ceiling ahead of M3c split); kept `smplr` cache entries intact on caller abort. |
| M3c (2026-11-28) | Decomposed `ToneAudioEngine.ts` (`16,738 B`) into `samplerHost.ts` + `sessionPlayer.ts` & ratcheted `check-boundaries.mjs` ceiling to `24,576 B`; moved `useScenePlayback` singletons into `PlaybackRuntime` (`AudioEngineProvider`); replaced `JSON.stringify` keys in `sameSynthPatch` & `evaluateScene` (`W-113`). | 49 files / 491 tests green (`m3c` 3/3 multi-mount & zero-`JSON.stringify`, `ToneAudioEngine` 32/32, `ScaleExplorer`, `playbackPerf` 3/3, `boundaries`); `check:boundaries` 1,211 files / 0 violations. | `PlaybackRuntimeContext` falls back to `WeakMap<object, PlaybackRuntime>` when tests mock `AudioEngineProvider`. |
| M4 (2026-11-28) | Full 12-row `_Ideas/OpenDAW-Audit-Alignment.md` verification, `ARCHITECTURE.md`/`BACKLOG.md` closeout, `useNotesEditorKeyboard` fix, commits `b4071ed`, `a554648`, `ac04515`, plus always-on audio pill & `AudioTelemetryModal` (`3f9feab`, `9ad897a`); released `LOCKS.md`. | `66` foundation/Stage/PianoRoll/Kit/ScaleExplorer (`774`) + `183` workbench (`2,335`) + `AudioTelemetryModal` (3/3) green; `oxfmt`, `tsc`, `check:boundaries` (`1,213` / 0), `oxlint`/`stylelint` 0 errors, `vite build` (`3.94s`). | Only Arc 2 `AudioWorklet` SF2/custom DSP & `@csound/browser` bounce remain deferred (`HANDOFF.dsp-arc-2.md`). |

## Shared touches (locks taken)
- None (0 open `workbench` locks; all 5 released post-commit).

## Open questions for human
- None.

## Next action
Archive `ARC.md`/`PROGRESS.md` into `old/` (`ARC.daw-hardening.md`, `PROGRESS.daw-hardening.md`) and plan **Audio & DSP Arc 2** from `arcs/workbench/HANDOFF.dsp-arc-2.md`.
