# ARC: Audio & DSP Arc 2 (workbench)

## Goal
Build real-time `AudioWorklet` SoundFont (`SpessaSynthProcessor`) playback, clean-room custom microtonal & Airwindows-inspired `AudioWorklet` insert FX & synths (Modal, Waveguide, Granular synth + FX), unified offline WAV bounce, and lazy single-threaded `@csound/browser` WASM synthesis on top of Arc 1's hardened seams (`W-102`–`W-113`), with zero `COOP`/`COEP` or `SharedArrayBuffer` requirements.

## Parameters
- **Workstream & prefix:** `arcs/workbench/`, `DECISIONS.md` prefix `W-`.
- **Owned paths:** `src/pages/composition-workbench/**`, `arcs/workbench/`.
- **Shared paths it may touch (lock in `arcs/LOCKS.md` before edit; release only after path-scoped commit):**
  - `src/lib/audio/` (worklet host, pure DSP kernels, worklet processors, soundfont buffer retention, schema/registry extensions, WAV encoder, Csound host).
  - `package.json`, `yarn.lock` (M4 `@csound/browser` dependency).
  - `vite.config.mjs`, `scripts/check-boundaries.mjs`, `shell/ARCHITECTURE.md`, `shell/BACKLOG.md`, `shell/docs/` (as needed).
- **Cross-page consumer:** `src/pages/scale-explorer/` (`AudioEngine.play` / `SecondsPlaybackContext` / `src/lib/audio/` must stay green).
- **Check command:** `corepack yarn check:workbench` and `corepack yarn check:foundation` (plus `corepack yarn vitest src/pages/scale-explorer` when touching `src/lib/audio/`).
- **Concurrency:** Same checkout/branch; path-scoped `git add` / `git commit -- <paths>` only; lock rows released only after commit.

## Preconditions
- Hardening arc archived to `old/ARC.daw-hardening.md` and `old/PROGRESS.daw-hardening.md`.
- Baseline verified green at `ac04515` + `9ad897a`, `0` open `workbench` locks.

## Milestones

### C0: Context scan
- Confirmed `shell/ARCHITECTURE.md`, `DECISIONS.md`, `arcs/LOCKS.md` (0 open locks), `ScaleExplorer` touchpoints, and `ToneAudioEngine.ts` (`16,738 B <= 24,576 B`).
- Acceptance:
  - [x] Recorded in `PROGRESS.md`.
- Human checkpoint after: no

### M1: Shared `AudioWorklet` Host + Live SoundFont (`SpessaSynthProcessor`) Playback — **done** (`W-115`)
- Worklet host, retained SF2 `ArrayBuffer` + reactive preset picker, live `SpessaSynthProcessor` worklet with microtonal channel pool, `ToneAudioEngine` integration (`17,443 B <= 24,576 B`), `live-sf2-microtonal` demo preset.
- Human checkpoint after: yes (awaiting human ear test)

### M2a: Clean-Room `AudioWorklet` Insert FX (`consoleSat`, `combResonator`, `stereoAir`)
- Scope: `src/lib/audio/{dsp/,worklets/,insertFxRegistry.ts,insertFxFactory.ts}`, `audioGraph.ts`, tests.
- Work: Implement 3 allocation-free clean-room worklet insert FX (`consoleSat`, `combResonator`, `stereoAir`) behind `INSERT_FX_REGISTRY` (`backend: 'worklet'`) and async click-guarded swap in `PersistentAudioGraph`.
- Acceptance:
  - [ ] `check:foundation` and `check:workbench` pass; pure Node DSP tests prove DC stability, tuned resonance, and bounded output.
- Human checkpoint after: no

### M2b: Custom `AudioWorklet` Synths (`modal`, `waveguide`)
- Scope: `src/lib/audio/{audioSchema.ts,dsp/,worklets/}`, `synthPatchClamp.ts`, `channelVoiceFactory.ts`, `workletSynthVoice.ts`, `ToneAudioEngine.ts`, `SynthPatchControls.tsx`, tests.
- Work: Add `modal` (JI Modal Resonator Bank) and `waveguide` (Continuous Waveguide / Karplus-Strong with live glide) `SynthPatch` variants, pure DSP kernels, allocation-free worklets, `Voice` adapter, and Inspector/DeviceChain controls.
- Acceptance:
  - [ ] `check:foundation` and `check:workbench` pass; Node DSP & engine tests verify microtonal accuracy, glide stability, and live `updatePatch`.
- Human checkpoint after: no

### M2c: Real-Time Granular Cloud Synth & Insert FX (`granular`, `granularCloud`)
- Scope: `src/lib/audio/{audioSchema.ts,insertFxRegistry.ts,insertFxFactory.ts,granularBufferStore.ts,dsp/granularDsp.ts,worklets/{granular,granularCloud}.worklet.ts}`, `workletSynthVoice.ts`, `SynthPatchControls.tsx`, M2 demo preset, tests.
- Work: Shared Hann-windowed grain pool powering both the `granular` synth (transferred user audio buffer + built-in fallback) and `granularCloud` insert FX (4 s stereo ring buffer granulating/freezing upstream audio), plus M2 DSP showcase demo preset + test steps.
- Acceptance:
  - [ ] `check:foundation` and `check:workbench` pass; tests cover synth & FX grain engines, freeze lock, and UI controls.
- Human checkpoint after: yes (M2 DSP demo preset + ear test)

### M3: Unified Offline WAV Bounce
- Scope: `src/lib/audio/wavEncoder.ts`, `audio/offlineBounce.ts`, `components/ExportWavModal.tsx`, M3 demo preset, tests.
- Work: Pure 16/24-bit stereo RIFF/WAVE encoder, `OfflineAudioContext` scene renderer (patches, inserts, returns, `Curve` automation, SoundFonts) with `AbortSignal` & `WorkbenchStatusBar` progress, Export WAV modal, and M3 bounce demo preset + test steps.
- Acceptance:
  - [ ] `check:foundation` and `check:workbench` pass; WAV header/PCM tests and fake-`OfflineAudioContext` bounce tests pass.
- Human checkpoint after: yes (M3 bounce demo preset + WAV test)

### M4: Lazy `@csound/browser` WASM & Arc Closeout
- Scope: `package.json`, `yarn.lock`, `src/lib/audio/{csoundPresets.ts,csoundHost.ts,audioSchema.ts}`, `audio/{csoundVoice.ts,offlineBounce.ts}`, `SynthPatchControls.tsx`, M4 demo preset, `DECISIONS.md`, `ARCHITECTURE.md`, `BACKLOG.md`, `docs/`.
- Work: Dynamically imported single-threaded `AudioWorklet` `@csound/browser` (no `COOP`/`COEP` / `SharedArrayBuffer`), 4 curated microtonal `.orc` presets + custom `.orc`, live `Voice` + offline bounce stems, M4 demo preset, docs & closeout.
- Acceptance:
  - [ ] `check:foundation`, `check:workbench`, `ScaleExplorer`, `check:boundaries` (`0`), and `vite build` pass; `0` open locks.
- Human checkpoint after: yes (M4 Csound demo + final sign-off)

## Stop-and-ask conditions
- Any change breaks `ScaleExplorer`, default `PianoRoll`, canonical `Pitch`, `Rational` time, or requires `COOP`/`COEP` headers on GitHub Pages.
