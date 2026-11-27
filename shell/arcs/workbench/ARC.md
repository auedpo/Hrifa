# ARC: Canonical Pitch stream (2B) and Lab handoff (workbench)

**Status: ACTIVE (approved 2026-11-26).** Previous node-trees draft parked at `old/DRAFT.node-trees.md` (runs after this arc).

## Goal
Replace `NoteEventValue.pitches: number[]` and the temporary two-field `pitchMidicents` + `monzo?` bridge with ONE canonical `Pitch` discriminated union (`monzo` reusing `Monzo = Record<string, number>` from `src/lib/harmonic-field/types.ts`, `{ kind: 'edo', edo, step }`, or `{ kind: 'cents', cents }`). Derive `midicents` only at UI and legacy edges (`PianoRoll` row placement, 12-EDO note labels, SoundFont pre-renderer at `ToneAudioEngine.ts:389`), never storing midicents as primary truth. Carry the single `Pitch` stream cleanly to Float64 Hz playback (keeping `scale-explorer` working), and wire the Harmonic Field Lab (`chordshelf.v1`) -> Workbench `Notes` handoff so high-odd-limit and sub-cent ratios play end-to-end.

## Parameters
- Canonical type (`src/lib/pitch-output/pitch.ts`):
  `type Pitch = { kind: 'monzo'; monzo: Monzo } | { kind: 'edo'; edo: number; step: number } | { kind: 'cents'; cents: number }`
  All three variants are relative to `0 = C4 (1/1)` (negative `step`/`cents` below C4, down to `-6000` = MIDI 0 on the roll). `REF_HZ_C4` (`261.6255653005986`) is ONLY a default parameter at the audio boundary (`pitchToHz(pitch, refHz = REF_HZ_C4)`), never stored or baked into `Pitch` or `NoteEventValue`, so a future project-level `refHz` / tuning root setting requires zero data migration. Same-variant transposition stays exact (`monzo` adds integer prime exponents, `edo` adds integer `step`, `cents` adds `deltaCents`).
- Owned paths: `src/pages/composition-workbench/**`, `arcs/workbench/`.
- Shared paths it may touch (lock row in `arcs/LOCKS.md` first): `src/lib/pitch-output/`, `src/pages/scale-explorer/playback.ts`, `shell/ARCHITECTURE.md`, `DECISIONS.md`, `BACKLOG.md`.
- Check command: `corepack yarn check:workbench` (plus `corepack yarn check:pitch-output` when `src/lib/pitch-output/` changes, and `corepack yarn vitest src/pages/scale-explorer/playback.test.ts` when `scale-explorer/playback.ts` changes).
- Concurrency: per `shell/CLAUDE.md`; path-scoped `git add` and `git commit -- <paths>`; `DECISIONS.md` prefix `W-`.
- Baseline reset: no bare-number load migration for legacy `Notes` blocks (matches `W-51`/`W-60`).

## Preconditions
- `check:workbench` and `check:pitch-output` green before M1a (if red only outside Owned/locked paths, see `shell/CLAUDE.md` rule 14).
- No edits to `old/DRAFT.node-trees.md` or node-tree O4a-O4c work.

## Non-goals
- No change to `PianoRoll`'s 128-row 12-EDO grid (W-3) or `EditorPalette`.
- No MPE / Web MIDI / MIDI 2.0 / MTS-ESP output (parked in `arcs/pitch-output/`).
- No writes to `harmonic-field-lab` localStorage keys (`chordshelf.v1` is read-only).
- No changes to non-note `DataPacket` pitch encodings (`pitch-set`, `pitch-classes`) or node-tree O4a-O4c work.

## Milestones

### C0: Context scan
- Read `shell/ARCHITECTURE.md`, `DECISIONS.md`, `BACKLOG.md`, active arc statuses under `arcs/`, and `arcs/LOCKS.md`. Note all `scale-explorer` imports from `composition-workbench` and record findings in `PROGRESS.md`.
- Acceptance:
  - [ ] `PROGRESS.md` records the scan result
- Human checkpoint after: no

### Consumer check 1 (`PerformanceEventBase.pitch: Pitch` & `ChannelEvent.pitch: Pitch`)
| Panel or op | Reads | Shows or does |
| --- | --- | --- |
| `audio/ToneAudioEngine.ts` | `event.pitch` | Synth `triggerAttackRelease` uses `pitchToHz(event.pitch)`; SoundFont pre-renderer (`:389`) uses `pitchToMidicents(event.pitch) / 100`. |
| `audio/eventFrequency.ts` | `event.pitch` | `eventFrequencyHz(event)` calls `pitchToHz(event.pitch)` with finite/positive guard. |
| `audio/performancePlans.ts` | `NoteEventValue.pitches` / `PitchPreviewGroup` | Emits `pitch` on `SecondsPerformanceEvent` and `MusicalPerformanceEvent`. |
| `audio/exactPitchTest.ts` | `Pitch` | Temporary listening test constructs `Pitch` (`monzo` / `cents`) directly. |
| `mixer.ts` | `ChannelEvent.pitch` | Carries `pitch: Pitch` through to `MusicalPerformanceEvent`. |
| `mixerRoll.ts` | `ChannelEvent.pitch` | Derives midicents at UI edge via `pitchToMidicents` for roll row and `pitchLabel`. |
| `rhythmRealization.ts` | `pitch` | Emits `Pitch` (`cents`) on realized click/rhythm events. |
| `transport.ts` | click pitch | Emits `Pitch` (`cents`) on metronome/count-in `PerformanceEvent`s. |
| `dataBlocks/auditionPlans.ts` | `pitch` | Emits `Pitch` on pitch-set / pitch-class audition `PerformanceEvent`s (`{ kind: 'edo', edo, step }` or `cents`). |
| `scene/evaluateScene.ts` | `event.pitch` | Preserves `pitch` across tiling/offset; register fold shifts octave via `pitchAddOctaves`. |
| `chordInput/ChordAudition.tsx` | audition `Pitch` | Builds `PerformanceEvent`s with `Pitch` (`{ kind: 'edo', edo, step }`) for chord preview. |
| `components/SoundControls.tsx` | preview `Pitch` | Builds sound-preview `PerformanceEvent` with `Pitch`. |
| `pages/scale-explorer/playback.ts` | `SecondsPerformanceEvent.pitch` | Cross-page consumer: constructs `SecondsPerformanceEvent` with `pitch: { kind: 'cents', cents }` (or `edo`). |

### M1a: `Pitch` type & pure helpers (`src/lib/pitch-output/pitch.ts`)
- Scope: add `src/lib/pitch-output/pitch.ts` (`Pitch` union, `MIDICENTS_C4`, constructors, `pitchToOctaves`, `pitchToHz(pitch, refHz = REF_HZ_C4)`, `pitchToCents`, `pitchToMidicents`, `pitchAddOctaves`, `pitchAddMonzo`, `pitchAddEdoSteps`, `pitchAddCents`, `monzoEquals`, `pitchEquals`, `isPlainMonzo`, `isPitch`, `sanitizePitch`), `pitch.test.ts`, and `README.md` update. Append `W-87` to `DECISIONS.md`.
- Acceptance:
  - [ ] `corepack yarn check:pitch-output` passes (origin parity, negative below C4, `10001/10000` Float64 Hz, exact same-variant transposition, sanitization)
  - [ ] `DECISIONS.md` updated with `W-87`
- Human checkpoint after: no

### M1b: Audio engine, plans, Mixer, Scene & Scale Explorer
- Scope: replace `pitchMidicents` + `monzo?` with `pitch: Pitch` in `audio/types.ts` (`PerformanceEventBase`) and `mixer.ts` (`ChannelEvent`), and update all Consumer check 1 callers (`ToneAudioEngine.ts`, `eventFrequency.ts`, `performancePlans.ts`, `exactPitchTest.ts`, `mixer.ts`, `mixerRoll.ts`, `rhythmRealization.ts`, `transport.ts`, `auditionPlans.ts`, `evaluateScene.ts`, `ChordAudition.tsx`, `SoundControls.tsx`, `scale-explorer/playback.ts`) and tests.
- Acceptance:
  - [ ] `corepack yarn check:workbench`, `corepack yarn check:pitch-output`, and `corepack yarn vitest src/pages/scale-explorer/playback.test.ts` pass
  - [ ] `ToneAudioEngine.ts:389` SoundFont path derives `midi` via `pitchToMidicents(event.pitch) / 100`; synth path uses `pitchToHz`
- Human checkpoint after: no

### Consumer check 2 (`NoteEventValue.pitches: Pitch[]`)
| Panel or op | Reads | Shows or does |
| --- | --- | --- |
| `melodicization.ts` | `NoteEventValue.pitches`, `pitches` packet | Stores `Pitch[]` on `NoteEventValue`; converts input pitch items to `Pitch` (`cents` or `edo`). |
| `notesEdits.ts` | `NoteEventValue.pitches` | Time edits keep exact `Pitch`; `packetRollNotes` & `noteLabel` derive midicents via `pitchToMidicents`. |
| `noteTransforms.ts` | `NoteEventValue.pitches` | Octave shifts call `pitchAddOctaves`; non-octave transpose/invert fall back to `cents` (or shift `step` when same EDO). |
| `noteKeyboard.ts` | `NoteEventValue.pitches` | Octave step uses `pitchAddOctaves`; semitone step updates `cents` (or `edo` step at 12-EDO). |
| `noteClipboard.ts` | `NoteEventValue.pitches` | Copies/pastes `Pitch[]` intact; paste pitch shift preserves octave or adjusts `cents`. |
| `dataBlock.ts`, `dataBlockTypes.ts`, `dataBlocks/types/notes.ts` | `NoteEventValue` | Validates `Pitch[]` items; builds `notes` audition plan passing `Pitch` through. |
| `scene/modifiers/builtins.ts` | `NoteEventValue.pitches` | Snap/Harmonize/Melodicize read `pitchToMidicents` for cents comparison and preserve exact `Pitch` on unchanged/copied tones. |
| `scene/arrangerPreview.ts` | `NoteEventValue.pitches` | Derives midicents via `pitchToMidicents` for mini note-bar preview. |
| `chordInput/*` (`chordSession.ts`, `chordGhosts.ts`, `placeChords.ts`, `placement.ts`, `ChordPicker.tsx`) | `NoteEventValue.pitches`, `edo` | Emits `{ kind: 'edo', edo, step }`; derives midicents for `PianoRoll` ghosts, stacking tolerance, and anchor placement. |
| `components/NotesEditor.tsx`, `DataBlockPreview.tsx`, `MelodicizationNode.tsx` | `NoteEventValue.pitches` | Derive midicents at `PianoRoll` / label edges only. |
| `scaleDegreeColor.ts` | `Pitch` or midicents | Colors notes from `pitchToMidicents` (or EDO step when matching `edo`). |
| `audio/performancePlans.ts`, `mixer.ts`, `mixerChannels.ts` | `NoteEventValue.pitches` | Copies each `Pitch` directly onto `MusicalPerformanceEvent` / `ChannelEvent` without midicent round-trip. |

### M2a: `NoteEventValue.pitches: Pitch[]` types & validation
- Scope: change `NoteEventValue.pitches` in `melodicization.ts` from `number[]` to `Pitch[]`; update `isNoteItem` validation (baseline reset: bare numbers are rejected); update unit tests and append `DECISIONS.md` row superseding the W-1/W-44 two-field bridge.
- Acceptance:
  - [ ] `Pitch[]` validation unit tests pass
  - [ ] `DECISIONS.md` records `NoteEventValue.pitches: Pitch[]` and edge-only midicents
- Human checkpoint after: no

### M2b: Note editors, ops, transforms, keyboard, modifiers & chord input
- Scope: update all Consumer check 2 callers so time-only edits keep exact `Pitch`, octave shifts preserve `monzo` and `edo`, `chordInput/` emits `{ kind: 'edo', edo, step }`, and `PianoRoll` / labels derive `midicents` at the edge; add scenario tests.
- Acceptance:
  - [ ] `corepack yarn check:workbench` passes
  - [ ] Scenario tests verify: time edit preserves `monzo`, octave shift preserves `monzo` (`10001/10000`), `chordInput` produces `edo` pitches, and end-to-end `Notes` -> `evaluateScene` -> `eventFrequencyHz` matches `pitchToHz`
- Human checkpoint after: no

### M3a: Harmonic Field Lab -> Workbench handoff (pure core)
- Scope: add read-only `hrifa.harmonic-field-lab.chordshelf.v1` reader and converter (`labHandoff.ts`): map lab `{ m, c }` to `Pitch` (`{ kind: 'monzo', monzo: m }` when `m !== null`, else `{ kind: 'cents', cents: c }`), support `parallel` vs `relative` chord frame, and build a `Notes` data-block (`events | note`). Unit tests for `10001/10000`, mixed monzo/cents chords, and damaged/empty shelf entries.
- Acceptance:
  - [ ] `labHandoff.test.ts` passes (`10001/10000` and `81/80` round-trip to `Notes` with exact `monzo` intact)
  - [ ] `corepack yarn check:workbench` passes
- Human checkpoint after: no

### M3b: Handoff UI (thin slice) & end-to-end listening check
- Scope: add a minimal Desk "Import from Lab" action/popover (reads `shell/UI-RULES.md` first) to import a stashed `chordshelf.v1` chord as a `Notes` data-block; update `shell/ARCHITECTURE.md` ("Pitch is midicents" addendum); remove temporary `audio/exactPitchTest.ts` and its DeveloperMenu section once real ratio playback is verified by ear.
- Acceptance:
  - [ ] `corepack yarn check:workbench` passes
  - [ ] Importing a `10001/10000` or `81/80` chord from the Lab shelf plays audible beating from its exact `monzo` in `Notes` / `Arranger`
- Human checkpoint after: **yes** (look & listen)

## Stop-and-ask conditions
- A criterion fails twice, or a needed shared path is locked in `arcs/LOCKS.md`.
- Any ambiguity in octave/transposition rules on `monzo` or `edo` pitches, or in `chordshelf.v1` frame import.

## Budget
Per `shell/CLAUDE.md` cost rules 7-9: max 2 builder attempts per milestone, hard token cap 100k per run, tool-call target 50, one concern per run.
