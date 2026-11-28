# DIGEST: workbench arc (current state only)

Rules for this file: OVERWRITE, never append; hard cap 100 lines; when a design is replaced delete the old rule, never strike it through; pointers over prose. Orchestrator refreshes in the milestone-end step (`shell/CLAUDE.md` rule 4) if contracts or locks changed. Refreshed 2026-11-28 (Audio Playback Setup + C0).

Builders: read this file and your milestone section in `arcs/workbench/ARC.md`. Grep `DECISIONS.md` or `shell/ARCHITECTURE.md` for ONE id or heading only when a pointer below says so.

## 1. Current contracts and shapes
- **Canonical `Pitch` (`src/lib/pitch-output/pitch.ts`, `W-87`..`W-89`):** `{ kind: 'monzo'; monzo } | { kind: 'edo'; edo; step } | { kind: 'cents'; cents }` with shared origin `0 = C4 (1/1)`. `REF_HZ_C4` is a default parameter on `pitchToHz` at the audio boundary (`eventFrequencyHz`) only; never store midicents or Hz in canonical pitch fields.
- **Exact `Rational` time (`pw/musicalTime.ts`, `W-2`):** Packet/scene positions and durations stay `{ numerator, denominator }` in quarter notes; convert to seconds/ticks only at the audio scheduling boundary.
- **Bus & channel hierarchy (refines `W-82`):** 1 Track = 1 persistent `ChannelStrip` (voice host + insert FX + gain/pan/mute/solo + sends); 1 Collection = 1 persistent `GroupBus` (summing member Tracks and nested Collections + insert FX + gain/pan/mute/solo + sends to Master); plus dedicated `Preview` bus for Desk/NotesEditor/ChordsPanel auditions and `Master` bus with `Tone.Limiter`.
- **External transport state (`W-7`):** Playhead, playing, and loop region (`{ enabled, startQuarters, endQuarters }`) live in an external `useSyncExternalStore` store outside undo history.
- **`ScaleExplorer` compatibility:** Keep `AudioEngine.play(PlaybackRequest)` working for `src/pages/scale-explorer/*` and one-shot previews via an adapter on the persistent engine.
- **Testability:** Tone.js and `smplr` remain behind lazy injected loaders (`ToneAudioEngine`) so Vitest Node/jsdom tests run fast with fake clocks and fake `AudioContext`s.
- **UI & shared opt-in rules:** `PianoRoll` ruler/cursor additions must be opt-in props (`W-11`); Mute/Solo use `MuteButton` + `SoloButton` in `src/ui/LetterToggle.tsx` (`W-86`); numeric knobs use `ScrubNumber` (`UI-RULES.md` §3).

## 2. Boundaries
- **Owned:** `src/pages/composition-workbench/**` (`pw/`), `arcs/workbench/`.
- **Shared (lock required in `arcs/LOCKS.md` before edit; release only after path-scoped commit):** `src/components/PianoRoll/`, `src/lib/audio/`, `src/ui/`, `shell/ARCHITECTURE.md`, `shell/docs/`. Read-only imports from `src/lib/pitch-output/` and `src/lib/harmonic-field/`.
- **Gates:** `corepack yarn check:workbench` (plus `corepack yarn check:stage` whenever `src/components/PianoRoll/` changes).
- **Rules:** `shell/UI-RULES.md`, `src/theme/THEMING.md` roles only (no hex), American English, LF line endings.

## 3. Key file map
- Workbench audio: `pw/audio/{types.ts, ToneAudioEngine.ts, AudioEngineProvider.tsx, instrumentRegistry.ts, eventFrequency.ts, soundfontLibrary.ts, soundfontSynth.ts, soundfontStore.ts}`
- Scene & playback: `pw/scene/{useScenePlayback.ts, evaluateScene.ts, sceneTypes.ts, sceneOps.ts, sceneMigration.ts}`
- Workbench UI panels: `pw/components/{ArrangerPanel.tsx, NotesEditor.tsx, ScenePanels.tsx}`
- Cross-page & shared refs: `src/pages/scale-explorer/{playback.ts, usePlayback.ts, settings.ts}`, `src/pages/harmonic-field-lab/audio/reverb.ts`, `src/ui/LetterToggle.tsx`, `_Ideas/Audio-Playback-And-Synthesis-Handoff.md`

## 4. UI only
If the milestone touches UI, read `shell/UI-RULES.md` sections 1, 3, and 6 (and `src/theme/THEMING.md` for color). Skip both for pure-TS milestones.
