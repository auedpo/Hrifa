# PROGRESS: Workbench Horizon 1 (`horizon-1`)

## Status
- Arc: workbench, topic `horizon-1` (`arcs/workbench`); previous arc archived as `old/ARC.fixes-2.md`, `old/PROGRESS.fixes-2.md`, `old/HANDOFF.fixes-2.md`
- Current milestone: M1c (Scheduled-send mute/solo gating in `audioGraph.ts`)
- State: building
- No gate until the arc's end, and only on the human's yes (`GOVERNANCE-14`); that gate also covers the ungated `fixes` / `fixes-2` work (`M4d`–`M4g`, `M6`–`M14`).

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Setup (2026-12-02) | Archived `fixes-2` to `old/`; `ARC.md` (rev 2) approved by human | - | Commit `407f75d` |
| C0 (2026-12-02) | Context scan done | - | Locks: empty. Other arcs: `foundation`/`stage`/`structure` closed, `interval-placement` paused M3, `pitch-output` paused, `ratio-rhythm` research. Cross-page `src/lib/audio/` importers: `scale-explorer` (soundfont/ids), `affine-focus`/`interval-placement`/`raga-explorer` (`contextHost`), `harmonic-field-lab` (`reverb`). Worklet tests: `dsp/workletSynthDsp.test.ts`, `workletHost.test.ts`. Next `W-` id: `W-150`. |
| M1a (2026-12-02) | `workletVoiceScheduler.ts` + tests; review PASS (+ `Number.isFinite` guard on `durationSec`) | `workletVoiceScheduler.test.ts` 8/8; oxfmt/oxlint/typecheck clean | builder fresh; reviewed by: antigravity reviewer subagent; commit `f9d7bc3` |
| M1b (2026-12-02) | Migrated `modal`, `waveguide`, `granular` worklets + `W-150`; review PASS | `workletVoiceScheduler` 8/8, `workletSynthDsp` 6/6, `workletHost` 3/3; oxfmt/oxlint/typecheck clean | builder resumed; reviewed by: antigravity reviewer subagent |

## Shared touches (locks taken)
- `src/lib/audio/`: taken 2026-12-02 (horizon-1 M1a/M1b: shared `WorkletVoiceScheduler` + synth worklet migration), held.

## Open questions for human
- None.

## Next action
Release `src/lib/audio/` lock, take `src/pages/composition-workbench/` lock, and run M1c builder (`audioGraph.ts` scheduled-send mute/solo gating + regression test).
