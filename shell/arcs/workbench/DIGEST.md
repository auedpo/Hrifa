# DIGEST: workbench horizon-1 arc (builders read this plus their milestone section in `ARC.md`)

Overwritten by the orchestrator at each milestone end. Cap 100 lines. Arc `horizon-1` (`fixes-2` archived in `old/`). Locks: see `arcs/LOCKS.md`.

## Contracts and shapes
- A data-block on the desk is a `StoredDataBlock` (`dataBlocks/`): `{ id, typeId, name, payload, ... }`. Scene records use `payload: { kind: 'record', data }`; read them with `sceneDataOf`, `trackDataOf`, `collectionDataOf`, `objectDataOf` (`scene/sceneTypes.ts`).
- `SceneData` (`scene/sceneTypes.ts`): `rootCollectionRef`, `markers`, `masterGainDb`, `masterMute`, `masterInserts?` (W-136), `returnsAsTracks?: true` (W-134).
- `TrackData` (`scene/sceneTypes.ts`): mute, color, solo, gainDb, pan, synthPatch, inserts, sends, `isReturn?` (W-134).
- Audio chain & worklets (W-136, W-150): channels, groups, returns, reverb -> master input -> master Insert FX -> master fader -> limiter (-1 dB) -> destination (`audio/audioGraph.ts`, `PersistentAudioGraph`; scheduled `send:` updates route through `recomputeSendForBus` mute/solo gating). Custom synth worklets (`modal`, `waveguide`, `granular` in `src/lib/audio/worklets/`) delegate scheduling to shared `WorkletVoiceScheduler` (`workletVoiceScheduler.ts`: 512-slot zero-allocation queue, sub-block sample-accurate slicing, `cancelFuture` preserving sounding voices).
- Modifiers (`scene/modifiers/`, W-72, W-151): pure `runModifierStack` on ONE cycle (`notesWindow.ts` windows `metadata.notes` first). One small file per modifier under `scene/modifiers/defs/` (`melodicize.ts`, `snapToPitchSet.ts`, `harmonize.ts`, `transpose.ts`, `invert.ts`, `scaleTime.ts`, `rotate.ts`, `reverse.ts`), registered in `builtins.ts` and re-exported in `index.ts`. Every `ModifierDef` requires `controls: readonly ModifierControl[]` (`'number' | 'choice' | 'toggle' | 'ratio'`, optional `showWhen`, zero React imports), drawn generically by `components/ModifierControlField.tsx` and looped in `PropertiesModifiersSection.tsx` with zero `*_ID` imports or per-type branches (`controls.test.ts`, `modifierControls.guard.test.ts`, `ModifierControlField.test.tsx`, `docs.test.ts`). Every settable key MUST be in `def.defaults()` (`sceneOps.ts:957`). `Transpose`, `Scale Time`, and `Rotate` start neutral on add; `Scale Time` in `whole` mode scales cycle length (`frame` + `metadata.notes`).
- Scrubbers (W-138..W-140): typing opens only on Ctrl/Cmd+click; no pointer lock and no `cursor: none`; held wheel via `listenHeldWheel` (`src/ui/heldWheel.ts`); Shift is `SHIFT_FINE` (5x finer).
- Typed fields (W-148, UI-RULES 3): `installEnterLeavesField` (`inputScope.ts`) leaves on Enter/Esc, invalid entries revert to last valid value with no red text left behind, Space never opens focused menus/toggles.
- Redraws (W-131..W-133, W-137): hidden Properties sub-tabs are unmounted; parked dock panels skip redraws (`PanelParkGate.tsx`).

## Boundaries
- Locks (`arcs/LOCKS.md`): check before editing any shared path; builders never take/release locks.
- File-size cap (`GOVERNANCE-15`): non-test `.ts`/`.tsx` capped at `40 KiB` (or +1 KiB per commit if already over, e.g. `noteTransforms.ts` at 63 KiB — do not grow it; `audioGraph.ts` is ~39 KiB).
- NO node work (`components/*Node.tsx` or node registries). Never edit `redrawGuard.page.test.tsx` tables.
- Tests (`shell/CLAUDE.md` hard rule): run ONLY the named test file(s) in the brief via `corepack yarn vitest <file>` (never pass `audioGraph.ts`, `noteTransforms.ts`, or barrels to `check:fast` / `vitest related`). Check format/lint by named files (`oxfmt -c oxfmt.config.mjs --check <files>`, `oxlint -c oxlint.config.mjs <files>`) + `corepack yarn typecheck`. Never run `check:workbench` or `check:foundation` (`GOVERNANCE-14`).
- Environment: `$env:PATH="C:\Users\apoor\tools\node-v24.18.1-win-x64;$env:PATH"` before any yarn/vitest run. LF line endings. Never run `oxfmt` in write mode or `--fix`. Never trigger audio playback without asking.
- American spelling everywhere. Plain words in UI text.

## Key files
- Modifiers UI: `components/PropertiesModifiersSection.tsx` (modifier stack + cards; split per-modifier control rows into a small companion module if needed to keep files compact), `components/ScenePanels.module.css`, `components/ScenePanels.test.tsx`.
- Audio presets & schema (M3): `src/lib/audio/csoundPresets.ts`, `src/lib/audio/workletSynthVoice.ts`, `src/lib/audio/audioSchema.ts`, `src/lib/audio/instrumentRegistry.ts`.

## UI work
Read `shell/UI-RULES.md` (especially §1, §3, §5, §6, §7). Reuse existing `Row`, `ScrubNumber`, `SegmentedControl` (for 2–3 choices), `Select` (4+ choices), `Switch`, `TextInput` from `src/ui/` and `PropertiesModifiersSection.tsx`; thin slice first, then stop for human look/try before review or commit.
