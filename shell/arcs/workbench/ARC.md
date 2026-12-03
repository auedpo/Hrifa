# ARC: Workbench Horizon 1 — Audio Engine Tightening, Contrapuntal Modifiers & Patch Curation (`arcs/workbench`, topic `horizon-1`)

Rules: `shell/WORKFLOW.md`. Status: **APPROVED by human 2026-12-02**. Source handoff: `_Ideas/Workbench-Horizon1-Tightening-And-Modifiers-Handoff.md`. Previous arc archived as `old/ARC.fixes-2.md`, `old/PROGRESS.fixes-2.md`, `old/HANDOFF.fixes-2.md`.

## Goal
Tighten the Composition Workbench core composing and transform loop (Horizon 1 of the 3-Horizon Roadmap): eliminate worklet timing jitter, audio-thread allocations, `cancelFuture` voice-killing, and scheduled-send mute/solo bleed; add the 5 contrapuntal non-destructive clip modifiers (Option A) with Properties controls; and curate 2–3 immediately musical microtonal-friendly default patches.

## Carried over (say it at every checkpoint)
- Previous `fixes` / `fixes-2` work (`M4d`–`M4g`, `M6`–`M14`) was committed ungated (`GOVERNANCE-14`). This arc's `Arc close` gate covers that work once, on the human's yes. If the gate turns red on carried-over `fixes`/`fixes-2` files outside this arc's changes, **stop and ask** the human before fixing (per rule 14).
- Remaining paused `fixes-2` milestones (`M3`, `M4`, `M1b`, `M2`, `M5`) stay archived in `old/ARC.fixes-2.md` and `old/HANDOFF.fixes-2.md`.

## Parameters
- Owned paths: `arcs/workbench/`.
- Shared paths it may touch (lock rows taken per milestone in `arcs/LOCKS.md`, released only after path-scoped commit):
  - `src/lib/audio/` (shared across pages: worklets in M1a/M1b, presets/schema in M3)
  - `src/pages/composition-workbench/` (audio graph in M1c, modifiers in M2a/M2b, instrument registry in M3)
- File-size caps (`GOVERNANCE-15`): `audioGraph.ts` is ~39.1 KiB (under 1 KiB headroom below the 40 KiB cap) and `noteTransforms.ts` is ~61.6 KiB (at most 1 KiB growth per commit). Put new helpers in new modules (e.g. under `scene/modifiers/` or `audio/`), never bloating near-cap files.
- Check command (arc close only, on human's yes, `GOVERNANCE-14`): `corepack yarn check:workbench` + `corepack yarn check:foundation`. No `package.json` change.
- Tests while building (`shell/CLAUDE.md` hard rule): run ONLY the named test file(s) for each milestone via `corepack yarn vitest <file>` (never pass `audioGraph.ts`, `noteTransforms.ts`, or barrels to `check:fast` / `vitest related`). Check format/lint by named changed files (`oxfmt -c oxfmt.config.mjs --check <files>`, `oxlint -c oxlint.config.mjs <files>`) plus `corepack yarn typecheck`.
- `DECISIONS.md` prefix: `W` (existing workbench prefix).
- Concurrency: same checkout and branch; re-read `arcs/LOCKS.md` after writing any lock row; path-scoped `git add -- <paths>` and `git commit -- <paths>` only (never `git add -A` or bare `git commit`; on `index.lock` error retry, never delete it); release lock rows only after commit; every commit ends with `Agent: <tool>`.

## Preconditions
- `check:workbench` and `check:foundation` exist in `package.json`; `arcs/LOCKS.md` has no conflicting locks.

## Non-goals
- No Horizon 2/3 work (no `base + offset` parameter layer, no `synth:*` in `ChannelParamPath`, no `NoteExpressionChannels` wiring, no automation UI or `curveAutomation.ts` expansion, no modulators/`curve` packets).
- No orphan backend code; no node work (`components/*Node.tsx` or node registries); no cleanup edits (`Legato`, `Quantize`, `Equal *`) as modifiers; never play audio without asking.

## Milestones

Checkbox rule (`GOVERNANCE-8` / `GOVERNANCE-13`): tick `[x]` only when the same `PROGRESS.md` log line records the command and pass/fail counts (or quotes the human's answer); arc-end ticks also require a passing receipt in `arcs/workbench/RECEIPTS.md`.

### C0: Context scan: DONE (2026-12-02)
- Recorded in `PROGRESS.md`: no locks, no conflicting arcs, cross-page importers mapped, next decision ID `W-150`.

### M1a: Shared `WorkletVoiceScheduler`: DONE (2026-12-02)
- `src/lib/audio/worklets/workletVoiceScheduler.ts` + `workletVoiceScheduler.test.ts` (8/8 pass; reviewed PASS).

### M1b: Migrate synth worklets to `WorkletVoiceScheduler`: DONE (W-150; 2026-12-02)
- `modal`, `waveguide`, `granular` worklets migrated (`workletVoiceScheduler` 8/8, `workletSynthDsp` 6/6, `workletHost` 3/3; reviewed PASS). Ear check covered by Arc close 30-Second Etude Test.

### M1c: Scheduled-send mute/solo gating in `audioGraph.ts`: DONE (2026-12-02)
- `audioGraph.ts` + `audioGraph.test.ts` (8/8 pass, under 40 KiB, `curveAutomation.ts` untouched; reviewed PASS).

### M2a: Contrapuntal clip modifiers — definitions, math & scenario tests: DONE (2026-12-02)
- All 8 modifiers split into `scene/modifiers/defs/*.ts` (`melodicize`, `snap-to-pitch-set`, `harmonize`, `transpose`, `invert`, `scale-time`, `rotate`, `reverse`) + thin `builtins.ts`; decisions `1A` (scaled cycle length in `whole` mode) & `2A` (neutral defaults); `defs.test.ts` 15/15, `modifiers.scenarios.test.ts` 49/49, `docs.test.ts` 9/9; 3 review fixes applied (`~r` split-piece provenance, neutral `Transpose` bounds bypass, `Scale Time` `grouping` cleanup).

### M2b: Declared modifier controls (`_Ideas/Workbench-Modifier-Controls-Handoff.md`)
- Checkpoint decisions (confirmed by human 2026-12-02):
  - **Harmonize `Step` default:** `1` (matches existing `defaults()`).
  - **Repeat & Period controls:** declared as ordinary `ModifierControl` items via a shared `PERIOD_CONTROLS` constant in `defs/pitchInput.ts` used by `Snap to Pitch Set` and `Harmonize` (zero special-case `'period' in params` branches left in the panel).
- Scope (`_Ideas/Workbench-Modifier-Controls-Handoff.md`): replace per-type panel branches with required `ModifierDef.controls: readonly ModifierControl[]` so every modifier declares its own controls as plain data alongside `defaults()` and `validateParams`.
- Consumer check (`ModifierDef` readers; `ModifierInstance` stored data `{ id, type, mute, params, refs }` is unchanged):

| Panel or op | Reads on `ModifierDef` | Shows or does after M2b |
|---|---|---|
| `scene/modifiers/registry.ts` & `defs/*.ts` | `id, label, input, output, refSlots, controls, defaults, validateParams, run` | `controls` is required by `tsc`; each `defs/*.ts` declares its own `controls` |
| `components/PropertiesModifiersSection.tsx` + `ModifierControlField.tsx` | `label, refSlots, controls, defaults` | Loops over `def.refSlots` then `def.controls` (`showWhen` hides inactive fields); imports zero `*_ID` constants; fallback comes from `def.defaults()[key]` |
| `scene/modifiers/stack.ts` & `scene/sceneOps.ts` | `label, input, output, refSlots, defaults, validateParams, run` | Unchanged (`controls` is UI/contract metadata only; stored instances keep `{ type, params }`) |
| `scene/sceneTestHelpers.ts` | `defaults, refSlots` | Unchanged |
| `scene/modifiers/controls.test.ts` & `docs.test.ts` | `controls, defaults, validateParams` | Verifies 1:1 keys, `validateParams` range agreement (`min`/`max` accepted, `min - step` / `max + step` rejected), `showWhen` validity, and control `label` presence in `docs/modifiers/<id>.md` |

- **M2b-1 (pure, no UI):** Add `ModifierControl` to `registry.ts` (`controls` required on `ModifierDef`), declare `controls` on all 8 `defs/*.ts`, add `scene/modifiers/controls.test.ts`, and extend `scene/modifiers/docs.test.ts` (updating `docs/modifiers/*.md` labels if needed).
  - Targeted tests: `corepack yarn vitest src/pages/composition-workbench/scene/modifiers/controls.test.ts` and `src/pages/composition-workbench/scene/modifiers/docs.test.ts`.
- **M2b-2 (UI, thin slice first; `UI-RULES.md` §1, §3, §6, §7):** Add `components/ModifierControlField.tsx`, loop over `def.controls` in `PropertiesModifiersSection.tsx` (removing all `*_ID` imports and per-type blocks), and add `components/modifierControls.guard.test.ts` + `components/ModifierControlField.test.tsx`. Stop after thin slice for human look/try before review, `DECISIONS.md` row, `ARCHITECTURE.md` contract, `DIGEST.md`, and `docs/modifiers/README.md` recipe.
  - Targeted tests: `corepack yarn vitest src/pages/composition-workbench/components/modifierControls.guard.test.ts`, `src/pages/composition-workbench/components/ModifierControlField.test.tsx`, and `src/pages/composition-workbench/components/ScenePanels.test.tsx`.
- Acceptance:
  - [ ] Human decisions on Harmonize `Step` default (`1`) and `PERIOD_CONTROLS` (`A`) recorded (confirmed 2026-12-02: "1 - recommended", "2 - ... A")
  - [ ] All 8 modifiers declare `controls`; `controls.test.ts` and `docs.test.ts` pass (M2b-1)
  - [ ] No component imports a modifier `*_ID`; `PropertiesModifiersSection.tsx` has zero per-type branches; `modifierControls.guard.test.ts` and `ModifierControlField.test.tsx` pass (M2b-2)
  - [ ] Human has looked at and tried the controls in Arranger + Properties Modifiers tab
  - [ ] Orchestrator wrote `DECISIONS.md` row, workbench `ARCHITECTURE.md` "Modifier controls" contract, `DIGEST.md`, and `docs/modifiers/README.md` recipe
- Human checkpoint after: yes (look + try it)

### M3: Curated go-to patches (Human checkpoint)
- Scope: Audit existing patches with the human — 4 Csound `.orc` presets (`src/lib/audio/csoundPresets.ts`), 3 worklet synths (`workletSynthVoice.ts`), Tone/instrument defaults (`src/lib/audio/audioSchema.ts`, `src/pages/composition-workbench/audio/instrumentRegistry.ts`) — and prune/tune defaults so 2–3 microtonal-friendly go-to patches sound musical immediately out of the box (never play audio without asking).
- Targeted test: targeted preset/schema/registry unit test file(s) (`corepack yarn vitest <file>`).
- Acceptance:
  - [ ] Audit and curated default decisions recorded under Checkpoint decisions
  - [ ] Tuned defaults implemented and covered by targeted tests
  - [ ] `DECISIONS.md` row appended for shared `src/lib/audio/` default changes (rule 6)
  - [ ] Human sign-off on curated patch defaults (ask before any playback)
- Human checkpoint after: yes (listen & taste)

### Arc close
- Scope: Run final arc-end gates (only with explicit human permission, `GOVERNANCE-14`), record receipts (`GOVERNANCE-13`), and validate with the 30-Second Etude Test (which also covers the ear check for M1's worklet timing and `cancelFuture` behavior).
- Acceptance:
  - [ ] Human's explicit yes obtained; `corepack yarn check:workbench` and `corepack yarn check:foundation` pass
  - [ ] Gate receipts generated via `node scripts/gate-receipt.mjs` and staged in `arcs/workbench/RECEIPTS.md`
  - [ ] 30-Second Etude Test completed with the human (ask before any playback)
- Human checkpoint after: yes

## Stop-and-ask conditions
- A criterion cannot be met after 2 builder attempts.
- A file would exceed the `GOVERNANCE-15` size cap (40 KiB, or +1 KiB per commit for already-over files).
- A change is needed outside `Owned paths` / `Shared paths` or to `shell/ARCHITECTURE.md` / page `ARCHITECTURE.md` contracts.
- A shared path needed is locked by another arc in `arcs/LOCKS.md`.
- The arc-end gate fails on carried-over `fixes`/`fixes-2` files outside this arc's changes.
- Any ambiguity in modifier math/units, UI look, patch sound/taste, or before triggering any audio playback.

## Budget
Builders: 100k tokens per run (hard), tool-call target 50, one concern per run (`M1a`, `M1b`, `M1c`, `M2a`, `M2b` are separate runs). One reviewer pass per builder milestone (~40k). Max 2 builder attempts per milestone; then stop and report.
