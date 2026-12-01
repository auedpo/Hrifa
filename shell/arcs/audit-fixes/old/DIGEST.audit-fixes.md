# DIGEST: audit-fixes

Builders: read this plus your milestone brief. Nothing else up front.

## Contracts
- Foundation rules FOUNDATION-1..8 apply (see your agent rules): pure logic in `src/lib/` or `*Controller.ts`, `subscribeFrame` + DOM refs for 60fps, `createStore`, `commandRouter`, `sharedAudioContextHost`, no non-test file over 40 KiB, no cross-page imports.
- W-121 (Object Library aliases): `sourceObjectRef` one level only; the source must be a library Object (`trackRef: null`, `parentRef: null`, in no collection) that is not itself an alias.
- Theme: `src/theme/THEMING.md` roles only.

## Boundaries
- Work only in the files your brief names. Shared paths are locked for this arc already (`arcs/LOCKS.md`).
- Never edit `ARC.md`, `PROGRESS.md`, `LOCKS.md`; never commit; never run oxfmt in write mode, `format:write` or `--fix` (a hook blocks bulk formatting; format by hand, check with `oxfmt -c oxfmt.config.mjs --check <file>`).
- Never trigger audio playback. Never run a full suite or a `check:<arc>` gate.

## Environment
- From `shell/`: `export PATH="/c/Users/apoor/tools/node-v24.18.1-win-x64:$PATH"` first (Node 24). Tests: `corepack yarn vitest <one file>`; fast loop: `corepack yarn check:fast <changed source files>`; types: `corepack yarn typecheck`.
- Other builders edit other files in this same worktree at the same time. If `typecheck` fails only in files you did not touch, report it; do not fix them.
- American spelling everywhere.
