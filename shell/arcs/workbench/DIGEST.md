# DIGEST — Workbench Ergonomics Arc B (M5 Object Library & Aliases → M6 Inspector Audit)

## Current Status
- **Arc:** Workbench Ergonomics Arc B (`arcs/workbench`, `M5a`–`M5d`, then `M6`). Predecessor Arc A (`M1`–`M4`) archived in `old/`.
- **Baseline:** `aa17689` (`typecheck` + `check:boundaries` `1266/0` green, `0` open locks).

## Active Contracts & Hard Limits
- **File-size ratchets (`scripts/check-boundaries.mjs`):**
  - `components/ArrangerPanel.tsx <= 63,488 B` — never grow; put M5 Arranger drop & menu wiring in a new file beside `ArrangerPanel.tsx`.
  - `scene/sceneOps.ts <= 49,152 B` — never grow; put M5 operations in new `scene/libraryOps.ts`.
  - `audio/ToneAudioEngine.ts <= 24,576 B` — untouched in Arc B.
- **Confirmed M5 model (2026-11-29 — locked):**
  - Library Object = ordinary `ObjectData` (`trackRef: null`, `parentRef: null`, in no collection's `memberRefs`). Project-wide; survives `migrateTracks`; never plays.
  - Dedicated `objects` dock panel (`OBJECTS_PANEL = 'objects'` in `layout/workbenchWorkspaces.ts` & `layout/workbenchPanels.tsx`); Desk (`W-68`) stays packet-only.
  - One-level `sourceObjectRef?: Ref | null` on `ObjectData` (must point to a library Object, never an alias).
  - Hand-written ref slot `source-object` in `scene/sceneTypes.ts` (`refs`, `mapRefs`, `onRefDeleted` with make-unique-on-delete).
  - Shared from source: `primaryDataRef`, `modifiers`, `registerSpan`, `registerMapping`, `mapping`, future object automation.
  - Per alias: `trackRef`, `parentRef`, `lane`, `timeSpan.start`, `timeSpan.duration`, `contentOffset`, `mute`.
  - Drag MIME: dedicated type separate from `text/plain` reorder and `application/x-hrifa-datablock-id`.
- **Shared boundaries:** M5 needs `0` locks. M6 requires a `src/ui/` lock in `arcs/LOCKS.md` before editing `Kit.tsx`.

## Key File Map (M5)
- M5a: `arcs/workbench/mock-object-library.html`, `arcs/workbench/SCENARIOS.object-library.md`.
- M5b: `DECISIONS.md`, `arcs/workbench/VOCABULARY.md`, `scene/sceneTypes.ts`, `scene/sceneTypes.test.ts`.
- M5c: `scene/evaluateScene.ts`, `scene/libraryOps.ts`, `scene/libraryOps.test.ts`, `scene/sceneOps.ts` (duplicate check), `scene/trackOps.ts` (duplicate Track check), `projects.test.ts`.
- M5d: `components/ObjectsPanel.tsx`, `layout/workbenchWorkspaces.ts`, `layout/workbenchPanels.tsx`, `scene/outlinerRows.ts`, `components/PropertiesPanel.tsx`, new Arranger drop/menu helper beside `components/ArrangerPanel.tsx`.
