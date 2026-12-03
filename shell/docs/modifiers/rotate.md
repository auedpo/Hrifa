# Rotate

**ID:** `rotate` · **Flow:** `notes -> notes` (`Notes` -> `Notes`)

Rotates pitch/velocity slots, duration slots, or musical time cyclically across one cycle of the incoming **Notes** data.

## Reference Slots

None.

## Parameters

| UI Label | Key | Type | Default | Range / Options | Description |
| --- | --- | --- | --- | --- | --- |
| **Mode** | `mode` | Choice | `'time'` | `'time'`, `'values'`, `'durations'` | `'time'` shifts the pattern circularly in time within the cycle span (splitting and wrapping notes that cross the boundary); `'values'` rotates chord-slot pitches and velocities across fixed rhythm; `'durations'` rotates chord-slot durations across fixed pitches and onsets. |
| **Amount** | `amount` | Integer | `0` | `-4096`–`4096` | Number of steps (`'time'`) or chord slots (`'values'` / `'durations'`) to rotate. Positive shifts forward; negative shifts backward. |
| **Step (Q)** | `stepQuarters` | Number (quarters) | `0.25` | `1/128`–`64` | Step size in quarter notes used when `mode` is `'time'` (`0.25` = one sixteenth note). Ignored in `'values'` and `'durations'` modes. |

## Behavior & Edge Cases

- **Neutral default:** Starts at `amount` = `0`, leaving incoming notes unchanged until adjusted.
- **Boundary splits (`'time'` mode):** Notes crossing the cycle boundary wrap cleanly to the opposite end; fails if a boundary split would produce a fragment shorter than `1/32` of a quarter note.
- **Empty input:** An empty **Notes** packet passes through unchanged.
