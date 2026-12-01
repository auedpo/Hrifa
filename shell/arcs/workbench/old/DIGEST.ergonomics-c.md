# DIGEST — Workbench Ergonomics Arc C (Playhead Alignment & Multi-Lane Rhythm Realization)

## Current Status
- **Arc:** Workbench Ergonomics Arc C (`arcs/workbench`, `C0` + `M1`–`M4` **complete and archived** in `old/ARC.ergonomics-c.md`).
- **Locks:** `0` open locks in `arcs/LOCKS.md`.

## Active Contracts & Hard Limits
- **File-size ratchets (`scripts/check-boundaries.mjs`):**
  - `components/ArrangerPanel.tsx <= 63,488 B`, `scene/sceneOps.ts <= 49,152 B`, `audio/ToneAudioEngine.ts <= 24,576 B`.
- **Playhead & Seek (M1, `W-122`):**
  - `scene/editorPlayheadMap.ts` + `scene/useEditorPlayhead.ts` anchor `NotesEditor` & `RhythmRollEditor` playhead/seek to `sceneSession.selectedId` (`loop`/`stretch`/`one-shot` + `contentOffset`, hidden outside `[start, start + duration)`), with Desk fallback to active placement.
- **Multi-Lane Rhythm & Velocity (M2–M3b, `W-122`):**
  - `packet.metadata.rhythmLanes` (`version: 1`, `itemsSignature` stale guard) stores non-truncating per-lane hits `(id, laneId, startPulses, durationPulses, velocity, provenance)`; `packet.items` synchronously holds the composited 1D inter-onset stream.
  - `RhythmRollEditor` provides dynamic lanes (1 on blank + `+ Lane`/`- Lane`), all 6 non-pitch tools (`Pointer`, `Time`, `Pencil`, `Paint`, `Knife`, `Eraser`), and unified `VelocityLane` (with ramps).
  - Bare `rhythm` Arranger Objects realize via Track synth (`preview.triangle`) on `C4` (`6000` mc) with per-hit durations & velocities; `Melodicize` inherits composited per-onset max velocity; `Convert to Notes` emits `C4` (`6000` mc), inherited velocity (`0.85` default), and `convert-to-notes` provenance (opens in Pitch view).
- **NotesEditor Rhythm View & Mode Memory (M3–M4):**
  - `DEFAULT_RHYTHM_VOICE_COUNT = 1` (`rhythmRollModel.ts`): Rhythm View folds to populated pitches/voices only (+ 1 row on blank, `+ Voice` up to 16).
  - `noteEditorPreferences.ts` remembers per-block `Pitch | Rhythm` overrides (`editorModeByBlockId`, max 200 keys).

## Key File Map
- M1: `scene/editorPlayheadMap.ts`, `scene/useEditorPlayhead.ts`, `components/NotesEditor.tsx`, `components/RhythmRollEditor.tsx`.
- M2: `rhythmPacketEdits.ts`, `dataBlocks/types/rhythm.ts`, `dataBlocks/auditionPlans.ts`, `scene/{evaluateScene.ts,useScenePlayback.ts,SceneEvaluationContext.tsx}`, `scene/modifiers/builtins.ts`, `components/ObjectsPanel.tsx`.
- M3–M4: `components/RhythmRollEditor.tsx`, `rhythmRollModel.ts`, `noteEditorPreferences.ts`, `components/NotesEditor.tsx`.
