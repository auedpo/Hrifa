# DIGEST: governance (`arcs/governance/`)

## Contracts and shapes
- `scripts/check-boundaries.mjs`: allowlists are `{ 'src/<file>': { max: <count>, reason: '<DECISIONS id>: why' } }` (pattern: `LEGACY_LOCALSTORAGE_ALLOWLIST`, line 136). The script refuses a `reason` whose id is not a row in `DECISIONS.md` (line 475), The rows exist (M1): D2 entries cite `GOVERNANCE-3` (the harmonic-field-lab `engine.ts` entry also `AUDITFIXES-2`), D4 rules `GOVERNANCE-4`.
- Raw Web Audio ratchet (D2): the two regexes in `ARC.md` D2; scope every non-test file outside `src/lib/audio/**`; seven frozen files.
- Hard-zero rules (D4): `src/ui/`, `src/components/`, `src/theme/` never import `src/pages/` (relative or `@/`); `@dnd-kit/*` only in `src/components/Sortable/`; cross-page imports resolved for `@/` too (today the check skips any spec not starting with `.`, line 675).
- Breakage tests (D1): one valid fixture per kind; break one field at a time; required field: `undefined`, wrong type, `NaN` rejected; optional field: wrong type only; nested object: recurse; ranges only where the validator states one. Unchecked fields go in `KNOWN_UNCHECKED` citing `GOVERNANCE-2`. Never tighten a validator in this arc.
- Validators: `validateSynthPatch` (`src/lib/audio/audioSchema.ts:220`), `validateInsertFxList` (`:353`, finite numbers only, no ranges), `createInsertFx` / `createInsertFxSync` (`src/lib/audio/insertFxFactory.ts:519`/`:450`, need an AudioContext: not used by the Node parity tests), `INSERT_FX_REGISTRY` (`src/lib/audio/insertFxRegistry.ts`), `CATALOG` (`src/lib/audio/workletFxCatalog.ts:21`).

## Active constraints
- New tests in `src/lib/audio/parity/` are `.test.ts` (plain Node, no DOM).
- Run only the test file you changed (`corepack yarn vitest <file>`); the gate is the orchestrator's.
- Never run bulk `oxfmt`, `format:write` or `--fix`; fix format by hand in named files.
- Node 24 (`.nvmrc` 24.18.1); see `shell/CLAUDE.md` "Environment notes".

## Owned and shared paths
- Owned: `arcs/governance/`, `src/lib/audio/parity/`, repo-root `AGENTS.md`, `GEMINI.md`, `.githooks/`, `.github/workflows/verify.yml`.
- Shared (lock first; the orchestrator takes locks, builders stop if one is missing): see `ARC.md` Parameters.
- Gate: `corepack yarn check:governance`.
