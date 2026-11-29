# DIGEST — Workbench Audio & DSP Arc 2

## Current Status
- **Arc:** Audio & DSP Arc 2 (`arcs/workbench`) — predecessor `daw-hardening` closed at `ac04515` + `9ad897a`.
- **Milestone:** M3 complete (`W-119`, Unified Offline WAV Bounce, at Human Checkpoint) -> next: M4 (Lazy `@csound/browser` WASM & Arc 2 closeout).
- **Active locks (`arcs/LOCKS.md`):** None (`0` open `workbench` locks).

## Active Contracts (from Arc 1 `W-102`–`W-113`)
- **Shared AudioContext & safe params:** `sharedAudioContextHost` (`src/lib/audio/contextHost.ts`, `{ latencyHint: 'balanced' }`, `setSinkId`), `safeRampParam` (`src/lib/audio/safeParam.ts`).
- **Audio schema & FX registry:** `SynthPatch`, `InsertFxSlot`, `SendConfig` (`src/lib/audio/audioSchema.ts`), `INSERT_FX_REGISTRY` (`backend: 'tone' | 'worklet'`, `src/lib/audio/insertFxRegistry.ts`), `createInsertFx` (`src/lib/audio/insertFxFactory.ts`).
- **Engine & graph:** `ToneAudioEngine.ts` (`<= 24,576 B` ceiling in `check-boundaries.mjs`) delegates to `channelVoiceFactory.ts`, `samplerHost.ts`, `sessionPlayer.ts`, `audioGraph.ts` (`PersistentAudioGraph`, 12 ms click-guard, Return Solo, `preFader`, stereo meters), `rollingScheduler.ts` (worker-ticked 150 ms lookahead + `curveAutomation.ts`), and `playbackRuntime.ts` (`AudioEngineProvider`).
- **Telemetry:** `audioTelemetryStore.ts` (`recordAudioTelemetryEvent`, `beginAudioLoad`, `updateAudioLoadProgress`), `WorkbenchStatusBar.tsx`, `AudioTelemetryModal.tsx`.
- **Boundaries:** `src/lib/**` React-free (`tsconfig.lib.json`), `check-boundaries.mjs` `0` violations, Vite `?worker&url` for `base: '/Hrifa/'`, zero `COOP`/`COEP` or `SharedArrayBuffer`, `ScaleExplorer` green.

## Key File Map
- Shared audio: `src/lib/audio/{contextHost,safeParam,audioSchema,insertFxRegistry,insertFxFactory,soundfontLibrary,soundfontSynth}.ts`
- Workbench audio: `src/pages/composition-workbench/audio/{ToneAudioEngine,channelVoiceFactory,audioGraph,rollingScheduler,samplerHost,sessionPlayer,synthPatchClamp,curveAutomation,audioTelemetryStore}.ts`
- Synth/FX UI: `src/pages/composition-workbench/components/{SynthPatchControls,DeviceChainPanel,ChannelStripInspector,WorkbenchStatusBar}.tsx`
