# HANDOFF: workbench arc fixes-2, PAUSED (2026-12-02, evening)

For the orchestrator of a fresh session started in `shell/`. Read `shell/WORKFLOW.md`, then this file, then `ARC.md`, then `PROGRESS.md`.

## State
- Paused by the human ("get to a point where we can pause this arc. I have some other things I need to take care of first"). Everything is committed and pushed; no locks held. The two untracked `MOCK.31edo-*.html` here are NOT this arc's (leave them).
- Done and tried by the human: M4b, M10, M6 (metronome, W-142), M7 (Pulse in chevron, W-141), M8 (readout, W-143), M9 (saved loop and play start, W-144), M11 (play start marker, Pause, W-145), W-146 (play start follows selection switch), M12 (subdivision readout, carry, `4/4,5`, W-147), M13 (Enter leaves fields, revert, Space only plays, W-148), M14 (Notes blocks inherit the subdivision, W-149).
- Not yet tried by the human: the M13 follow-up (ratio menu keeps the cursor, operators panel Enter never runs, bad entries revert in Notes Properties / Sequence rows / shared Properties fields). Ask them to try it when the arc resumes.
- The end gate (`check:workbench`, `check:foundation`, `check:hfl`, `check:interval-placement`) has NOT run; it also covers the ungated M4d to M4g work. Ask once, at the arc's end, on the human's yes (GOVERNANCE-14). CI ran on the push: 3510508 was red (6 stale or timing-dependent test files); fixed in "fixes-2: CI green" (see PROGRESS), result of that push in PROGRESS. Possible later improvement (builder): count the Mixer return strip's own renders in the redraw guard instead of panel commits, so Mantine Menu timers cannot move the count.

## Open questions for the human
- Refused Notes Properties edits that are not typos now revert silently (`ARC.md` `### M13`): note or silent?
- Parked rules to say at checkpoints: several clips selected = play start at the earliest (needs clip multi-select); position parsing across meter changes (`BACKLOG.md`); quantized jumps while playing (`BACKLOG.md`); what a Notes block's subdivision should drive in the editor (W-149).

## Next
1. When the human resumes: the M13 follow-up try and the open question above.
2. Then in order: M3 (look decision first), M4 (scenarios first), M1b, M2 (scenarios first), M5.

## Lessons from this arc (keep doing)
- Briefs say: write code only with Edit/Write (a builder wrote a regex through the shell, lost its backslashes, and broke the human's dev server); lint/format file names spelled out on the command line (the hook cannot see names in a PowerShell variable).
- A builder or reviewer stopped by a usage limit keeps its work; resume it with SendMessage and a smaller budget.
- Look changes: human looks first, then review and commit (UI-RULES 7). Examples in questions use a real screen and steps; a question the human's standing rule already answers is not asked.
- Reviewers keep catching: untested side paths, reload windows, held keys (repeats), first paint, float edges, a "proves nothing" test (check a new test fails without the fix).
