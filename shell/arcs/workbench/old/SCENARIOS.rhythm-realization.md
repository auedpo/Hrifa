# M2 Consumer Check & Behavioral Scenarios — Multi-Lane Rhythm & Velocity

## 1. Proposed Stored Shape (`packet.metadata.rhythmLanes`)

`schemaVersion` remains `1`. A `rhythm` packet (`list | duration` or `rhythmPattern`) keeps `packet.items` synchronously updated as the composited 1D inter-onset stream, and stores authoritative multi-lane hits in `packet.metadata.rhythmLanes`:

```ts
export interface RhythmLaneDef {
  id: string;
  label: string;
  order: number;
}

export interface RhythmLaneHit {
  id: string;
  laneId: string;
  startPulses: number;
  durationPulses: number;
  velocity: number; // clamped 0.01..1, default 0.85
  provenance: Provenance[];
}

export interface RhythmLanesMetadata {
  version: 1;
  /** Signature of `packet.items` values at write time; mismatch invalidates stale `rhythmLanes`. */
  itemsSignature: string;
  lanes: RhythmLaneDef[];
  hits: RhythmLaneHit[];
}
```

- **Legacy / un-annotated packets** (no `metadata.rhythmLanes`, or `itemsSignature` mismatch after a 1D transform): project cleanly from `packet.items` via `rhythmAttacks`, grouping by provenance (`voiceFromItemProvenance`, else `voice:1`) with default velocity `0.85`.
- **Same-lane overlap rule:** Editing on one lane never truncates or deletes hits on another lane. Within the *same* lane, hits may be placed independently or resolved cleanly without affecting other lanes.

---

## 2. Consumer Check Table

| Panel or op | Reads (fields) | Shows or does (with a concrete example) |
| --- | --- | --- |
| `RhythmRollEditor.tsx` + `rhythmPacketEdits.ts` | `packet.metadata.rhythmLanes`, `packet.items`, `packet.frame`, `settings.transport` | Renders populated lanes (or 1 empty lane on a blank block) + `+ Lane`; draws/resizes/moves independent hits per lane without cross-lane truncation; shows `VelocityLane` synced to hit velocities; writes both `metadata.rhythmLanes` and composited `packet.items` on commit. |
| `dataBlocks/types/rhythm.ts` (`buildRhythm`) | `packet.metadata.rhythmLanes` (validated by `itemsSignature`), fallback `packet.items` + `packet.frame`, `context.rhythmSound` | Desk audition (`auditionBlock`) builds one `MusicalPerformanceEvent` per lane hit using exact `startPulses`/`durationPulses` (95% gate) and inherited `velocity` (default `0.85`), using `context.rhythmSound` when provided (e.g. `sound.woodblock` / `sound.drum` for Desk rhythm preview). |
| `scene/evaluateScene.ts` (`useScenePlayback.ts`, `SceneEvaluationContext.tsx`) | `data.primaryDataRef`, `data.trackRef`, `built.plan.events` | When a bare `rhythm` Object sits on a Track with no pitch/notes modifier, realizes its events on the Track's instrument (`instrumentId: 'preview.triangle'`) at single reference pitch **`C4` (`6000` midicents)**, preserving each lane hit's exact duration, velocity, and `registerSpan` / `registerMapping` behavior, routed to `busId: trackId`. |
| `scene/modifiers/builtins.ts` (`melodicizeModifier`) | `packet.items` + composited onset velocities from `packet.metadata.rhythmLanes` | Reads the composited 1D inter-onset stream (`packet.items`) and applies each onset's inherited max velocity across coinciding lanes (e.g. Lane 1 `0.9` + Lane 2 `0.4` at beat 1 -> Melodicize note at beat 1 gets velocity `0.9`; legacy blocks without `rhythmLanes` keep `1` or `0.85`). |
| `rhythmPacketEdits.ts` (`rhythmBlockToNotesBlock` / `Convert to Notes`) | `packet.metadata.rhythmLanes` (or fallback `packet.items`), `packet.frame`, `settings.transport.meter` | Creates a new `notes` (`events \| note`) Desk block where every hit becomes a `NoteEventValue` with single reference pitch **`C4` (`6000` midicents)**, inherited `velocity` (default `0.85`), exact `onset` & `duration`, and preserved lane provenance. |
| `dataBlockTransformPacks.ts` (`rhythmOperators`) | `packet.items`, `packet.frame` | 1D rhythm operators (`Scale by 2`, `Reverse`, `Rotate`) transform `packet.items` directly. On next read, `itemsSignature` mismatch invalidates stale `metadata.rhythmLanes` so the editor & evaluator see the transformed `packet.items` instead of stale lanes. |
| `components/DataBlockPreview.tsx` (`rhythm-bars`) | `packet.items`, `packet.frame` | Draws onset bars from the composited `packet.items` stream — unaffected by `metadata.rhythmLanes` (and reflects all composited onsets across lanes automatically). |
| `projects.ts` / `deskStore.ts` | Full `StoredDataBlock` (`packet.metadata` JSON) | Persists and round-trips `packet.metadata.rhythmLanes` inside IndexedDB and saved project JSON with `schemaVersion: 1`. |
| Cross-page (`scale-explorer`, `harmonic-field-lab`, `affine-focus`, `interval-placement`) | None | Verified in C0: none import `rhythmPacketEdits.ts` or `dataBlocks/types/rhythm.ts`. |

---

## 3. Behavioral Scenarios (S1–S7)

| ID | Setup / Action | Expected Result |
| --- | --- | --- |
| **S1: Non-truncating cross-lane placement** | In `RhythmRollEditor` (pulse = quarter note), Lane 1 has a half-note at beat 1 (`start=0q, dur=2q, vel=0.9`). User adds a quarter-note on Lane 2 at beat 2 (`start=1q, dur=1q, vel=0.5`). | Lane 1's hit stays `start=0q, dur=2q, vel=0.9` (NOT truncated to `1q`). Lane 2's hit stays `start=1q, dur=1q, vel=0.5`. `packet.items` holds the composited 1D inter-onset stream `[1, 1]` (attacks at `0q` and `1q`), and `metadata.rhythmLanes.hits` holds both lane hits intact. |
| **S2: Simultaneous hits across lanes** | Lane 1 has `start=0q, dur=2q, vel=0.9`. User adds a hit on Lane 2 at `start=0q, dur=0.5q, vel=0.4`. | Both hits survive in `metadata.rhythmLanes.hits` (neither is dropped). Bare Arranger realization emits both overlapping `2q` (95% gate) and `0.5q` (95% gate) events at `0q`. Composited 1D stream gives beat 1 onset velocity `max(0.9, 0.4) = 0.9`. |
| **S3: Bare `rhythm` Arranger realization** | Place the S1 `rhythm` block directly on a Track (`trackId = 'trk-1'`) with no pitch modifiers. Evaluate the scene (`evaluateScene`). | Scene events have `busId: 'trk-1'`, `instrumentId: 'preview.triangle'` (Track synth, not `'sound.woodblock'`), `pitch: C4 (6000 mc)`, exact per-hit durations (`2q * 0.95` and `1q * 0.95`), and inherited velocities (`0.9` and `0.5`). Desk `auditionBlock` with explicit `context.rhythmSound` still respects `context.rhythmSound` for rhythm preview. |
| **S4: Velocity inheritance into Melodicize** | Attach a `Melodicize` modifier (with a pitch set) to the S2 `rhythm` Object. | `Melodicize` emits notes at the composited onset times (`0q`, ...), and the note at `0q` inherits velocity `0.9` (`max(0.9, 0.4)`). |
| **S5: `Convert to Notes` defaults** | Click `Convert to Notes` on the S1 `rhythm` block. | Creates a `notes` block on the Desk containing two `NoteEventValue` items: `(onset=0q, dur=2q, pitch=C4 [6000 mc], vel=0.9)` and `(onset=1q, dur=1q, pitch=C4 [6000 mc], vel=0.5)` with each item's lane provenance preserved. (Any hit without explicit velocity defaults to `0.85`.) |
| **S6: Stale-metadata guard on external 1D transform** | Run `Scale by 2` (a 1D `rhythmOperators` action) on the S1 `rhythm` block. | `packet.items` doubles (`[2, 2]`), changing its signature. `itemsSignature` no longer matches `metadata.rhythmLanes.itemsSignature`, so `rhythmPacketToRoll` ignores the stale metadata and projects `[2, 2]` cleanly from `packet.items` (attacks at `0q` and `2q`). |
| **S7: Dynamic lanes & `NotesEditor` Rhythm View folding** | (a) Open a blank `rhythm` block in `RhythmRollEditor`; click `+ Lane`, draw a hit on Lane 2, remove empty Lane 1. (b) Open a `notes` block with 2 populated pitches (`C4`, `G4`) in `NotesEditor` Rhythm View. | (a) Blank `rhythm` block opens with **1** lane (not 4), adds Lane 2 via `+ Lane`, and allows removing empty Lane 1. (b) `NotesEditor` Rhythm View shows **only** the 2 populated pitch/voice lanes (`C4`, `G4`) — no 4 invented GM drum lanes (`C2, D2, F#2, A#2`) — while keeping `+ Voice` for explicit additions. |
