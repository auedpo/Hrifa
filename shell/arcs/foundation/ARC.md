# ARC: Foundation Tightening (`arcs/foundation/`)

## Goal
Unify six structural seams across `shell/` before Audio & DSP Arc 2 or new feature expansion:
1. Core primitives (`src/lib/core/`): `Terminable`/`Terminator`/`listen`, `isDefined`/`isAbsent`, `StorageLike`/`createStore`/`createPersistedStore`, `subscribeFrame` shared RAF ticker.
2. Zero-re-render 60fps hot paths: move playheads, meters, and animation loops onto `frameLoop` + direct DOM ref / CSS-variable writes.
3. Store & persistence unification: migrate hand-rolled pub/sub stores and direct `localStorage` access onto `createStore`/`createPersistedStore` with 100% key and API compatibility.
4. Focus-scoped command & keymap router (`src/lib/commands/`): replace uncoordinated global `keydown` listeners with deterministic modal -> focused panel -> global dispatch integrated with `DockStage`.
5. Unified React-free audio host (`src/lib/audio/`): consolidate 6 `AudioContext` stacks and promote the workbench audio engine out of `src/pages/composition-workbench/audio/`.
6. Retire Stage v1 + `/stage` spike (`STAGE-19`), decompose top god files (`PianoRoll.tsx`, `NotesEditor.tsx`, `ArrangerPanel.tsx`, `labState.ts`/`RelativeMenu.tsx`), and split `tsconfig.json` into TypeScript Project References (`src/lib/*` vs `src/pages/*`).

## Parameters
- Owned paths: `src/lib/core/`, `src/lib/commands/`, `arcs/foundation/`.
- Shared paths it may touch: `package.json`, `oxlint.config.mjs`, `tsconfig.json`, `src/lib/audio/`, `src/ui/`, `src/components/`, `src/pages/`, `src/Router.tsx`, `src/data/applets.ts`, `shell/ARCHITECTURE.md`, `shell/UI-RULES.md`.
- Check command: `corepack yarn check:foundation` (scoped to `src/lib/core`, `src/lib/commands`, `src/lib/audio`; plus consuming arc gates when touching shared paths).
- Concurrency: same checkout and branch; path-scoped `git add` and `git commit -- <paths>`; lock rows in `arcs/LOCKS.md` removed only after commit; prefix `FOUNDATION` in `DECISIONS.md`.

## Approved User Decisions (2026-11-28)
- M6a: Remove `/stage` spike route and Stage v1 completely (per `STAGE-19`), after relocating live `Splitter` and `StageStorage` consumers.
- M1: Enforce `no-explicit-any` and `no-non-null-assertion` in `oxlint.config.mjs` immediately on `src/lib/core`, `src/lib/commands`, and `src/lib/audio`, expanding as files are migrated.
- M6c: Split `tsconfig.json` into TypeScript Project References (`src/lib/*` vs `src/pages/*`) at the end of the arc.

## Preconditions
- `check:foundation` exists in `package.json` and passes before M1 starts.

## Non-goals
- Replacing React or Mantine with a custom JSX runtime.
- Changing persisted `localStorage` or IndexedDB keys/formats.

## Milestones

### C0: Context scan
- Scanned `shell/ARCHITECTURE.md`, `DECISIONS.md`, `BACKLOG.md`, `arcs/*/PROGRESS.md`, and `arcs/LOCKS.md`.
- Acceptance:
  - [x] PROGRESS.md notes the scan result
- Human checkpoint after: no

### M1: Core primitives (`src/lib/core/`) & lint hygiene
- Scope: `src/lib/core/{lifecycle.ts,guards.ts,storage.ts,store.ts,frameLoop.ts,react.ts,index.ts}` + unit tests + `oxlint.config.mjs` overrides.
- Acceptance:
  - [x] `check:foundation` passes (`tsc --noEmit`, `oxfmt`, `oxlint`, `vitest run`)
  - [x] `src/lib/core/index.ts` exports no React dependency; `react.ts` isolates `useStore` / `useStoreSelector`
  - [x] `oxlint` enforces `no-explicit-any`, `no-non-null-assertion`, and no-`react` imports on `src/lib/core`, `src/lib/commands`, and `src/lib/audio`
  - [x] `FOUNDATION-1` recorded in `DECISIONS.md`
- Human checkpoint after: no (planner review before M2)

### M2: 60fps hot paths onto `frameLoop` & imperative DOM writes
- Scope: `Playhead.tsx`, `VuGainPill.tsx`, and remaining workbench RAF loops (`FollowPlayhead`, `ArrangerPanel`, `MixerPanel`, `MistStage`, `MistSnapshot`; `MelodicizationNode` and `MixerNode` deferred due to dirty working tree), plus `ARCHITECTURE.md` / `UI-RULES.md` rule.
- Acceptance:
  - [ ] `check:foundation` passes; `tsc --noEmit`, `oxfmt`, `oxlint`, and related workbench tests (`5` files / `52` tests) pass on all M2 files (`check:workbench` failed only at `oxfmt` on 8 untouched dirty files). **Audit 2026-11-30: un-ticked: the gate was red; also `MistStage`/`MixerNode`/`MelodicizationNode` still set state every frame (fixed in `arcs/audit-fixes` M6).**
- Human checkpoint after: yes

### M3: Store & persistence unification (M3a UI+Workbench, M3b Lab+Pages)
- Scope: Migrate hand-rolled stores and `localStorage` helpers onto `src/lib/core/store` / `createPersistedStore` keeping 100% key/API backwards compatibility.
- Acceptance:
  - [ ] `check:foundation`, `check:workbench`, `check:hfl`, `check:stage` pass. **Audit 2026-11-30: un-ticked: PROGRESS records `check:workbench` 170/171 with the failure unexplained.**
- Human checkpoint after: no

### M4: Focus-scoped command & keymap router (`src/lib/commands/`)
- Scope: `CommandRouter` + `DockStage` focus/Escape/drag + `TransportBar` shortcuts (remaining Lab/Roll shortcut migrations can adopt incrementally onto `commandRouter`).
- Acceptance:
  - [x] `check:foundation`, `check:stage`, and targeted workbench (`desk`, `history`, `ArrangerPanel.seekLoop`) tests pass
- Human checkpoint after: yes

### M5: Unified React-free audio host (`src/lib/audio/`)
- Scope: `AudioContextHost` (`contextHost.ts`), promote 7 pure audio/SoundFont/InsertFx modules + `instrumentIds.ts` to `src/lib/audio/`, shim `pages/composition-workbench/audio/`, update `scale-explorer` imports, and rewire 4 page-local `AudioContext` stacks onto `getSharedAudioContext()`.
- Acceptance:
  - [x] `check:foundation` (`10` files / `42` tests) and audio-page suites (`23` files / `176` tests) pass
- Human checkpoint after: yes

### M6: Retire Stage v1 spike (M6a), decompose top god files (M6b), TypeScript project references (M6c)
- Scope: M6a remove `/stage` and v1 Stage; M6b extract pure TS controllers from `PianoRoll.tsx`, `NotesEditor.tsx`, `ArrangerPanel.tsx`, and `RelativeMenu.tsx`; M6c split `tsconfig.json`.
- Acceptance:
  - [x] All scoped arc gates pass
- Human checkpoint after: yes

## Stop-and-ask conditions
- A criterion can't be met after 2 builder attempts.
- A shared path needed is locked by another arc in `arcs/LOCKS.md`.
- Any pre-existing `tsc --noEmit` failure outside owned/locked paths.

## Budget
Max 2 builder attempts per milestone; then stop and report.
