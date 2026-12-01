# HANDOFF: workbench fixes arc (2026-12-01, after M4c)

For the orchestrator of a fresh session started in `shell/` (so `builder`, `reviewer` and `scout` exist; if one is "not found", stop and tell the human). Read `shell/WORKFLOW.md`, then `ARC.md` and `PROGRESS.md` here. Delete this file at the next milestone commit.

## State
- Done and committed: M1 WAV encoder (e231231), M4a Space always plays/stops (91eef9a, human: "works now"), M4c release lag (see `PROGRESS.md` for its commit). Nothing pushed: `main` is ahead of `origin/main`.
- Waiting on the human: M1's Bitwig import test (a 16-bit and a 24-bit export).
- Next: **M4d** (panels redraw only for their own data). The human agreed to the plan on 2026-12-01 ("ok"). Start with step 1, the consumer table, and get it confirmed before any builder run.
- After M4d, the remaining order is M4b (Ctrl+click opens number fields), M1b, M2, M3, M4, M5.
- `arcs/LOCKS.md`: empty after the M4c commit. Take M4d's locks per step.

## Lessons from this session (the human was angry at each)
- A red gate is mine until a rerun with my change in place proves otherwise. Never cite "not my files" first. Never name a cause before reading the failing test (memory `red-gate-is-mine`).
- Gates stay LOCAL, never on the VM ("okay bucko run them locally again"). Under load (Bitwig or Reaper open), page tests time out. Rerun the failing files with `VITEST_MAX_WORKERS=3` and report the numbers.
- Hold every gate until the human has tried the fix in their real project. One M4a gate was wasted by starting it early.
- Measure before fixing performance. The debug build is about 5x slower than the real one; compare before and after in the same build. To measure the real build: `npx vite build --outDir <scratch>`, stop the dev server on 5174, `npx vite preview --outDir <scratch> --host 127.0.0.1 --port 5174 --strictPort`, then restore the dev server (Node 24, detached). Ask the human first.
- Temporary timing lines must never be committed. The boundary check fails on raw `requestAnimationFrame` and raw `keydown`. Use `listen` from `src/lib/core`.
