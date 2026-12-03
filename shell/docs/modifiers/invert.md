# Invert

**ID:** `invert` · **Flow:** `notes -> notes` (`Notes` -> `Notes`)

Mirrors pitches in the incoming **Notes** data around an automatic or fixed pitch axis, preserving exact EDO steps and Just Intonation monzos where applicable.

## Reference Slots

None.

## Parameters

| UI Label | Key | Type | Default | Range / Options | Description |
| --- | --- | --- | --- | --- | --- |
| **Mode** | `mode` | Choice | `'on-key'` | `'on-key'`, `'between'`, `'negative'` | `'on-key'` reflects directly around the axis (`2 * axis - pitch`); `'between'` places the mirror plane halfway to the step above; `'negative'` reflects around the Tonic–Fifth axis (`3/2` in JI, best fifth in N-EDO, `+700` cents otherwise). |
| **Fixed Axis** | `useAxis` | Boolean | `false` | `On` / `Off` | When `Off`, uses the midpoint of the incoming notes (`'on-key'` / `'between'`) or the lowest note as tonic (`'negative'`). When `On`, uses `axisMidicents`. |
| **Axis** | `axisMidicents` | Number (midicents) | `6000` | `0`–`12700` | Explicit axis (or tonic in `'negative'` mode) in midicents (`6000` = `C4`) when `useAxis` is `true`. |

## Behavior & Edge Cases

- **Chord ordering:** Note events whose pitches were ascending before inversion remain sorted ascending afterward.
- **Keyboard range:** Fails if any inverted pitch falls outside `0` to `12700` midicents.
- **Empty input:** An empty **Notes** packet passes through unchanged.
