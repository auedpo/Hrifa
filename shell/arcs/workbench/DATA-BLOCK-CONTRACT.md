# Data-Block Architecture Contract (`composition-workbench`)

This spec defines the **5-Container + Open-Channels** model and the zero-drift registry guarantees enforced by [contract.test.tsx](../../src/pages/composition-workbench/dataBlocks/types/contract.test.tsx).

## 1. Geometry (5 Finite Containers) vs. Meaning (Open Channels)

Data-block types represent **how musical material is structured in time/space**, not every musical concept. Musical attributes (`pitch`, `rhythm`, `amplitude`, `articulation`, `ponticello`, `filterCutoff`, `oscDetune`, `harmony`, etc.) live as **domain/unit tags and named channels** inside the 5 canonical containers:

| Container | Definition | Primary Editor | Typical Examples |
| --- | --- | --- | --- |
| **`sequence`** | Ordered collection without clock timestamps (flat or nested/ragged lists of lists; a scalar is a 1-item sequence). | `rhythm-roll` (pulse durations) or `sequence-editor` (spreadsheet/list rows) | Pitch set, Pitch classes, Durations, Number series, Articulation tags, Chord banks, Rhythm pools |
| **`events`** | Items placed on a timeline `(onset, duration)` with an optional `voice` (spine) and arbitrary named channels. | `note-roll` (Pitch/Rhythm dual-mode roll; multi-voice / Humdrum-style table projection later) | Notes, Melodies, Drum patterns, Polyphonic phrases, Scored articulations / harmonies |
| **`curve`** | Continuous breakpoints `(t, value, shape)` over musical time or normalized phase. | Curve editor | Envelopes, crescendos, filter cutoff, osc detune, tempo/density contours |
| **`table`** | Rectangular 2D grid (`rows × columns`). | Matrix / Grid editor | Markov transition tables, tuning matrices, multi-stratum wave tables |
| **`scene`** | Hierarchical references, timeline placement, and non-destructive modifiers (`RecordBlock`). | Arranger / Outliner | Scenes, Collections, Tracks, Objects |

### Lists of lists & Multi-voice / Humdrum spines

- **Ragged lists of lists** (chord banks `[[C4, E4, G4], [D4, F4, A4, C5]]`, rhythm pools): stored as nested/grouped entries inside **`sequence`** (`list` or `bank`). Fixed rows × columns belong in **`table`**.
- **Multi-voice / Humdrum spines** (`**kern`, `**dynam`, `**harm`, `*^`/`*v`): represented either inside **`events`** via an optional `voice`/spine channel + custom channels, or across multiple synchronized blocks in a **`scene` / `collection`**. Humdrum-style columnar alignment is a **view/projection** over exact `Rational` onsets, never a separate bespoke packet format.

## 2. Zero-Drift Registry Contract

Every registered `DataBlockType` in `src/pages/composition-workbench/dataBlocks/types/` MUST satisfy:

1. **Explicit `container`**: Every `DataBlockType` (packet and record) declares `container: 'sequence' | 'events' | 'curve' | 'table' | 'scene'`.
2. **Real bound editor (`editorId`)**: Every `PacketDataBlockType` declares an `editorId` registered via `registerDataBlockEditor(...)` and imported in `dataBlockEditors.ts`, so `dataBlockEditorFor(block)` never returns `undefined`. No packet type is a "no editor yet" dead end.
3. **Real operators (`operators`)**: Every `PacketDataBlockType` attaches a non-empty `operators` pack (`dataBlockOperators.ts`). Generic list/bank structures provide at least structural actions (`reverse-order`, `rotate-values`, `duplicate`).
4. **Registry-bound Inspector properties (`propertiesId`)**: Clip/block-level properties (e.g. length, loop, meter) register via `registerDataBlockProperties(id, Component)` and attach via `propertiesId` on the type definition — never hardcoded type checks inside `CompositionInspector.tsx`.
5. **Schema-driven `DataBlockOperatorsPanel`**: Any `Operator` declared on a type (including newly added groups, `params`, and `presets`) renders automatically in `DataBlockOperatorsPanel` without editing JSX in the panel component.
6. **Node → Desk closure**: Every real node output intended for desk capture matches a registered packet type whose bound editor and at least one operator apply cleanly.

## 3. Adding a New Node, Type, Editor, or Operator

- **Adding a node output**: Emit a canonical `DataPacket` shape matching an existing container (`list`, `bank`, `events`, `curve`, `table`). Avoid inventing one-off `domain` tags unless a distinct semantic unit is truly needed.
- **Adding a new `PacketDataBlockType`**:
  1. Register in `src/pages/composition-workbench/dataBlocks/types/<name>.ts` and import in `types/index.ts`.
  2. Set `container`, `editorId` (`'note-roll'`, `'rhythm-roll'`, `'sequence-editor'`, or a newly registered editor imported in `dataBlockEditors.ts`), and `operators`.
  3. Set `creatable: false` if it is a generic catch-all; specific user-creatable types default to `true`.
  4. Run `vitest run src/pages/composition-workbench/dataBlocks/types/contract.test.tsx` to verify zero drift.
