# ARC: Workbench fixes, part 2: number fields, Arranger and playback messages, previews, rhythm edits (`arcs/workbench`, topic `fixes-2`)

Rules: `shell/WORKFLOW.md`. Status: DRAFT (2026-12-01), awaiting the human's approval. Continues `old/ARC.fixes.md` (archived at 150 lines after M4d, W-137); milestone ids are kept so `DECISIONS.md` and `BACKLOG.md` references still match.

## Goal
Finish the open fixes from the first fixes arc, in the order the human picks (M4b first, human 2026-12-01): number fields open for typing only on Ctrl+click; the Arranger always present and playback messages shown; Shift+Space and Desk previews through the selected track; a clip warning after a WAV export; rhythm edits that keep every hit, rest and tie; honest labels for two synth shapes.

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

### M4b: Number fields open for typing only on Ctrl+click (builder) — FIRST
- Human 2026-12-01: "no enter should not open them. only ctrl+click opens a number field." Recorded in `UI-RULES.md` §3. Applies to every `ScrubNumber` (`src/ui/Kit.tsx:406`, every page) and `PositionScrub` (`components/PositionScrub.tsx`). No focus on click is already DONE (W-129, `installNoPointerFocus`); M4b only moves text entry from plain click to Ctrl+click (Cmd+click on Mac: Ctrl+click there is the context menu).
- Today: text entry opens on a pointer-up without movement (`Kit.tsx:760`, `PositionScrub.tsx:200`), with or without Ctrl. The only Ctrl+click in `Kit.tsx` (line 222) is on a collapsible section heading (opens that section alone): no clash.
- Scenarios (to confirm with this draft):

| On a number field | Today | After M4b |
|---|---|---|
| Plain click, no drag | opens typing | nothing (no focus, no typing) |
| Ctrl+click (Cmd+click on Mac), no drag | opens typing | opens typing |
| Drag / Shift+drag | scrubs / fine scrub | unchanged |
| Ctrl+drag | scrubs | scrubs (only a Ctrl+click without movement opens typing) |
| Double-click | resets to default | unchanged |
| Enter or Space | nothing (W-129) | unchanged (Space plays, W-127) |
| Ctrl+click on a section heading | opens that section alone | unchanged (not a number field) |

- Consumers: workbench, harmonic-field-lab, interval-placement, affine-focus, raga-explorer, segment-tangent-construction, radial-growth-tree, UI showcase. Tests that plain-click to type move to Ctrl+click (about 40 uses; exact list from C0). `DECISIONS.md` W row (shared component).
- Acceptance: [ ] Kit test: Ctrl+click opens, plain click / Enter / Space do not, Ctrl+drag scrubs; [ ] PositionScrub test, same rows; [ ] moved tests pass, run one file at a time; [ ] consumer gates at the arc's end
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

## Stop-and-ask conditions
- A rhythm scenario has two plausible answers: show both with the packet, never pick.
- Any look or wording decision not settled above; any sound in the browser (ask first).
- A change needs a path outside the list above, or one locked by another arc (interval-placement files: ask).

## Budget
Builders: 100k tokens per run (hard), tool-call target 50, one concern per run; a resumed run gets its own budget. One reviewer pass per builder milestone, about 40k. M1b, M3, M5: orchestrator.
