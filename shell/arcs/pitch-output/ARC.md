# ARC: Exact pitch output (monzo to Hz, pluggable adapters)

DRAFT, awaiting human approval (shell/CLAUDE.md, "Several arcs at once", rule 16). Source: the pasted "Exact Monzo Pitch Pipeline & Pluggable Output Adapters" handoff (2026-11-26).

## Goal
A note can carry its exact monzo to the audio boundary, and playback computes frequency from it in Float64 (`refHz * 2^(sum of exp * log2 prime)`), with no midicent round trip and no integer overflow for odd limits above 10,000. How a pitch reaches a sound engine goes through a small `PitchOutputAdapter` interface: the Tone.js frequency adapter first, then an MPE/Web MIDI adapter with a shared voice-slot allocator. Playing 10001/10000 (about 0.173 cents) gives two distinct Hz values and audible slow beating.

## Parameters
- Additive, not a replacement (see Non-goals): `pitchMidicents` stays the packet and roll pitch (`ARCHITECTURE.md` "Pitch is midicents", W-3). A new optional `monzo` rides next to it; playback prefers the monzo when present.
- Reuse the existing `Monzo = Record<string, number>` from `src/lib/harmonic-field/types.ts:11`. No second Monzo type. A `ReadonlyMap` view is allowed inside the new lib only.
- Pure library, no React, DOM or Tone imports: `src/lib/pitch-output/`, documented in its own `README.md`.
- Exact ratio comparison uses `bigint`, never `number`, if it is needed at all.
- American spelling everywhere. No tonal language (a:b:c, "second factor U", never "major triad").

- Owned paths: `arcs/pitch-output/`, `src/lib/pitch-output/` (code, tests, `README.md`).
- Shared paths it may touch (each needs a `LOCKS.md` row; the first two belong to active arcs, so also the human's OK and a `DECISIONS.md` row per rule 3):
  - `src/pages/composition-workbench/audio/` (`types.ts`, `ToneAudioEngine.ts`, `performancePlans.ts`, new `ToneJsFrequencyAdapter.ts`) and the other places that build `PerformanceEvent`s: `dataBlocks/auditionPlans.ts`, `dataBlocks/types/rhythm.ts`, `mixer.ts`, `rhythmRealization.ts`, `transport.ts`, `scene/evaluateScene.ts` (M3a only passes the field through where a source note has one)
  - `src/pages/scale-explorer/playback.ts` reads these events: consumer only, expected to need no edit (optional field)
  - The lab's `Send.tsx` and `sendMode.ts` are NOT touched: they send to composites inside the lab, not to the workbench (audit 2026-11-26)
  - `package.json` (the `check:pitch-output` script only), `shell/ARCHITECTURE.md` (one "Pitch is midicents" addendum), `DECISIONS.md`, `BACKLOG.md`
- Check command: `corepack yarn check:pitch-output` (created at setup: `tsc --noEmit`, oxfmt, oxlint and vitest scoped to `src/lib/pitch-output`, all with the empty-input flags). Milestones that touch the workbench also run `check:workbench` once before the commit.
- Concurrency: as in `shell/CLAUDE.md`. `DECISIONS.md` prefix `PITCHOUTPUT` (registered in the first row).

## Preconditions
- `check:pitch-output` is created at setup (right after this file is approved, before C0, under a `package.json` lock, rule 16) and is green before M1. It does not exist yet. Gate red only because of other arcs' files is not this arc's to fix (rule 14).

## Non-goals
- Removing `pitchMidicents` from packets, the roll or labels (the roll has 128 fixed 12-EDO rows; a rewrite across every module). Midicents stay the display and legacy value.
- Phase 3 of the handoff (MIDI 2.0 UMP, MTS-ESP, native C++ addon): needs an Electron or Tauri wrapper that does not exist. Logged in `BACKLOG.md`, not built.
- Other Tone users (`interval-placement/sonify.ts`, `harmonic-field-lab/audio/engine.ts`, raga explorer, `affine-focus`, `segment-tangent-construction`): unchanged. Whether they already work in Hz is a C0 finding.
- Any new UI, any change to how notes are edited or stored in the Notes editor.

## Milestones

### Finished milestones (one line each; detail in git history and `PROGRESS.md`)
- C0 context scan: done, result in `PROGRESS.md`.
- M1 exact Hz math: `src/lib/pitch-output/monzo.ts`, commit af040e4.
- M2 adapter types and steal-oldest `DynamicVoiceSlotAllocator` (human decision 2026-11-26: steal oldest, `exclusiveChannels` mode for MPE, returns `stolenVoiceId`): commit 30a239f.
- M3a optional `monzo` on `PerformanceEventBase` and `ChannelEvent`, Mixer pass-through, register fold keeps the monzo in step (`monzoAddOctaves`), PITCHOUTPUT-1 (convention: relative to C4; absent key, never `monzo: undefined`; no source note has a monzo until W-44): commit in `PROGRESS.md`.

### M3b: Tone frequency adapter
- Scope: `ToneJsFrequencyAdapter.ts` (the handoff's name) implementing `PitchOutputAdapter` for the `PolySynth` path in `ToneAudioEngine.ts`. Approach: the engine schedules `noteOn` + `noteOff` through the adapter (`triggerAttack`/`triggerRelease`, `voiceId` = event id, a `voiceId -> frequency param` map so `updatePitch` can retune a sustaining note), replacing today's `triggerAttackRelease` on that path; frequency is `monzoToHz` when `event.monzo` exists, else `pitchFrequency(midicents)`. Sequencing and plan code import no Tone. If scheduled attack/release changes loop, stop or count-in behavior, the builder stops and reports (fallback: keep `triggerAttackRelease` and use the adapter only for the frequency).
- The `smplr` sampled path (:611) already receives a Float64 `frequency` and turns it into note plus cents detune, so it gains precision for free. Only the SoundFont pre-renderer (:389) reads `pitchMidicents` directly; it keeps midicents (limit, documented; MPE in M5).
- Acceptance:
  - [ ] `check:pitch-output` and `check:workbench` pass
  - [ ] Engine test (mock Tone, as in `ToneAudioEngine.test.ts`): two simultaneous notes with monzos 1/1 and 10001/10000 reach the synth's `triggerAttack` (the method the adapter calls; `triggerAttackRelease` if the fallback in the Scope is used) with two different Float64 frequencies; the same notes without monzos still use `pitchFrequency`; each `noteOff` reaches `triggerRelease` at its end time
  - [ ] No file in the sequencing/plan code imports `tone` (grep in the test)
- Human checkpoint after: yes (listen: the 10001/10000 pair beats slowly; the human starts playback, I never click Play)

### M4: A real source carries the monzo (DEFERRED, blocked on W-44)
- The first draft pointed at the lab's `Send.tsx`; the audit showed it only sends to lab composites, and there is no lab-to-workbench hand-off code yet (`harmonic-field-lab/ARCHITECTURE.md:193-194`, `W-44` not built). So no pitch source in the workbench has a monzo today and M3 can only be proven in tests.
- Not started until the human decides how the first source gets one: build `W-44` (note items with `exact`), or a thin test-only path. At that point this milestone is rewritten with its own consumer check. The lab's own audio (`audio/engine.ts`) already plays in Float64 Hz and needs nothing.

### M5: MPE / Web MIDI adapter (decide after M4)
- Scope: `MpeOutputAdapter` on the M2 allocator (nearest note7 plus 14-bit pitch bend, plus-or-minus 2 semitones), Web MIDI binding in the workbench audio folder. Not started until the human asks; needs a hardware or software target to judge by ear.
- Acceptance: written when it starts.

## Stop-and-ask conditions
- A criterion can't be met after 2 builder attempts.
- A change is needed outside a milestone's scope, Owned or Shared paths, or to `shell/ARCHITECTURE.md` beyond the one sentence in M3a.
- `audio/` or any event-builder file listed under Shared paths is locked or being edited by another arc.
- Any call on sound or musical taste not specified above (reference pitch mapping, steal-vs-refuse).

## Budget
Max 2 builder attempts per milestone, then stop and report. Builder token cap per run: 100k (M1 and M2: 60k), tool-call target 50 (30 for M1 and M2). One concern per run.
