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

### M2: Display bugs
- Scope: (a) track headers no longer cover playback when the timeline does not start at mm1; (b) volume edits in Properties > Track appear live in the mixer while dragging (no wait for mouse up).
- Scenarios (confirm first): (a) timeline starts at mm5, play from mm5 -> the playhead and first bars are visible, not under headers. (b) drag the Track volume in Properties -> the mixer fader moves during the drag.
- Acceptance: [ ] page tests [ ] no flicker
- Human checkpoint after: yes

### M3: Master track is a normal track
- Scope: master track selectable from the mixer, by double-click in the Arranger, and from the Outliner; Properties shows its track tabs, not only under "Scene".
- Consumer check (selection record): table `Panel | Reads | Shows or does` for Outliner, Mixer, Arranger, Properties, project save; confirm before building. Master must not gain clips or collection rules it does not have today.
- Acceptance: [ ] page tests for the three entry points
- Human checkpoint after: yes

### M4: Properties tabs always present
- Scope: Properties always shows the collection and track icon tabs; clicking an object makes its own, its track's and its collection's tabs available; clicking a breadcrumb segment in Properties goes there. Check the draw cost: tabs read existing selection state and add no extra subscriptions per frame.
- Scenarios (confirm first): select a clip -> tabs Object, Track, Collection all visible; click the track tab -> track properties; click the breadcrumb "Collection" -> collection tab.
- Static mock needed? Only if the tab strip layout changes; copy `old/mock-properties-tabs.html` per `UI-RULES.md` 6.
- Acceptance: [ ] page tests [ ] the builder reports the render-count check
- Human checkpoint after: yes

### M5: Clip edge drag
- Checkpoint decision (human, 2026-12-03): an object's length in the Arranger just follows its mapping (loop, stretch, one-shot), so "dragging it out" means changing the length or loop of the underlying data block. Settle exactly which field each half edits at M5 start, with scenarios per mapping, before building; M6 is related.
- Scope: right edge of a clip, top half = extend (resize) with its hover cursor; bottom half = drag out the loop with a different hover cursor.
- Thin slice first: cursors and the two behaviors; polish after the human tries it.
- Acceptance: [ ] page test for each half
- Human checkpoint after: yes

### M6: Loop length grows the data block
- Scope: setting the loop length in the inspector longer than the data-block length makes both that length (1 mm block, loop 8 mm -> both 8 mm). A shorter loop changes nothing.
- Consumer check: loop and data-block length readers (evaluator, Arranger, Properties, save); table before building.
- Acceptance: [ ] test of the 1 mm / 8 mm example and the shorter case, [ ] undo restores both in one step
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
