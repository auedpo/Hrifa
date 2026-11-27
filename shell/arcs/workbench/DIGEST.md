# DIGEST: workbench arc (current state only)

Rules for this file: OVERWRITE, never append; hard cap 100 lines; when a design is replaced (L0 replaced S0) delete the old rule, never strike it through; pointers over prose. The orchestrator refreshes it in the milestone-end step (`shell/CLAUDE.md` rule 4) if data shapes, contracts or locks changed. If it disagrees with a source file, the source wins: report it. Refreshed 2026-11-27 (pitch-stream).

Builders: read this file and your milestone section in `arcs/workbench/ARC.md`. Grep `DECISIONS.md` or the page `ARCHITECTURE.md` for ONE id or heading only when a pointer below says so.

## 1. Current contracts and shapes
Page root `src/pages/composition-workbench/` (below: `pw/`).
- Records: `pw/scene/sceneTypes.ts` (scene, collection, object; `ObjectData` = ONE placement, W-77). Registry: `pw/dataBlocks/registry.ts`; refs and users: `pw/dataBlocks/dataBlockRefs.ts`. Desk: `pw/desk.tsx` (`allDataBlocks` = all stored blocks, `dataBlocks` = packets only; edits via `applyDataBlockList`, one undo step).
- Evaluation: `pw/scene/evaluateScene.ts`; ops: `pw/scene/sceneOps.ts`; modifiers: `pw/scene/modifiers/`; migration of old stored objects: `pw/scene/sceneMigration.ts`.
- Binding rules (ids in `shell/DECISIONS.md`):
  1. W-66/W-77: scene has ONE root collection; Collection = one Arranger lane; object = `primaryDataRef` (null = Empty), `timeSpan`, `registerSpan`, `mapping` (loop | stretch | one-shot), required `contentOffset`, `modifiers`, `parentRef`, `mute`.
  2. W-67: evaluate = parent chain, base packet, modifier stack on ONE cycle, THEN mapping, then the object's own span cut; two-stage memo; missing ref silences its object and Properties names it.
  3. W-66/W-70/W-79: a child's start is relative to its parent; a deleted parent leaves the child in its world place; a parent is structure, NOT a mask (a child plays its full length past its parent's end); refs blank on delete, never fall back.
  4. W-72/W-73: `ModifierInstance` = `{ id, type, mute, params, refs }`; Apply only on the top modifier, bakes one cycle into a new Notes block; Apply All bakes the stack.
  5. W-68: users are computed, never stored; records have no desk card (Outliner shows them).
  6. W-71/W-77/W-78: Arranger edits never create an overlap on one sub-lane (clamp or nearest free slot); `ObjectData.lane?` is the human's sub-lane (absent = automatic first-fit, display lanes = dense rank, overlap checked per sub-lane, `pw/scene/subLanes.ts`); selection, row heights and the Users fold are per-viewer session state (`pw/scene/sceneSession.ts`).
  7. W-79/W-80: shared data (same `primaryDataRef`) shows a link icon plus count in the block title bar, a left triangle and tint on the other sharers; `UsersTable` + `sharedUsersTable.ts` serve Properties and the Desk popover.
  8. Pitch (`W-87`/`W-88`/`W-89`): `NoteEventValue.pitches` (`pw/melodicization.ts`), `PerformanceEventBase.pitch`, and `ChannelEvent.pitch` carry canonical `Pitch` (`src/lib/pitch-output/pitch.ts`: `monzo | edo | cents`, `0 = C4 (1/1)` origin, `REF_HZ_C4` default only at `pitchToHz` audio boundary); midicents remain derived only at `PianoRoll`/label/SoundFont edges; Lab shelf handoff (`pw/labHandoff.ts`, `ImportLabChordPopover.tsx`) reads `chordshelf.v1` read-only. Contracts untouched without the human: `DataPacket`, exact-rational quarter-note time, version tree, PianoRoll grid, audio engine.

## 2. Boundaries
- Owned: `pw/**`, `arcs/workbench/`. Shared (need a lock row the orchestrator holds, else stop and report): `src/pages/CompositionWorkbench.page.tsx`, `src/components/`, `src/theme/`, `package.json`, `vite.config.mjs`, `.claude/agents/`, `CLAUDE.md` files. Active locks: see `arcs/LOCKS.md` (read it before touching a shared path).
- Builder checks, once: `corepack yarn check:fast <changed files>` and `corepack yarn typecheck`. Never the gate, never a test folder, never a barrel file into `check:fast`. Orchestrator: `corepack yarn check:workbench` once per milestone.
- Human's rules: look or sound = thin slice then STOP; no tonal language (pitch set, members, voices); American spelling; nothing sounds without asking.

## 3. Key file map (active phase: node trees)
- `pw/components/ArrangerPanel.tsx` (panel, about 900 lines) and `.module.css`; pure geometry in `pw/scene/arrangerGeometry.ts`, `arrangerLanes.ts`, `arrangerDrop.ts`, `arrangerRelations.ts`, `arrangerPreview.ts`.
- `pw/components/ScenePanels.tsx` (Outliner and Properties; `PropertiesBody`), `pw/scene/outlinerRows.ts`, `pw/scene/useScenePlayback.ts`.
- Node runtime for O4a: `pw/runtime/NodeEvaluationRunner.tsx`, `pw/runtime/useNodeEvaluation.ts`.
- Confirmed scenario tables: `arcs/workbench/old/SCENARIOS.objects.md`, `old/SCENARIOS.modifiers.md`; vocabulary: `VOCABULARY.md`.
- Status truth: `arcs/workbench/PROGRESS.md` "Next action". Active arc: node trees (O4a to O4c); the objects arc is archived (`old/ARC.objects.md`). Mute is `MuteButton` in `src/ui/LetterToggle.tsx` (W-86).

## 4. UI only
If the milestone touches UI, read `shell/UI-RULES.md` (and `src/theme/THEMING.md` for color). Skip both for pure-TS milestones.
