# Reverse

**ID:** `reverse` · **Flow:** `notes -> notes` (`Notes` -> `Notes`)

Reverses incoming **Notes** data either by mirroring positions in time (retrograde) or by reversing the sequence of chord-slot pitches and velocities across the existing rhythm.

## Reference Slots

None.

## Parameters

| UI Label | Key | Type | Default | Range / Options | Description |
| --- | --- | --- | --- | --- | --- |
| **Mode** | `mode` | Choice | `'time'` | `'time'`, `'order'` | `'time'` mirrors note intervals `[s, e]` across the cycle span (`[0, extent]`). `'order'` keeps all onsets and durations fixed and reverses the order of chord-slot pitches and velocities. |

## Behavior & Edge Cases

- **Chord slots (`'order'` mode):** Notes sharing an exact onset move together as a single chord slot.
- **Empty input:** An empty **Notes** packet passes through unchanged.
