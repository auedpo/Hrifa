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

Order update (human 2026-12-02, after trying M6 to M9): M11, M12, then M3, M4, M1b, M2, M5.

### M11: Space stops back to the play start; Pause keeps the place; play-start marker (builder, then look)
- Human 2026-12-02: "I would actually like the spacebar to stop the playback and move the playback head to where it originally started so that on next spacebar play it resumes from the same point. the user would then have an option (via key or button) to 'pause' playback which functions as it does now". Bitwig (`the_window_menus_transport_area`, `playing_back_the_arranger`): a Play Start Marker; Global Play while playing stops and moves the Play Start Position to the playhead; Global Stop while stopped returns both to 1.1.1.00.
- Checkpoint decisions (human 2026-12-02: "1 - good", "5 - good"). Start at 2.1, play to about 4.3:
  1. Space: stop, the playhead jumps back to the play start 2.1; next Space plays from 2.1.
  2. Pause = header Play button while playing, or Ctrl+Space: stop, the play start moves to 4.3; next Space plays from 4.3; a later Space-stop returns to 4.3.
  3. Stop button while playing = Space (back to 2.1). Stop while stopped: playhead and play start to bar 1 (one click; a double-click still works).
  4. Ruler click (or typed readout position) while playing: playback jumps there and the play start moves there. While stopped: both move there.
  5. Loop on (bars 2 to 3) started at 2.1, Space after wraps: back to 2.1.
  6. M9 saves the play start (where Space returns to). The M8 readouts show the moving playhead while playing and the play start while stopped.
- Look (human 2026-12-02, Reaper and Bitwig screenshots): "I like the blue play start marker with the rolling playback marker being a light grey ... the one bitwig uses is far better contrast". Play start: `--accent` triangle cap in the ruler plus a thin `--accent` line (Reaper's shape; reuse `.playheadCap`/`.playhead` sizes in `ArrangerPanel.module.css:648-668`). Moving playback line: `--text` (near white in dark, dark in light), drawn only while playing. Orchestrator's reading: no position label beside the marker (Reaper shows "2.1 / 0:02.400"); say so at the look.
- Look result (human 2026-12-02: "looks good" after the fix): both lines 1px; marker and cap `--mark-blue` (`--accent` was 1.97:1 on the dark roll).
- Checkpoint decisions, lane and clip clicks (human 2026-12-02: "yes A" and the Bitwig notes). Bitwig: "Single-click anywhere within the Arranger Timeline"; "Select a single Arranger clip to move the Play Start Marker to the beginning of that clip".
  7. A plain click (press and release without movement) on empty lane space moves the play start there, snapped like the ruler click (`ArrangerPanel.tsx:~750`, Shift = no snap). Includes the Master and return rows' lane area ("those are just tracks on the timeline"); track headers do not.
  8. The play start follows the selected clip's start, live: selecting a clip moves it to that clip's start; after a clip is moved, on release it goes to the new start (human: "bitwig actually moves the marker to the start of the clips new position when it is released"). A left-edge resize moves it to the new start on release too (human 2026-12-02: "resizing by dragging out the left edge SHOULD move the marker to keep the behavior consistent"); a right-edge resize leaves the start, so it does not move. Rule: whenever the selected clip's start changes (on release), the marker goes there. A ruler click while a clip stays selected wins until the selection or that clip's start changes.
  9. While playing (choice A): rows 7 and 8 move only the marker, playback keeps going; the next Space-stop returns there. While stopped: the playhead moves with it. The ruler still jumps playback (row 4).
  10. PARKED until clip multi-select exists (say it at checkpoints): with several clips selected the play start is the earliest start in the selection, updated live as clips are added (human: "it updates live so if you pick two clips and then one earlier in the timeline it updates accordingly").
- Acceptance: [ ] one test per row; [ ] Ctrl+Space through `listen`/the command router, never typed into an open text field; [ ] the human has looked and tried
- Human checkpoint after: yes (look and try)

### M12: Readout format toggle, carry parsing, beat subdivision (builder, after M11; open questions first)
- Confirmed (human 2026-12-02): typed beats carry (4/4: `1.5` = 2.1, `1.9` = 3.1, `2.4.960` = 3.1.0; bar or beat 0 refused); a toggle in Metronome options "Ticks" / Bitwig style `bar.beat.subbeat.percent` (`1.2.3.47`; percent two digits), default Bitwig style, a per-viewer preference (not project, not undo); typing follows the shown format; subbeat = Bitwig's approach (sixteenths by default).
- Checkpoint decisions (human 2026-12-02: "1 - yes, 2 - yes, 3 - maybe subdivision as that is usually what musicians are used to?"):
  1. `4/4,5` = 5 parts per beat, any whole number 1 to 32 (not Bitwig's per-whole-note values; human: "allow any integer so like 4/4,5 would be a 4/4 bar with a quintuplet grouping"). No comma: sixteenths derived from the meter (16/denominator per beat, at least 1: 4/4 = 4, 6/8 = 2, 3/2 = 8).
  2. Typed in the header Meter box (the list stays for picking); stored with the project as its own field beside `meter` in `compositionSettings.transport` (meter readers unchanged), in undo like the meter.
  3. Toggle labels "Ticks" / "Subdivision", default Subdivision. 4/4,5: `1.2.3.47` = bar 1, beat 2, third quintuplet, 47% to the fourth.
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
