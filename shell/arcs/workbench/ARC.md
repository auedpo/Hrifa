# ARC: Workbench fixes: WAV export, rhythm edits, scene messages, Shift+Space (`arcs/workbench`, topic `fixes`)

Rules: `shell/WORKFLOW.md`. Status: APPROVED by the human 2026-12-01 ("Approve as is"), with the M4 checkpoint decision below and the new M4a.

## Goal
Fix the backlog items that can give wrong results or fail silently, chosen by the human on 2026-12-01 ("lets do 1 - 3. That wave export is especially important"): a WAV export that is always a valid file and never clips silently; rhythm data edits that keep every hit, rest and tie; scene playback that says when it cannot start; plus Shift+Space for an open data-block and honest labels for two invented synth shapes.

## Parameters
- Owned paths: `arcs/workbench/`.
- Shared paths (lock rows, taken per milestone): `src/lib/audio/wavEncoder.ts` (+ test, + the `src/lib/audio/index.ts` export line; foundation arc closed, so lock them like any shared path), `audio/offlineBounce.test.ts` (24-bit header size), `src/pages/composition-workbench/` (no active arc; human OK with this arc's approval): `audio/offlineBounce.ts`, `components/ExportWavModal.tsx`, `rhythmPacketEdits.ts`, `scene/useScenePlayback.ts`, `components/TransportBar.tsx`, `components/ArrangerPanel.test.tsx`, `CompositionWorkbench.page.tsx` (entry file, standing shared path), `components/DeskView.tsx`, `previewRegistry.tsx`, `components/WorkletSynthPatchControls.tsx`, and their tests.
- Check command: `corepack yarn check:workbench`; M1 also runs `corepack yarn check:foundation` (it covers `src/lib/audio`). No `package.json` change, so no Setup step.
- The once-uncommitted `DataBlockMenu.*` / `dataBlockMenuModel.ts` icon work shipped with M4c (W-130; human 2026-12-01: "Fix on top, commit together"). Commit path-scoped only. Later milestones also touch (with locks): `inputScope.ts`, `PositionScrub.tsx`, `CompositionCanvas.tsx`, `src/ui/Kit.tsx`, `desk.tsx`, `components/SceneEditorContext.tsx` and the panels (M4d).

## Non-goals
- No new export formats (no RF64, no mono export option, no MP3/FLAC); no change to what the bounce renders.
- No header "Play selected node" button (human 2026-12-01: "I like shift space", W-126).
- No new synth shapes or ratios: M5 only relabels.

## Milestones

### C0: Context scan (orchestrator)
- Read the other arcs' Status, `arcs/LOCKS.md`, and `DECISIONS.md` by grep: W-117, W-119, W-122, AUDITFIXES-6, W-126. Note who imports `wavEncoder` (only `offlineBounce.ts` today) and `rhythmPacketEdits`.
- Acceptance: [ ] `PROGRESS.md` notes the scan result
- Human checkpoint after: no

### M1: WAV encoder correctness: DONE (e231231)
- Pad byte, EXTENSIBLE 24-bit, 4 GB refusal, clip count (`encodeWavPcmReport`); gates passed 2026-12-01 (receipt `2a28849ce9105adb`). The human's Bitwig import test: "the wav thing is good and can be closed" (2026-12-01).

### M1b: Export dialog says when it clipped (orchestrator thin slice, look)
- `offlineBounce.ts` passes `clippedSamples` and `peak` on; `ExportWavModal.tsx` shows a plain warning after an export with clipping and Normalize off (wording and place: propose two options to the human with a mock line, then build). Human looks before tests and review.
- Acceptance: [ ] the human has looked; [ ] a modal test asserts the warning; [ ] gate passes
- Human checkpoint after: yes (look)

### M2: Rhythm data edits keep every hit, rest and tie (builder, scenarios first)
- Backlog (pre-existing, `rhythmPacketEdits.ts`): the leading rest includes `frame.origin` while the origin is kept (counted twice); two hits at the same start in different voices are deduplicated silently; ties come back merged into single values; packets without a frame drop trailing rests on edit.
- Scenarios first: a scout finds the exact functions and one concrete packet per quirk; the orchestrator writes a table `Packet before | Edit | Now | Expected` and the human confirms it before any builder run. Each confirmed row becomes a test.
- Acceptance: [ ] confirmed table in this section; [ ] one test per row in `rhythmPacketEdits.test.ts`; [ ] gate passes
- Human checkpoint after: yes (try an edit in the Rhythm roll)

### M3: Scene playback messages and loading state (orchestrator thin slice, look)
- Since AUDITFIXES-6 moved Play to the header, `useScenePlayback`'s `status` (`useScenePlayback.ts:308`: "Playing the scene.", "Preview complete.", start errors) is shown nowhere, and the header Play lights only once sound starts, not while loading. Look decision first: propose where the messages go (e.g. beside the header Play, or the Outliner status line) with a mock line; build after the human picks. Then unskip `ArrangerPanel.test.tsx:338` (adjusted to the chosen place).
- Checkpoint decisions (human 2026-12-01, from the M4a review question): "the arranger is always controlled by plain space. When opening a project the arranger should be there even if there are no tracks etc. space just starts playing the playhead on an empty timeline. I don't want to confuse the arranger. DAW law is that spacebar start arranger playback." So M3 also: (a) the Arranger is present whenever a project is open (check how the dock lets it be closed or parked first, and whether a scene must exist), (b) Play/Space on an empty timeline runs the playhead (no "Add an object with data to hear anything." refusal; the transport runs open-ended with no sound), (c) the remaining real start errors are shown. Plain Space and header Play never fall back to the selected node (W-128, done in M4a). Scenarios table first: new empty project, project with a scene but no objects, project whose Arranger panel was closed.
- Acceptance: [ ] the human has looked; [ ] a test shows a start error to the user; [ ] empty-timeline playhead runs on Space (BUILT 2026-12-01, no gate run yet; during M4e after the human hit it: `rollingScheduler.ts` `openEnded`, `useScenePlayback.ts` refusal only without a scene; tests `rollingScheduler.test.ts` open-ended, `ArrangerPanel.test.tsx`); [ ] Space with no scene at all (needs (a)); [ ] gate passes
- Human checkpoint after: yes (look)

### M4: Shift+Space plays the open data-block (builder, scenarios first)
- Today (2026-12-01): Shift+Space (`TransportBar.tsx:244-257`) plays the selected NODE's registered preview; while a data-block is open no node is selected (`CompositionWorkbench.page.tsx:214-216`), so Shift+Space does nothing but stop. A data-block audition exists in `DeskView.tsx` (`audition(dataBlock)`, preview id `desk`).
- Rule to confirm: with a data-block open, Shift+Space plays it the way the Desk auditions it (and stops it on the second press); with a node selected, unchanged. Scenarios table (which data-block kinds play, what plays with nothing selected) confirmed before the build.
- Checkpoint decisions (human 2026-12-01): yes, Shift+Space plays the open data-block, "and the preview sound for it and for preview from the desk should be via the selected track. if no track is selected or the track has no means to make audio it should be a soft triangle wave." So M4 also changes the Desk audition's sound source (selected track's instrument, else a soft triangle fallback). The scenarios table must cover: track selected with an instrument / track selected without one / no track selected, for both Shift+Space and the Desk audition.
- Acceptance: [ ] confirmed table; [ ] page test: open a data-block, Shift+Space starts its preview, again stops; [ ] a test that the preview uses the selected track's sound and falls back to the triangle; [ ] gate passes
- Human checkpoint after: yes (try it; ask before any sound in the browser)

### M4a: Space ALWAYS plays and stops: DONE (W-127, W-128, W-129; 91eef9a)
- Space yields only to text entry; ScrubNumber/PositionScrub no Space/Enter text entry; cable Space removed; Space and header Play share one Arranger-only path (no node fallback); a click never takes focus except on text fields; Space routed at window capture. Human in the broken project: "works now". The project-specific blocker was a listener stopping the key before the window-bubble router (not pinned to a file; capture routing makes it moot).

### M4b: Number fields open for typing only on Ctrl+click (builder, after M4a)
- Human 2026-12-01: "no enter should not open them. only ctrl+click opens a number field." Recorded in `UI-RULES.md` §3. Applies to every `ScrubNumber` (`src/ui/Kit.tsx`, all pages) and `PositionScrub`: a plain click does nothing and does NOT take keyboard focus (human 2026-12-01: "no focus, agreed"; so arrow keys never change a number field and keep working where they did), drag still scrubs, double-click still resets to default; Ctrl+click (Cmd+click on Mac) opens text entry. The no-focus part is already DONE by W-129 (`installNoPointerFocus` covers `[role="spinbutton"]`): M4b only moves text entry from plain click to Ctrl+click. Tests that plain-click to edit move to Ctrl+click: about 40 uses in `ScenePanels.test.tsx`, `HarmonicFieldLab.live.test.tsx`, `Kit.test.tsx`, `ChordLibrary.test.tsx`, `notesPropertiesPanel.test.tsx`, `genusOdd.ui.test.tsx`, `CompositionWorkbench.page.test.tsx`, and a few more (grep `spinbutton`). Harmonic-field-lab has no active arc: lock its test files. `DECISIONS.md` row (shared component). Consumer gates: `check:workbench` and `check:hfl`.
- Open detail: does Ctrl+click clash with an existing Ctrl+click on a number field anywhere (e.g. group selection at `Kit.tsx:222`)? The builder checks first and stops if so.
- Acceptance: [ ] Ctrl+click opens, plain click/Enter/Space do not (Kit test); [ ] moved tests pass; [ ] both gates pass
- Human checkpoint after: yes (try it)

### M4c: Release lag after send-level and Desk drags: DONE (W-130; 7c6061f)
- Measured first (temporary timing, all removed): edit, undo and audio sync under 1 ms; React redraw was the whole freeze. Desk 158-165 ms → 5-27 ms (dev) via memoized Desk cards and `DataBlockMenu` building rows only while open. Production build on the human's slow project: redraw 30-39 ms, release-to-frame 51-75 ms. Human: "better - but there is still fat to trim" → M4d.

### M4d: Panels redraw only for their own data: DONE (W-131..W-133 checkpoint af7adf8; W-137 follow-up, commit "W-137 M4d")
- Desk, settings and session stores written synchronously; panels select only what they draw; parked panels skip redraws; audio sync and playback hosts; Properties one component per sub-tab; memoized Mixer strips and Properties sections; redraw guard enforces it. Human re-measure (return strip click): Properties 25 redraws / 217.5 ms -> 1 / 30.2 ms. Gate deferred to the arc's end (GOVERNANCE-14).

### M4e: Return tracks are tracks: DONE (W-134; commit "W-134 M4e")
- Returns are Track blocks with `isReturn` (Reaper model, any track can be a send target, loops refused, Properties "Return" toggle, drawn last / beside Master); new scenes start with none; old projects converted on load (stored returns, plus a built-in default only when a send targets it). Also fixed during the human's test: a soloed return no longer silences other tracks (`mixRouting.ts`), Space runs the playhead on an empty plan (M3 (b)). Human tested: "ITs fine". Committed without the gate on the human's instruction ("no youre not running the tests").

### M4f: Return tracks and Master pinned at the bottom of the Arranger: DONE (W-135; 479e19e)

### M4g: Master Insert FX, order sum -> FX -> fader -> limiter: DONE (W-136; 479e19e)

### M5: Honest names for two synth shapes (orchestrator, one file)
- `WorkletSynthPatchControls.tsx:27-28`: "Square Plate" and "Gamelan Bronze" use invented ratios; relabel "Square Plate (stylized)" and "Gamelan Bronze (stylized)" (human 2026-12-01: "you may call them stylized / invented / synthetic"). Add a `DECISIONS.md` row amending W-117 ("textbook" applies to the other eight).
- Acceptance: [ ] labels changed; [ ] the one test that queries them (if any) passes; [ ] gate passes with the arc's last commit
- Human checkpoint after: no

## Stop-and-ask conditions
- A WAV change alters 16-bit stereo output bytes (it must stay identical).
- A rhythm scenario has two plausible answers: show both with the packet, never pick.
- Any look or wording decision not settled above; any sound in the browser (ask first).
- A change needs a file outside the paths above, or a path locked by another arc.

## Budget
M1 and M2: one builder run each, 100k tokens, tool-call target 50, max 2 attempts. M4: 100k. One reviewer pass per builder milestone, about 40k. M1b, M3, M5: orchestrator.
