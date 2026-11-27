# DIGEST: workbench arc (current state only)

Rules for this file: OVERWRITE, never append; hard cap 100 lines; when a design is replaced delete the old rule, never strike it through; pointers over prose. Orchestrator refreshes in the milestone-end step (`shell/CLAUDE.md` rule 4) if contracts or locks changed. Refreshed 2026-11-27 (M4 polish).

Builders: read this file and your milestone section in `arcs/workbench/ARC.md`. Grep `DECISIONS.md` or `shell/ARCHITECTURE.md` for ONE id or heading only when a pointer below says so.

## 1. Current contracts and shapes
- `PianoRoll` (`src/components/PianoRoll/`): opt-in props only (`W-11`) so `MelodicizationModule`, `MixerNode`, and `pages/stage/spike/RollModule.tsx` remain unchanged on defaults.
  - M1 (`W-90`): `pitchZoomRange` (default `12..36`; `NotesEditor` `12..96`), `fluidNavigation` (middle-drag 2D pan, ruler X-zoom, gutter Y-zoom, live `Shift` snap bypass, `invertZoomDrag`).
  - M2 (`W-91`): `rows?: RollRows` (`PitchAxis` in `rollRows.ts`, defaulting to `DEFAULT_12EDO_ROWS` 128-row 12-EDO). `createDiscreteRollRows` builds `'tuning'` and `'rhythm'` rows (`rowId`, optional `pitch`, `deltaRows`, `gutterWidth`).
  - M4 polish (`W-94`): opt-in `snapQuarters?: (quarters: number, mode?: 'nearest' | 'floor') => number` for non-uniform polyrhythm grids (draw floors, move/resize/knife nearest, bypassed by `Shift`).
- School A tuning rows (`pw/tuningRows.ts`, `W-92`):
  - `buildTuningRollRows` builds `'tuning'` rows (`TUNING_GUTTER_WIDTH = 112`) for `12-edo`, `project-edo`, `lab-field` (`hrifa.harmonic-field-lab.tabs.v1` read-only via `src/lib/harmonic-field/`), and `desk-pitch-set`.
  - Empty subset in `Folded` mode falls back with a quiet status `notice`. `moveNotesOnRows` / `copyNotesOnRows` preserve off-row `Pitch` when `deltaRows === 0` and snap on vertical moves.
- M4 Rhythm Roll (`pw/rhythmRollModel.ts`, `pw/rhythmPacketEdits.ts`, `pw/components/RhythmRollEditor.tsx`, `W-93`, `W-94`):
  - Smart-defaults `Rhythm` vs `Pitch` (`defaultEditorModeForPacket`) on `Notes` blocks with `Pitch | Rhythm` toggle; `rhythm` blocks (`list | duration` / `rhythmPattern`) bind `editorId: 'rhythm-roll'` -> `RhythmRollEditor` with `Convert to Notes`.
  - `buildRhythmRollRows` (`kind: 'rhythm'`, `RHYTHM_GUTTER_WIDTH = 112`): never folds empty slots (`>= 4` numbered rows + `+ Voice`), `Gen 1 + 2` coincidence rows 1:1, tuning-aware canonical `defaultPitch` (`monzo`/`edo`) when non-12-EDO `tuningRows` is active (else GM spread `3600`, `3800`, `4200`, `4600`, ...), `rhythm-voice` provenance via `moveNotesOnRhythmRows` / `copyNotesOnRhythmRows`.
  - `ratioGridSourceFor` returns `{ gridLines, gridUnit, snapQuarters }` snapping to both `{ i/P } U { j/Q }` guides with `Per bar | Per beat` scope.
- Canonical `Pitch` (`src/lib/pitch-output/pitch.ts`, `W-87`..`W-89`): `{ kind: 'monzo'; monzo } | { kind: 'edo'; edo; step } | { kind: 'cents'; cents }`, `0 = C4 (1/1)`.
- Per-viewer prefs (`pw/noteEditorPreferences.ts`, key `hrifa.note-editor.v1`, `W-10`): `invertZoomDrag`, `tuningRowSource`, `tuningFolded`, `tuningDeskBlockId`, `unfoldedRatioLabels`, `ratioGrid`, `ratioGridScope`.
- Pure ratio-ring math (`src/lib/harmonic-field/relativePitches.ts`, `intervals.ts`): `relativeRingAt`, `landingPitch`, `monzoLanding`, `mulNotes`, `oddLimit`, `buildField`, `fmtRatio`, `noteText`, `reduceInto`.

## 2. Boundaries
- **Owned:** `src/pages/composition-workbench/**` (`pw/`), `arcs/workbench/`.
- **Shared (lock required in `arcs/LOCKS.md` before edit; release only after path-scoped commit):** `src/components/PianoRoll/`, `shell/ARCHITECTURE.md`, `shell/docs/`. Read-only from `src/lib/harmonic-field/` and `src/lib/pitch-output/`.
- **Gates:** `corepack yarn check:workbench` (and `corepack yarn check:stage` whenever `src/components/PianoRoll/` changes).
- **Rules:** `shell/UI-RULES.md`, `src/theme/THEMING.md` roles only (`--mark-orange`, `--mark-cyan`, no hex), no tonal words in JI contexts (use ratios/monzos/midicents/members), American English, LF line endings.

## 3. Key file map
- Shared roll: `src/components/PianoRoll/{PianoRoll.tsx, PianoRoll.module.css, rollRows.ts, model.ts, selection.ts, toolCursors.ts, VelocityLane.tsx, grid.ts, gridDensity.ts}`
- Workbench editors & ops: `pw/components/{NotesEditor.tsx, RhythmRollEditor.tsx}`, `pw/tuningRows.ts`, `pw/rhythmRollModel.ts`, `pw/rhythmPacketEdits.ts`, `pw/notesEdits.ts`, `pw/noteEditorPreferences.ts`
- Harmonic Field & Pitch: `src/lib/pitch-output/pitch.ts`, `src/lib/harmonic-field/{relativePitches.ts, intervals.ts, field.ts, types.ts}`
- Reference UI for School B: `src/pages/harmonic-field-lab/components/RelativeMenu.tsx`

## 4. UI only
If the milestone touches UI, read `shell/UI-RULES.md` sections 1, 3, and 6 (and `src/theme/THEMING.md` for color). Skip both for pure-TS milestones.
