# ARC: Rolling Playback, Persistent Channels & Tone.js Synthesis (workbench)

## Goal
Replace per-session disposable synths and frozen tick-0 `PerformancePlan` scheduling in `composition-workbench` with a persistent DAW-style audio graph (1 Track = 1 `ChannelStrip`, 1 Collection = 1 Group Bus, plus a Preview bus and Master bus with safety limiter), a seekable rolling lookahead scheduler querying live `evaluateScene`, and expanded Tone.js synthesis, insert/send FX, and `Curve` automation — while preserving pure TS evaluation, canonical `Pitch` (`W-87`..`W-89`), exact `Rational` time (`W-2`), and `ScaleExplorer` compatibility.

## Parameters
- **Workstream & prefix:** `arcs/workbench/`, `DECISIONS.md` prefix `W-`.
- **Owned paths:** `src/pages/composition-workbench/**`, `arcs/workbench/`.
- **Shared paths it may touch (lock in `arcs/LOCKS.md` before edit; release only after path-scoped commit):**
  - `src/components/PianoRoll/` (opt-in seek/loop ruler props per `W-11`; run `corepack yarn check:stage` + `check:workbench`).
  - `src/lib/audio/` (new shared pure helper promoting `src/pages/harmonic-field-lab/audio/reverb.ts`).
  - `src/ui/` (adding `SoloButton` beside `MuteButton` per `W-86`).
  - `shell/ARCHITECTURE.md`, `shell/docs/`.
  - Cross-page consumer: `src/pages/scale-explorer/` imports `composition-workbench/audio/*` and must stay green at every milestone via a backwards-compatible `AudioEngine.play(PlaybackRequest)` adapter.
- **Check command:** `corepack yarn check:workbench` (plus `corepack yarn check:stage` whenever `src/components/PianoRoll/` changes).
- **Concurrency & workflow:** Path-scoped `git add` and `git commit -- <paths>` only; `UI-RULES.md`, scenario tables, consumer checks, and static HTML mocks before schema/UI milestones; single-concern builder runs capped per `shell/CLAUDE.md` Workflow cost rules 7–9.
- **Confirmed decisions (human, 2026-11-27):**
  - Queued as `DRAFT.audio-playback.md` until active workbench M5–M6 completes; Arc 1 covers M1–M3, while M4 (`AudioWorklet` live SF2 + custom microtonal DSP) and M5 (`@csound/browser` WASM + offline WAV bounce) are deferred to Arc 2.
  - Bitwig/Ableton bus hierarchy (refines `W-82`; log `W-` row in `DECISIONS.md`): **1 Track = 1 persistent `ChannelStrip`** (voice host + insert FX + gain/pan/mute/solo + sends), **1 Collection = 1 persistent Group Bus** (summing member Tracks and nested Collections, with insert FX + gain/pan/mute/solo + sends to Master), plus a dedicated **Preview Bus** for Desk/NotesEditor/ChordsPanel audition and a **Master Bus** with safety limiter.
  - Transport/playhead/loop state lives in an external `useSyncExternalStore` store outside undo history (`W-7`).
  - Tone.js / `smplr` remain behind lazy injected loaders so Vitest Node/jsdom tests run fast with fake clocks and fake `AudioContext`s.

## Preconditions
- Previous workbench arc (PianoRoll Fluidity, Tuning/Rhythm Rows, and Radial Ratio Menu) archived to `arcs/workbench/old/ARC.roll-fluidity.md` and `old/PROGRESS.roll-fluidity.md`.
- `corepack yarn check:workbench` is green before C0/M1.

## Non-goals
- No M4 (`AudioWorklet` live `SpessaSynthProcessor` SF2 / JI modal resonator / granular) or M5 (`@csound/browser` WASM / offline WAV bounce) — deferred to Arc 2.
- No breaking changes to `ScaleExplorer` (`play()` adapter preserved) or default `PianoRoll` consumers (`MelodicizationModule`, `MixerNode`, `pages/stage/`).
- No changes to canonical `Pitch` (`W-87`..`W-89`) or exact `Rational` time (`W-2`) contracts.

## Milestones

### Finished milestones (one line each; detail in git history and `PROGRESS.md`)
- C0 Context scan: done (2026-11-28; `PROGRESS.md` records other arcs, locks, and `ScaleExplorer` touchpoints).
- M1 Persistent Channel Graph & Live Audition (`W-97`, `audioGraph.ts`, `ToneAudioEngine.ts`, `liveAudition.ts`, `ChordAudition.tsx`, `NotesEditor.tsx`): done, commits `14e5874`, `7b27df1`.
- M2 Seekable Playhead & Rolling Lookahead (`W-98`, `transportStore.ts`, `rollingScheduler.ts`, `useScenePlayback.ts`, `ArrangerPanel.tsx`, opt-in `PianoRoll` `onSeek`/`onLoopChange`, `NotesEditor.tsx`): done, commit `5bfeb24` + M2b.

### M3: Tone.js Synths, Bus FX, Group Routing & Curve Automation
- *Pre-build checkpoint:* **Consumer check** (below) + static HTML mocks (`arcs/workbench/MOCK.arranger-header.html`, `MOCK.mixer.html`) before M3c UI work.

| Panel or op | Reads | Shows or does |
| --- | --- | --- |
| Outliner (`outlinerRows.ts`, `ScenePanels.tsx`) | `TrackData.mute`, `TrackData.solo`, `CollectionData.mute`, `CollectionData.solo` | Shows `SoloButton` (`S`) beside `MuteButton` (`M`) on Track and nested Collection rows with `inherited` solo/mute states; additive click, Ctrl/Cmd exclusive. |
| Properties (`ScenePanels.tsx`) | `SceneData.{masterGainDb, masterMute}`, `CollectionData.{gainDb, pan, mute, solo, inserts, sends}`, `TrackData.{gainDb, pan, mute, solo, synthPatch, inserts, sends}` | Scene tab shows Master gain/mute; Collection/Track tabs will show channel strip controls (`ScrubNumber`, `S`/`M`, generic `InsertFxParamSpec[]` UI in M3c). |
| Arranger (`ArrangerPanel.tsx`, `arrangerLanes.ts`) | `TrackData.{mute, solo, gainDb}`, `CollectionData.{mute, solo, gainDb}` | Shows `S`/`M` on Collection bands and Track headers (M3b); M3c adds combined VU meter + draggable `-x.xx dB` widget per approved mock. |
| `evaluateScene.ts` & `mixRouting.ts` | `SceneData`, `CollectionData`, `TrackData` (nested tree, `mute`, `solo`) | Computes nested Collection/Track audibility (solo subtree + ancestor pass-through; explicit mute overrides solo) and emits `busId: trackId`. |
| `sceneOps.ts` | `SceneData`, `CollectionData`, `TrackData` | Pure ops `setSolo` (additive/exclusive), `setGainDb`, `setPan`, `setMasterGainDb`, `setMasterMute`, `setTrackSynthPatch`, `setBusInserts`, `setBusSends` (1 undo step each). |
| `sceneMigration.ts` | Raw stored `SceneData`, `CollectionData`, `TrackData` | Idempotently backfills `solo: false`, `gainDb: 0`, `pan: 0` on Tracks/Collections and `masterGainDb: 0`, `masterMute: false` on Scenes without breaking old saves. |
| `deskStore.ts` / `projects.ts` | Serialized JSON blocks (`null` = `-∞ dB`) | Preserves all new fields in IndexedDB/JSON project saves; rejects malformed values via `validate*`. |
| `ToneAudioEngine.ts` / `audioGraph.ts` | Configured channels, groups, `SynthPatch`, `InsertFxSlot[]`, `SendConfig[]`, `gainDb`/`pan`/`mute`/`solo` | Updates persistent `ChannelStrip`/`GroupBus`/`Master` live, routes `insert:<slotId>:<paramKey>`, and pulls `Tone.Meter` levels for `rAF`. |
| `ScaleExplorer` (`scale-explorer/*`) | `AudioEngine.play(PlaybackRequest)`, `InstrumentId` | Unaffected; legacy `play()` path preserved. |
- **M3a — Schema, validation & migration:** Done (`3147445`). Added `SynthPatch`, backend-agnostic `InsertFxSlot`, `SendConfig`, `gainDb` (`-60..+6`, `null` = `-∞`), `pan`, `mute`, `solo` on `TrackData` and `CollectionData`, plus Master `masterGainDb`/`masterMute` on `SceneData`; updated `sceneMigration.ts`, `sceneOps.ts`.
- **M3b — Synths, FX, Reverb, Metering, Solo & Curves:** Done. Expanded synth registry (`subtractive`, `fm`, `am`, `pluck`, `additive`, `sampler`), async-ready `insertFxFactory.ts` spliced between `input` and `panner` via `insert:<slotId>:<paramKey>`, promoted `src/lib/audio/reverb.ts`, added pull-based `Tone.Meter` readers + `+6 dB` boost behind Master `Limiter`, `curveAutomation.ts`, `mixRouting.ts` nested solo/mute, and `SoloButton` (`S`) beside `MuteButton` (`M`) in `src/ui/LetterToggle.tsx`, Outliner, and Arranger (`W-99`).
- **M3c — Channel Strip, Arranger VU Header & Mixer Dock UI:** Done (`W-100`). Added `VuGainPill` in Arranger bands/lanes (`14rem` gutter), new `DockStage` `mixer` panel (`MixerPanel.tsx`, `mixerModel.ts`) matching approved mocks, generic `ChannelStripInspector` + `MasterChannelInspector` in `ScenePanels.tsx`, and live `useSceneAudioSync`.
- Acceptance:
  - [x] M3a/M3b/M3c verified (`tsc`, `oxfmt`, `oxlint`, `stylelint`, unit/component suites + `stage` + `scale-explorer`); awaiting human UI + ear sign-off before M4 docs & closeout.
- Human checkpoint after: yes (UI + ear)

### M4: Docs & Closeout
- Update `shell/ARCHITECTURE.md`, `shell/BACKLOG.md`, `arcs/workbench/DIGEST.md`, and `arcs/workbench/PROGRESS.md` (retire completed items & log next arcs).
- Acceptance:
  - [x] M4 docs updated and `check:workbench` / `check:stage` gates verified with zero active locks remaining.
- Human checkpoint after: no

## Stop-and-ask conditions
- A criterion cannot be met after 2 builder attempts.
- A shared path needed is locked by another arc in `arcs/LOCKS.md`.
- Any breaking change required to `ScaleExplorer`, default `PianoRoll`, canonical `Pitch`, or `Rational` time contracts.
- Any sound, mixing, or UI layout choice not settled by the scenario table or static mock.

## Budget
Per `shell/CLAUDE.md` Workflow cost rules 7–9: max 2 builder attempts per milestone; hard token cap 100k per single-concern run (60k look-only, never >150k); tool-call target 50 (30 look-only).
