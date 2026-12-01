# DIGEST: governance (`arcs/governance/`)

## Contracts and shapes
- `scripts/check-boundaries.mjs`: allowlists are `{ 'src/<file>': { max: <count>, reason: '<DECISIONS id>: why' } }` (pattern: `LEGACY_LOCALSTORAGE_ALLOWLIST`). The script refuses a `reason` whose id is not a row in `DECISIONS.md` (`collectDecisionIds`), The rows exist (M1): D2 entries cite `GOVERNANCE-3` (the harmonic-field-lab `engine.ts` entry also `AUDITFIXES-2`), D4 rules `GOVERNANCE-4`.
- Raw Web Audio ratchet (D2, built M5): `RAW_WEB_AUDIO_CREATE_RE` + `RAW_WEB_AUDIO_NODE_RE` (whitespace before `(` allowed), tag `raw-web-audio`, table `LEGACY_RAW_WEB_AUDIO_ALLOWLIST` (`DEFAULT_CONFIG.rawWebAudio`), every non-test file outside `src/lib/audio/`; seven frozen files 9/8/7/3/2/1/1.
- Hard-zero rules (D4, built M5): exported pure `analyzeImports(rel, text)` (shell-relative POSIX `rel`, resolves `.` and `@/` specifiers) emits `[cross-page-import]`, `[layer-import]` (`src/ui/`, `src/components/`, `src/theme/` → `src/pages/`) and `[dnd-kit-import]` (outside `src/components/Sortable/`); `main()` runs it on every file. Known gaps: BACKLOG "Import-rule gaps".
- Breakage tests (D1): one valid fixture per kind; break one field at a time; required field: `undefined`, wrong type, `NaN` rejected; optional field: wrong type only; nested object: recurse; ranges only where the validator states one. Unchecked fields go in `KNOWN_UNCHECKED` citing `GOVERNANCE-2`. Never tighten a validator in this arc. The case-by-case table is `arcs/governance/BREAKAGE.md` (M7a): read it, it is the spec.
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
