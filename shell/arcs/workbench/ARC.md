# ARC: DAW Hardening & OpenDAW Audit Alignment (workbench)

## Goal
Close every remaining item from `_Ideas/OpenDAW-Audit-Alignment.md` (Sections 1–3, Risks #1–#12) building on `W-102`–`W-105` so playback timing, voice/bus lifecycle, real stereo metering, Inspector/Mixer/DeviceChain parity, scrub/keyboard ergonomics, vertical roll/arranger virtualization, async cancellation, and engine modularity are production-solid ahead of Audio & DSP Arc 2 — with zero silent scope reductions.

## Parameters
- **Workstream & prefix:** `arcs/workbench/`, `DECISIONS.md` prefix `W-`.
- **Owned paths:** `src/pages/composition-workbench/**`, `arcs/workbench/`.
- **Shared paths it may touch (lock in `arcs/LOCKS.md` before edit; release only after path-scoped commit):**
  - `src/lib/audio/`, `src/lib/core/`, `src/lib/commands/` (abortable SoundFont render, 60 fps `frameLoop` cap, `setSinkId` host helpers).
  - `src/ui/` (`ScrubNumber` `onLostPointerCapture`, magnetic detents, optional pointer lock, adaptive wheel scaling).
  - `src/components/PianoRoll/`, `src/components/` (vertical pitch-row culling in `PianoRollLayers.tsx`, error/status UI if needed).
  - `src/pages/CompositionWorkbench.page.tsx`, `scripts/check-boundaries.mjs`, `shell/ARCHITECTURE.md`, `shell/BACKLOG.md`, `shell/docs/`.
- **Cross-page consumer:** `src/pages/scale-explorer/` (`AudioEngine.play` / `SecondsPlaybackContext` / `src/lib/audio/` must stay green).
- **Check command:** `corepack yarn check:workbench` (plus `check:foundation` when touching `src/lib/**`, `check:stage` when touching `src/components/PianoRoll/` or `src/components/Stage/`).
- **Concurrency:** Same checkout/branch; path-scoped `git add` / `git commit -- <paths>` only; lock rows released only after commit; single-concern builder runs per `shell/CLAUDE.md` Workflow cost rules 7–9.

## Preconditions
- Closed `audio-playback` arc archived to `old/ARC.audio-playback.md`, `old/PROGRESS.audio-playback.md`, `old/MOCK.arranger-header.html`, and `old/MOCK.mixer.html`.
- Uncommitted baseline (`W-102` P0, `W-103` P1, `W-104` P2, `W-105` live engine drag preview + `daw-mix-fx-stress` demo; 5 active locks in `arcs/LOCKS.md`) committed cleanly and `corepack yarn check:workbench` green before C0/M1a starts.

## Non-goals (explicitly deferred to Audio & DSP Arc 2)
- Live `AudioWorklet` `SpessaSynthProcessor` SF2 playback in `RollingScheduler`/`noteOn`, custom Airwindows/JI AudioWorklet DSP, and `@csound/browser` WAV bounce (Audio & DSP Arc 2).
- Replacing React/Mantine, `Rational` time (`W-2`), canonical `Pitch` (`W-87`–`W-89`), or `StoredDataBlock` with openDAW's Rust/WASM engine, `BoxGraph`, or mandatory `COOP`/`COEP` boot gate.

## Milestones

### C0: Context scan
- Scan `shell/ARCHITECTURE.md`, `DECISIONS.md`, `BACKLOG.md`, `arcs/*/PROGRESS.md`, `arcs/LOCKS.md`, and `ScaleExplorer` touchpoints; record findings in `PROGRESS.md`.
- Acceptance:
  - [x] `PROGRESS.md` records active arcs, open locks, relevant `DECISIONS.md`/`BACKLOG.md` entries, and `ScaleExplorer` surface.
- Human checkpoint after: no

### M1a: Cancelable Lookahead Voices, Exact Audio Clock & Audition Pooling
- Scope: `ToneAudioEngine.ts`, `rollingScheduler.ts`, `scheduledVoiceQueue.ts`, `channelVoiceFactory.ts`, unit tests (`W-106`).
- Acceptance:
  - [x] `corepack yarn check:workbench` suites pass (10 files, 68 tests; `tsc`/`check-boundaries`/`oxfmt`/`oxlint` 0 issues).
  - [x] Fake-clock tests prove 0 ghost notes after Stop/Seek, 0 collateral voice kills on single-note delete, and reused `noteOn` voices.
- Human checkpoint after: no

### M1b: Return Bus Solo Isolation, `preFader` Sends, Idempotent Ramps & Patch Hygiene
- Scope: `audioGraph.ts`, `useSceneAudioSync.ts`, `ToneAudioEngine.ts`, tests.
- Work: Distinguish Return Buses from Group Buses (`isReturn`) so soloing a Return never mutes tracks feeding its sends; implement `SendConfig.preFader` pre/post-fader routing; skip unchanged buses via `lastAppliedGain` in `recomputeAllEffectiveGains`; dispose old preset voices on `preset` -> custom `synthPatch` switch, apply 12 ms click-guard fade on `synthPatch.kind` swap, and wire `subtractive.subLevel` to a real sub-oscillator.
- Acceptance:
  - [x] `corepack yarn check:workbench` passes; unit tests verify Return Solo audibility, `preFader` send gain invariance, 0 ramp churn on unchanged channels, and clean preset disposal.
- Human checkpoint after: no

### M1c: Real Stereo L/R Metering & Clip-Hold Reset
- Scope: `audioGraph.ts`, `ToneAudioEngine.ts`, `meterBallistics.ts`, `VuGainPill.tsx`, `MixerPanel.tsx`, tests.
- Work: Upgrade `PersistentAudioGraph` meters to real stereo L/R (`[leftDb, rightDb]`) for channels, groups, returns, and master; replace fake `target * 0.98` in `VuGainPill` and `MixerPanel`; add clip-hold indicators with click-to-reset.
- Acceptance:
  - [x] `corepack yarn check:workbench` passes; stereo meter test proves `pan = -1` drives L > R independently and clip LEDs reset on click.
- Human checkpoint after: yes (ear + visual)

### M2a: Inspector/DeviceChain Parity & Stale-Closure Fixes
- Scope: `ChannelStripInspector.tsx`, `DeviceChainPanel.tsx`, `MixerPanel.tsx`, shared `SynthPatchControls.tsx`.
- Work: Drive `ChannelStripInspector` Sends from `effectiveReturnBuses(scene)` (dropping hardcoded `DEFAULT_SEND_BUSES`); extract shared `SynthPatchControls` across Inspector and `DeviceChainPanel`; read latest bus from `list` inside `commit((list) => ...)` across insert/send handlers to eliminate stale closures.
- Acceptance:
  - [x] `corepack yarn check:workbench` passes; tests verify `+ Return` mirrors in Properties Inspector and rapid sequential commits preserve prior changes.
- Human checkpoint after: no

### M2b: Scrub Ergonomics, `CommandRouter` Migration & 60 fps Frame Cap
- Scope: `src/ui/Kit.tsx`, `VuGainPill.tsx`, `mixerDrag.ts`, `useNotesEditorKeyboard.ts`, `NotesEditor.tsx`, `src/lib/core/frameLoop.ts`.
- Work: Add magnetic detents at `0 dB` (gain) and `0` (pan), `onLostPointerCapture` cleanup + optional edge `requestPointerLock` in `ScrubNumber`, and adaptive `WheelScaling`; migrate `NotesEditor` raw `window` key listeners onto `commandRouter`; add 60 fps frame-pacing cap in `createFrameLoop`.
- Acceptance:
  - [x] `corepack yarn check:workbench` and `corepack yarn check:foundation` pass; tests cover detents, pointer-capture loss cleanup, `NotesEditor` shortcuts, and 60 fps cap.
- Human checkpoint after: yes (feel + shortcuts)

### M3a: Vertical Virtualization / Culling
- Scope: `src/components/PianoRoll/PianoRollLayers.tsx`, `PianoRoll.tsx`, `ArrangerPanel.tsx`.
- Work: Add vertical pitch-row culling (visible window + overscan) in `PianoRollLayers.tsx` for 200+ row `W-92` tuning rolls, and vertical viewport culling (`IntersectionObserver`/scroll window) for offscreen tracks in `ArrangerPanel.tsx`.
- Acceptance:
  - [x] `corepack yarn check:workbench` and `corepack yarn check:stage` pass; DOM node-count tests verify bounded row rendering on a 256-row PianoRoll and 40-track Arranger.
- Human checkpoint after: no

### M3b: Async Cancellation, Output Device Switching & Overload Telemetry
- Scope: `src/lib/audio/soundfontSynth.ts`, `contextHost.ts`, `ToneAudioEngine.ts`, `rollingScheduler.ts`, `WorkbenchStatusBar.tsx`, settings UI.
- Work: Add `AbortSignal` support to `renderSoundfont` plus latest-wins abort guards and loading progress status for `smplr`/SoundFont fetches; add `AudioContext.setSinkId` output switcher with graceful unsupported fallback; surface `RollingScheduler.underrunCount` / stall badge in `WorkbenchStatusBar.tsx`.
- Acceptance:
  - [x] `corepack yarn check:workbench` and `corepack yarn check:foundation` pass; tests cover `AbortSignal` cancellation mid-render, `setSinkId` mock switching, and underrun badge.
- Human checkpoint after: no

### M3c: Engine Decomposition, Provider-Scoped Playback & Hot-Path Cache Keys
- Scope: `ToneAudioEngine.ts`, new `synthVoiceFactory.ts`/`sessionPlayer.ts`/`samplerHost.ts`, `useScenePlayback.ts`, `AudioEngineProvider.tsx`, `evaluateScene.ts`, `scripts/check-boundaries.mjs`.
- Work: Split `ToneAudioEngine.ts` into focused modules (and ratchet down its `check-boundaries.mjs` byte ceiling); move `useScenePlayback.ts` module singletons (`activeScheduler`, `livePlan`, `startingRequests`) into `AudioEngineProvider`; replace hot-path `JSON.stringify` cache/equality keys in `evaluateScene.ts` and `ToneAudioEngine.ts`.
- Acceptance:
  - [x] `corepack yarn check:workbench` and `check:boundaries` pass (`0 violations`); multi-mount isolation and `ScaleExplorer` tests pass.
- Human checkpoint after: no

### M4: Audit Register Sign-Off, Docs & Closeout
- Verify all 12 rows of `_Ideas/OpenDAW-Audit-Alignment.md` (0 unaddressed gaps; only Arc 2 AudioWorklet items deferred); update `shell/ARCHITECTURE.md`, `shell/BACKLOG.md`, `DIGEST.md`, `PROGRESS.md`; run `check:workbench`, `check:stage`, and `check:foundation`; path-scoped commit and release all locks.
- Acceptance:
  - [x] All scoped gates pass and `arcs/LOCKS.md` has 0 open locks for this arc.
- Human checkpoint after: yes

## Stop-and-ask conditions
- A criterion cannot be met after 2 builder attempts, a shared path is locked by another arc, or any change breaks `ScaleExplorer`, default `PianoRoll`, canonical `Pitch`, or `Rational` time contracts.

## Budget
Per `shell/CLAUDE.md` Workflow cost rules 7–9: max 2 builder attempts per milestone; hard token cap 100k per single-concern run (60k look-only, never >150k); tool-call target 50 (30 look-only).
