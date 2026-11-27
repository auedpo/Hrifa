# ARC: PianoRoll Fluidity, Tuning/Rhythm Rows, and Radial Ratio Menu (workbench)

## Goal
Upgrade the shared `PianoRoll` with DAW/Blender navigation fluidity and an opt-in `RollRows` / `PitchAxis` abstraction (defaulting to the existing 128-row 12-EDO mapper so `MelodicizationModule`, `MixerNode`, and `pages/stage/` stay unchanged per `W-11`). On top of `RollRows` and canonical `Pitch` (`W-87`..`W-89`), deliver three workbench capabilities in `NotesEditor`: (1) School A tuning-aware Field/Subset rows with custom prime/simplicity key-strip markers, exact `Pitch` labels, and row-snapped exact-`Pitch` editing; (2) a Bitwig-style Rhythm Roll mode in `NotesEditor` pairing named voice/generator rows with polyrhythmic/ratio `PianoRollGridSource` grid lines and the bottom `VelocityLane`; and (3) School B, a cursor-anchored SVG Additive Radial Ratio Menu reusing `src/lib/harmonic-field/` math with live clock-angle preview, live roll ghost note, `Alt` Above/Below flip, and flick-to-commit / click-to-pin interaction.

## Parameters
- **Workstream & prefix:** `arcs/workbench/` (2B arc archived to `old/ARC.pitch-stream.md` / `old/PROGRESS.pitch-stream.md`; `old/DRAFT.node-trees.md` stays parked). `DECISIONS.md` prefix `W-`.
- **Owned paths:** `src/pages/composition-workbench/**`, `arcs/workbench/`.
- **Shared paths it may touch (lock in `arcs/LOCKS.md` before edit; release only after path-scoped commit):** `src/components/PianoRoll/`, `shell/ARCHITECTURE.md`, `shell/docs/`. Read-only imports from `src/lib/harmonic-field/` and `src/lib/pitch-output/` (no edits planned). `DECISIONS.md`, `BACKLOG.md`, and `arcs/LOCKS.md` need no lock for own rows.
- **Check command:** `corepack yarn check:workbench` (plus `corepack yarn check:stage` whenever `src/components/PianoRoll/` changes, per `W-11` and `shell/ARCHITECTURE.md` "Who consumes what").
- **Concurrency & workflow:** Path-scoped `git add` and `git commit -- <paths>` only; `UI-RULES.md` + scenario tables before UI/gesture milestones; static HTML mocks before M3/M4/M5 visual slices; single-concern builder runs capped per `shell/CLAUDE.md` Workflow cost rules 7–9.
- **Confirmed arc decisions (human, 2026-11-27):**
  - M1 zoom drag defaults to Bitwig/Ableton (drag down on ruler = zoom X in, drag right on gutter = zoom Y in), with a per-viewer `invertZoomDrag` preference in `noteEditorPreferences.ts`.
  - M3 School A Field/Subset source lives in `noteEditorPreferences.ts` (`12-EDO` | `Project EDO & Pitch Set` | `Lab Active Field` read-only from `hrifa.harmonic-field-lab.tabs.v1` | `Desk Pitch Set block`) + Full Field / Folded toggle; log reading `hrifa.harmonic-field-lab.tabs.v1` read-only in `DECISIONS.md` as a deliberate exception to `shell/ARCHITECTURE.md`'s cross-page storage rule.
  - M4 Rhythm Roll uses Rhythm / Voice Rows mode on existing `Notes` blocks (no new packet schema; `DataItem.provenance` tracks generator/interference origin) inside `NotesEditor`, smart-defaulting to `Rhythm` vs `Pitch` with a `Pitch | Rhythm` toggle.
  - M5 Radial Ratio Menu uses unfolded pitch-space (`mulNotes` up/down, hub clock dot mod 1200c), stacks at clicked note's onset (`W-22`), and triggers via `R+pointerdown` + `Ratio` tool (`8`).

## Preconditions
- `check:workbench` and `check:stage` are green before M1a.
- Setup archives 2B into `arcs/workbench/old/` and commits `ARC.md`, `PROGRESS.md`, and refreshed `DIGEST.md`.

## Non-goals
- No breaking changes to default 12-EDO `PianoRoll` behavior (`MelodicizationModule`, `MixerNode`, `pages/stage/spike/RollModule.tsx`).
- No edits to `src/lib/harmonic-field/` or writes to `hrifa.harmonic-field-lab.*` localStorage keys.
- No changes to `DataPacket` / `NoteEventValue` stored schemas.
- No node-tree O4a–O4c work (`old/DRAFT.node-trees.md` stays parked).

## Milestones

### C0: Context scan
- Read `shell/ARCHITECTURE.md`, `DECISIONS.md`, `BACKLOG.md`, active arcs' Status, `arcs/LOCKS.md`, all `PianoRoll` consumers, and `src/lib/harmonic-field/` exports (`relativeRingAt`, `landingPitch`, `monzoLanding`, `mulNotes`, `oddLimit`).
- Acceptance:
  - [x] `PROGRESS.md` records the scan result (other arcs, locks, cross-page consumers, relevant decisions/backlog).
- Human checkpoint after: no

### M1: PianoRoll DAW / Blender fluidity
- *Pre-build checkpoint (scenarios):* Confirm pan trigger (`Middle-drag`), ruler X-zoom & gutter Y-zoom directions + `invertZoomDrag`, `pitchZoomRange` max (`96`), and live `Shift` snap bypass across `move`, `resize`, `resizeStart`, `timeMove`, and `draw`.
- **Checkpoint decisions (human, 2026-11-27):** Drop `Space+drag` completely — keep Middle-mouse 2D drag + native wheel/trackpad scrolling only. All other M1 scenarios confirmed.
- **M1a — Core `PianoRoll` gestures & opt-in props** (`src/components/PianoRoll/`, locked):
  - Opt-in `fluidNavigation?: boolean | { invertZoomDrag?: boolean }` and `pitchZoomRange?: { min: number; max: number }` (default `{ min: 12, max: 36 }`).
  - Middle-drag 2D X/Y pan; ruler vertical drag X-zoom and gutter horizontal drag Y-zoom (anchored at click, respecting `invertZoomDrag`); live `Shift` tracking in `toolCursors.ts` bypassing `snapped(...)` mid-drag during `move`, `resize`, `resizeStart`, `timeMove`, and `draw`.
  - Unit/interaction tests in `src/components/PianoRoll/`; `DECISIONS.md` row.
- **M1b — `NotesEditor` wiring** (`NotesEditor.tsx`, `noteEditorPreferences.ts`):
  - Per-viewer `invertZoomDrag` preference (`W-10`); pass `fluidNavigation` and `pitchZoomRange={{ min: 12, max: 96 }}`.
- Acceptance:
  - [x] `check:workbench` and `check:stage` pass; omitted-prop 12-EDO `PianoRoll` tests pass unchanged.
  - [x] `DECISIONS.md` row recorded for opt-in fluidity, `invertZoomDrag`, and `pitchZoomRange`.
- Human checkpoint after: yes

### M2: Opt-in `RollRows` / `PitchAxis` abstraction
- Scope (`src/components/PianoRoll/`, locked):
  - Pure `rollRows.ts` (`RollRows`, `RollRowDescriptor`, `DEFAULT_12EDO_ROWS`). Refactor `selection.ts` and `PianoRoll.tsx` Y/pitch math to delegate to `rows ?? DEFAULT_12EDO_ROWS`, with optional `gutterWidth` (propagated to `PianoRollScrollMetrics`), custom key-strip marker/label rendering, and optional `pitch?: Pitch` / `rowId?: string` pass-through.
  - Regression tests for omitted `rows` parity + custom non-uniform `RollRows` tests; `DECISIONS.md` row.
- Acceptance:
  - [ ] `check:workbench` and `check:stage` pass.
  - [ ] `DECISIONS.md` row recorded for opt-in `RollRows` / `PitchAxis` (`W-3`, `W-11`).
- Human checkpoint after: no

### M3: School A — Tuning-aware Field / Subset roll (`NotesEditor`)
- *Pre-build checkpoint:* Scenario table + static HTML mock (`arcs/workbench/MOCK.tuning-roll.html`).
- **M3a — Pure row builders & exact-`Pitch` row edits** (`tuningRows.ts`, `notesEdits.ts` helpers):
  - Build `RollRows` from Project EDO/PitchSet, read-only Lab Field (`hrifa.harmonic-field-lab.tabs.v1`), or Desk `Pitch set` block; Full Field (Subset highlighted) vs Folded to Subset; exact `Pitch` labels (`3/2`, `5/4`, `step 7`) and row-step pitch edits preserving `monzo`/`edo`/`cents`.
- **M3b — `NotesEditor` thin slice** (`NotesEditor.tsx`, `noteEditorPreferences.ts`, CSS):
  - Per-viewer tuning source selector + Full/Folded toggle (`W-10`), custom prime/simplicity key-strip markers (theme roles + shapes/labels), row-snapped entry/drag emitting exact `Pitch`.
- Acceptance:
  - [ ] `check:workbench` passes; scenario tests verify exact `Pitch` preservation and key-strip rendering.
  - [ ] `DECISIONS.md` rows recorded (School A prefs + read-only `tabs.v1` exception).
- Human checkpoint after: yes

### M4: Bitwig-style Rhythm Roll
- *Pre-build checkpoint:* Scenario table + static HTML mock (`arcs/workbench/MOCK.rhythm-roll.html`).
- **M4a — Pure rhythm `RollRows` & polyrhythmic/ratio `PianoRollGridSource`** (`rhythmRollModel.ts`):
  - Named voice/generator rows on Y using `RollRows` + `DataItem.provenance` voice mapping; ratio/polyrhythmic `PianoRollGridSource` grid lines on X.
- **M4b — Rhythm Roll mode in `NotesEditor`** (`NotesEditor.tsx`):
  - Smart default (`Rhythm` vs `Pitch` from block/object provenance) + `Pitch | Rhythm` toggle, named voice gutter, ratio grid selector, bottom `VelocityLane` integration, single-undo commits.
- Acceptance:
  - [ ] `check:workbench` passes; tests cover ratio grid density/snapping and multi-row rhythm/velocity edits.
  - [ ] `DECISIONS.md` row recorded for Rhythm Roll mode & `Notes` voice-row convention.
- Human checkpoint after: yes

### M5: School B — Additive Radial Ratio Menu
- *Pre-build checkpoint:* Scenario table + static HTML mock (`arcs/workbench/MOCK.radial-ratio.html`).
- **M5a — Pure radial ring layout & gesture state machine** (`radialRatioModel.ts`):
  - Reuses `src/lib/harmonic-field/` (`relativeRingAt`, `landingPitch`, `monzoLanding`, `mulNotes`, `oddLimit`). Unfolded pitch-space (`mulNotes` up/down), hub clock dot mod 1200c (`600c` = 6 o'clock), viewport clamping, 2–4 auto-sized concentric rings, evenly spread wedges with inner true-cent ticks, ~20 px deadzone flick-to-commit vs click-to-pin state machine.
- **M5b — Cursor-anchored SVG overlay & `NotesEditor` integration** (`RadialRatioMenu.tsx`, `NotesEditor.tsx`):
  - Trigger via `R+pointerdown` or `Ratio` tool (`8`), non-modal SVG overlay, live roll `ghostNotes`, captures `Alt` (`--mark-orange` / `--mark-cyan`), wheel & `2`/`3` limit stepping, `Esc`/center-click cancel, one-undo commit (stack at clicked note's onset).
- Acceptance:
  - [ ] `check:workbench` passes; scenario tests verify flick, pin, `Alt` flip, `Esc`/center cancel, exact `monzo` emission, and single undo step.
  - [ ] `DECISIONS.md` row recorded for Radial Ratio Menu contract.
- Human checkpoint after: yes

### M6: Docs & Closeout
- Update `shell/ARCHITECTURE.md`, affected `shell/docs/` pages, `arcs/workbench/DIGEST.md`, and `shell/BACKLOG.md` (retire completed items).
- Acceptance:
  - [ ] `check:workbench` and `check:stage` pass with zero active locks remaining.
- Human checkpoint after: no

## Stop-and-ask conditions
- A criterion cannot be met after 2 builder attempts.
- A shared path needed is locked by another arc in `arcs/LOCKS.md`.
- Any change outside Owned/Shared paths or requiring a `DataPacket` schema change.
- Any visual, cursor, or musical behavior ambiguity not settled by a scenario table or static mock.

## Budget
Per `shell/CLAUDE.md` Workflow cost rules 7–9: max 2 builder attempts per milestone; hard token cap 100k per single-concern run (60k look-only, never >150k); tool-call target 50 (30 look-only).
