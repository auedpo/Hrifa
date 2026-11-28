# DIGEST — foundation (`arcs/foundation/`)

## Contracts & Shapes
- `src/lib/core/index.ts` (pure TS, zero React):
  - `lifecycle.ts`: `Terminable`, `Disposer`, `EMPTY_TERMINABLE`, `toTerminable`, `Terminator`, `listen`
  - `guards.ts`: `isDefined`, `isAbsent`, `assertDefined`
  - `storage.ts`: `StorageLike`, `browserStorage`, `memoryStorage`, `readStorageItem`, `writeStorageItem`, `removeStorageItem`
  - `store.ts`: `ReadonlyStore<T>`, `Store<T>`, `PersistedStore<T>`, `createStore`, `createPersistedStore`
  - `frameLoop.ts`: `FrameCallback`, `FrameScheduler`, `FrameLoop`, `createFrameLoop`, `frameLoop`, `subscribeFrame`
- `src/lib/core/react.ts` (React adapter, NOT re-exported from `index.ts`):
  - `useStore(store)`, `useStoreSelector(store, selector, isEqual?)`
- `src/lib/commands/index.ts` (pure TS, zero React):
  - `CommandRouter`, `commandRouter`, `matchesChord`, `formatChord`, `isEditableTarget`, `hasOpenOverlay`
- `src/lib/audio/index.ts` (pure TS, zero React):
  - `contextHost.ts`: `AudioContextHost`, `createAudioContextHost`, `sharedAudioContextHost`, `getSharedAudioContext`
  - `reverb.ts`, `instrumentIds.ts`, `audioSchema.ts`, `insertFxRegistry.ts`, `insertFxFactory.ts`, `instrumentRegistry.ts`, `soundfontLibrary.ts`, `soundfontStore.ts`, `soundfontSynth.ts`

## Boundaries & Lint Rules
- `oxlint.config.mjs` enforces `typescript/no-explicit-any`, `typescript/no-non-null-assertion`, and forbids `react`/`react-dom` imports in `src/lib/core/**/*.ts` (except `react.ts`), `src/lib/commands/**/*.ts`, and `src/lib/audio/**/*.ts`.
- `FOUNDATION-2`: 60fps hot paths subscribe to `subscribeFrame` and write to DOM refs/CSS variables/classes, never `setState` per frame.

## Owned & Shared Paths
- Owned: `src/lib/core/`, `src/lib/commands/`, `arcs/foundation/`
- Shared (requires `arcs/LOCKS.md`): `package.json`, `oxlint.config.mjs`, `tsconfig.json`, `src/lib/audio/`, `src/ui/`, `src/components/`, `src/pages/`, `src/Router.tsx`, `src/data/applets.ts`, `shell/ARCHITECTURE.md`, `shell/UI-RULES.md`
- Gate: `npm run check:foundation` (or `corepack yarn check:foundation` outside sandbox)
