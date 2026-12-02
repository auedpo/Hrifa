# HANDOFF: workbench fixes arc, M4d (2026-12-01, evening)

For the orchestrator of a fresh session started in `shell/`. Read `shell/WORKFLOW.md`, then `ARC.md` section "### M4d" and `PROGRESS.md` here. Delete this file at the M4d close commit.

## State
- M4d (panels redraw only for their own data) is BUILT and committed as a checkpoint (see `PROGRESS.md` Log). Gates passed before the checkpoint: `check:workbench` 227 files, 2809 passed, 1 skipped; `check:foundation` 25 files, 971 passed.
- Enforcement in place (W-131): `src/pages/composition-workbench/redrawGuard.page.test.tsx` (real page, a counter on every panel and node kind, tables of allowed redraws), `workbenchPanel()` brand type, `.githooks/pre-commit` runs the guard, `scripts/check-boundaries.mjs` `[whole-read]` rule.
- Measuring tool: in the dev build console, `hrifaRedrawTimings(true)` logs each action's panel redraws with M/u per commit and ms (`layout/redrawTimings.ts`, `layout/panelProbe.ts`).
- NEXT (changed 2026-12-01 evening): M4e (return tracks are tracks) and M4f (Master row) come first, see ARC.md; the Properties follow-up below runs after them, with the 5 guard rows in ARC.md M4d (evening decision), rows 1 to 3 aimed at a return track.
- THEN: the human's "Fix both" decision (ARC.md M4d, last checkpoint decision): Properties redraws 25x on selecting a return strip (217 ms) and rebuilds whole (109 ms) on adding an FX. Order: (1) YOU write the guard rows first (a click on a return strip in the Mixer: Properties exactly 1 commit; FX menu open: Properties 0; add FX: Properties 1), save a copy of the guard, diff it after any builder; (2) trace the 2 extra heavy + 22 tiny commits with the timing tool (nested Profilers inside Properties, temporarily, or a jsdom test with user-event clicking the Mixer strip); jsdom has no layout/animation, so the tiny trailing commits may only show in the browser: ask the human to run the tool; (3) one builder, fixed target: memoized Properties sections (channel strip, sends, insert list, each insert card). Then ask the human to measure the same 3 steps.
- Locks held (`arcs/LOCKS.md`): the workbench folder, the entry file, `src/lib/core/react.ts`, `src/components/PianoRoll/`, `.githooks/pre-commit` + `scripts/check-boundaries.mjs`. Release at the M4d close commit.
- After M4d: M4b, M1b, M2, M3, M4, M5 (ARC.md). M1's Bitwig import test is still pending from the human.

## Hard rules from this session (the human was furious at each)
- NO node work: "all of the nodes need to be reworked ... stop messing with them"; edits already made stay ("Keep, but no more"). The Mixer node has no role (the Arranger replaced it); never work on it.
- Guards, not docs: enforce with failing tests/types/hooks. YOU write guard expectations from the confirmed table; a builder may never widen them (STOP and report the displayed value instead). Diff the guard after every builder.
- Every builder brief requires the page tests (`*.page.test.tsx`), and never forbids the file where the fix lives.
- Sound and look decisions go to the human, never to a builder or reviewer.
- Measure with the tool; never say "should feel faster".
- Cost: M4d used about 2.2M agent tokens (about 20% of the weekly limit), mostly rework from my briefs. Builders run on Sonnet (`.claude/agents/builder.md`). Keep runs few and targeted.
- Still to record in `shell/ARCHITECTURE.md` "Who consumes what" (shared doc): the workbench reads the dock's `data-parked` mark (`panelParking.ts`, `PanelParkGate.tsx`).
