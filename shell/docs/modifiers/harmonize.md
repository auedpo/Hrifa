# Harmonize

**ID:** `harmonize` · **Flow:** `notes -> notes` (`Notes` -> `Notes`)

Stacks additional pitches from a referenced **Pitch set** or **Pitch classes** data-block above each incoming pitch.

## Reference Slots

| Slot | UI Label | Accepts | Notes |
| --- | --- | --- | --- |
| `set` | **Pitch set** | `Pitch set`, `Pitch classes` | Required. Flattened into a unique set of candidate pitches in cents. |

## Parameters

| UI Label | Key | Type | Default | Range / Options | Description |
| --- | --- | --- | --- | --- | --- |
| **Voices** | `voices` | Integer | `3` | `2`–`8` | Total number of pitches per incoming pitch (the original pitch plus up to `Voices - 1` added pitches above it). |
| **Step** | `step` | Integer | `1` | `1`–`4` | Stride upward through the set. `1` takes consecutive members above; `2` skips every other member (e.g. thirds in a 7-note scale). |
| **Repeat** | `repeat` | Boolean | `true` | `On` / `Off` | Repeats the target set every `Period` cents upward. **Always `On` when referencing a `Pitch classes` block.** |
| **Period** | `period` | Number (cents) | `1200` | `> 0` (finite) | Interval in cents at which a `Pitch set` repeats. **Ignored for `Pitch classes`**, which always repeat at `1200` cents. |

## Behavior & Edge Cases

- **Original pitch preserved:** The incoming pitch is always kept as the lowest voice of its harmonized group, even if it is not a member of the referenced set.
- **Finite sets (`Repeat` Off):** Only set members strictly above the incoming pitch (by more than $10^{-9}$ cents) are candidates. If fewer than `(Voices - 1) * Step` members exist above it, harmonization stops early with fewer voices rather than wrapping.
- **Chord input:** If an incoming note event already contains multiple pitches, each pitch is harmonized independently and duplicate pitches within the event are collapsed.
- **Empty pitch set:** Fails with `"Pitch set is empty"`.
