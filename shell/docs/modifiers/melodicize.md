# Melodicize

**ID:** `melodicize` · **Flow:** `rhythm -> notes` (`Rhythm` -> `Notes`)

Pairs the attacks of a **Rhythm** data-block with pitches from a referenced **Pitch set** or **Pitch classes** data-block to produce a **Notes** packet.

## Reference Slots

| Slot | UI Label | Accepts | Notes |
| --- | --- | --- | --- |
| `pitches` | **Pitch set** | `Pitch set`, `Pitch classes` | Required. `Pitch set` supplies exact midicents; `Pitch classes` is placed from base octave 4 in the block's EDO (default 12). Item order and chords/groups are preserved. |

## Parameters

| UI Label | Key | Type | Default | Range / Options | Description |
| --- | --- | --- | --- | --- | --- |
| **Allocation** | `allocation` | Enum | `cycle` (`Cycle`) | `cycle` (`Cycle`), `cycle-rhythm` (`Cycle Rhythm`), `zip` (`Zip`), `cartesian` (`Cartesian`) | How rhythm attacks are paired with pitch items. |
| **Length %** | `articulationPercent` | Integer | `100` | `1`–`200` | Note duration as a percentage of each attack's slot (time to next attack or end of tied span, never across a rest). Values above `100` create overlapping legatos. |

## Allocation Modes

Given $R$ rhythm attacks and $P$ pitch items:

- **Cycle (`cycle`):** Plays one cycle of the rhythm ($R$ attacks). Pitches wrap modulo $P$ (`attackIndex % P`).
- **Cycle Rhythm (`cycle-rhythm`):** Repeats the rhythm enough times to emit every pitch item once ($P$ total attacks), then stops.
- **Zip (`zip`):** Pairs 1-to-1 and stops at $\min(R, P)$ attacks.
- **Cartesian (`cartesian`):** Repeats the rhythm $P$ times and shifts the pitch offset on each realignment so every `(attack, pitch)` combination is visited.

## Edge Cases & Limits

- **Pulse unit:** Uses the rhythm packet's own frame pulse if present; otherwise uses the transport's `pulseUnit`. Adding Melodicize never shifts when attacks fall.
- **Empty pitch set:** Fails with `"Pitch set is empty"`.
- **Event cap:** Aborts with an error if the allocation would create more than **4,096** sounding note events.
