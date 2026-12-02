# PROGRESS: Workbench Horizon 1 (`horizon-1`)

## Status
- Arc: workbench, topic `horizon-1` (`arcs/workbench`); previous arc archived as `old/ARC.fixes-2.md`, `old/PROGRESS.fixes-2.md`, `old/HANDOFF.fixes-2.md`
- Current milestone: M2a (Contrapuntal clip modifiers — scenarios + consumer check)
- State: awaiting human
- No gate until the arc's end, and only on the human's yes (`GOVERNANCE-14`); that gate also covers the ungated `fixes` / `fixes-2` work (`M4d`–`M4g`, `M6`–`M14`).

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Setup (2026-12-02) | Archived `fixes-2` to `old/`; `ARC.md` (rev 2) approved by human | - | Commit `407f75d` |
| C0 (2026-12-02) | Context scan done | - | Locks: empty. Other arcs: `foundation`/`stage`/`structure` closed, `interval-placement` paused M3, `pitch-output` paused, `ratio-rhythm` research. Cross-page `src/lib/audio/` importers: `scale-explorer` (soundfont/ids), `affine-focus`/`interval-placement`/`raga-explorer` (`contextHost`), `harmonic-field-lab` (`reverb`). Worklet tests: `dsp/workletSynthDsp.test.ts`, `workletHost.test.ts`. Next `W-` id: `W-150`. |
| M1a (2026-12-02) | `workletVoiceScheduler.ts` + tests; review PASS (+ `Number.isFinite` guard on `durationSec`) | `workletVoiceScheduler.test.ts` 8/8; oxfmt/oxlint/typecheck clean | builder fresh; reviewed by: antigravity reviewer subagent; commit `f9d7bc3` |
| M1b (2026-12-02) | Migrated `modal`, `waveguide`, `granular` worklets + `W-150`; review PASS | `workletVoiceScheduler` 8/8, `workletSynthDsp` 6/6, `workletHost` 3/3; oxfmt/oxlint/typecheck clean | builder resumed; reviewed by: antigravity reviewer subagent; commit `5f18d6b` |
| M1c (2026-12-02) | Routed scheduled `send:` through `recomputeSendForBus` mute/solo gating + regression tests; review PASS | `audioGraph.test.ts` 8/8; oxfmt/oxlint/typecheck/boundaries clean | builder resumed; reviewed by: antigravity reviewer subagent |

## Shared touches (locks taken)
- `src/lib/audio/`: taken 2026-12-02, released 2026-12-02 after M1a (`f9d7bc3`) + M1b (`5f18d6b`, `W-150`).
- `src/pages/composition-workbench/`: taken 2026-12-02 (horizon-1 M1c: scheduled-send mute/solo gating in `audioGraph.ts`), held.

## Open questions for human
- Confirm the M2 scenario table (parameter shapes, units, stack-order cases) and consumer check table before starting M2a builder.

## Next action
Await human confirmation of M2 scenarios & consumer check, then take `src/pages/composition-workbench/` lock and run M2a builder.
