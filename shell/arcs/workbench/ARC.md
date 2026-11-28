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

### M1: Persistent Channel Graph & Group Buses
- **M1a — Persistent engine graph:** Refactor `ToneAudioEngine` so Track `ChannelStrip`s, Collection `GroupBus`es (nested summing into Master + `Tone.Limiter`), and the Preview bus outlive Play/Stop; add `noteOn`, `noteOff`, `glideVoice`, `triggerAt`, and `setChannelParam`; keep `play(PlaybackRequest)` working for `ScaleExplorer` and one-shot previews.
- **M1b — Live audition wiring:** Wire `PianoRoll` note click/drag and `ChordsPanel` auditions into persistent channels without starting transport; FX/release tails survive Stop.
- Acceptance:
  - [ ] `check:workbench` passes; fake-clock tests verify persistent bus routing, nested Group Bus summing, and `ScaleExplorer` `play()` compatibility.
  - [ ] `DECISIONS.md` `W-` row recorded for the persistent channel/group-bus audio contract.
- Human checkpoint after: yes (ear/feel)

### M2: Seekable Playhead & Rolling Lookahead Scheduler
- **M2a — Pure transport store & rolling lookahead:** External transport store (`playing`, `playheadQuarters`, `loop: { enabled, startQuarters, endQuarters }`) outside undo history (`W-7`); 25–40 ms scheduler with 120–200 ms lookahead querying live `evaluateScene`; active-note tracking for instant stop/seek/mute/edit cleanup.
- **M2b — Transport, Arranger & PianoRoll UI:** Wire `useScenePlayback`, `ArrangerPanel` ruler click-to-seek + draggable loop range + playhead, opt-in `PianoRoll` seek/loop ruler props (`src/components/PianoRoll/` lock + `check:stage`), and Spacebar play/pause from cursor. Live note edits, mutes, and modifier tweaks update mid-playback.
- Acceptance:
  - [ ] `check:workbench` and `check:stage` pass; scenario tests verify seek, loop wrap, and live edit/mute/modifier pickup mid-playback.
  - [ ] `DECISIONS.md` `W-` row recorded for transport store & opt-in `PianoRoll` cursor props.
- Human checkpoint after: yes (UI + ear)

### M3: Tone.js Synths, Bus FX, Group Routing & Curve Automation
- *Pre-build checkpoint:* Scenario table + **Consumer check** table for stored `TrackData` / `CollectionData` audio fields (Outliner, Properties, Arranger, `evaluateScene`, `sceneOps`, `sceneMigration`, `projects.ts`) + static HTML mock (`arcs/workbench/MOCK.channel-strip.html`) before UI work.
- **M3a — Schema, validation & migration:** Add `SynthPatch`, `InsertFx`, and `Send` fields on `TrackData` and Group Bus fields on `CollectionData`; update `sceneMigration.ts`; log `W-` decision row refining `W-82`.
- **M3b — Synths, FX, Reverb & Curves:** Expand `instrumentRegistry` (Subtractive, `FMSynth` with JI ratios, `AMSynth`, `PluckSynth`, `PeriodicWave` additive, `Sampler`), per-track/group insert FX, shared `Convolver` reverb (promoting Lab's pure `reverb.ts` to `src/lib/audio/reverb.ts`), open note expression channels (`W-95`), and `Curve` automation in the lookahead window.
- **M3c — Channel Strip & Group Bus UI:** Inspector/Properties controls (`ScrubNumber`, `MuteButton` + `SoloButton` per `UI-RULES.md`) for live knob tweaking stopped or playing.
- Acceptance:
  - [ ] `check:workbench` passes; scenario tests verify schema migration, group bus summing, reverb send, open note channels, and `Curve` ramps.
- Human checkpoint after: yes (UI + ear)

### M4: Docs & Closeout
- Update `shell/ARCHITECTURE.md`, affected `shell/docs/` pages, `arcs/workbench/DIGEST.md`, and `shell/BACKLOG.md` (retire completed items).
- Acceptance:
  - [ ] `check:workbench` and `check:stage` pass with zero active locks remaining.
- Human checkpoint after: no

## Stop-and-ask conditions
- A criterion cannot be met after 2 builder attempts.
- A shared path needed is locked by another arc in `arcs/LOCKS.md`.
- Any breaking change required to `ScaleExplorer`, default `PianoRoll`, canonical `Pitch`, or `Rational` time contracts.
- Any sound, mixing, or UI layout choice not settled by the scenario table or static mock.

## Budget
Per `shell/CLAUDE.md` Workflow cost rules 7–9: max 2 builder attempts per milestone; hard token cap 100k per single-concern run (60k look-only, never >150k); tool-call target 50 (30 look-only).
