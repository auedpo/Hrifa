# PROGRESS: Workbench Horizon 1 (`horizon-1`)

## Status
- Arc: workbench, topic `horizon-1` (`arcs/workbench`); previous arc archived as `old/ARC.fixes-2.md`, `old/PROGRESS.fixes-2.md`, `old/HANDOFF.fixes-2.md`
- Current milestone: Arc close (gates green; awaiting human 30-Second Etude Test)
- State: awaiting human
- No gate until the arc's end, and only on the human's yes (`GOVERNANCE-14`); that gate also covers the ungated `fixes` / `fixes-2` work (`M4d`–`M4g`, `M6`–`M14`).

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Setup (2026-12-02) | Archived `fixes-2` to `old/`; `ARC.md` (rev 2) approved by human | - | Commit `407f75d` |
| C0 (2026-12-02) | Context scan done | - | Locks: empty. Other arcs: `foundation`/`stage`/`structure` closed, `interval-placement` paused M3, `pitch-output` paused, `ratio-rhythm` research. Cross-page `src/lib/audio/` importers: `scale-explorer` (soundfont/ids), `affine-focus`/`interval-placement`/`raga-explorer` (`contextHost`), `harmonic-field-lab` (`reverb`). Worklet tests: `dsp/workletSynthDsp.test.ts`, `workletHost.test.ts`. Next `W-` id: `W-150`. |
| M1a (2026-12-02) | `workletVoiceScheduler.ts` + tests; review PASS (+ `Number.isFinite` guard on `durationSec`) | `workletVoiceScheduler.test.ts` 8/8; oxfmt/oxlint/typecheck clean | builder fresh; reviewed by: antigravity reviewer subagent; commit `f9d7bc3` |
| M1b (2026-12-02) | Migrated `modal`, `waveguide`, `granular` worklets + `W-150`; review PASS | `workletVoiceScheduler` 8/8, `workletSynthDsp` 6/6, `workletHost` 3/3; oxfmt/oxlint/typecheck clean | builder resumed; reviewed by: antigravity reviewer subagent; commit `5f18d6b` |
| M1c (2026-12-02) | Routed scheduled `send:` through `recomputeSendForBus` mute/solo gating + regression tests; review PASS | `audioGraph.test.ts` 8/8; oxfmt/oxlint/typecheck/boundaries clean | builder resumed; reviewed by: antigravity reviewer subagent; commit `80ff12d` |
| M2 scenarios (2026-12-02) | Scenario table + consumer check confirmed | - | human: "1 - a", "2 - neutral", "small files and split all, including builtins" |
| M2a (2026-12-02) | Split all 8 modifiers into `scene/modifiers/defs/*.ts` + 5 `docs/modifiers/*.md` pages; review FAIL -> 3 fixes applied by orchestrator (`~r` split provenance, neutral `Transpose` bounds bypass, `Scale Time` `grouping` cleanup) | `defs.test.ts` 15/15, `modifiers.scenarios.test.ts` 49/49, `docs.test.ts` 9/9; oxfmt/oxlint/typecheck/boundaries clean | builder fresh; reviewed by: antigravity reviewer subagent (Carbon); commits `b9b285c`, `11e73f7` |
| M2b decisions (2026-12-02) | Adopted `_Ideas/Workbench-Modifier-Controls-Handoff.md`; Harmonize `Step = 1`, shared `PERIOD_CONTROLS` | - | human: "1 - recommended", "2 - ... A" |
| M2b-1 (2026-12-02) | `ModifierControl` required on `ModifierDef`; `controls` on all 8 `defs/*.ts`; `controls.test.ts` + `docs.test.ts` label check; review PASS (+ `harmonize` `Step` help reworded) | `controls.test.ts` 10/10, `docs.test.ts` 9/9, `defs.test.ts` 15/15; oxfmt/oxlint/typecheck/boundaries clean | builder fresh; reviewed by: antigravity reviewer subagent (Carbon); commit `b77c54a` |
| M2b-2 (2026-12-02) | `ModifierControlField.tsx`, `PropertiesModifiersSection.tsx` loop, guard + render tests; human: "looks fine."; review FAIL -> 4 fixes applied by orchestrator (`data-info` hover wrappers, numeric `ratio` factor, guard scope, `showWhen` fallback) + `W-151` / `ARCHITECTURE.md` / `DIGEST.md` / `docs` recipe | `modifierControls.guard` 2/2, `ModifierControlField` 12/12, `ScenePanels` 26/26; oxfmt/oxlint/typecheck/boundaries clean | builder resumed; reviewed by: antigravity reviewer subagent (Carbon); commit `e581f05` |
| M3 (2026-12-02) | Curated microtonal defaults (`createDefaultSubtractivePatch` on new tracks, Modal Acoustic String + `0.015s` attack, Waveguide `stiffness: 0`, Csound zero starting vib/detune) + `W-152`; review FAIL -> 4 fixes applied by orchestrator (`sceneTypes.test.ts`, Subtractive `ScrubNumber` `defaultValue`s, `modalDsp` + `attackSec` fallback) | `audioSchema` 4/4, `workletSynthDsp` 7/7, `trackOps` 24/24, `sceneTypes` 18/18, `m2a.inspectorParity` 3/3; oxfmt/oxlint/typecheck/boundaries clean | builder fresh (Neon); reviewed by: antigravity reviewer subagent (Carbon); commit `c2dd640` |
| Arc close gates (2026-12-02) | Both arc-end gates passed on human's yes (`GOVERNANCE-14`); receipts written to `RECEIPTS.md` (`e3b0c44298fc1c14`) | `corepack yarn check:foundation`: 26/26 files, 982/982 tests; `corepack yarn check:workbench`: 247/247 files, 3060 passed, 1 skipped; typecheck/boundaries/format/lint/stylelint clean | Covers carried-over `fixes`/`fixes-2` commits too; awaiting human 30-Second Etude Test |

## Shared touches (locks taken)
- `src/lib/audio/`: taken 2026-12-02, released 2026-12-02 after M1a (`f9d7bc3`) + M1b (`5f18d6b`, `W-150`); re-taken and released 2026-12-02 after M3 (`c2dd640`, `W-152`).
- `src/pages/composition-workbench/`: taken 2026-12-02, released 2026-12-02 after M1c (`80ff12d`); re-taken and released 2026-12-02 after M2a (`11e73f7`) + M2b (`b77c54a`, `e581f05`, `W-151`); re-taken and released 2026-12-02 after M3 (`c2dd640`, `W-152`).

## Open questions for human
- Run the 30-Second Etude Test in your browser and let us know if anything feels off (or confirm to close Horizon 1).

## Next action
Await human feedback from the 30-Second Etude Test to tick the final box and close `horizon-1`.
