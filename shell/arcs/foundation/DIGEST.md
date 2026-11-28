# DIGEST — foundation (`arcs/foundation/`)

## Contracts & Shapes (Target)
- `src/lib/core/` (pure TS, zero React except `react.ts`):
  - `lifecycle.ts`: `Terminable`, `Disposer`, `EMPTY_TERMINABLE`, `toTerminable`, `Terminator`, `listen`
  - `guards.ts`: `isDefined`, `isAbsent`, `assertDefined`
  - `storage.ts`: `StorageLike`, `browserStorage`, `memoryStorage`, `readStorageItem`, `writeStorageItem`, `removeStorageItem`
  - `store.ts`: `ReadonlyStore<T>`, `Store<T>`, `PersistedStore<T>`, `createStore`, `createPersistedStore`
  - `frameLoop.ts`: `FrameCallback`, `FrameScheduler`, `FrameLoop`, `createFrameLoop`, `frameLoop`, `subscribeFrame`
  - `react.ts`: `useStore`, `useStoreSelector` (isolated, NOT re-exported from `index.ts`)
- `src/lib/commands/` (M4): focus-scoped `CommandRouter`
- `src/lib/audio/` (M5): `AudioContextHost`, `HeldVoices`, promoted `engine/`, `reverb.ts`

## Boundaries & Lint Rules
- `oxlint.config.mjs` enforces `typescript/no-explicit-any`, `typescript/no-non-null-assertion`, and forbids `react`/`react-dom` imports in `src/lib/core/**/*.ts` (except `react.ts`), `src/lib/commands/**/*.ts`, and `src/lib/audio/**/*.ts`.

## Owned & Shared Paths
- Owned: `src/lib/core/`, `src/lib/commands/`, `arcs/foundation/`
- Shared (requires `arcs/LOCKS.md`): `package.json`, `oxlint.config.mjs`, `tsconfig.json`, `src/lib/audio/`, `src/ui/`, `src/components/`, `src/pages/`, `src/Router.tsx`, `src/data/applets.ts`, `shell/ARCHITECTURE.md`, `shell/UI-RULES.md`
- Gate: `corepack yarn check:foundation` (or `npm run check:foundation` if corepack/yarn hits user home EPERM in sandbox)
