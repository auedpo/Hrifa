# ARC: Etude fixes (selection, navigation, clip edges)

Source: the human's 30-Second Etude Test of Horizon 1 (2026-12-03). Chunks 4 to 6 of the same list (audio path, synth presets, playhead leading edge) are in `BACKLOG.md` as a second arc.

## Goal
The sticking points found in the etude test are gone: selecting and deselecting behaves like Blender/Bitwig, the master track is a normal selectable track, Properties always offers the collection and track tabs of what is selected, the mixer follows live volume edits, and clip edges separate "extend" from "loop" by where the pointer is.

## Parameters
- Owned paths: `src/pages/composition-workbench/`, its tests, its `ARCHITECTURE.md`, `arcs/workbench/`.
- Shared paths it may touch: `src/components/PianoRoll/` (note editor selection, if the clip-select bug lives there; needs a lock row first), `src/ui/` (only if a shared control must change; lock first). `DECISIONS.md`/`BACKLOG.md` need no lock.
- Check command: `corepack yarn check:workbench` (existing script; run once at arc end with the human's yes, GOVERNANCE-14).
- Concurrency: path-scoped commits per milestone; DECISIONS ids use `W-`.
- Every milestone is judged by eye: read `UI-RULES.md` (no flicker, page fits window, reuse the reference component, plain words, thin slice then stop). Human looks before any reviewer, gate or commit.

## Preconditions
- `check:workbench` exists. It is NOT run per milestone.

## Non-goals
Audio path, limiter, pre/post fader, synth presets, playhead leading-edge cue (see `BACKLOG.md`); help manual and hook audit.

## Milestones

### C0: Context scan
- Read `ARCHITECTURE.md` (workbench page one), `DIGEST.md`, `arcs/LOCKS.md`, `BACKLOG.md`, grep `DECISIONS.md` for selection, master, Properties tabs, loop. Note old `old/*.fixes-2.md` overlaps.
- Acceptance: [ ] PROGRESS.md notes the scan
- Human checkpoint after: no

### M1: Arranger tools and selection: DONE 2026-12-03, W-154, commit see PROGRESS (Pointer + Time Selection strip, click-off deselect, single click opens the note editor, Time tool marker at selection start)

### M2: Display bugs: DONE 2026-12-03, W-156 (headers under the playhead layer, Follow toggle with Page/Continuous, live mixer gain)

### G1: No invented controls: DONE 2026-12-03, W-155, commit in PROGRESS (ratchet in check-boundaries, hook asks the human, pre-commit needs a DECISIONS row)

### M3: Master track is a normal track: DONE 2026-12-03, W-157 (selection id `master`, Track tab holds Output and Insert FX, Arranger double-click, Mixer click, Outliner Master row)

### M4: Properties tabs always present: DONE 2026-12-03, W-158 (Track and Collection separate tabs, all six always shown, inapplicable dimmed; a click in Outliner, Arranger or Mixer picks the tab, same-kind keeps it)
### M5: Clip edge drag: DONE 2026-12-03, W-160 (top half of the right edge = clip length, bottom half = data block loop length plus clip, one undo step; `dataBlocks/loopLength.ts`, `components/arrangerClipEdge.ts`)

### M6: Loop length grows the data block: DONE 2026-12-03, W-161 (Notes inspector Loop length longer than the block grows the block, one undo step; `notesLoopLengthChange` in `dataBlocks/loopLength.ts`)

### M7: Rhythm blocks get the Notes block's data fields
- Human (2026-12-03): "it should get the same fields as notes": Length, Playback start, Loop on, Loop start, Loop length (and the Notes panel's other rows). Today only Notes registers a Properties panel (`propertiesId: 'notes-properties'`, `dataBlocks/types/notes.ts:94`; Rhythm has none), and Rhythm playback honors only its length (`dataBlocks/types/rhythm.ts`), not a playback start or loop window (Notes does via `scene/notesWindow.ts`). Scenarios and the consumer check (rhythm evaluator, Arranger cycle, roll editor, save) are written and confirmed BEFORE building; reuse the Notes panel's rows, no new control kinds (W-155).
- Human checkpoint after: yes

### Close
- Ask the human for the arc-end gate (`node scripts/gate-receipt.mjs check:workbench --arc workbench`), update `docs/` for user-visible changes, archive as `old/ARC.etude-fixes.md` / `old/PROGRESS.etude-fixes.md`.

## Stop-and-ask conditions
- A criterion can't be met after 2 builder attempts.
- A change is needed outside owned and shared paths, or to a contract in an `ARCHITECTURE.md`.
- A needed shared path is locked.
- Any look or feel decision not specified above.

## Budget
Max 2 builder attempts per milestone. Each builder brief carries the budget (60k look-only one component, 100k otherwise, never above 150k) and names its files (cost rules 7 to 9).
