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

### C0: Context scan (orchestrator)
- Read `shell/ARCHITECTURE.md` (Recipes + audio/workbench sections), `DECISIONS.md` (by grep: `src/lib/audio`, modifiers, worklets, latest `W-` rows), `BACKLOG.md`, other arcs' Status, and `arcs/LOCKS.md`. List cross-page importers of `src/lib/audio/` and `src/pages/composition-workbench/`.
- Acceptance:
  - [ ] `PROGRESS.md` notes the scan result (other arcs, locks, cross-page importers, relevant decisions/backlog)
- Human checkpoint after: no

### M1a: Shared `WorkletVoiceScheduler` (pure module + tests)
- Scope: Create `src/lib/audio/worklets/workletVoiceScheduler.ts` (fixed-capacity / in-place-compacted queue, sub-block sample-accurate slicing at `Math.round((ev.atTime - currentTime) * sampleRate)`, `cancelFuture` dropping only queued future events without stopping active voices) and `workletVoiceScheduler.test.ts`.
- Targeted test: `corepack yarn vitest src/lib/audio/worklets/workletVoiceScheduler.test.ts`
- Acceptance:
  - [ ] `workletVoiceScheduler.test.ts` passes: sub-block sample-accurate dispatch, queue backing array reference is identical across `process()` calls (no per-block array allocation), and `cancelFuture` preserves active sounding voices
- Human checkpoint after: no

### M1b: Migrate synth worklets to `WorkletVoiceScheduler`
- Scope: Refactor `modal.worklet.ts`, `waveguide.worklet.ts`, and `granular.worklet.ts` to delegate scheduling and message handling to `WorkletVoiceScheduler`.
- Targeted test: `corepack yarn vitest src/lib/audio/worklets/workletVoiceScheduler.test.ts` plus existing worklet synth unit test file(s) identified in C0.
- Acceptance:
  - [ ] `modal`, `waveguide`, and `granular` worklets use `WorkletVoiceScheduler` and targeted worklet tests pass
  - [ ] `DECISIONS.md` row appended for the shared `src/lib/audio/worklets/` scheduler contract
- Human checkpoint after: optional listening check (ask before playback); otherwise covered by the Arc close 30-Second Etude Test

### M1c: Scheduled-send mute/solo gating in `audioGraph.ts`
- Scope: Route scheduled `setParam('send:...', ..., atAudioTime)` in `src/pages/composition-workbench/audio/audioGraph.ts` through effective-gain mute/solo gating (respecting the <1 KiB headroom below 40 KiB; extract helper to a new file under `audio/` if needed). Leave `curveAutomation.ts` dormant.
- Targeted test: `corepack yarn vitest src/pages/composition-workbench/audio/audioGraph.test.ts`
- Acceptance:
  - [ ] `audioGraph.test.ts` regression test proves scheduled `send:` updates respect channel mute and solo (verified to fail without the fix)
- Human checkpoint after: no (covered by Arc close 30-Second Etude Test if not listened to earlier)

### M2a: Contrapuntal clip modifiers — definitions, math & scenario tests (no UI)
- Scope:
  - **Scenarios first (`WORKFLOW.md` rule 7) + Consumer check (cost rule 1):** Write and confirm BEFORE building: (1) scenario table of exact parameter shapes, units (`Transpose` EDO steps / cents / JI ratio, `Invert`, `Scale Time`, `Rotate`, `Reverse`), and stack-order divergence cases (`Transpose -> Snap to Pitch Set` vs `Snap to Pitch Set -> Transpose`, `Invert -> Harmonize` vs `Harmonize -> Invert`, live linked-clip canon edit); (2) consumer check table for every reader of `ModifierInstance` / `ModifierDef` (Properties, `evaluateScene`, `applyModifier`/`applyAll`, serialization/project save).
  - Implement the 5 modifiers in `scene/modifiers/builtins.ts`, reusing `noteTransforms.ts` / `scene/modifiers/pitchMath.ts` and placing any new shared math helpers in a new module under `scene/modifiers/` (never bloating `noteTransforms.ts`).
- Targeted tests: `corepack yarn vitest src/pages/composition-workbench/scene/modifiers/` (specific modifier test file) and `src/pages/composition-workbench/noteTransforms.test.ts`.
- Acceptance:
  - [ ] Confirmed scenario table and consumer check table recorded before building
  - [ ] All 5 modifiers implemented with unit + stack-order scenario tests passing; existing destructive Operators untouched
- Human checkpoint after: no (UI + try-it follows in M2b)

### M2b: Contrapuntal clip modifiers — Properties controls (UI, thin slice first)
- Scope: Read `shell/UI-RULES.md` §1, §3, §6. Add the 5 modifier control blocks in `components/PropertiesModifiersSection.tsx` (including `Transpose` unit selector: EDO steps / cents / JI ratio), starting with a thin slice for human look/feel before polish. Keep `PropertiesModifiersSection.tsx` within the `GOVERNANCE-15` file-size cap (extract a sub-module if needed).
- Orchestrator at milestone end (builders never touch `docs/`): update affected `docs/modifiers/` reference page(s).
- Targeted test: targeted `PropertiesModifiersSection` / modifiers UI test file (`corepack yarn vitest <file>`).
- Acceptance:
  - [ ] Thin slice approved; all 5 modifier control panels render and edit parameters cleanly with targeted UI test passing
  - [ ] Human has tried the modifiers in Arranger + Properties Modifiers tab
  - [ ] Orchestrator updated `docs/modifiers/` for the 5 new modifiers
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
