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

### M4d: Panels redraw only for their own data: DONE (W-131..W-133 checkpoint af7adf8; W-137 follow-up 66afa7b). Full section kept here because the consumer table is the redraw guard's contract.
- Human 2026-12-01: "each panel subscribes only to the data it shows - this was like one of the first fucking things we addressed". Record: W-39 (chord session), W-41/W-46 (node outputs and state), W-98/W-102 (transport) already use `useSyncExternalStore` stores with selectors; the Desk list (`desk.tsx` `useDesk` React context) and the selection/session never moved, so every data-block change redraws every panel that reads them.
- Evidence (dev build, after M4c): each release still redraws Inspector 19-22, Arranger 22-25, Data-block editor 15-18, Mixer 15-19, Properties 9-18, Outliner 11-14, Node detail 10-65 ms; a Desk drop runs a SECOND full pass (probably the new clip's selection), and a full pass also ran with no save at all (probably drag start or a selection change). Node evaluation and output stores were checked with counters: they do NOT fire on these releases.
- Why (2026-12-01 read): `useDesk()` is one context value rebuilt on every desk change (`desk.tsx:669-716`), so every reader redraws, even action-only ones. The scene session is already an external store, but `useSceneSession()` returns the whole object, so zoom or row-height changes redraw every scene panel. `useSceneEditor()` (7 panels) and `DataBlockOps.project` rebuild on every desk change. Parked dock panels (W-31/W-33: inactive tabs, collapsed dockers, `keepMounted`) stay mounted and redraw too. The data update itself (list, undo step, audio sync, debounced save) is under 1 ms (M4c); the redraw is the cost. No other page imports the desk.
- Consumer table (confirmed by the human 2026-12-01: "okay this looks good", with the Notes editor fix). "Redraw when" is the target:

| Panel or op | Reads today | Redraw when |
|---|---|---|
| Desk (`DeskView`) | list, loading/locked, save error, `ops.project` | list order, a card's block or its user count changes |
| Inspector (`CompositionInspector:176`) | list → open block | the open block changes |
| Data-block editor slot (`DataBlockEditorSlot:19,41`) | list, loading | the open block changes or is deleted |
| Notes editor (`NotesEditor:175,456`) | list (pitch sets), open block, loading/locked | the open block or the LINKED pitch set changes (the one picked, else the first on the desk); the header picker (`NotesEditorHeader:146`) reads the list only while open |
| Rhythm roll, Sequence editor, Notes Properties, Data-block operators | open block's latest, loading/locked | the open block changes |
| Make source node (`DataBlockSourceNode:42`) | list → its block; `ops` | its own block changes |
| Node evaluation runner (`NodeEvaluationRunner:137`) | list → one block | that block changes |
| Data-block menu (open), Import lab chord popover | list, `ops.project` | while open |
| Project menu (`ProjectMenu:162`) | all blocks, on Save | never (read at Save) |
| Send to desk button, Melodicization node | `addDataBlock` | never |
| New data-block popover, menu "new" footer (`DataBlockMenu:252`) | `addBlankDataBlock`, loading/locked | loading/locked changes |
| Arranger | all blocks, scene, rows / zoom, heights, folded bands, selection | a drawn track or clip, zoom, height, folding or selection changes |
| Outliner | all blocks, scenes, rows / selection | tree names, order, structure or selection change |
| Mixer | all blocks, scene / selection | a track's mix fields or selection change |
| Device chain | all blocks, scene / selection | the selected track or selection changes |
| Properties (+ object extras) | selected block, rows, `ops.project` / users-open | the selected item or its users change |
| Objects | all blocks / selection | a library object or selection changes |
| Scene evaluation, editor playhead | all blocks / active scene, selection | the scene's playable content changes |

- Checkpoint decisions (human 2026-12-01): the plan below, "especially the audio sync. that should be its own spot for sure." `useSceneAudioSync` runs today inside the Arranger, Mixer, Device chain and Properties (`ArrangerPanel:157`, `MixerPanel:89`, `DeviceChainPanel:40`, `PropertiesPanel:168`): up to four times per change, and not at all if those panels are closed.
- Budget override (human 2026-12-01: "forget about the fucking budget. I want it done cohesively"): M4d is ONE cohesive change by one builder with no token cap, steps done in order in the same run (resumed if its context runs out), one review and one gate at the end. Measured before and after with temporary M4c timing lines, never committed. Steps:
  - 1. Desk store on `createStore` + `useStoreSelector` (`src/lib/core/store.ts`, `src/lib/core/react.ts`), published in a layout effect so selector readers and `useDesk()` readers never disagree in a frame; hooks `useDeskSelector`, `useDeskBlock(id)`, `useDeskStatus()` (loading/locked), `useDeskActions()` (stable, never redraws); `useDesk()` stays. Move: Inspector, editor slot, Rhythm roll, Sequence editor, Notes Properties, Data-block operators, node evaluation runner, Send to desk, Melodicization, New data-block popover, menu footer.
  - 1b. Split `DataBlockOps` into stable actions and `project`; move Desk, Notes editor (linked pitch set, picker list only while open), Make source node, open menus.
  - 2. Audio sync moves out of the four panels to ONE always-running place above them.
  - 3. Parked panels skip redraws until shown (the store skips the notice for a panel whose dock host is parked; one redraw on show). Not React `<Activity>`: it stops hidden effects, and `keepMounted` modules must keep publishing.
  - 4. Scene panels one per run, biggest first (Arranger, Mixer, then the rest): `useSceneEditor()` split into selectors; scene session read by field.
- Also in scope (human 2026-12-01: "why are we not fixing the second point simultaneously?"): no panel keeps a stale copy of desk or session data (seeded `useState`/`useRef`, `useMemo` missing a dep, effect-copied state, module caches) in any file M4d touches; every one found is fixed and listed in the report. One redraw must always show current data.
- Checkpoint decision (human 2026-12-01, "Yes, all three"): (1) scene playback (`useScenePlayback`, called only from `ArrangerPanel.tsx:263`) moves to its own always-running host beside `SceneAudioSyncHost`, then the Arranger is parked-gated too; Play/Space keep W-128; (2) panel views (`scene/sceneViews.ts`) include every data-block reached through another data-block's references; (3) the open editor redraws exactly once when shown (remove the Rhythm roll effect's second pass).
- Checkpoint decision (human 2026-12-01, "Keep it"): with the Arranger panel closed, Space and header Play still play the scene timeline (playback runs in `scene/ScenePlaybackHost.tsx`, always mounted). Record as a W row amending W-128 at the milestone commit.
- Checkpoint decision (human 2026-12-01): "all of the nodes need to be reworked ... stop messing with them"; then "Keep, but no more". The node edits already made stay; NO further node changes in this arc (the Mixer-node tempo-during-play work is dropped; the earlier "Right away" answer waits for the node rework).
- Checkpoint decision (human 2026-12-01, "Fix both", after measuring with `hrifaRedrawTimings`): selecting a return strip in the Mixer redraws Properties 25 times (60.3 + 98.2 + 23 ms, then 22 commits under 1 ms; 217.5 ms total) and adding an FX to the shown return rebuilds all of Properties once (109.4 ms). Fix: (1) orchestrator writes guard rows from those steps first (Mixer click on a return: Properties exactly 1; FX menu open: Properties 0; add FX: Properties 1); (2) remove the 2 extra heavy and 22 trailing Properties commits on selection, traced with the timing tool, not guessed; (3) split Properties into memoized sections (channel strip, sends, insert list, each insert card) so an FX add redraws only the insert list. Measure the same 3 steps before and after.
- Checkpoint decision (human 2026-12-01, evening): a click on a return strip shows the Scene tab in Properties because returns are not data-blocks ("why have we promoted/demoted to a second class one? Its just a return track"). So M4e (return tracks are tracks) and M4f (Master row) come FIRST; the Properties follow-up runs after them. Also: "the properties panel has sub tabs ... these should all follow the same logic ... considered hidden if the user does not have that sub tab actively showing": each Properties tab becomes its own component that subscribes only to its own data; a tab not showing is not mounted and never redraws. Guard rows (confirmed "Yes, as written", row 1 to 3 re-aimed at a return track after M4e): (1) click a return track's strip in the Mixer: Properties exactly 1 commit, showing that track; (2) open its '+ Insert' menu: Properties 0; (3) add an FX to it: Properties 1, and only the Insert FX list section redraws (existing FX cards 0, channel strip 0: per-section counters); (4) object selected, Scene tab showing, edit that object: Properties 0; (5) Object tab showing, change Master Gain: Properties 0.
- Consumer table confirmed by the human 2026-12-01 ("okay this looks good").
- Follow-up guard (orchestrator, 2026-12-01, after 479e19e): the 5 rows are the test "Properties redraws exactly as the confirmed rows say" in `redrawGuard.page.test.tsx`; per-section counters through `setSectionCommitProbe` / `noteSectionCommit` (`layout/panelProbe.ts`), section ids `channel-strip`, `sends`, `insert-fx`, `insert-fx-card:<slotId>`. Builders never edit the rows. No gate until the arc's end (GOVERNANCE-14).
- Checkpoint decision (human 2026-12-01, after the browser re-measure: strip click Properties 2 redraws / 42.7 ms (was 25 / 217.5), FX add 9.7 ms (was 109.4)): "yes" to a browser trace of the second Properties commit (temporary `TEMP-TRACE` lines, never committed); "yes we can do the recommended guard 3 rows and then add the other items as later backlogs": Mixer rows in the same test, same three actions: strip click Mixer 1 commit and only the two strips whose highlight changes redraw (`mixer-strip:<busId>` counters); '+ Insert' menu open Mixer 1 to 2 commits, other strips 0; FX add Mixer 1, only that return strip redraws. Arranger/Outliner row redraws and the ms targets went to `BACKLOG.md`.
- Checkpoint decision (human 2026-12-01, "ok take option 1"): Mantine's Menu keeps its own commits; Mixer rows 2 and 3 freeze them as ceilings (open at most 6, FX add at most 4 for the Mixer and the return strip); other strips stay 0. Replacing the menu (31 Mantine menus in 23 files) was declined. Second Properties commit traced to Mantine `Select` (label copied into state after a value change); fixed with a controlled `searchValue` on the Engine select.
- Closing re-measure (human 2026-12-01): return strip click Properties 1 redraw / 30.2 ms; Arranger 29.4, Outliner 14.3, Mixer 6.7 ms (selection shows in all three).
- Acceptance: [ ] no stale copies in touched files (report lists each found and fixed); a hidden Mixer, Properties and open editor show an edit made while hidden (test); [ ] audio sync runs once per change from one place, with any panel set open or closed (test); [ ] a parked panel does not redraw on a desk change and shows current data when shown (test); [ ] a send-level release redraws only the Mixer (and the strip's Properties if shown); [ ] a Desk drop redraws only the panels that show the new clip; [ ] the human says it feels instant; [ ] gate passes (deferred: this arc's work is gated at the end of the continuing arc, GOVERNANCE-14)
- Human checkpoint after: yes (the table, then the feel)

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
