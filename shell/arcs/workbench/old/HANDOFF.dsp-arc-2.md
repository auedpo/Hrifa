# Handoff: Audio & DSP Arc 2 (`shell/`, `arcs/workbench`)

> **Target:** Real-time `AudioWorklet` SoundFont (`SpessaSynthProcessor`) playback, custom Airwindows / microtonal `AudioWorklet` synths & insert FX, lazy `@csound/browser` WASM synthesis, and unified offline WAV bounce.
> **Predecessor arc:** DAW Hardening & OpenDAW Audit Alignment (`arcs/workbench`, `W-102`–`W-113`), closed at `ac04515` + telemetry/modal follow-ups (`3f9feab`, `9ad897a`).

---

## 0. Read Order Before Planning

1. **`shell/CLAUDE.md`** — arc setup, `arcs/LOCKS.md` protocol, token/tool budgets, `DIGEST.md`/`PROGRESS.md` size caps.
2. **`shell/ARCHITECTURE.md` & `shell/DECISIONS.md`** — `FOUNDATION-1`–`FOUNDATION-8`, `W-2` (`Rational`), `W-87`–`W-89` (`Pitch`), `W-95` (`DataPacket`), and `W-97`–`W-113`.
3. **`shell/arcs/workbench/DIGEST.md`** — compact active contract & boundary map.
4. **`shell/UI-RULES.md` & `shell/src/theme/THEMING.md`** — before any Inspector/DeviceChain/StatusBar UI work.
5. **`_Ideas/Audio-Playback-And-Synthesis-Handoff.md`** (§4 Options B/C, §5 `DATA-BLOCK-CONTRACT.md`, §6 M4–M5) & **`_Ideas/OpenDAW-Audit-Alignment.md`** (§4 *What NOT to Adopt*).

---

## 1. Verified Baseline State on `main`

- **Commits:**
  - `b4071ed` — shared `lib/audio`, `lib/core`, `Kit`, `ErrorBoundary`, `DockStage`, `PianoRoll`, `check-boundaries.mjs` ratchets
  - `a554648` — `composition-workbench` hardening (`W-102`–`W-113`) + `DECISIONS.md`, `ARCHITECTURE.md`, `BACKLOG.md`
  - `ac04515` — M4 closeout + `LOCKS.md` release (`0` open `workbench` locks)
  - `3f9feab`, `9ad897a` — always-on clickable status bar pill (`data-role="audio-status"`) + `AudioTelemetryModal.tsx`
- **Last verified gate counts:**
  - `oxfmt -c oxfmt.config.mjs --check`, `tsc -b tsconfig.lib.json && tsc -p tsconfig.app.json --noEmit`, `node scripts/check-boundaries.mjs` (`1,213` files, `0` violations), `oxlint` (`0` errors), `stylelint` (`0` errors).
  - Foundation + Stage + PianoRoll + ErrorBoundary + Kit + `ScaleExplorer`: **66 files / 774 tests passed**.
  - Full `composition-workbench`: **183 files / 2,335 tests passed** (`AudioTelemetryModal.test.tsx` 3/3 verified separately).
  - Production `vite build`: **passed (`3.94s`)**.
- **Git hygiene note:** Unrelated pre-existing working-tree edits sit in `shell/src/theme/`, `harmonic-field-lab/`, `affine-focus/`, `UiShowcase.page.tsx`, a few workbench CSS files, and `_Ideas/*`. Always use path-scoped `git add -- <paths>` and `git commit -- <paths>`, never `git add -A`.

---

## 2. Ready-Made Seams Left by Arc 1 (`W-97` – `W-113`)

Arc 2 builds directly on these already-hardened modules instead of rewriting graph/UI plumbing:

### Shared Pure Foundation (`shell/src/lib/audio/`)
- `contextHost.ts`: Sole `AudioContext` owner (`sharedAudioContextHost`, `{ latencyHint: 'balanced' }`), `bindToneToSharedContext`, `onStateChange`, and `supportsSinkId` / `getSinkId` / `setSinkId`.
- `safeParam.ts`: `safeRampParam` / `clampAudioNumber` guarding non-convertible dB params and non-positive exponential targets (`[raw-ramp-to]` & `[raw-frequency-ramp-to]` in `check-boundaries.mjs`).
- `audioSchema.ts` & `insertFxRegistry.ts`: Backend-agnostic `SynthPatch` and `InsertFxSlot` (`{ id, type, enabled, params, mix? }`) schemas with `INSERT_FX_REGISTRY` metadata (`curve: 'exp' | 'linear'`, `format`).
- `insertFxFactory.ts`: `createInsertFx` (`async`) + `InsertFxInstance` (`{ input, output, setParam, setEnabled, dispose }`) designed for `AudioWorkletNode` plugins to slot straight behind `PersistentAudioGraph`.
- `soundfontSynth.ts`: `spessasynth_core@4.4.9` `renderSoundfont` with `AbortSignal`, block-yield progress callbacks, and shared-bank preservation (`stopAll(true)`, never `destroy()`).
- `workerTicker.ts`: Off-main-thread timer backing `RollingScheduler`.

### Workbench Audio Engine & UI (`shell/src/pages/composition-workbench/`)
- `audio/ToneAudioEngine.ts` (`16,738 B`, ratcheted <= `24,576 B` in `check-boundaries.mjs`): Orchestrates persistent channels, `noteOn`/`noteOff`/`glideVoice`, `triggerAt`/`cancelNote` (`ScheduledVoiceQueue` + `MonoVoicePool`), and delegates session playback/samplers cleanly.
- `audio/channelVoiceFactory.ts`: `Voice` adapter (`triggerAttackRelease`, `releaseNote?`, `cancelFuture?`, `releaseAll`, `dispose`, `updatePatch?`, `tailSeconds?`) and zero-`JSON.stringify` `sameSynthPatch`.
- `audio/samplerHost.ts` & `audio/sessionPlayer.ts`: Lazy `smplr`/`SoundFont` asset loading with `AbortController` guards and `ScaleExplorer`-compatible `PlaybackSession` lifecycles (`SecondsPlaybackContext`).
- `audio/audioGraph.ts`: `PersistentAudioGraph` with 12 ms `CLICK_GUARD_SECONDS` atomic swaps, `isReturn` Return Solo isolation, `preFader`/`postFader` sends, stereo `{ channelCount: 2 }` meters, and Master `Limiter(-1)`.
- `audio/rollingScheduler.ts`: Worker-ticked 150 ms lookahead over raw `rawContext.currentTime`, binary-search `WeakMap` index, `onUnderrun` callback, and `collectAutomationRamps` (`curveAutomation.ts`).
- `audio/playbackRuntime.ts` & `audio/AudioEngineProvider.tsx`: Provider-scoped `PlaybackRuntime` (multi-mount safe, zero module singletons).
- `audio/audioTelemetryStore.ts`, `components/WorkbenchStatusBar.tsx`, `components/AudioTelemetryModal.tsx`: Live loading %, `onUnderrun` count, `audioSyncFaultStore`, always-on `Audio · <rate>` pill, and 50-event session error log.
- `components/{SynthPatchControls,DeviceChainPanel,ChannelStripInspector,AudioOutputControl}.tsx`: Generic UI controls reading `INSERT_FX_REGISTRY` and `SynthPatch` variants with zero-render live `onPreview` drag updates.

---

## 3. Scope & Priorities for Audio & DSP Arc 2

### Priority 1: Live `AudioWorklet` SoundFont (`SpessaSynthProcessor`) Playback
- `spessasynth_core` (`^4.4.9`) already processes 128-sample blocks in `SpessaSynthProcessor`.
- Run it inside a lazy-loaded `AudioWorkletProcessor` (using Vite asset URLs respecting `base: '/Hrifa/'` in `vite.config.mjs`) behind a `Voice` implementation so `sf2:` voices participate in:
  - `RollingScheduler.triggerAt` (instant play from cursor, seeking, looping, mid-playback edits)
  - Live `noteOn` / `noteOff` / `glideVoice` (currently throws/no-ops on `soundfont` in `ToneAudioEngine.ts`)
  - Float64 microtonal tuning (per-channel/micro-tuned pitch bend or MTS/cents mapping).
- Preserve `soundfontSynth.ts` (`renderSoundfont` + `AbortSignal`) for offline render / fallback when `AudioWorklet` is unavailable or in fast Node/jsdom tests.

### Priority 2: Custom Microtonal / Airwindows `AudioWorklet` DSP
- Add allocation-free `AudioWorkletProcessor` voices and insert FX behind the existing `SynthPatch` (`channelVoiceFactory.ts`) and `INSERT_FX_REGISTRY` / `createInsertFx` (`insertFxFactory.ts`) contracts:
  - Candidate custom synths: JI modal resonator bank, continuous waveguide/Karplus-Strong (with live glide/damping), and/or real-time granular cloud over transferred `AudioBuffer`s.
  - Candidate custom FX: Airwindows-inspired saturation/console/ambience or chord-tuned comb/allpass resonator FX.
- Route worklet load/processor errors (`processorerror`) into `recordAudioTelemetryEvent('load-error' | 'playback-error', ...)` and `audioSyncFaultStore`.

### Priority 3: Lazy `@csound/browser` WASM & Unified Offline WAV Bounce
- Dynamically import `@csound/browser` only when requested (`import('@csound/browser')`).
- Configure single-threaded `AudioWorklet` mode — **must NOT require `COOP`/`COEP` or `SharedArrayBuffer`**, since Hrifa deploys statically to GitHub Pages.
- Add offline WAV bounce rendering `evaluateScene` + persistent patches + insert/return FX + `Curve` automation via `OfflineAudioContext` and/or Csound offline render, with `AbortSignal` cancellation and progress reporting in `WorkbenchStatusBar.tsx`.

---

## 4. Non-Negotiable Guardrails & First Planning Actions

### Invariants
- **GitHub Pages compatibility (`base: '/Hrifa/'`):** Load worklets via Vite `?worker&url` / `?url`; never add a mandatory `crossOriginIsolated` (`COOP`/`COEP`) boot gate.
- **Exact domain types:** Canonical `Pitch` (`W-87`–`W-89`) stays symbolic until `Float64` Hz conversion at the audio boundary; musical time stays exact `Rational` quarter notes (`W-2`).
- **Boundaries & project references:** `src/lib/**` stays React-free (`tsconfig.lib.json`), and `node scripts/check-boundaries.mjs` must stay at `0 violations` (`ToneAudioEngine.ts <= 24,576 B`, new non-test `.ts`/`.tsx` `<= 40 KiB`, no raw `AudioContext`, no raw `.rampTo(` in `src/lib/audio/`, no `.frequency.rampTo(`).
- **Cross-page compatibility:** Keep `ScaleExplorer` (`AudioEngine.play`, `SecondsPlaybackContext`, `src/lib/audio/*`) and default 12-EDO `PianoRoll` consumers green.
- **Fast hermetic tests:** Inject worklet/WASM loaders into constructors (like `loadTone` / `loadSampler`) so Vitest Node/jsdom runs without real audio threads.

### First Actions When Opening Arc 2 Planning
1. Archive the completed hardening arc docs cleanly: `git mv shell/arcs/workbench/ARC.md shell/arcs/workbench/old/ARC.daw-hardening.md` and `git mv shell/arcs/workbench/PROGRESS.md shell/arcs/workbench/old/PROGRESS.daw-hardening.md`.
2. Decide Arc 2 milestone order & scope with the human (e.g., M1 = `AudioWorklet` worklet host + live SF2; M2 = 1–2 custom microtonal/Airwindows worklets; M3 = `@csound/browser` + offline WAV bounce).
3. Create the new `shell/arcs/workbench/ARC.md` + `PROGRESS.md` and take required locks in `shell/arcs/LOCKS.md` (`src/lib/audio/`, `package.json`, `vite.config.mjs`, `scripts/check-boundaries.mjs`, `src/ui/` as needed) before editing shared paths.
