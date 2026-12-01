# Audit of `arcs/pitch-output/ARC.md`

> Status 2026-11-26: every finding below was spot-checked (Send.tsx composites, W-44, event builders, :389) and folded into `ARC.md`.

Audited against the `shell/` codebase and the "Exact Monzo Pitch Pipeline & Pluggable Output Adapters" handoff (2026-11-26).

## 1. Critical mismatches with the codebase

1. **M4 targets the wrong files (`Send.tsx` / `sendMode.ts` do not send to the workbench)**
   - `ARC.md` (Shared paths, M4) targets `src/pages/harmonic-field-lab/components/Send.tsx` and `state/sendMode.ts` so "an exact lab pitch arrives in the workbench with its monzo."
   - **Codebase reality**: `Send.tsx` sends items to **composites inside Harmonic Field Lab** (`composite/addItem` in `state/composites.ts`), not to the Composition Workbench. There is currently no lab-to-workbench handoff code anywhere in `src/pages/composition-workbench/` (only a future design note in `src/pages/harmonic-field-lab/ARCHITECTURE.md:193-194` and unbuilt decision `W-44` in `shell/DECISIONS.md`).
   - Also, the lab's audio engine (`src/pages/harmonic-field-lab/audio/engine.ts`) already operates purely in Float64 Hz (`hzOf(baseHz, cents)`), with no midicents bottleneck.
   - **Fix**: Remove `Send.tsx` and `sendMode.ts` from Shared paths and either drop M4 or rescope it to whichever workbench note/packet source will actually carry `monzo` (aligning with `W-44`).

2. **Preconditions vs. `package.json` and setup order (`shell/WORKFLOW.md` rule 16)**
   - `ARC.md` Preconditions say `check:pitch-output` exists and is green before M1.
   - **Codebase reality**: `shell/package.json` does not have `check:pitch-output` yet (and `src/lib/pitch-output/` and `arcs/pitch-output/PROGRESS.md` do not exist yet).
   - Per `shell/WORKFLOW.md` ("Several arcs at once", rule 16), adding `check:pitch-output` under a `package.json` lock happens right after `ARC.md` approval and **before C0**, not before M1.
   - **Fix**: Update Preconditions to state that `check:pitch-output` is created at setup (after approval, before C0).

3. **Missing `PerformanceEvent` builders and cross-arc consumers in M3a**
   - `PerformanceEvent`s are built in more places than `audio/performancePlans.ts`: `dataBlocks/auditionPlans.ts`, `dataBlocks/types/rhythm.ts`, `mixer.ts`, `rhythmRealization.ts`, `transport.ts`, `scene/evaluateScene.ts`, and cross-arc in `src/pages/scale-explorer/playback.ts`.
   - `src/pages/scale-explorer/` imports `composition-workbench/audio/types.ts` (`shell/ARCHITECTURE.md`, "Who consumes what").
   - **Fix**: Include `scale-explorer` in M3a's consumer check (an optional `monzo?: Monzo` on `PerformanceEventBase` is backwards-compatible for it).

## 2. Discrepancies with the Implementation Handoff

1. **Adapter name and triggering model (`ToneFrequencyAdapter` vs. `ToneJsFrequencyAdapter`)**
   - The handoff specifies `ToneJsFrequencyAdapter` implementing `PitchOutputAdapter` (`noteOn`, `noteOff`, `updatePitch?`, `dispose`) using `triggerAttack` / `triggerRelease` and tracking `voiceId -> synth/frequencyParam` so sustaining notes can be retuned.
   - `ARC.md` M3b names it `ToneFrequencyAdapter.ts` and says it implements `PitchOutputAdapter` for the synth paths in `ToneAudioEngine.ts`, yet its acceptance criterion tests `triggerAttackRelease`.
   - **Codebase reality**: `ToneAudioEngine.ts` uses `tone.PolySynth` and a `Voice` interface with `triggerAttackRelease(frequency, durationSeconds, time, velocity)` and `releaseAll()`—it has no `voiceId` tracking or `updatePitch`.
   - **Fix**: Reconcile M3b: either have `ToneAudioEngine` schedule `noteOn` + `noteOff` through the adapter (using `triggerAttack`/`triggerRelease` with `voiceId` tracking, which enables `updatePitch`), or explicitly document how `ToneFrequencyAdapter` adapts `triggerAttackRelease` onto `PitchOutputAdapter`.

2. **Reference pitch (`refHz`) convention**
   - The handoff's `monzoToHz(monzo, refHz = 261.6255653005986)` defaults to C4 (`midicents = 6000` at A4 = 440 Hz in `pitch.ts:453`).
   - **Fix**: State explicitly in M3a/M3b that `monzo` on `PerformanceEventBase` is relative to C4 (`261.6255653005986` Hz) unless an event or plan specifies a `refHz`.

3. **Alignment with `DECISIONS.md` `W-44`**
   - `W-44` (`decided (not built)`) already specifies an optional `exact: { m: monzo, c }` (or `{ edo, step }`) on note items / packets, keeping midicents as the fallback/display value.
   - **Fix**: Reference `W-44` in M3a so `PerformanceEventBase.monzo?: Monzo` stays consistent with future note/packet work.

## 3. Minor codebase details in M3a / M3b

- **SoundFont (`:389`) vs. Sampled (`:611`) in `ToneAudioEngine.ts`**:
  - Line 389 is the **SoundFont** pre-renderer (`midi: event.pitchMidicents / 100`), which bypasses `triggerAttackRelease` and reads `event.pitchMidicents` directly.
  - Line 611 is the **Sampled (`smplr`)** path, which already receives `frequency` via `triggerAttackRelease` and converts `69 + 12 * Math.log2(frequency / 440)` into `note` + `detune` (cents).
  - **Fix**: Update M3a/M3b wording so it does not conflate the two: `smplr` automatically benefits from Float64 `frequency` passed to `triggerAttackRelease`, while only SoundFont (`:389`) reads `pitchMidicents` directly.

## 4. Confirmed aligned

- Reusing `Monzo = Record<string, number>` from `src/lib/harmonic-field/types.ts:11` (with `ReadonlyMap` internal only) and keeping `pitchMidicents` additive on `PerformanceEventBase` fits `W-1` and `shell/ARCHITECTURE.md`.
- Deferring Phase 3 (MIDI 2.0 UMP, MTS-ESP, native bridge) to `BACKLOG.md` is appropriate.
- `shell/arcs/LOCKS.md` currently has no conflicting locks, `PITCHOUTPUT` is an unused valid prefix for `DECISIONS.md`, and the M1–M2 / M3+ budgets match `shell/WORKFLOW.md` Workflow cost rule 7.
