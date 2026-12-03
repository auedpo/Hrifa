# PROGRESS: Workbench Horizon 1 (`horizon-1`)

## Status
- Arc: workbench, topic `horizon-1` (`arcs/workbench`); previous arc archived as `old/ARC.fixes-2.md`, `old/PROGRESS.fixes-2.md`, `old/HANDOFF.fixes-2.md`
- Current milestone: M3 (Curated go-to patches — human audit & taste checkpoint)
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
| M2b-2 (2026-12-02) | `ModifierControlField.tsx`, `PropertiesModifiersSection.tsx` loop, guard + render tests; human: "looks fine."; review FAIL -> 4 fixes applied by orchestrator (`data-info` hover wrappers, numeric `ratio` factor, guard scope, `showWhen` fallback) + `W-151` / `ARCHITECTURE.md` / `DIGEST.md` / `docs` recipe | `modifierControls.guard` 2/2, `ModifierControlField` 12/12, `ScenePanels` 26/26; oxfmt/oxlint/typecheck/boundaries clean | builder resumed; reviewed by: antigravity reviewer subagent (Carbon) |

## Shared touches (locks taken)
- `src/lib/audio/`: taken 2026-12-02, released 2026-12-02 after M1a (`f9d7bc3`) + M1b (`5f18d6b`, `W-150`).
- `src/pages/composition-workbench/`: taken 2026-12-02, released 2026-12-02 after M1c (`80ff12d`); re-taken 2026-12-02 (horizon-1 M2a/M2b), held.

## Open questions for human
- M3 patch curation: review the current out-of-the-box patch inventory and tell us which 2–3 go-to patches / default track sound to tune or promote.

## Next action
Commit M2b-2 + `W-151` + `AGENTS.md`, release `src/pages/composition-workbench/` lock, and run M3 patch curation audit with the human.
