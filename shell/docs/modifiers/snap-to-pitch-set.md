# Snap to Pitch Set

**ID:** `snap-to-pitch-set` · **Flow:** `notes -> notes` (`Notes` -> `Notes`)

Quantizes every pitch in the incoming **Notes** data to the nearest member (in cents) of a referenced **Pitch set** or **Pitch classes** data-block.

## Reference Slots

| Slot | UI Label | Accepts | Notes |
| --- | --- | --- | --- |
| `set` | **Pitch set** | `Pitch set`, `Pitch classes` | Required. All items are flattened into one unique set of target pitches in cents. |

## Parameters

| UI Label | Key | Type | Default | Range / Options | Description |
| --- | --- | --- | --- | --- | --- |
| **Repeat** | `repeat` | Boolean | `true` | `On` / `Off` | Repeats the target set every `Period` cents in both directions. When `Off`, only the explicitly listed pitches are targets. **Always `On` when referencing a `Pitch classes` block.** |
| **Period** | `period` | Number (cents) | `1200` | `> 0` (finite) | Interval in cents at which a `Pitch set` repeats (e.g. `1200` for an octave, `1902` for a tritave). **Ignored for `Pitch classes`**, which always repeat at `1200` cents. |

## Behavior & Edge Cases

- **Tie-breaking:** If a pitch is equidistant from two set members (within $10^{-9}$ cents), it snaps to the **lower** pitch.
- **Deduplication:** If multiple pitches in a note event snap to the same target pitch, duplicates are collapsed within that event.
- **Empty pitch set:** Fails with `"Pitch set is empty"`.
