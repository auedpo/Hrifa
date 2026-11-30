# ARC: Governance guards (`arcs/governance/`)

## Goal
Turn the decisions locked in the 2026-11-30 governance Q&A (`_Ideas/Locked Decisions by Branch.md`, revised here after checking every claim against the code) into guards that every agent hits, Claude or not: a self-contained `AGENTS.md`, corrected docs, ratchets in `check-boundaries.mjs`, field-by-field validator tests, `shell/` lint and format in CI, and a tracked git pre-commit hook. When done, a new agent reads one short entry file, cannot add a new raw-audio page, a reverse layer import or a stray `@dnd-kit` import without the gate failing, and cannot commit a wrong-config format blast.

## Parameters
- DECISIONS prefix: `GOVERNANCE` (registered in `GOVERNANCE-1`, M1).
- Owned paths: `arcs/governance/`, `src/lib/audio/parity/` (new), repo-root `AGENTS.md`, `GEMINI.md` (new), `.githooks/` (new), `scripts/gate-receipt.mjs` (new), `.github/workflows/verify.yml`, `.github/workflows/deploy-pages.yml` (the shell Node version line only).
- Shared paths (lock per milestone): `package.json` (setup), `scripts/check-boundaries.mjs`, `scripts/check-fast.mjs`, `src/lib/core/boundaries.test.ts` (human 2026-11-30: "yes it can edit it and the final checkpoint was held and approved by me so it does not need to own it anymore"; `arcs/foundation` closed, lock at M5 as an unowned path), `src/lib/audio/workletFxCatalog.ts`, `src/lib/audio/insertFxRegistry.ts` (only if M6 needs `as const`), root `CLAUDE.md`, `shell/CLAUDE.md` (one sentence, M3), `.claude/agents/reviewer.md`, `.claude/settings.json`, `ARC.template.md`, `shell/ARCHITECTURE.md`, `UI-RULES.md`, `src/theme/THEMING.md`, `WORKFLOW_HANDOFF.md`, `.github/workflows/npm_test.yml` (delete).
- Check command: `corepack yarn check:governance` = `npm run typecheck && npm run check:boundaries && oxfmt -c oxfmt.config.mjs --check --no-error-on-unmatched-pattern "src/lib/audio/parity/**/*.ts" "src/lib/core/boundaries.test.ts" && oxlint -c oxlint.config.mjs --no-error-on-unmatched-pattern src/lib/audio/parity src/lib/core/boundaries.test.ts && vitest run --passWithNoTests src/lib/core/boundaries.test.ts src/lib/audio/parity`.
- Concurrency: as `ARC.template.md`. Built in worktree `.claude/worktrees/governance-arc` (branch `worktree-governance-arc`); coordination files (`LOCKS.md`, `DECISIONS.md`, `BACKLOG.md`) are read and written in the main checkout.

## Decisions (L = locked by the human in the Q&A; R = revised by the orchestrator after verification, human may overturn)
- D1 (L) Validators stay hand-written TypeScript, no Zod or Valibot. Each registry gets a breakage test: start from a valid fixture, break ONE field at a time, expect the validator to reject it. (R) Rules per field kind: required field: `undefined`, wrong type and `NaN` rejected; optional field (`baseUrl?`, `sampleId?`, `orc?`): only a wrong type rejected; nested object (`envelope`): recurse; a range is tested only where the validator states one. A field the validator does not check today goes into the test's `KNOWN_UNCHECKED` list citing `GOVERNANCE-2`, and a BACKLOG item: this arc does NOT tighten validators (a stricter validator can refuse a saved project; that is a storage decision for the human). The list may shrink, never grow.
- D2 (L, R) Raw Web Audio ratchet in `check-boundaries.mjs`: `\.create(Oscillator|Gain|BiquadFilter|IIRFilter|Convolver|DynamicsCompressor|BufferSource|ConstantSource|StereoPanner|Panner|Delay|WaveShaper|PeriodicWave|Analyser|ChannelMerger|ChannelSplitter|MediaElementSource)\(` and `\bnew [A-Za-z]*Node\(`, in every non-test file except `src/lib/audio/**`. Frozen counts (today's narrower grep; the builder records the counts its final regex finds): `harmonic-field-lab/audio/engine.ts` 9, `interval-placement/sonify.ts` 8, `raga-explorer/audio.ts` 7, `affine-focus/audio.ts` 3, `segment-tangent-construction/audio.ts` 2, `composition-workbench/audio/offlineBounce.ts` 1, `harmonic-field-lab/audio/fakeContext.ts` 1. Seven files, not the five the Q&A named.
- D3 (L) The Harmonic Field Lab engine stays under `AUDITFIXES-2`; porting it is a separate decision.
- D4 (R) Hard-zero rules, each 0 today (verified 2026-11-30): `src/ui/`, `src/components/` and `src/theme/` never import `src/pages/`; `@dnd-kit/*` is imported only inside `src/components/Sortable/`; the cross-page check also resolves the `@/` alias (configured in `tsconfig.app.json`, 0 users today). All in `check-boundaries.mjs` (one place, no `oxlint` config lock).
- D5 (R) No shared-path lock guard in the hook. Why: the commits behind AUDITFIXES-3 were the human's own; a "human-only" env bypass can be set by any agent; the "or a `DECISIONS.md` row" escape teaches agents to write rows to pass; and the guard cannot tell whose lock a row is. No blocking file-count limit either: over the last 300 commits a 25-file cap would have fired 44 times and 40 files 17 times, all real renames (largest 184 files). The hook WARNS above 60 staged `shell/src` files. The guard against a wrong-config format blast is `oxfmt -c oxfmt.config.mjs --check` on the staged files, which fails it directly.
- D6 (R) `core.hooksPath` is per clone, not tracked: the setup line (`git config core.hooksPath .githooks`) goes in `AGENTS.md` and `shell/CLAUDE.md` "Per-checkout files", and `check:fast` prints a warning when it is unset. `AGENTS.md` forbids `git commit --no-verify` for agents.
- D7 (L, R) CI: `.github/workflows/verify.yml` gets a `shell` job (`node-version-file: shell/.nvmrc`, `corepack enable`, `yarn install --immutable`, `typecheck`, `check:boundaries`, `lint`, `format:test`, `build`). `deploy-pages.yml` already runs `yarn build` (typecheck, boundaries, build) on every push to `main`; it switches from Node 22 to `.nvmrc`. A step is enabled only after CI's own baseline run on this branch shows it green; a red one gets a BACKLOG item instead. vitest joins after dependency D0. Baselines run on GitHub, not the PC. `shell/.github/workflows/npm_test.yml` (never runs: GitHub reads workflows only from the repo root) is deleted.
- D8 (L, R) Checkbox rule: an acceptance box in any `ARC.md` is ticked only when the same `PROGRESS.md` log line records the gate command and its pass/fail counts, and (from M10b) a passing gate receipt (D17) matches the staged code. It lives in `ARC.template.md` and `reviewer.md` (not `shell/CLAUDE.md`). `reviewer.md` gains a claim-vs-code step (every new `DECISIONS.md`/`PROGRESS.md`/`ARCHITECTURE.md` claim checked against the diff), and its step 1 stops reading `DECISIONS.md` and `shell/ARCHITECTURE.md` whole (`reviewer.md:11` today): grep by id or heading.
- D9 (L) Root `AGENTS.md` rewritten to stand alone (30 to 40 lines): its own read order (root layout, `shell/CLAUDE.md`, the active arc's `DIGEST.md` plus milestone section; `DECISIONS.md` and every `ARCHITECTURE.md` by grep only), the safety rules inline (Node 24 not 26 with the portable path; never bulk `oxfmt`/`format:write`, fix format by hand on named files; never write files with PowerShell 5.1 `Set-Content`/`WriteAllText`; no audio without asking; no `--no-verify`), two reading rules from the 2026-11-30 Antigravity transcripts (its reader cut `DECISIONS.md` at 46,080 of 272,045 bytes; a PowerShell `Select-String -Path "src\**\*.ts"`, which does not recurse, reported 5 suppressions for about 47): "your file reader may truncate: grep large files by id, never read them whole" and "count with `git grep -c`, and check any count you report a second way", the review order (D17), the `Agent:` trailer (D16), the hook setup line and the check commands. `GEMINI.md` is one line pointing to `AGENTS.md`. Root `CLAUDE.md` read order: "grep `shell/DECISIONS.md` by id" instead of reading it.
- D10 (R) `WORKFLOW_HANDOFF.md` is a portable template for new projects (its section 9 is a bootstrap prompt), so section 5 keeps its copies, labeled "snapshot; Hrifa's live definitions are `shell/.claude/agents/*.md`". `shell/CLAUDE.md:71` ("kept in step") is corrected; nothing else in `shell/CLAUDE.md` changes.
- D11 (L, R) `THEMING.md` §7 points to `UI-RULES.md` §6 (no icon library exists in `package.json`); `THEMING.md:136` ("not built yet") is marked as a plan. `UI-RULES.md` §6 gains the locked Extended-tier allowance (native 20×20 or 24×24 at 1:1); the Q&A only named THEMING, but the rule lives in §6.
- D12 (L, R) A short "Recipes" list at the top of `shell/ARCHITECTURE.md` links only to sections that exist ("Where a new page plugs in", workbench "Adding a node with playback", the persistence rule D13). Missing recipes become BACKLOG items, written the next time someone follows that path; none is invented now.
- D13 (R) Persistence rule (from workbench `ARCHITECTURE.md` "Browser persistence" and W-10): desk records go to `deskStore` (IndexedDB); other authored workbench state that travels with a project goes through `usePersistentState` under `hrifa.composition-workbench.`; per-viewer preferences on any page and state on non-workbench pages use `createPersistedStore` with a key outside that prefix. The 23-file `LEGACY_LOCALSTORAGE_ALLOWLIST` stays frozen.
- D14 (L) Typography (Studio default, Extended opt-in on `foundation.ts` tokens), icons and the three drag-and-drop lanes are recorded as `DECISIONS.md` rows. No new mechanical check for them in this arc beyond D4.
- D15 (L) `SYNTH_REGISTRY` is designed in the Dual-Resonator arc (with `fm` as the second consumer); the existing 11 synth kinds stay hand-coded behind the D1 tests. Synth automation is out of scope.
- D16 (R, human OK 2026-11-30) Every commit message ends with `Agent: <tool>` (`claude-code`, `antigravity`, `codex`, `human`, ...). A `commit-msg` hook in `.githooks/` refuses a message without it. Why: the 2026-11-28 to 11-30 commits behind AUDITFIXES could be attributed only because Claude's carry a co-author line and the others carry nothing.
- D17 (R, human 2026-11-30: "there are times where I don't have the usage available to run a claude reviewer") Review order, highest available wins: (1) Claude `reviewer`; (2) a fresh session in another tool (Gemini, Codex) with `shell/.claude/agents/reviewer.md` as its prompt, given only the diff and the milestone's criteria, never the builder's report; (3) none: the milestone stays "built, unreviewed" in `PROGRESS.md`, its work stays on its branch and is not merged to `main`, and unreviewed milestones get one batched review later. The builder's own session never reviews its own work. The log line records `reviewed by: <tool>`. Independent of all three, the gate receipt: `scripts/gate-receipt.mjs <check-script>` runs the gate and appends `date | hash of the staged diff outside shell/arcs/ | command | exit code | pass/fail counts` to the arc's `RECEIPTS.md`; the pre-commit hook refuses a commit that turns an `ARC.md` `[ ]` into `[x]` unless the last receipt has exit 0 and the current hash. Not tamper-proof (an agent could forge a line by hand), but it makes the honest path the easy one and a false tick a deliberate act.

## Dependency D0 (not this arc's paths)
DONE 2026-11-30 by this arc (`8251d53`, `c3501c8`, "D0 step 4-5" commit): `check:workbench` green at 6 workers (194 files, 2394 passed, 1 skipped). M9's vitest step may use it.
- Checkpoint decisions (human, 2026-11-30): "it looks good to me" (ARC.md approved, rule 16). "If we can fix the 14 failing test I would like to just get that done": this arc runs D0 itself, before Setup, under locks on the failing test files (human OK for the workbench-owned paths; Arc C is only drafted). "If you think m8 is helpful for future expansion - I say go for it": M8 is in (orchestrator: yes, data blocks and modifiers are the registries new features extend most).
- Checkpoint decisions (human, 2026-11-30, D0): "Stop cancels" a pending scene start (done, `c3501c8`); scene playback messages shown nowhere: "Backlog it" (BACKLOG item, its test skipped).

## Non-goals
No lock-guard hook, no `Slider`, suppression-count or SVG-size checks (no locked rule behind them; the audit's suppression count of 5 is about 47), no `CHAINS.md`, no `DECISIONS.md` index or archive split, no validator tightening, no AuditionPlayer, `uiFonts`, `packet.metadata`/`RecordBlock` typing or `ToneAudioEngine` move (each a BACKLOG item, M1).

## Milestones
### Setup (orchestrator, after the human approves this file)
- Lock `package.json`, add `check:governance` (Parameters), commit `arcs/governance/` + `package.json`, release. Acceptance: `corepack yarn check:governance` green (boundaries test only; parity folder empty).

### C0: Context scan (orchestrator)
- As the template; plus confirm D2 and D4 counts are unchanged at the current `main`.

### M1: DONE 2026-11-30 (commit "governance M1"). Ids: GOVERNANCE-1 registers the prefix; D1 = GOVERNANCE-2, D2 = 3, D4 = 4, D5 = 5, D6 = 6, D7 = 7, D8 = 8, D11 = 9, D13 = 10, D14 = 11, D16 = 12, D17 = 13. BACKLOG: section "Governance: follow-ups left out of the arc" plus the D15 note on the Dual-Resonator item.

### M2: DONE 2026-11-30 (commit "governance M2"): `AGENTS.md` (32 lines), `GEMINI.md` (imports it with `@./AGENTS.md`), root `CLAUDE.md` greps `DECISIONS.md` by id.
- Acceptance: [x] `AGENTS.md` at most 40 lines, no instruction to read `DECISIONS.md` whole, contains the five safety rules and the hook setup line. [x] Human asked Antigravity (2026-11-30): it auto-loads only `AGENTS.md`, "as a workspace rule", and reads none of the files it points to. That ran in the main checkout (old `AGENTS.md`). Re-asked on the worktree folder: it loaded `AGENTS.md` and `GEMINI.md` and quoted the new first safety rule (Node 24) word for word.

### M3: DONE 2026-11-30 (commit "governance M3"): THEMING §7 points to UI-RULES §6 and its status is a plan; UI-RULES §6 Extended-tier icons; `shell/ARCHITECTURE.md` "Recipes" (3 links) and the GOVERNANCE-10 persistence bullet; `shell/CLAUDE.md` two sentences (D10, D6); `WORKFLOW_HANDOFF.md` §5 a snapshot.
- Acceptance: [x] `grep -n "library Mantine already uses" src/theme/THEMING.md` finds nothing. [x] `shell/CLAUDE.md` diff is two sentences.

### M4: DONE 2026-11-30 (commit "governance M4"): `reviewer.md` step 1 greps by id or heading, step 3 checkbox rule, new step 4 claim-vs-code (steps now 0 to 8); `ARC.template.md` checkbox rule, and its C0 greps `DECISIONS.md` (consistency with `AGENTS.md`).
- Acceptance: [x] `reviewer.md` step 1 names no whole-file read of `DECISIONS.md` or `shell/ARCHITECTURE.md`; the claim-vs-code step exists. [x] `ARC.template.md` states the checkbox rule.

### M5: Boundary checks (builder, 100k tokens, target 40 calls; locks `scripts/check-boundaries.mjs`, `src/lib/core/boundaries.test.ts` (human OK 2026-11-30))
- DONE 2026-11-30 (commit "governance M5"): `raw-web-audio` ratchet (7 files frozen 9/8/7/3/2/1/1, GOVERNANCE-3) and exported `analyzeImports` with `[layer-import]`, `[dnd-kit-import]` and `@/`-aware `[cross-page-import]` (GOVERNANCE-4); 5 new tests. Reviewed by: claude-code (opus), PASS.
- Acceptance: [x] `check:boundaries` 0 violations. [x] `boundaries.test.ts` has one test per new rule that feeds a violating source string and expects the violation (relative and `@/` forms; `create*` and `new *Node(`). [x] check:governance passes.

### M6: Exhaustive worklet catalog (builder, 60k, target 25 calls; lock `workletFxCatalog.ts`)
- DONE 2026-11-30 (commit "governance M6"): `INSERT_FX_REGISTRY` = inner `REGISTRY` `satisfies` the old type (exported type unchanged); derived `WorkletFxTypeId` (8 ids); `CATALOG: Record<WorkletFxTypeId, WorkletFxSpec>` (missing or extra key is a `tsc` error; proved with `creamCoat`, TS2741); `WORKLET_FX_TYPE_IDS` exported for the parity test. Reviewed by: claude-code (opus), PASS.
- Acceptance: [x] typecheck green. [x] `src/lib/audio/parity/workletCatalog.parity.test.ts` asserts the catalog keys equal the registry's worklet ids.

### M7a: Breakage tables (orchestrator, no code)
- DONE 2026-11-30 (commit "governance M7a"): tables in `arcs/governance/BREAKAGE.md`. No row needs a storage decision; KNOWN_UNCHECKED: sampler `baseUrl`, sampler `envelope`, a missing insert FX param key.

### M7b: SynthPatch breakage test (builder, 100k, target 40 calls; owned path)
- DONE 2026-11-30 (commit "governance M7b"; reviewed with M7c in commit "governance M7c": claude-code (opus), PASS; review fix: test that `FIELDS` lists every fixture field): `synthFixtures.ts` (`SYNTH_FIXTURES` typed one entry per `SynthPatch['kind']`, so a new kind without a fixture is a `tsc` error) and `synthPatch.parity.test.ts` (249 generated cases: 247 reject, 2 accepted = `KNOWN_UNCHECKED`; plus 3 fixed tests).
- Acceptance: [x] one generated case per table row; [x] `KNOWN_UNCHECKED` entries each cite a `GOVERNANCE` id; [x] check:governance passes.

### M7c: Insert FX breakage test (builder, 60k, target 25 calls; owned path)
- DONE 2026-11-30 (commit "governance M7c"; reviewed with M7b: claude-code (opus), PASS): `insertFx.parity.test.ts`, 567 generated cases over all 18 types (489 reject, 78 accepted = `KNOWN_UNCHECKED` missing param key), plus fixtures-valid, undefined list, accepted-set-equals-list and 18 descriptor checks (`min < max`, default in range, default keys). No descriptor default is out of range.
- Acceptance: [x] one generated case per table row; [x] `KNOWN_UNCHECKED` entries each cite a `GOVERNANCE` id; [x] check:governance passes.
- Checkpoint decision (human, 2026-11-30): "we can batch those reviews": one reviewer pass (D17 order) over M7b and M7c together, after M7c; M7b is committed as "built, unreviewed" and stays on this branch.

### M8 (optional, human decides): DataBlock and Modifier breakage tests
- Same pattern over `dataBlockTypes()` (`createBlank`, `validateBlock`) and `modifierDefs()` (`defaults()`, `validateParams`). Lives in `src/pages/composition-workbench/` (workbench-owned): needs the human's OK and locks. Two builder runs, 100k each.

### M9: CI (orchestrator; owned workflows, lock-free)
- D7. Push the branch, read the `shell` job's baseline, enable the green steps, BACKLOG the red ones, switch `deploy-pages.yml` to `.nvmrc`, delete `npm_test.yml`.
- Acceptance: [ ] the `shell` job is green on the branch push (run link in PROGRESS). [ ] vitest step present only if D0 has landed; otherwise a BACKLOG item.

### M10: Pre-commit hook and formatter guard (builder, 60k, target 30 calls; locks `scripts/check-fast.mjs`, `.claude/settings.json`)
- `.githooks/pre-commit` (POSIX `sh`, staged paths read with `-z` so `Data Files` works): runs `node shell/scripts/check-boundaries.mjs` and `oxfmt -c oxfmt.config.mjs --check` on staged `shell/**/*.{ts,tsx}`; warns above 60 staged `shell/src` files; exits 0 when nothing under `shell/` is staged. `check-fast.mjs` warns when `core.hooksPath` is not `.githooks`. `guard_formatter.py` wired in the tracked `shell/.claude/settings.json` through `$CLAUDE_PROJECT_DIR` (no hardcoded path); the orchestrator then removes the local entry from `settings.local.json`.
- Also `.githooks/commit-msg` (D16): refuses a message without an `Agent:` line.
- Acceptance (orchestrator runs each in the worktree, unstaging after): [ ] a staged file with double quotes is refused and named; [ ] a clean staged change passes in under 5 s; [ ] 61 staged files print the warning and pass; [ ] a message without `Agent:` is refused; [ ] a Claude session started in `shell/` blocks a bare `oxfmt` call.

### M10b: Gate receipts (builder, 60k, target 30 calls; owned `.githooks/`, lock `scripts/`)
- D17: `scripts/gate-receipt.mjs` and the pre-commit check on `[ ]` to `[x]` in any `arcs/*/ARC.md`. `ARC.template.md` and `AGENTS.md` name the command.
- Acceptance: [ ] ticking a box with no receipt is refused; [ ] with a passing receipt for the staged code it passes; [ ] changing one code line after the receipt makes it refuse again; [ ] a receipt with a non-zero exit is refused.

### M11: Review and close (reviewer once over the whole diff, by D17 order; gate; human checkpoint)

## Stop-and-ask conditions
- A breakage row needs a validator to refuse data it accepts today (storage decision).
- A CI baseline step is red for reasons outside this arc.
- A shared path is locked by another arc.
- Any look decision (Extended-tier font weights are open, see PROGRESS).

## Budget
Max 2 builder attempts per milestone. Builder total if M8 is cut: about 440k tokens (M5 100k, M6 60k, M7b 100k, M7c 60k, M10 60k, M10b 60k) plus one review pass (D17 order); M8 adds about 200k. Any builder run may happen in another tool; its review then follows D17.
