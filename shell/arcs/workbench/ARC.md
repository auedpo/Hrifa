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

### Finished milestones (one line each; detail in git history and `PROGRESS.md`)
- C0 context scan: done, commit `9e77b9a`.
- M1a canonical `Pitch` union & pure helpers (`src/lib/pitch-output/pitch.ts`, `W-87`): done, commit `712c382` (`check:pitch-output` 3 files, 29 tests).
- M1b `PerformanceEventBase.pitch` & `ChannelEvent.pitch` across audio, mixer, scene, and `scale-explorer/playback.ts` (`W-88`): done, commit `f326d5d` (`check:workbench` 142 files / 2,155 tests; `check:pitch-output` 3 files / 29 tests; `scale-explorer/playback.test.ts` 1 file / 3 tests).
- M2a + M2b `NoteEventValue.pitches: Pitch[]`, edge-only midicents across note edits/transforms/keyboard/modifiers/chordInput/performancePlans/mixer, and end-to-end scenario tests (`W-89`): done (`check:workbench` 143 files, 2,161 tests).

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
