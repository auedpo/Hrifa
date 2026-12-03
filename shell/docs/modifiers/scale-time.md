# Scale Time

**ID:** `scale-time` · **Flow:** `notes -> notes` (`Notes` -> `Notes`)

Stretches or compresses note timing by a rational or decimal factor (augmentation and diminution).

## Reference Slots

None.

## Parameters

| UI Label | Key | Type | Default | Range / Options | Description |
| --- | --- | --- | --- | --- | --- |
| **Factor** | `factor` | String | `'1'` | `1/32768`–`32768` (e.g. `'2'`, `'1/2'`, `'3/2'`, `'0.5'`) | Multiplier applied to durations (and onsets/cycle length in `'whole'` mode). `'2'` doubles lengths; `'1/2'` halves them. |
| **Mode** | `mode` | Choice | `'whole'` | `'whole'`, `'individual'` | `'whole'` scales onsets, durations, and the cycle length together from the start of the cycle (preserving proportional rests when looping). `'individual'` scales each note's duration in place while keeping onsets and cycle length fixed. |

## Behavior & Edge Cases

- **Neutral default:** Starts at `'1'`, leaving timing and cycle length unchanged until adjusted.
- **Minimum note length:** Fails if scaling would make any note shorter than `1/32` of a quarter note.
- **Empty input:** On an empty **Notes** packet, `'whole'` mode still scales the cycle length when `factor` differs from `'1'`.
