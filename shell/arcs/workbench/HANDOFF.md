# HANDOFF: workbench arc fixes-2 (2026-12-02, morning)

For the orchestrator of a fresh session started in `shell/`. Read `shell/WORKFLOW.md`, then this file, then `ARC.md`, then `PROGRESS.md`.

## State
- Committed, not pushed. M6 (W-142), M7 (W-141), M8 (W-143), M9 (W-144) were built overnight at the human's request ("attempt to complete steps M6 - M9 on your own while I go to bed. I will review them all in the am"), each reviewed and committed. No locks held. The two untracked `MOCK.31edo-*.html` here are NOT this arc's (leave them).
- All four wait at their human checkpoint (M6 listen; M7 look; M8 and M9 try). Ask before any sound in the browser.
- The end gate (`check:workbench`, `check:foundation`, `check:hfl`, `check:interval-placement`) also covers the ungated M4d to M4g work. Ask once, at the arc's end, on the human's yes (GOVERNANCE-14).

## Overnight choices the human has not confirmed
- M7: a single Stop click while stopped does nothing (only a double-click goes to bar 1).
- M8: the parsing table's "recommended" choices (`3.5` refused; `90` = seconds; `1:30:5` = 5 ms); the bars box is 11ch and may clip `100.12.959`.
- M9: loop and playhead stored in their own key, not with tempo in `compositionSettings` (why: W-144); opening a project with "also restore the transport" off still replaces the loop and playhead.

## Next
1. Fix what the human reports on M6 to M9.
2. Then in order: M3 (look decision first), M4 (scenarios first), M1b, M2 (scenarios first), M5.

## Lessons (keep doing)
- Briefs name literal lint commands with the file names spelled out: `node_modules\.bin\oxlint.cmd -c oxlint.config.mjs <files>`; the formatter hook cannot see names held in a PowerShell variable and blocks the run.
- A builder stopped by a usage limit keeps its edits on disk; resume it with SendMessage and a fresh, smaller budget instead of a new builder.
- Reviewers keep finding untested side paths (reload windows, first paint, float edges): ask for them in the brief.
- Log MEASURED subagent tokens from the task notification.
