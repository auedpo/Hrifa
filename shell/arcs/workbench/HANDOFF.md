# HANDOFF: workbench arc fixes-2 (2026-12-02)

For the orchestrator of a fresh session started in `shell/`. Read `shell/WORKFLOW.md`, then this file, then `ARC.md` ("Order" line and `### M6`), then `PROGRESS.md`.

## State
- Committed, not pushed. Last commits: `9882822` (W-140 M10 c), `3e45f6a` (M10 locks released). No locks held; working tree clean except two untracked `MOCK.31edo-*.html` in this folder that are NOT this arc's (leave them).
- Done this arc: M4b (W-138), M10 a/b/c (W-139, W-140), GOVERNANCE-17 (formatter hook follows tool-named package scripts).
- The first fixes arc (`old/ARC.fixes.md`) closed without its end gate: M4d to M4g are ungated. This arc's end gate covers them (`check:workbench`, `check:foundation`, plus `check:hfl` and `check:interval-placement` for the M4b/M10 `ScrubNumber` changes). Ask once, at the arc's end, on the human's yes (GOVERNANCE-14).

## Next
1. **M6**: metronome and count-in during Arranger playback (`ARC.md` `### M6`). Scene playback (`scene/useScenePlayback.ts`, `rollingScheduler.ts`, `scene/ScenePlaybackHost.tsx`) never schedules clicks; only the node-preview path does (`useNodePreview.ts`, `audio/performancePlans.ts`, `audio/sessionPlayer.ts`). Scout the insertion point first (file:line), then a FRESH builder (the last one is spent). Test from Space, not a node preview. Ask before any sound in the browser.
2. Then in order: M7, M8 (confirm its parsing table first: `ARC.md` "M8 parsing scenarios"), M9 (consumer check first), M3, M4, M1b, M2, M5.

## Lessons from this session (keep doing)
- Briefs name literal lint commands: `node_modules\.bin\oxlint.cmd -c oxlint.config.mjs <files>` and `node_modules\.bin\oxfmt.cmd -c oxfmt.config.mjs --check <files>`. `corepack yarn oxlint <files>` lints the whole project (the hook now blocks it), and the hook cannot see file names held in a PowerShell variable.
- New `keydown` listeners go through `listen` from `src/lib/core` (FOUNDATION-3; the pre-commit boundary check refuses raw ones).
- Reviewers twice found untested side paths (helpers that take the element as a parameter; pointercancel / lostpointercapture / unmount). Ask for those in the brief.
- Log MEASURED subagent tokens from the task notification; self-reports ran 30 to 75% low, and a resumed agent re-reads its whole context.
- `collapse.mjs`-style section collapses swallow text without a `###` heading (the "Order" line): carry it in the replacement.

## Open for the human
- Shift and held-wheel feel: "it feels okay for now but will definitely need to be revisited" (`BACKLOG.md`, "Revisit scrubber feel"). Not scheduled.
