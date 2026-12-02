# DIGEST: workbench fixes arc (builders read this plus their milestone section in `ARC.md`)

Overwritten by the orchestrator at each milestone end. Cap 100 lines. Arc `fixes-2` (draft; the `fixes` arc is archived in `old/`). Locks: see `arcs/LOCKS.md` (none held for code yet).

## Contracts and shapes
- A data-block on the desk is a `StoredDataBlock` (`dataBlocks/`): `{ id, typeId, name, payload, ... }`. Scene records use `payload: { kind: 'record', data }`; read them with `sceneDataOf`, `trackDataOf`, `collectionDataOf`, `objectDataOf` (`scene/sceneTypes.ts`).
- `SceneData` (`scene/sceneTypes.ts:70-79`): `rootCollectionRef`, `markers`, `masterGainDb`, `masterMute`, `masterInserts?` (absent = none, W-136), `returnsAsTracks?: true` (W-134 migration marker).
- `TrackData` (`scene/sceneTypes.ts`): mute, color, solo, gainDb, pan, synthPatch, inserts, sends, `isReturn?` (W-134: return tracks are ordinary Track blocks). A Track belongs to exactly one Collection through its `memberRefs`; its clips are objects whose `ObjectData.trackRef` points at it (W-82).
- `SendConfig` (`src/lib/audio/audioSchema.ts`): `{ id, targetBusId, gainDb, preFader? }`; `targetBusId` holds a track id; loops refused by `scene/sendGraph.ts`.
- Master: selection id and engine bus id are both `'master'` (`MASTER_ROW_ID` in `components/ArrangerMasterRow.tsx`, `MASTER_BUS_ID` in `audio/types.ts:31`). Master insert ops: `scene/masterOps.ts` (`readMasterInserts`, `setMasterInserts`, `updateMasterInsertsInList`).
- Audio chain (W-136): channels, groups, returns, reverb -> master input -> master Insert FX -> master fader (gain, Mute) -> limiter (-1 dB) -> destination (`audio/audioGraph.ts`, `PersistentAudioGraph`). `scene/useSceneAudioSync.ts` pushes the scene (incl. `setMasterInserts`); `audio/offlineBounce.ts` rebuilds the same graph for the bounce.
- Scene ops (`scene/sceneOps.ts`, `scene/returnTrackOps.ts`, `scene/masterOps.ts`) take the block list and return `SceneOpResult` (`done(blocks)` or `fail(message)`); panels commit them through `useSceneActions().commit`.
- Scrubbers (W-138..W-140): typing opens only on Ctrl/Cmd+click; no pointer lock and no `cursor: none`; every scrubber takes a held wheel through `listenHeldWheel` (`src/ui/heldWheel.ts`) and stops it on every way a press ends; Shift is `SHIFT_FINE` (5x finer) for drag and wheel, whole-unit values count fifths (`createFifthsCounter`).
- Stored-list migrations are PURE functions on the raw list, idempotent, run before validation (`deskStore.ts`, `projects.ts`); one simple converter per shape change, no backporting.
- Transport (W-142..W-144): Arranger clicks come from `RollingScheduler` `getClicks` (`audio/meterClicks.ts`, meter grid from quarter 0; count-in only in `start()`), never baked into the scene plan; node previews keep `applyTransport`. Position readouts: `transportPosition.ts` (format and parse), `components/PositionReadout.tsx` (DOM writes only). Loop and playhead persist in their own key `hrifa.composition-workbench.transport-position.v1` (`audio/savedTransportPosition.ts`), NOT in `compositionSettings`; `transportStore.saveNow()` runs only on stop, seek, Loop toggle, loop-drag release, and never while `isReloading()`. Play start (W-145): `playStartQuarters` moves only by user actions (`requestSeek`, `requestPause`, `requestPlayStart`, `seekScene`); stops return to it; the saved position is the play start; `requestStop` while stopped is a no-op (bar 1 is the Stop button's own rule). Meter: `transport.subdivision` beside `meter` (W-147), copied into new Notes blocks as `NotesProperties.subdivision` (W-149). Typed fields (W-148, UI-RULES 3): `installEnterLeavesField` (`inputScope.ts`) leaves on Enter/Esc (opt-out `data-keep-focus-on-enter`), bad entries revert with no red text, Enter never runs an action that has a button, a handled Space is stopped at window capture.
- Redraws (W-131..W-133, W-137): desk, settings and session are stores written synchronously at the change; panels select only what they draw (`useDeskSelector`, `useDeskBlock`, `useDeskActions`); parked dock panels skip redraws (`panelParking.ts`, `PanelParkGate.tsx`, reading the dock's `data-parked`); audio sync and playback run in always-mounted hosts (`SceneAudioSyncHost`, `scene/ScenePlaybackHost.tsx`). Sections count commits through `noteSectionCommit` (`layout/panelProbe.ts`): `channel-strip`, `sends`, `synth`, `insert-fx`, `insert-fx-card:<slotId>`, `mixer-strip:<busId>`.

## Boundaries
- Locks (`arcs/LOCKS.md`): the brief names the paths this arc holds for the milestone. Any other path: STOP and report (builders never take locks).
- NO node work: never edit `components/*Node.tsx` or node registries (the human: "stop messing with them").
- `redrawGuard.page.test.tsx` tables are the orchestrator's contract: never widen a set or edit a table; if a row fails, STOP and report what redrew.
- Tests: run only what the brief allows. Default: the one test file that covers your change, `corepack yarn vitest <file>`; `corepack yarn check:fast <changed source files>` once at the end; `corepack yarn typecheck` once. Never pass a barrel (`index.ts`, `texts.ts`, `ui.tsx`) to `check:fast`. Never run the gate or the whole suite.
- Environment: before any yarn run, `$env:PATH="$env:USERPROFILE\tools\node-v24.18.1-win-x64;$env:PATH"` (Node 24, not the system 26). LF line endings. Never run `oxfmt` in write mode or `--fix` (a hook blocks it); fix format by hand.
- American spelling everywhere (color, behavior, center). Plain words in UI text.
- Every behavior change needs a test that shows it; a UI change also needs a page test (`*.page.test.tsx`).

## Key files
- Arranger: `components/ArrangerPanel.tsx` (pinned bottom section `data-role="arranger-bottom"`: return tracks then `ArrangerMasterRow`), `ArrangerPanel.module.css` (`.bottomSection`), `ArrangerRuler.tsx`.
- Mixer and inserts: `components/MixerPanel.tsx` (panel), `components/MixerStrips.tsx` (memoized track, return and master strips; master reads `masterInserts`), `components/DeviceChainPanel.tsx` (`master` selected), `components/ChannelStripInspector.tsx` (Properties Master Output, `busId={MASTER_BUS_ID}`, memoized sections).
- Properties: `components/PropertiesPanel.tsx` is the shell; one component per sub-tab (`Properties{Object,Data,Modifiers,Collection,Scene}Tab.tsx`), hidden tabs unmounted; shared bits in `PropertiesShared.tsx`, `PropertiesDataRow.tsx`, `propertiesTarget.ts`, `propertiesObjectData.ts`.
- Mantine `Select` with a changing value: pass a controlled `searchValue` (else a second commit, W-137).
- Guard: `redrawGuard.page.test.tsx`; dev timing tool `hrifaRedrawTimings`.

## UI work
Read `shell/UI-RULES.md` sections 1, 3 and 6 only. Reuse existing controls (the track row's `VuGainPill` for gains, `Row`, `Section`, Mantine `Checkbox`/`Select` as in `ChannelStripInspector.tsx`); no new styling.
