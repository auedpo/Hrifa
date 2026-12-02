# DIGEST: workbench fixes arc (builders read this plus their milestone section in `ARC.md`)

Overwritten by the orchestrator at each milestone end. Cap 100 lines. Current milestone: M4e (return tracks are tracks).

## Contracts and shapes
- A data-block on the desk is a `StoredDataBlock` (`dataBlocks/`): `{ id, typeId, name, payload, ... }`. Scene records use `payload: { kind: 'record', data }`; read them with `sceneDataOf`, `trackDataOf`, `collectionDataOf`, `objectDataOf` (`scene/sceneTypes.ts:213` and around).
- `SceneData` (`scene/sceneTypes.ts:70-77`): `rootCollectionRef`, `markers`, `masterGainDb`, `masterMute`, `returnBuses?` (M4e removes `returnBuses`).
- `TrackData` (`scene/sceneTypes.ts:105-115`): mute, color, solo, gainDb, pan, synthPatch, inserts, sends. M4e adds `isReturn?: boolean`; `SceneData` gains `returnsAsTracks?: true` (the migration marker). Validation: `validateTrackData` (`sceneTypes.ts:473`). A Track belongs to exactly one Collection through that Collection's `memberRefs`; its clips are objects whose `ObjectData.trackRef` points at it (W-82).
- `ReturnBusData` (`sceneTypes.ts:58-68`): id, name, color, gainDb, pan, mute, solo, inserts, `reverbPreset`. Built-in defaults when a scene stores none: `DEFAULT_RETURN_BUSES` (`scene/sceneOps.ts:1333`, ids `reverb`, `delay`).
- `SendConfig` (`src/lib/audio/audioSchema.ts:120`): `{ id, targetBusId, gainDb, preFader? }`, stored on tracks and collections (`sends`). `validateReturnBusList` at `audioSchema.ts:424`.
- Scene ops (`scene/sceneOps.ts`) take the block list and return `SceneOpResult` (`done(blocks)` or `fail(message)`); panels commit them through `useSceneActions().commit`.
- Stored-list migrations are PURE functions on the raw list (loose records in, loose records out), idempotent, run BEFORE validation: `migrateTracks(migrateStoredBlocks(list))` in `deskStore.ts:382,502` and `projects.ts:409`. Pattern to copy: `scene/trackMigration.ts` (helpers `isRecord`, `recordData`, `withData`; deterministic new ids so a second run changes nothing).
- Audio: tracks are channels, collections and returns are groups (`audio/audioGraph.ts`; `isReturn` on group config, solo rules `:877-912`); `scene/useSceneAudioSync.ts` pushes the scene into the engine (returns at `:85-110`); `audio/offlineBounce.ts` renders the bounce.

## Boundaries
- Locks (`arcs/LOCKS.md`): this arc holds the workbench folder, `CompositionWorkbench.page.tsx`, `src/lib/core/react.ts`, `src/components/PianoRoll/`, `.githooks/pre-commit`, `scripts/check-boundaries.mjs`, `src/lib/audio/audioSchema.ts`. Any other path outside the workbench folder: STOP and report (builders never take locks).
- NO node work: never edit `components/*Node.tsx` or node registries (the human: "stop messing with them"). `MixerNode.tsx` does not read returns; leave it.
- `redrawGuard.page.test.tsx` tables are the orchestrator's contract: never widen a set or edit a table; if a row fails, STOP and report what redrew.
- Tests: run only the one test file that covers your change, `corepack yarn vitest <file>`; `corepack yarn check:fast <changed source files>` once at the end; `corepack yarn typecheck` once. Never pass a barrel (`index.ts`, `texts.ts`, `ui.tsx`) to `check:fast`. Never run the gate or the whole suite.
- Environment: before any yarn run, `$env:PATH="$env:USERPROFILE\tools\node-v24.18.1-win-x64;$env:PATH"` (Node 24, not the system 26). LF line endings. Never run `oxfmt` in write mode or `--fix` (a hook blocks it); fix format by hand.
- American spelling everywhere (color, behavior, center). Plain words in UI text.
- Every behavior change needs a test that shows it; a UI change also needs a page test (`*.page.test.tsx`).

## Key files (M4e)
- Types and validation: `scene/sceneTypes.ts`, `src/lib/audio/audioSchema.ts`.
- Migration: new `scene/returnTrackMigration.ts` (+ test), wired in `deskStore.ts`, `projects.ts`.
- Ops: `scene/sceneOps.ts` (`createScene:151`, returns `:1333-1436`, `setBusSends`), `components/busCommitHelpers.ts`.
- Audio: `scene/useSceneAudioSync.ts`, `audio/audioGraph.ts`, `audio/offlineBounce.ts`, `audio/types.ts`.
- Views: `scene/mixerModel.ts`, `scene/outlinerRows.ts:51`, `scene/sceneViews.ts` (`sceneRows:220`, cut list `:28`), `scene/SceneEvaluationContext.tsx:54-57`.
- Panels: `components/MixerPanel.tsx` (returns `:640-890`), `components/DeviceChainPanel.tsx` (`:22,47-64`), `components/PropertiesPanel.tsx`, `components/ChannelStripInspector.tsx` (sends `:264-330`).
- Data: `demoProjects.ts` (4 scenes with `returnBuses`).

## UI work
Read `shell/UI-RULES.md` sections 1, 3 and 6 only. Reuse the existing Properties controls (`Row`, `Section`, Mantine `Checkbox`/`Select` as already used in `ChannelStripInspector.tsx`); no new styling.
