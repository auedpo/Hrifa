# Breakage tables (M7a, D1 / GOVERNANCE-2)

Read from `validateSynthPatch` (`src/lib/audio/audioSchema.ts:220`) and `validateInsertFxList` (`:353`) on 2026-11-30. M7b and M7c generate ONE test case per (field, break) below. "reject" = the validator returns a string; "KNOWN_UNCHECKED" = it returns `null` today, so the case asserts acceptance and lists the field in `KNOWN_UNCHECKED` (citing GOVERNANCE-2; the list may shrink, never grow). No row needs a storage decision: nothing here tightens a validator.

## Break values
- `missing`: delete the key (the value is `undefined`).
- `wrongType`: number field → `'1'`; string or enum field → `42`; boolean → `'true'`; array → `'x'`; object → `'x'`.
- `NaN`: number fields only.
- Required field: `missing`, `wrongType`, `NaN` (numbers) → reject. Optional field (`?`): `wrongType` only → reject.
- Ranges and enum values are tested only where the validator states them (column "extra").

## SynthPatch (11 kinds)
Valid fixtures: one per kind in `src/lib/audio/parity/synthFixtures.ts`, values copied from `defaultPatchForKind` (`src/pages/composition-workbench/components/SynthPatchControls.tsx:92-187`; `src/lib/` may not import pages, FOUNDATION-6), except: sampler `sampleUrls: { C4: 'C4.mp3' }` (the default is empty), csound literal values (`presetId: 'fixture'`, `k1..k4` any finite numbers; the default reads a preset), plus every optional field filled with a valid value (sampler `baseUrl` and `envelope`, modal `exciter`/`noiseTone`/`attackSec`/`bodyResonance`, granular `sampleId`, csound `orc`) so their breaks can be tested. Each fixture must pass `validateSynthPatch` (first assertion).

| kind | field (type) | extra breaks → reject | KNOWN_UNCHECKED |
| --- | --- | --- | --- |
| all | `kind` (string, required) | `'nope'` | - |
| all | the patch itself | `'x'` (not an object) | - |
| preset | `instrumentId` (string) | `''` | - |
| subtractive | `oscillator` (enum) | `'noise'` | - |
| subtractive | `detuneCents`, `subLevel`, `filterQ` (number) | - | - |
| subtractive | `filterCutoffHz` (number) | `0` | - |
| subtractive | `filterType` (enum) | `'notch'` | - |
| fm | `harmonicity` (number) | `0` | - |
| fm | `modulationIndex` (number) | - | - |
| fm, am | `carrierType`, `modulatorType` (enum) | `'noise'` | - |
| am | `harmonicity` (number) | `0` | - |
| pluck | `attackNoise`, `dampeningHz`, `resonance` (number) | - | - |
| additive | `partials` (array) | `[]`, `['1']`, `[NaN]` | - |
| sampler | `sampleUrls` (object) | `{ C4: 42 }` | - |
| sampler | `baseUrl?` (string) | - | `wrongType` `42` is accepted |
| sampler | `envelope?` (object) | - | `wrongType` `'x'` and every inner field are accepted (never checked) |
| modal | `ratios` (array) | `[]`, 25 entries, `[0]`, `[-1]`, `[NaN]`, `['1']` | - |
| modal | `decaySec` (number) | `0` | - |
| modal | `damping`, `strikeHardness`, `inharmonicity` (number) | - | - |
| modal | `exciter?` (enum) | `'pluck'` | - |
| modal | `noiseTone?`, `attackSec?`, `bodyResonance?` (number) | - | - |
| waveguide | `pluckPosition`, `damping`, `brightness`, `stiffness` (number) | - | - |
| waveguide | `exciter` (enum) | `'mallet'` | - |
| granular | `sampleId?` (string) | - | - |
| granular | `position`, `grainSizeMs`, `density`, `scatter`, `spray`, `reverse` (number) | - | - |
| csound | `presetId` (string) | `''` | - |
| csound | `orc?` (string) | - | - |
| csound | `k1`, `k2`, `k3`, `k4` (number) | - | - |

`envelope` (object, required) on subtractive, fm, am, additive: `missing` and `wrongType` → reject, then recurse: `attack`, `decay`, `release` (number) with extra `-1` → reject; `sustain` (number) with extra `-0.1` and `1.5` → reject.

Not tested (the validator states no range or membership): which `instrumentId`s exist; numeric ranges other than those above; extra unknown keys.

## Insert FX slots (`validateInsertFxList`)
Valid fixture per registry type: `createInsertFxSlot('slot-1', type)` (`audioSchema.ts:163`, defaults from the descriptor), plus `mix: 0.5`. Each must pass `validateInsertFxList([slot])` (first assertion).

| field (type) | extra breaks → reject | KNOWN_UNCHECKED |
| --- | --- | --- |
| the list | `'x'` (not an array) | - |
| a slot | `'x'` (not an object) | - |
| `id` (string) | `''`; two slots with the same id | - |
| `type` (string) | `'nope'` | - |
| `enabled` (boolean) | - | - |
| `params` (object) | `[]` | - |
| `params.<key>` for every param of every descriptor (number) | `Infinity` | `missing` (a deleted key) is accepted |
| `mix?` (number) | `-0.1`, `1.1` | - |

Plus (M7c): every descriptor param's `default` lies within its own `min`/`max`.

Not tested: values outside a descriptor's `min`/`max` (the validator states no range); unknown extra param keys; params that do not belong to the slot's type.

## Notes for BACKLOG ("Validator tightening")
- `filterType` is checked with `String(value)`, so `['lowpass']` passes (the `wrongType` value `42` is rejected, so no case fails).
