# DIGEST — Workbench Ergonomics Arc C (Playhead Alignment & Multi-Lane Rhythm Realization)

## Current Status
- **Arc:** Workbench Ergonomics Arc C (`arcs/workbench`, `C0`, `M1`–`M4`). Predecessor Arc B (`M5`–`M6`) archived in `old/`.
- **Locks:** `0` open locks in `arcs/LOCKS.md` (no `src/components/` or `src/ui/` edits planned).

## Active Contracts & Hard Limits
- **File-size ratchets (`scripts/check-boundaries.mjs`):**
  - `components/ArrangerPanel.tsx <= 63,488 B` — never grow.
  - `scene/sceneOps.ts <= 49,152 B` — never grow.
  - `audio/ToneAudioEngine.ts <= 24,576 B` — untouched in Arc C.
- **Playhead & Seek (M1, Option A):**
  - Editor playhead (`NotesEditor`, `RhythmRollEditor`) anchors to the opened/selected Arranger Object (`start`, `duration`, `contentOffset`, `mapping`: `loop` / `stretch` / `one-shot`); hidden when Arranger playhead is outside `[start, start + duration)`.
  - Ruler `onSeek` maps local quarters back to Arranger world quarters inside the active Object.
  - Desk fallback (no Object selected): follow whichever placement is currently playing, else hidden.
- **Multi-Lane Rhythm & Velocity (M2–M3):**
  - `packet.metadata.rhythmLanes` holds authoritative per-lane hits `(id, laneId, start, duration, velocity, provenance)`; `packet.items` synchronously holds the composited 1D inter-onset stream for backward compatibility (guarded against stale metadata if `items` is mutated externally).
  - Lanes never truncate other lanes; simultaneous hits across lanes are preserved.
  - `RhythmRollEditor` mounts `VelocityLane` (`gutterWidth={RHYTHM_GUTTER_WIDTH}`, `velocityFill`, `onSetVelocities`); 1D compositing uses max velocity wins on same-onset coincidence.
  - Bare `rhythm` Arranger realization plays through the Track's instrument on `C4` (`6000` midicents) with per-hit durations and inherited velocity.
  - Dynamic lanes: populated lanes (or 1 empty lane on blank block) + `+ Lane` / remove empty lane.
  - `Convert to Notes`: creates a `notes` block with `C4` (`6000` midicents), inherited velocity (default `0.85`), exact durations, and lane provenance.
- **NotesEditor Rhythm View (M4):**
  - Bitwig-style populated-only lanes by default (no 4 invented GM drum pitches), keeping `+ Voice`.

## Key File Map
- M1: `scene/editorPlayheadMap.ts`, `components/DataBlockEditorSlot.tsx`, `src/pages/CompositionWorkbench.page.tsx`, `components/NotesEditor.tsx`, `components/RhythmRollEditor.tsx`.
- M2: `rhythmPacketEdits.ts`, `dataBlocks/types/rhythm.ts`, `scene/evaluateScene.ts`, `scene/modifiers/builtins.ts`, `DECISIONS.md` (`W-122`).
- M3: `components/RhythmRollEditor.tsx`, `rhythmPacketEdits.ts`.
- M4: `rhythmRollModel.ts`, `components/NotesEditor.tsx`.
