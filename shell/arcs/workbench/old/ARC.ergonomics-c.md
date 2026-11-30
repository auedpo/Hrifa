# ARC: Workbench Ergonomics Arc C — Editor Playhead Alignment & Multi-Lane Rhythm Realization (workbench)

## Goal
Anchor Data-block Editor playhead & ruler seek (`NotesEditor` and `RhythmRollEditor`) to the active Arranger Object's timeline placement, and overhaul `rhythm` data-blocks into a non-truncating multi-lane unpitched rhythm composer with dynamic lanes, an inherited velocity lane, single-reference-pitch (`C4`) Arranger realization through the Track's instrument, Bitwig-style populated-only Rhythm View in `NotesEditor`, and predictable `Convert to Notes` (`C4`, inherited velocity).

## Parameters
- **Owned paths:** `src/pages/composition-workbench/**`, `arcs/workbench/`.
- **Shared paths it may touch:** None expected (`PianoRoll` and `VelocityLane` already expose `playheadSource`, `onSeek`, `rows`, `gutterWidth`, `velocityFill`, and `onSetVelocities` opt-in props; if any `src/components/PianoRoll/` change becomes necessary, take a lock in `arcs/LOCKS.md` first).
- **Check command:** `corepack yarn check:workbench` (targeted `vitest` per edit; full gate per milestone).
- **File-size ratchets:** Never grow `components/ArrangerPanel.tsx` (`63,488 B` ceiling) or `scene/sceneOps.ts` (`49,152 B` ceiling).
- **Concurrency:** Same checkout/branch; path-scoped `git add <paths>` and `git commit -- <paths>` only; `DECISIONS.md` prefix `W-`.

## Preconditions
- Arc B archived in `old/ARC.ergonomics-b.md` and `old/PROGRESS.ergonomics-b.md`.
- `arcs/LOCKS.md` has `0` open locks.
- All Arc C design decisions confirmed by the human (2026-11-30).

## Confirmed Human Decisions (2026-11-30)
1. **Playhead & seek (Option A, Bitwig-aligned):** Anchor editor playhead and ruler seek to the active/opened Arranger Object (`start`, `duration`, `contentOffset`, `mapping`: `loop` / `stretch` / `one-shot`; hidden outside `[start, start + duration)`). Desk-opened fallback (no Object selected): follow whichever placement is currently playing, else hide. Applies to both `NotesEditor` and `RhythmRollEditor`.
2. **Multi-lane `rhythm` data-blocks:** Independent per-lane hits `(start, duration, velocity, provenance)` — placing or editing on one lane never truncates another lane, and simultaneous hits across lanes are preserved. Authoritative lane data lives in `packet.metadata.rhythmLanes` while `packet.items` synchronously holds the composited 1D inter-onset stream for backward compatibility (with a stale-metadata guard if a 1D transform mutates `items` outside `RhythmRollEditor`).
3. **Velocity lane in `RhythmRollEditor` (inherited):** `RhythmRollEditor` mounts the unified `VelocityLane` (`gutterWidth={RHYTHM_GUTTER_WIDTH}`, `velocityFill`, `onSetVelocities`). Per-hit velocities are inherited by bare Arranger playback, downstream modifiers (e.g. Melodicization — max velocity wins on same-onset coincidence), and `Convert to Notes` (default `0.85` when absent).
4. **Bare `rhythm` realization on Arranger:** Plays through the Track's own instrument on a single reference pitch **`C4` (`6000` midicents)**, preserving each hit's own duration (no cross-lane truncation) and velocity.
5. **Dynamic lanes in `RhythmRollEditor`:** Start with populated lanes (or 1 empty lane on a blank block) plus `+ Lane` and a remove-empty-lane action (no hardcoded 4 lanes).
6. **`NotesEditor` Rhythm View (Bitwig-style):** Fold to populated pitches/voices only by default (no 4 invented GM drum lanes `C2, D2, F#2, A#2`), keeping `+ Voice` for explicit additions.
7. **`Convert to Notes`:** Creates a `notes` block on the Desk with single reference pitch **`C4`**, inherited per-hit velocity (default `0.85`), exact durations, and lane provenance preserved.

## Non-goals
- Drum Rack device or per-lane pitch/sound mapping on bare `rhythm` blocks.
- Changes to `MelodicizationModule` or `MixerNode` roll defaults (`W-11`).

## Milestones

### C0: Context scan
- Read `shell/ARCHITECTURE.md`, `DECISIONS.md`, `BACKLOG.md`, the Status of every other arc under `arcs/`, and `arcs/LOCKS.md`. Note any cross-page imports from `composition-workbench` and verify baseline `check:workbench` is green.
- Acceptance:
  - [ ] `PROGRESS.md` records the scan result (other arcs, locks, relevant decisions/backlog, baseline gate)
- Human checkpoint after: no

### M1: Object-anchored editor playhead & ruler seek — **done (Human checkpoint)**
- Scope: `scene/editorPlayheadMap.ts` (new pure mapping + Desk fallback helper), `scene/useEditorPlayhead.ts`, `components/NotesEditor.tsx`, `components/RhythmRollEditor.tsx`, targeted unit + UI tests.
- Acceptance:
  - [x] `typecheck`, `check:boundaries`, `oxfmt`, `oxlint`, and targeted M1 vitest suites pass (`editorPlayheadMap` 6/6, `RhythmRollEditor` 1/1, `NotesEditor` 116/116)
  - [x] Tests prove playhead visibility, `loop`/`stretch`/`one-shot` + `contentOffset` mapping, out-of-span hiding, Desk fallback, and ruler seek for both `NotesEditor` and `RhythmRollEditor`
- Human checkpoint after: yes

### M2: Multi-lane `rhythm` schema, velocity inheritance & `C4` Arranger realization — **done (Human checkpoint)**
- Scope: `rhythmPacketEdits.ts` (`packet.metadata.rhythmLanes`, non-truncating multi-lane projection, stale-metadata guard, composited stream with max-velocity coincidence, `Convert to Notes` at `C4` + inherited velocity), `dataBlocks/types/rhythm.ts`, `dataBlocks/auditionPlans.ts`, `scene/{evaluateScene.ts,useScenePlayback.ts,SceneEvaluationContext.tsx}`, `components/{ObjectsPanel.tsx,RhythmRollEditor.tsx}`, `scene/modifiers/builtins.ts`, `DECISIONS.md` (`W-122`), targeted tests.
- Consumer check (REQUIRED before first builder run): `arcs/workbench/old/SCENARIOS.rhythm-realization.md` confirmed by the human (2026-11-30).
- Acceptance:
  - [x] Consumer check table & `old/SCENARIOS.rhythm-realization.md` confirmed by human
  - [x] `typecheck`, `check:boundaries`, `oxfmt`, `oxlint`, and targeted M2 vitest suites pass (`rhythmPacketEdits` 14/14, `audition` 36/36, `evaluateScene` 40/40, `editorPlayheadMap` 6/6, `RhythmRollEditor` 1/1)
  - [x] `DECISIONS.md` row `W-122` added; scenario tests prove S1–S6 (no cross-lane truncation, inherited velocity, bare `C4` Track-instrument realization, `Convert to Notes` `C4`, stale guard)
- Human checkpoint after: yes

### M3: `RhythmRollEditor` overhaul — dynamic lanes, non-truncating edits & `VelocityLane` — **done (Human checkpoint)**
- Scope: `components/RhythmRollEditor.tsx`, `rhythmPacketEdits.ts`, `rhythmRollModel.ts`, `noteEditorPreferences.ts`, `components/NotesEditor.tsx`, targeted UI & unit tests.
- Acceptance:
  - [x] `typecheck`, `check:boundaries`, `oxfmt`, `oxlint`, and targeted M3 vitest suites pass (`rhythmPacketEdits` 14/14, `noteEditorPreferences` 13/13, `RhythmRollEditor` 2/2, `NotesEditor` 116/116)
  - [x] Dynamic populated/1-lane startup, `+ Lane` / `- Lane`, non-truncating cross-lane placement, unified `VelocityLane`, `Convert to Notes` Pitch default, and per-block `editorModeByBlockId` verified
- Human checkpoint after: yes

### M3b: `RhythmRollEditor` non-pitch tool parity (`Time`, `Paint`, `Knife`) — **done (Human checkpoint)**
- Scope: `components/RhythmRollEditor.tsx`, `components/RhythmRollEditor.test.tsx`.
- Acceptance:
  - [x] `Time (2)`, `Paint (4)`, `Knife (5)`, and velocity ramps wired into `RhythmRollEditor` + `VelocityLane` (pitch-only `Chords`/`Ratio` omitted)

### M4: `NotesEditor` Rhythm View — Bitwig-style populated-only lanes — **done (Human checkpoint)**
- Scope: `rhythmRollModel.ts`, `rhythmRollModel.test.ts`, `components/NotesEditor.rhythmRoll.test.tsx`.
- Acceptance:
  - [x] `typecheck`, `check:boundaries`, `oxfmt`, `oxlint`, and targeted M3b+M4 vitest suites pass (`rhythmRollModel` 8/8, `RhythmRollEditor` 2/2, `rhythmPacketEdits` 14/14, `NotesEditor.rhythmRoll` 3/3)
  - [x] Empty/populated `notes` blocks fold to populated pitches/voices only (`DEFAULT_RHYTHM_VOICE_COUNT = 1`, `+ Voice` intact) without inventing GM drum lanes
- Human checkpoint after: yes

## Stop-and-ask conditions
- A criterion can't be met after 2 builder attempts.
- Any edit would grow `ArrangerPanel.tsx` (`63,488 B`) or `sceneOps.ts` (`49,152 B`), or require modifying `src/components/PianoRoll/` without an `arcs/LOCKS.md` lock.
- Any decision about look, sound, or musical taste not specified above.

## Budget
Max 2 builder attempts per milestone; then stop and report.
