# DIGEST: workbench arc (current state only)

Rules for this file: OVERWRITE, never append; hard cap 100 lines; when a design is replaced delete the old rule, never strike it through; pointers over prose. Orchestrator refreshes in the milestone-end step (`shell/CLAUDE.md` rule 4) if contracts or locks changed. Refreshed 2026-11-27 (M3).

Builders: read this file and your milestone section in `arcs/workbench/ARC.md`. Grep `DECISIONS.md` or `shell/ARCHITECTURE.md` for ONE id or heading only when a pointer below says so.

## 1. Current contracts and shapes
- `PianoRoll` (`src/components/PianoRoll/`): opt-in props only (`W-11`) so `MelodicizationModule`, `MixerNode`, and `pages/stage/spike/RollModule.tsx` remain unchanged on defaults.
  - M1 (`W-90`): `pitchZoomRange` (default `12..36`; `NotesEditor` `12..96`), `fluidNavigation` (middle-drag 2D pan, ruler X-zoom, gutter Y-zoom, live `Shift` snap bypass, `invertZoomDrag`).
  - M2 (`W-91`): `rows?: RollRows` (`PitchAxis` in `rollRows.ts`, defaulting to `DEFAULT_12EDO_ROWS` 128-row 12-EDO). `createDiscreteRollRows` builds `'tuning'` (descending `pitchMidicents`, exact `Pitch` match + proportional off-grid interpolation) and `'rhythm'` (named discrete voice rows matched by `rowId`). `PianoRollNote`, `PianoRollNewNote`, `PianoRollGhostNote`, `onAnchorClick`, `onAnchorHover` carry optional `pitch?: Pitch` and `rowId?: string`; `onMoveNotes` delta carries optional `deltaRows?: number`; `PianoRollScrollMetrics.gutterWidth` & `VelocityLane.gutterWidth` align custom gutters.
- School A tuning rows (`pw/tuningRows.ts`, `W-92`):
  - `buildTuningRollRows` builds `'tuning'` rows (`TUNING_GUTTER_WIDTH = 112`) for `12-edo`, `project-edo`, `lab-field` (`hrifa.harmonic-field-lab.tabs.v1` read-only via `src/lib/harmonic-field/`, deliberate exception to cross-page storage rule alongside `chordshelf.v1`), and `desk-pitch-set`.
  - Empty subset in `Folded` mode (or empty/missing Lab or Desk source) falls back to Full Field or 12-EDO with a quiet status `notice`.
  - `formatTuningPitchLabel` defaults to `ratio (+/- octave)` (or `unfoldedRatio` when opted in, with safe integer fallback). `moveNotesOnRows` / `copyNotesOnRows` (`pw/notesEdits.ts`) keep off-row `Pitch` untouched when `deltaRows === 0` and snap to target row's exact `monzo`/`edo` when `deltaRows !== 0`.
- Canonical `Pitch` (`src/lib/pitch-output/pitch.ts`, `W-87`..`W-89`): `{ kind: 'monzo'; monzo } | { kind: 'edo'; edo; step } | { kind: 'cents'; cents }`, `0 = C4 (1/1)` origin; `REF_HZ_C4` only at `pitchToHz` audio boundary.
- `NoteEventValue.pitches: Pitch[]` (`pw/melodicization.ts`), `NewNoteInput = PianoRollNewNote & { pitch?: Pitch }` (`pw/notesEdits.ts`). Time edits and octave shifts preserve `monzo`/`edo`; single edit path `commitDataBlockEditById` (`W-6`, one undo step); same-pitch overlap resolution (`W-9`).
- Per-viewer prefs (`pw/noteEditorPreferences.ts`, key `hrifa.note-editor.v1`, `W-10`): `invertZoomDrag`, `tuningRowSource`, `tuningFolded`, `tuningDeskBlockId`, `unfoldedRatioLabels`, outside `hrifa.composition-workbench.` prefix; never recorded in project saves or undo.
- Pure ratio-ring math (`src/lib/harmonic-field/relativePitches.ts`, `intervals.ts`): `relativeRingAt`, `landingPitch`, `monzoLanding`, `mulNotes`, `oddLimit`, `buildField`, `fmtRatio`, `noteText`, `reduceInto`.

## 2. Boundaries
- **Owned:** `src/pages/composition-workbench/**` (`pw/`), `arcs/workbench/`.
- **Shared (lock required in `arcs/LOCKS.md` before edit; release only after path-scoped commit):** `src/components/PianoRoll/`, `shell/ARCHITECTURE.md`, `shell/docs/`. Read-only from `src/lib/harmonic-field/` and `src/lib/pitch-output/`.
- **Gates:** `corepack yarn check:workbench` (and `corepack yarn check:stage` whenever `src/components/PianoRoll/` changes). Builder loop: `corepack yarn check:fast <changed files>` + `corepack yarn typecheck` once (never a barrel into `check:fast`, never the full gate).
- **Rules:** `shell/UI-RULES.md`, `src/theme/THEMING.md` roles only (`--mark-orange`, `--mark-cyan`, no hex), no tonal words in JI contexts (use ratios/monzos/midicents/members), American English, LF line endings.

## 3. Key file map
- Shared roll: `src/components/PianoRoll/{PianoRoll.tsx, PianoRoll.module.css, rollRows.ts, model.ts, selection.ts, toolCursors.ts, VelocityLane.tsx, grid.ts, gridDensity.ts, timelineLayout.ts, scrollSync.ts}`
- Workbench editor & ops: `pw/components/NotesEditor.tsx`, `pw/tuningRows.ts`, `pw/notesEdits.ts`, `pw/noteKeyboard.ts`, `pw/noteEditorPreferences.ts`, `pw/labHandoff.ts`, `pw/compositionSettings.tsx`, `pw/scaleDegreeColor.ts`
- Harmonic Field & Pitch: `src/lib/pitch-output/pitch.ts`, `src/lib/harmonic-field/{relativePitches.ts, intervals.ts, field.ts, types.ts}`
- Reference UI for School B: `src/pages/harmonic-field-lab/components/RelativeMenu.tsx`

## 4. UI only
If the milestone touches UI, read `shell/UI-RULES.md` sections 1, 3, and 6 (and `src/theme/THEMING.md` for color). Skip both for pure-TS milestones.
