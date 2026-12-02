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

### M10: Scrubbers keep the cursor where the drag began (thin slice on ScrubNumber, then the rest)
- Human 2026-12-01: "my physical mouse position still moves when i let go on mouse up ... can this be fixed so the mouse remains in its mouse down spot? ... the click+drag stops when I drag up and my mouse goes out of the window onto the address bar - bad".
- Today only `ScrubNumber` (`src/ui/Kit.tsx:709-719`) uses pointer lock, and only within 16 px of the window edge; `PositionScrub`, `mixerDrag.ts` (Mixer gain, pan, send) and `VuGainPill.tsx` (Arranger gain) only capture the pointer, so the cursor travels and the drag stops at the browser's edge. A page cannot move the cursor; pointer lock is the only way.
- Checkpoint decisions (human 2026-12-01, "1 - A, 2 - all none left out, 3 - now"): the lock starts when the drag passes the 3 px threshold (plain click, Ctrl+click and double-click never hide the cursor; on release the cursor is back within 3 px of the press); every scrubber, none left out (`ScrubNumber` on every page, `PositionScrub`, Mixer gain/pan/send, Arranger gain pill), through one shared helper; done now, before M6.
- Checkpoint decisions (human 2026-12-02, after trying the lock slice: "yuck.. it does show a huge 'to show your' cursor pop"; no Chrome flag turns that notice off): NO pointer lock at all, and keep the bug fix (the old edge lock ended the drag, because locking releases capture and `onLostPointerCapture` took that for the end; with no lock, capture carries a drag over the address bar until the screen edge). Instead, hold-and-wheel: "1 - a, 2 yes, 3 - recommended yes, 4 - a w/ keep bug fix":
  - While the mouse button is HELD on a scrubber, each wheel notch steps the value (up increases, Shift fine); the panel does not scroll (a native non-passive listener, React's `onWheel` is passive). A wheel without the button held scrolls as before. Not "arm on click".
  - One undo step per hold, like a drag: preview while held, one commit on release (fields with a preview path; fields without one commit per step, as their drags do today).
  - Wheel and drag in one press both count (+3 notches plus a small drag).
  - Release after a wheel is not a click (never opens typing). Escape while held undoes the hold, as it undoes a drag.
- Checkpoint decision (human 2026-12-02, after trying hold-and-wheel: "okay, works. if the mouse can['t] be warped back - can we at least show it on drag so the user has some sense of where it is?"): the pointer stays VISIBLE while dragging (the scrub cursor). The `cursor: none` while dragging copied Bitwig, which warps the pointer back; a page cannot. Remove it in `src/ui/kit.module.css` (ScrubNumber, PositionScrub), `MixerPanel.module.css:486,608`, `VuGainPill.module.css:28`; at M10's close rewrite the rule in `src/theme/THEMING.md:96` and the `semantic.ts:11` comment (theme lock).
- Step (a) DONE (commit "M10 (a)", human: "that works"; "its what opendaw does too"). Held-wheel step sizes for (b), the orchestrator's pick from each control's arrow-key step (the human may change them after trying): gain (Mixer, Arranger pill) 1 dB, Shift 0.1 dB, below the minimum to -inf like the down arrow; pan and send 1%, Shift 0.1%; Start/Duration one step of the part pressed (bar, beat, tick), Shift ignored (parts do not split).
- Step (b) DONE (W-139; commit "W-139 M10 a b"); human: "m10 a/b work".
- **Step (c): Shift = 5 times finer, everywhere** (human 2026-12-02: "rather than making shift be a fixed value it should make it so that the distance required to move the same 1 'unit' should be about 5 times greater. that would mean shift plus mousewheel would be 1/5 the adjustment. for sends I don't think that we need to store decimal %, for anything that does have decimal precision I think that would be beneficial. This includes volumes and parameters."; table confirmed "this looks good", "put this as m10c"). One factor `SHIFT_FINE = 0.2` exported from `src/ui/heldWheel.ts`, used by every scrubber's drag AND held wheel (today: ScrubNumber and PositionScrub 0.1, Mixer gain 0.08/0.3, pill 0.06/0.28).
  | Control | Stored as | Plain notch | Shift notch | Shift drag |
  |---|---|---|---|---|
  | Tempo (and every ScrubNumber with a whole-number `step`) | whole units | 1 step | 1 step every 5 notches | 5x the distance per step |
  | Start, Duration | bars, beats, ticks | 1 part | 1 part every 5 notches | 5x the distance |
  | Send | whole % | 1% | 1% every 5 notches | 5x the distance |
  | Pan | whole % | 1% | 1% every 5 notches | 5x the distance |
  | Gain (Mixer, Arranger pill) | 0.05 dB grid | 1 dB | 0.2 dB | 5x the distance |
  | ScrubNumber with a decimal `step` (synth, FX, other parameters) | its decimals | 1 step | 1/5 step | 5x the distance, 1/5-step resolution |
  - Whole or decimal comes from the field's own `step` (orchestrator, 2026-12-02: same results as the table without marking each field; an explicit override only if a field turns out wrong). Whole-unit fields count Shift notches as exact fifths (an integer counter, never rounded floats) and release a unit at five.
  - Arrow keys are not scrubbing and stay as they are.
- Steps: (a) orchestrator thin slice on `ScrubNumber`, the human tries it on Tempo; (b) builder moves `PositionScrub`, `mixerDrag.ts` and `VuGainPill.tsx` onto the same rule through one shared helper.
- Acceptance: [ ] the human tried the slice; [ ] a test per control: held wheel steps and previews, release commits once, unheld wheel does nothing, Escape reverts, the panel does not scroll; no pointer lock anywhere; [ ] the human tried all five
- Human checkpoint after: yes (after (a) and after (b))

Order (human 2026-12-01): M10, M6, M7, M8, M9, M3, M4, M1b, M2, M5. M6 to M9 were added on 2026-12-01 (human: "would this be a good point to add ..."); facts below are from reading the code that day.

### M6: Metronome and count-in play during Arranger playback (builder)
- Today the click is scheduled only by the node-preview path (`useNodePreview.ts`, `audio/performancePlans.ts`, `audio/sessionPlayer.ts`); scene playback (`scene/useScenePlayback.ts`, `rollingScheduler.ts`) never schedules it, so since W-128 (Space and Play play only the Arranger) the metronome is never heard. Count-in has the same gap (human: "yes" to count-in too).
- Rule: with Metronome on, Arranger playback clicks the meter's beats, accented downbeat, at the click volume, following the playhead (loops, seeks, open-ended empty timeline); Count in one bar plays one bar of clicks before the playhead moves.
- Acceptance: [ ] test from Space (not from a node preview): the scheduler emits clicks on the meter's beats; [ ] count-in test; [ ] the human hears it (ask before any sound)
- Human checkpoint after: yes (listen)

### M7: Pulse into the chevron; double-click Stop returns to bar 1 (orchestrator, `TransportBar.tsx`, look)
- The "Pulse = ..." `Select` (186 px, `TransportBar.tsx:416`) moves into the existing "Metronome options" chevron popover (`TransportBar.tsx:429`) at every width; Meter stays in the header. Human: "move the giant gaudy pulse menu to a chevron drop down next to the metro."
- Double-click Stop: the first click stops (as today), the second moves the playhead to bar 1 (`transportStore.seek(0)`), even with the loop on. A single Stop click while stopped does nothing (human's words "double clicking stop"; orchestrator's reading, unconfirmed: say so at the checkpoint).
- Acceptance: [ ] the human has looked; [ ] page test: Pulse is in the chevron; double-click Stop puts the playhead at 0
- Human checkpoint after: yes (look)

### M8: Position readout, bar and time, Ctrl+click to type a position (builder, after M4b)
- Right of the Loop button, two separately clickable readouts of the Arranger playhead: bars `1.3.480` (bar.beat.tick, 960 ticks per beat, beat = the meter's beat, as the metronome counts) and time `00:01:250` (minutes:seconds:milliseconds; minutes grow to 3 digits from 100 minutes). Human: "A ... show 00:00:000 (M:S:MS and then grow the minutes to 3 digits if needed)"; "may as well build ctrl click and parsing now. The displays should be clickably separate for bar input and time input."
- The text updates from the playhead's timing (`PlayheadAnchor`), written straight to the element, never through React state per frame (redraw guard; frozen `requestAnimationFrame(` ratchet: use the existing playhead frame source).
- Ctrl+click (Cmd+click on Mac) on either readout opens typing like a number field (M4b); Enter jumps the playhead there (playback continues from there if playing), Esc cancels. Parsing: scenarios table below, confirmed before the build.
- Acceptance: [ ] confirmed parsing table, one test per row; [ ] page test: readouts follow a seek; Ctrl+click, type, Enter moves the playhead; [ ] redraw guard unchanged; [ ] the human has looked
- Human checkpoint after: yes (try it)

### M9: Loop and playhead remembered on reload (builder, consumer check first)
- Today tempo, meter, pulse and metronome are saved with the project (`compositionSettings.transport`); the loop (on/off, start, end) and the playhead live only in memory (`audio/transportStore.ts:50-61`), so a reload resets them to loop off, 0 to 4 quarters, bar 1. Human: "take rec and remember playhead": loop on/off, start and end, and the playhead position, saved with the project like tempo.
- Written on release or stop, never per frame or per drag move. Old projects: missing fields read as today's defaults (no converter needed).
- Consumer check (rule 1) written and confirmed before the builder run: TransportBar, `transportStore`, Arranger ruler loop drawing and drag, scene playback (loop), project save and load (`projects.ts` "also restore the transport"), engine `setTransport`.
- Acceptance: [ ] confirmed consumer table; [ ] test: set a loop and a playhead, reload the settings, both come back; [ ] a loop drag writes once on release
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
