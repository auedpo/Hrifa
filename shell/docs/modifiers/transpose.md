# Transpose

**ID:** `transpose` · **Flow:** `notes -> notes` (`Notes` -> `Notes`)

Shifts every pitch in the incoming **Notes** data by a uniform interval in EDO steps, cents, or an exact Just Intonation ratio.

## Reference Slots

None.

## Parameters

| UI Label | Key | Type | Default | Range / Options | Description |
| --- | --- | --- | --- | --- | --- |
| **Unit** | `unit` | Choice | `'edo'` | `'edo'`, `'cents'`, `'ratio'` | Chooses whether transposition is measured in EDO steps, cents, or a frequency ratio. |
| **Steps** | `steps` | Number | `0` | `-1200`–`1200` | Number of steps to transpose when `unit` is `'edo'`. Preserves exact `EdoPitch` steps when `edo` matches the note's EDO and `steps` is an integer. |
| **EDO** | `edo` | Integer | `12` | `1`–`1200` | Equal divisions of the octave used to interpret `steps` when `unit` is `'edo'`. |
| **Cents** | `cents` | Number | `0` | `-12000`–`12000` | Interval in cents when `unit` is `'cents'`. Exact whole-octave multiples (`±1200k`) preserve `MonzoPitch` and `EdoPitch` representations. |
| **Ratio** | `ratio` | String | `'1/1'` | `p/q` or `p:q` (`1`–`1000000`) | Positive integer frequency ratio when `unit` is `'ratio'` (e.g. `'3/2'`, `'5/4'`, `'2/1'`). Preserves exact prime exponents on `MonzoPitch` notes and exact octaves on pure powers of `2`. |

## Behavior & Edge Cases

- **Neutral default:** Starts at `0` steps (`'1/1'` ratio, `0` cents), leaving incoming pitches unchanged until adjusted.
- **Keyboard range:** Fails if any transposed pitch falls outside `0` to `12700` midicents.
- **Empty input:** An empty **Notes** packet passes through unchanged.
