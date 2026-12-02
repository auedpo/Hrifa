# ARC: Workbench fixes, part 2: number fields, Arranger and playback messages, previews, rhythm edits (`arcs/workbench`, topic `fixes-2`)

Rules: `shell/WORKFLOW.md`. Status: APPROVED by the human 2026-12-01 ("yes go ahead"), with M6 to M9 added. Continues `old/ARC.fixes.md` (archived at 150 lines after M4d, W-137); milestone ids are kept so `DECISIONS.md` and `BACKLOG.md` references still match.

## Goal
Finish the open fixes from the first fixes arc, in the order the human picks (M4b first, human 2026-12-01): number fields open for typing only on Ctrl+click; the metronome and count-in in Arranger playback; a tidier header transport (Pulse in the chevron, double-click Stop to bar 1, a bar and time readout you can type into); loop and playhead remembered on reload; the Arranger always present and playback messages shown; Shift+Space and Desk previews through the selected track; a clip warning after a WAV export; rhythm edits that keep every hit, rest and tie; honest labels for two synth shapes.

## Carried over (say it at every checkpoint)
- The first fixes arc closed WITHOUT its end gate (GOVERNANCE-14 moved the gate to the arc's end; M4d, M4e, M4f, M4g were committed ungated). This arc's end gate covers that work: `check:workbench` and `check:foundation` (M1's `wavEncoder`), plus the consumer gates of M4b. Asked once, at this arc's end, on the human's yes.

## Parameters
- Owned paths: `arcs/workbench/`.
- Shared paths (lock rows taken per milestone): `src/pages/composition-workbench/` (no active arc), `src/pages/CompositionWorkbench.page.tsx` (entry file), `src/ui/Kit.tsx` (+ `Kit.test.tsx`, all pages use it), test files of other pages that click number fields (M4b; `interval-placement` is an active arc: its files need the human's OK), `src/lib/audio/` if M1b needs it.
- Check command: `corepack yarn check:workbench`, plus `check:foundation`, `check:hfl` and `check:interval-placement` where M4b or M1 touched their paths. Once, at the arc's end, on the human's yes (GOVERNANCE-14). No `package.json` change.
- Tests while building: the one test file that covers the edit (`corepack yarn vitest <file>`); lint and format check by named files only (GOVERNANCE-16).

## Non-goals
- No header "Play selected node" button (W-126); plain Space and header Play never fall back to a node (W-128).
- No node work (human 2026-12-01: "stop messing with them").
- No new export formats; no new synth shapes or ratios (M5 only relabels).
- Arranger/Outliner row-level redraws stay in `BACKLOG.md` unless the human pulls them in.

## Milestones

### C0: Context scan (orchestrator)
- Other arcs' Status, `arcs/LOCKS.md`, `DECISIONS.md` by grep (W-127..W-129, W-117, AUDITFIXES-6, W-126); list every test file that plain-clicks a number field (`spinbutton`) for the M4b brief.
- Acceptance: [ ] `PROGRESS.md` notes the scan result
- Human checkpoint after: no

### M4b: Number fields open for typing only on Ctrl+click: DONE (W-138; commit "W-138 M4b")
- `ScrubNumber` (`Kit.tsx`) and `PositionScrub` open typing only on Ctrl+click or Cmd+click without movement; plain click, Enter and Space never; Ctrl+drag scrubs; double-click resets. Human tried it: "yes, that works".

### M10: Scrubbers keep the cursor where the drag began: DONE (W-139, W-140; commits "M10 (a)", "W-139 M10 a b", "W-140 M10 c")
- No pointer lock (Chrome's Esc notice; the old edge lock also ended drags); hold the button and turn the wheel on every scrubber; pointer visible while dragging; Shift 5x finer for drag and wheel (`SHIFT_FINE`, whole units stay whole). Human: "that works", "m10 a/b work", Shift "feels okay for now but will definitely need to be revisited" (`BACKLOG.md`).

Order (human 2026-12-01): M6, M7, M8, M9, M3, M4, M1b, M2, M5. M6 to M9 were added on 2026-12-01 (human: "would this be a good point to add ..."); facts below are from reading the code that day.

### M6: Metronome and count-in play during Arranger playback: BUILT, awaiting the human's listen (W-142; commit "W-142 M6")
- Scheduler-made clicks on the meter grid; count-in on Play/Space only, accents on the bar grid (choice A); 9 confirmed rows in W-142 and `rollingScheduler.clicks.test.ts`. Human 2026-12-02 01:48: build M6 to M9 overnight, review all in the morning.

### M7: Pulse into the chevron; double-click Stop returns to bar 1: BUILT, awaiting the human's look (W-141; commit "W-141 M7")
- Pulse only in the Metronome options popover; double-click Stop = `requestSeek(0)`, also with the loop on; a single click while stopped does nothing (orchestrator's reading, to confirm). `TransportBar.m7.test.tsx` 4/4.

### M8: Position readout, bar and time, Ctrl+click to type a position: BUILT, awaiting the human's try (W-143; commit "W-143 M8")
- Right of Loop: `1.3.480` and `00:01:250`, written to the DOM per frame; Ctrl+click types, Enter or valid blur seeks, Esc cancels. The parsing table below was built on every "recommended" choice overnight: TO CONFIRM. Bars box 11ch may clip `100.12.959` (12/8, bar 100+): look.

### M9: Loop and playhead remembered on reload: BUILT, awaiting the human's try (W-144; commit "W-144 M9")
- Own persisted key under the project prefix, not `compositionSettings` (overnight choice, TO CONFIRM: why in W-144). Written on stop, seek, Loop toggle, loop-drag release. Open: opening a project with "also restore the transport" off still replaces the loop and playhead.
- Consumer check (overnight, TO CONFIRM):

| Panel or op | Reads | Shows or does after M9 |
|---|---|---|
| Header Loop button | coarse `loop.enabled` | lit after a reload when the loop was on |
| Arranger ruler loop band and drag | coarse `loop` | drawn at the saved start and end; a drag writes once on release (and on cancel), never per move |
| Scene playback (`RollingScheduler.start`) | `playheadQuarters`, `loop` | Space after a reload starts at the saved playhead and loops the saved region |
| Arranger playhead line (stopped) | `subscribePlayhead` | at the saved position |
| M8 readouts | playhead | show the saved position |
| Stop, double-click Stop, ruler click while stopped | write the playhead | saved once per action (stop, seek), never per frame (`setPlayheadQuartersSilent` never writes) |
| Project save / open | every key under the prefix | the key rides along; a project saved before M9 has none: loop off 0 to 4, bar 1 |
| Undo history, `compositionSettings` | - | untouched |
| `transportStore.reset()` (tests) | - | defaults, no storage read |

- Human checkpoint after: yes (try it)

Order update (human 2026-12-02, after trying M6 to M9): M11, M12, M13, then M3, M4, M1b, M2, M5.

### M11: play start marker, Space/Stop return, Pause: DONE (W-145, W-146; commits "W-145 M11", "W-146 W-147")
- PARKED until clip multi-select exists (say it at checkpoints): several clips selected = the play start is the earliest start in the selection, live (human 2026-12-02).

### M12: Subdivision readout, carry parsing, `4/4,5`: DONE (W-147; commit "W-146 W-147")

### M13: Enter confirms and leaves typed fields; bad entries revert; the Meter box has no list; Space never also works a focused control (builder)
- Human 2026-12-02: "so i type 4/4,5 and press enter it should take me back out of that box"; scope "A" (every typed field in the Workbench); "I honestly dont want to see the picker? The user is smart enough to enter in their own values. If they enter a value that is not accepted ... revert back to 4/4"; bug: "for a dropdown selection menu - spacebar starts playback but also opens the menu. bad." Blender `fields.rst`: "Press Return or LMB outside the field to apply the change."
- Checkpoint decisions:
  1. Every single-line typed field in the Workbench: Enter confirms (the field's own commit) then leaves the field; Esc cancels (the field's own cancel) then leaves. Multi-line boxes keep Enter for a new line. Fields where Enter adds an item and typing continues are listed for the human, not changed silently.
  2. A bad entry reverts to the last valid value and leaves the field (Meter `a/b` + Enter = back to `4/4`; the M8 readout changes from "stays open, marked" to the same). No status message for now (orchestrator's thin slice; offered to the human).
  3. The Meter box is a plain type-in field: no list (W-147's list removed).
  4. Space plays and stops and nothing else: a focused dropdown, button or toggle never also opens or acts on it. In a text field being typed in, Space still types.
  5. A standing rule in `UI-RULES.md` section 3 (orchestrator writes it).
- Acceptance: [ ] tests per row; [ ] the human tries it
- Human checkpoint after: yes (try it)

### M14: New Notes blocks inherit the project's subdivision (builder)
- Human 2026-12-02: "new objects should inherit the subdivision too so if the project has 5/4,3 the new datablock inherits the full thing not just 5/4"; on the consumer table: "That works for me to pass on the time signature with the comma subdivision display for now, as I agree that nothing else uses it, and I'll need to think further on it before we implement it."
- Consumer check (confirmed): `NotesProperties` gets `subdivision?: number | null` beside `timeSignature` (W-147's shape: the meter string stays plain `n/d`).

| Panel or code | Reads | After M14 |
|---|---|---|
| Every new Notes block path: Arranger double-click (`scene/arrangerCreation.ts`), `NewDataBlockPopover`, `OutlinerPanel`, `DataBlockMenu`, `PropertiesDataRow`, `ImportLabChordPopover`, `labHandoff`, `desk.tsx`, `scene/objectCreationOps.ts`, `dataBlocks/types/notes.ts` | project `meter` | also copies the project's `subdivision` |
| `NotesPropertiesPanel` "Time signature" | `timeSignature` | shows and accepts `5/4,3` (same parse, Enter/revert rules as the header Meter box, W-147/W-148) |
| `NotesEditor`, `notesEditorController`, `notesProperties` bar and length math, `rhythmPacketEdits` | `timeSignature` | unchanged (read only `5/4`) |
| Saved projects, old blocks | - | no field = sixteenths; no converter |
| Undo | - | the block's subdivision edit is undoable like its time signature |

- Not in scope (human: "I'll need to think further on it"): anything using a block's subdivision inside the editor (grid, readout).
- Acceptance: [ ] a test per creation path family; [ ] Properties field round trip and undo; [ ] old block without the field loads
- Human checkpoint after: yes (try it)

### M3: Arranger always present; playback messages and loading state (orchestrator thin slice, look)
- Since AUDITFIXES-6 moved Play to the header, `useScenePlayback`'s `status` ("Playing the scene.", "Preview complete.", start errors) is shown nowhere, and header Play lights only once sound starts, not while loading. Look decision first: propose where messages go (beside header Play, or the Outliner status line) with a mock line; build after the human picks. Then unskip `ArrangerPanel.test.tsx:338` (adjusted).
- Human 2026-12-01: "the arranger is always controlled by plain space. When opening a project the arranger should be there even if there are no tracks etc. ... DAW law is that spacebar start arranger playback." (a) Arranger present whenever a project is open (check how the dock lets it close or park, and whether a scene must exist); (b) DONE in M4e: Space on an empty timeline runs the playhead open-ended; (c) the remaining real start errors are shown. Scenarios first: new empty project, a scene with no objects, a project whose Arranger panel was closed.
- Acceptance: [ ] the human has looked; [ ] a test shows a start error; [ ] Space with no scene at all plays (needs (a)); [ ] arc-end gate
- Human checkpoint after: yes (look)

### M4: Shift+Space plays the open data-block; previews through the selected track (builder, scenarios first)
- Today: Shift+Space (`TransportBar.tsx:244-257`) plays the selected NODE's preview; while a data-block is open no node is selected (`CompositionWorkbench.page.tsx:214-216`), so it only stops. Desk audition: `DeskView.tsx` `audition(dataBlock)`, preview id `desk`.
- Human 2026-12-01: Shift+Space plays the open data-block (second press stops), "and the preview sound for it and for preview from the desk should be via the selected track. if no track is selected or the track has no means to make audio it should be a soft triangle wave." Scenarios table: track with an instrument / track without one / no track, for both Shift+Space and the Desk audition; which data-block kinds play.
- Acceptance: [ ] confirmed table; [ ] page test: open a data-block, Shift+Space starts, again stops; [ ] test: selected track's sound, else triangle; [ ] arc-end gate
- Human checkpoint after: yes (try it; ask before any sound in the browser)

### M1b: Export dialog says when it clipped (orchestrator thin slice, look)
- `offlineBounce.ts` passes `clippedSamples` and `peak` on; `ExportWavModal.tsx` shows a plain warning after an export that clipped with Normalize off (wording and place: two options with a mock line, then build).
- Acceptance: [ ] the human has looked; [ ] a modal test asserts the warning; [ ] arc-end gate
- Human checkpoint after: yes (look)

### M2: Rhythm data edits keep every hit, rest and tie (builder, scenarios first)
- `rhythmPacketEdits.ts`: the leading rest includes `frame.origin` while the origin is kept (counted twice); two hits at the same start in different voices are deduplicated silently; ties come back merged; packets without a frame drop trailing rests on edit.
- Scenarios first: a scout finds the functions and one packet per quirk; table `Packet before | Edit | Now | Expected`, confirmed by the human before any builder run; one test per row in `rhythmPacketEdits.test.ts`.
- Acceptance: [ ] confirmed table here; [ ] one test per row; [ ] arc-end gate
- Human checkpoint after: yes (try an edit in the Rhythm roll)

### M5: Honest names for two synth shapes (orchestrator, one file)
- `WorkletSynthPatchControls.tsx:27-28`: "Square Plate (stylized)", "Gamelan Bronze (stylized)" (human 2026-12-01). `DECISIONS.md` row amending W-117.
- Acceptance: [ ] labels changed; [ ] the one test that queries them (if any) passes
- Human checkpoint after: no

### M8 parsing scenarios (draft, to confirm)
Meter 4/4, 120 BPM. "Refused" means the field stays open, marked as an error, and the playhead does not move.

| Readout | Typed | Jumps to | Note |
|---|---|---|---|
| bar | `3` | 3.1.0 | missing parts are the start |
| bar | `3.2` | 3.2.0 | |
| bar | `3.2.240` | 3.2.240 | |
| bar | `3.5` (only 4 beats) | refused | recommended; the other choice is carry to 4.1.0 |
| bar | `0` or `-1` | refused | bars start at 1 |
| time | `90` | 01:30:000 | a single number is seconds (recommended; the other choice is minutes) |
| time | `1:30` | 01:30:000 | |
| time | `1:30:250` | 01:30:250 | |
| time | `1:30:5` | 01:30:005 | the last part counts milliseconds as written (recommended; the other choice is 01:30:500, read as a decimal) |
| time | `1:30.25` | 01:30:250 | a dot means decimal seconds |
| either | letters, empty | refused | |

## Stop-and-ask conditions
- A rhythm scenario has two plausible answers: show both with the packet, never pick.
- Any look or wording decision not settled above; any sound in the browser (ask first).
- A change needs a path outside the list above, or one locked by another arc (interval-placement files: ask).

## Budget
Builders: 100k tokens per run (hard), tool-call target 50, one concern per run; a resumed run gets its own budget. One reviewer pass per builder milestone, about 40k. M1b, M3, M5: orchestrator.
