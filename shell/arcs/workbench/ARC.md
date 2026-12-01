# ARC: Workbench fixes: WAV export, rhythm edits, scene messages, Shift+Space (`arcs/workbench`, topic `fixes`)

Rules: `shell/WORKFLOW.md`. Status: APPROVED by the human 2026-12-01 ("Approve as is"), with the M4 checkpoint decision below and the new M4a.

## Goal
Fix the backlog items that can give wrong results or fail silently, chosen by the human on 2026-12-01 ("lets do 1 - 3. That wave export is especially important"): a WAV export that is always a valid file and never clips silently; rhythm data edits that keep every hit, rest and tie; scene playback that says when it cannot start; plus Shift+Space for an open data-block and honest labels for two invented synth shapes.

## Parameters
- Owned paths: `arcs/workbench/`.
- Shared paths (lock rows, taken per milestone): `src/lib/audio/wavEncoder.ts` (+ test, + the `src/lib/audio/index.ts` export line; foundation arc closed, so lock them like any shared path), `audio/offlineBounce.test.ts` (24-bit header size), `src/pages/composition-workbench/` (no active arc; human OK with this arc's approval): `audio/offlineBounce.ts`, `components/ExportWavModal.tsx`, `rhythmPacketEdits.ts`, `scene/useScenePlayback.ts`, `components/TransportBar.tsx`, `components/ArrangerPanel.test.tsx`, `CompositionWorkbench.page.tsx` (entry file, standing shared path), `components/DeskView.tsx`, `previewRegistry.tsx`, `components/WorkletSynthPatchControls.tsx`, and their tests.
- Check command: `corepack yarn check:workbench`; M1 also runs `corepack yarn check:foundation` (it covers `src/lib/audio`). No `package.json` change, so no Setup step.
- Do not touch the uncommitted `DataBlockMenu.*` / `dataBlockMenuModel.ts` edits in the checkout (other work); commit path-scoped only.

## Non-goals
- No new export formats (no RF64, no mono export option, no MP3/FLAC); no change to what the bounce renders.
- No header "Play selected node" button (human 2026-12-01: "I like shift space", W-126).
- No new synth shapes or ratios: M5 only relabels.

## Milestones

### C0: Context scan (orchestrator)
- Read the other arcs' Status, `arcs/LOCKS.md`, and `DECISIONS.md` by grep: W-117, W-119, W-122, AUDITFIXES-6, W-126. Note who imports `wavEncoder` (only `offlineBounce.ts` today) and `rhythmPacketEdits`.
- Acceptance: [ ] `PROGRESS.md` notes the scan result
- Human checkpoint after: no

### M1: WAV encoder correctness (builder)
- Facts (2026-12-01 read of `src/lib/audio/wavEncoder.ts`): always a 44-byte header with format 1; no pad byte after odd-sized data; the RIFF and data sizes are `setUint32` with no guard, so a file over 4 GB writes a wrapped (corrupt) size; samples over full scale are clamped with no count, so with Normalize off a loud mix clips silently. The app's bounce is always stereo (`offlineBounce.ts:359-364`), so the pad byte only matters for mono callers.
- Do: (a) pad byte when the data size is odd (counted in the RIFF size, not the data size); (b) 24-bit (and any count above 2 channels) written as `WAVE_FORMAT_EXTENSIBLE` (fmt size 40, valid bits, channel mask, PCM sub-format GUID); 16-bit stereo stays format 1; (c) refuse over 4 GB with a clear error, before allocating; (d) count clipped samples: a new `encodeWavPcmReport(...)` returns `{ buffer, clippedSamples, peak }` and `encodeWavPcm` stays a thin wrapper (its signature unchanged).
- Tests (`wavEncoder.test.ts`): byteRate, blockAlign, the EXTENSIBLE fields, negative 24-bit packing (-1 gives `0x800001`, -1/2^23 gives `0xFFFFFF`), the pad byte for 24-bit mono with an odd frame count, the 4 GB refusal (by size math, no huge buffer), the clip count with Normalize off, dither on for 16-bit and off for 24-bit, and identical output for 16-bit stereo before and after (format 1 kept).
- Acceptance:
  - [x] the tests above pass; `check:workbench` and `check:foundation` pass (2026-12-01, receipts `2a28849ce9105adb`)
  - [ ] the human imports a 16-bit and a 24-bit export into Bitwig (and one other player of their choice) and both open and sound right
- Human checkpoint after: yes (the import test)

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
- Acceptance: [ ] the human has looked; [ ] a test shows a start error to the user; [ ] gate passes
- Human checkpoint after: yes (look)

### M4: Shift+Space plays the open data-block (builder, scenarios first)
- Today (2026-12-01): Shift+Space (`TransportBar.tsx:244-257`) plays the selected NODE's registered preview; while a data-block is open no node is selected (`CompositionWorkbench.page.tsx:214-216`), so Shift+Space does nothing but stop. A data-block audition exists in `DeskView.tsx` (`audition(dataBlock)`, preview id `desk`).
- Rule to confirm: with a data-block open, Shift+Space plays it the way the Desk auditions it (and stops it on the second press); with a node selected, unchanged. Scenarios table (which data-block kinds play, what plays with nothing selected) confirmed before the build.
- Checkpoint decisions (human 2026-12-01): yes, Shift+Space plays the open data-block, "and the preview sound for it and for preview from the desk should be via the selected track. if no track is selected or the track has no means to make audio it should be a soft triangle wave." So M4 also changes the Desk audition's sound source (selected track's instrument, else a soft triangle fallback). The scenarios table must cover: track selected with an instrument / track selected without one / no track selected, for both Shift+Space and the Desk audition.
- Acceptance: [ ] confirmed table; [ ] page test: open a data-block, Shift+Space starts its preview, again stops; [ ] a test that the preview uses the selected track's sound and falls back to the triangle; [ ] gate passes
- Human checkpoint after: yes (try it; ask before any sound in the browser)

### M4a: Space ALWAYS plays and stops (bug; next after M1, before M1b)
- Rule (human 2026-12-01): "SPACEBAR SHOULD ALWAYS PLAY AND STOP PLAYBACK. IM SICK OF CLICKING ON SOMETHING AND THEN HAVING SPACEBAR NOT WORK. i CLICK TO EDIT A SEND LEVEL IN THE MIXER, SPACEBAR BROKEN." Also: "something about clicking on a node result or data block really fucks up the spacebar function and breaks the playback on arranger." Recorded in `UI-RULES.md` (ScrubNumber line).
- Cause found for the Mixer case (2026-12-01): the send level is a `ScrubNumber` (`MixerNode.tsx:734-749`, `role="spinbutton"`); `shouldYieldSpaceToControl` (`inputScope.ts`) yields Space to any focused `[role="spinbutton"]` because the old UI-RULES let Space open ScrubNumber text entry. Also yields on any open menu or dialog (`hasOpenOverlay`) and `[role="combobox"]`. Node-result / data-block case (scout 2026-12-01, not reproduced; the human then saw Space work in a NEW project, so it may be project state): (1) `engine.playing` is "any live session" (`audio/sessionPlayer.ts:94-95`), so a stuck or silent looping preview (node Play, chord audition, data-block preview) makes every Space take the stop branch (`TransportBar.tsx:238`) and the Arranger never starts; (2) `router.ts:112` skips events already `defaultPrevented`, and `CompositionCanvas.tsx:214-215` prevents Space on a focused cable with no yield role; (3) `hasOpenOverlay` (`lib/commands/typing.ts:45`) counts hidden `[role=dialog]` too, e.g. a `DataBlockMenu` popover left open in a parked panel; the dock's visibility-aware check (`Stage/dock/keyMap.ts:156-172`) disagrees; (4) unverified capture-phase key listeners: `chordInput/ChordSessionProvider.tsx:51`, `mixerDrag.ts`, `VuGainPill.tsx:130`. Also a silent scene refusal (`TransportBar.tsx:242`, M3) looks the same from the outside. Human check pending: does the header Play work in the broken project?
- Fix: Space plays/stops from every focused control (ScrubNumber, PositionScrub, buttons, rows, canvases, Outliner items, Mixer). The ONLY exception: a field already in text entry (a text cursor in an input/textarea/contenteditable), where Space types. ScrubNumber and PositionScrub stop opening text entry on Space (Enter and click still do). Same rule for Shift+Space.
- Acceptance: [ ] a test per control kind (focused ScrubNumber in the Mixer, PositionScrub, a button, an Outliner node result, a data-block row): focus it, press Space, transport toggles; [ ] Space in a text field still types; [ ] the node-result/data-block cause named and covered; [ ] gate passes
- Human checkpoint after: yes (try it)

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
