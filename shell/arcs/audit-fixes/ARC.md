# ARC: Audit fixes (`arcs/audit-fixes/`)

## Goal
Fix the 17 findings of the 2026-11-30 adversarial audit of the 11-28..11-30 commits (foundation, DAW hardening, audio Arc 2, ergonomics Arc A, workbench Arc B, theme/icon/font commits). Human instruction (2026-11-30): "knock these out, 1 - 17". This instruction is taken as the arc's approval (rule 16); the decisions below are orchestrator defaults the human can overturn at the closing checkpoint.

## Parameters
- Branch: `audit-fixes` in worktree `.claude/worktrees/audit-fixes` (branched from local `main` 74f3140). Nothing lands on `main` until the human merges.
- DECISIONS prefix: `AUDITFIXES`.
- Owned paths: `arcs/audit-fixes/`.
- Shared paths (locked, see `arcs/LOCKS.md` on this branch): `src/pages/composition-workbench/` (owned by `arcs/workbench`, Arc B paused at its M6 checkpoint: human to confirm the overlap), `src/lib/audio/`, `src/pages/harmonic-field-lab/audio/`, `scripts/check-boundaries.mjs`, `src/lib/core/boundaries.test.ts`, `public/`, `arcs/foundation/`, `arcs/workbench/` docs.
- Check command: `corepack yarn check:workbench && corepack yarn check:foundation` (no new `check:audit-fixes` script: the fixes live inside those two gates' scopes; HFL engine change gets its own targeted test).

## Orchestrator decisions (defaults; human may overturn)
- D1 (#3): exactly one playback owner. Panels (Arranger, Outliner) no longer each register a toggle; one registration, panels call the shared transport.
  - Checkpoint decision (human, 2026-11-30): "i DO NOT want a play button on outliner" / "the only play button for the arranger should be in the upper bar". The Outliner Play button and its playback hook are removed; the header transport is the only Play.
- D2 (#4): header Play is disabled with the refusal as its hover text when nothing can play (UI-RULES: a disabled control states its reason). The removed "Play selected node" header button is NOT restored without the human.
- D3 (#5): restore a fallback interval that ticks until the worker's first tick. `livePlan` keeps the old plan only while evaluation is pending; a settled null plan clears it.
- D4 (#6): each voice warm-up gets a timeout (8 s); Play proceeds after it, with a console warning naming the voice.
- D5 (#7): enforce W-121 "one level, no chains" in ops and in `validateObjectData`.
- D6 (#8): HFL engine moves onto the shared context if it never closes it or needs special options; otherwise an allowlist row with an `AUDITFIXES` id plus a BACKLOG item.
- D7 (#10): file ceilings = exact current size; allowlists carry a max count; DECISIONS ids must exist; keydown listeners get a count ratchet; shrink/stale = printed warning, not failure (a failure would force every arc to lock `check-boundaries.mjs`).
- Deferred to human: #12 KeysPanel 14x14 legend glyphs (look change, human-first rule).

## Milestones
- M1 (#2) PropertiesPanel formatting restored by hand (orchestrator).
- M2 (#1) Rhythm resize round-trip (builder).
- M3 (#5, #6) Playback robustness: worker cold-boot, livePlan, warm timeout (builder).
- M4 (#7) Alias chain enforcement (builder).
- M5 (#8, #10) Boundary script holes and real ratchets (builder).
- M6 (#9) Per-frame setState to DOM refs in MistStage, MixerNode, MelodicizationNode (builder).
- M7 (#13, #14) Third-party notices: Airwindows MIT, font OFL, Csound LGPL (builder).
- M8 (#3, #4) One playback owner + Play refusal hint (builder, after M3).
- M9 (#11, #12 docs, #15, #16, #17) Doc corrections and missing DECISIONS rows (orchestrator).
- M10 Reviewer pass over the whole diff, final ceilings, gate, commit. Human checkpoint after.

## Stop-and-ask conditions
- A fix needs a behavior choice not covered by D1..D7.
- Gate red from files outside this arc's locked paths.
