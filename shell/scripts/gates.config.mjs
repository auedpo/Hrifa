// Step lists of every `check:<arc>` gate (arcs/gates, GATES-2). Each `check:<arc>` script is
// `node scripts/run-gate.mjs <arc>`; run-gate runs every step in order and never stops at the first failure.
// The commands are the exact strings from arcs/gates/C0.gates-before.md (guarded by src/lib/gates/runGate.test.ts).
export const GATES = {
  workbench: [
    { name: 'typecheck', cmd: 'npm run typecheck' },
    { name: 'boundaries', cmd: 'npm run check:boundaries' },
    {
      name: 'format',
      cmd: 'oxfmt -c oxfmt.config.mjs --check "src/pages/composition-workbench/**/*.{ts,tsx}"',
    },
    { name: 'lint', cmd: 'oxlint -c oxlint.config.mjs src/pages/composition-workbench' },
    { name: 'stylelint', cmd: 'stylelint "src/pages/composition-workbench/**/*.css" --cache' },
    { name: 'vitest', cmd: 'vitest run src/pages/composition-workbench' },
  ],
  hfl: [
    { name: 'typecheck', cmd: 'npm run typecheck' },
    { name: 'boundaries', cmd: 'npm run check:boundaries' },
    {
      name: 'format',
      cmd: 'oxfmt -c oxfmt.config.mjs --check --no-error-on-unmatched-pattern "src/lib/harmonic-field/**/*.{ts,tsx}" "src/pages/harmonic-field-lab/**/*.{ts,tsx}" "src/components/Sortable/**/*.{ts,tsx}"',
    },
    {
      name: 'lint',
      cmd: 'oxlint -c oxlint.config.mjs --no-error-on-unmatched-pattern src/lib/harmonic-field src/pages/harmonic-field-lab src/components/Sortable',
    },
    {
      name: 'stylelint',
      cmd: 'stylelint "src/pages/harmonic-field-lab/**/*.css" "src/components/Sortable/**/*.css" --cache --allow-empty-input',
    },
    {
      name: 'vitest',
      cmd: 'vitest run --passWithNoTests src/lib/harmonic-field src/pages/harmonic-field-lab src/components/Sortable',
    },
  ],
  stage: [
    { name: 'typecheck', cmd: 'npm run typecheck' },
    { name: 'boundaries', cmd: 'npm run check:boundaries' },
    {
      name: 'format',
      cmd: 'oxfmt -c oxfmt.config.mjs --check --no-error-on-unmatched-pattern "src/lib/stage/**/*.{ts,tsx}" "src/components/Stage/**/*.{ts,tsx}" "src/ui/**/*.{ts,tsx}"',
    },
    {
      name: 'lint',
      cmd: 'oxlint -c oxlint.config.mjs --no-error-on-unmatched-pattern src/lib/stage src/components/Stage src/ui',
    },
    {
      name: 'stylelint',
      cmd: 'stylelint "src/components/Stage/**/*.css" "src/ui/**/*.css" --cache --allow-empty-input',
    },
    {
      name: 'vitest',
      cmd: 'vitest run --passWithNoTests src/lib/stage src/components/Stage src/ui',
    },
  ],
  'pitch-output': [
    { name: 'typecheck', cmd: 'npm run typecheck' },
    { name: 'boundaries', cmd: 'npm run check:boundaries' },
    {
      name: 'format',
      cmd: 'oxfmt -c oxfmt.config.mjs --check --no-error-on-unmatched-pattern "src/lib/pitch-output/**/*.{ts,tsx}"',
    },
    {
      name: 'lint',
      cmd: 'oxlint -c oxlint.config.mjs --no-error-on-unmatched-pattern src/lib/pitch-output',
    },
    { name: 'vitest', cmd: 'vitest run --passWithNoTests src/lib/pitch-output' },
  ],
  'affine-focus': [
    { name: 'typecheck', cmd: 'npm run typecheck' },
    { name: 'boundaries', cmd: 'npm run check:boundaries' },
    {
      name: 'format',
      cmd: 'oxfmt -c oxfmt.config.mjs --check --no-error-on-unmatched-pattern "src/lib/affine-focus/**/*.{ts,tsx}" "src/pages/affine-focus/**/*.{ts,tsx}"',
    },
    {
      name: 'lint',
      cmd: 'oxlint -c oxlint.config.mjs --no-error-on-unmatched-pattern src/lib/affine-focus src/pages/affine-focus',
    },
    {
      name: 'stylelint',
      cmd: 'stylelint "src/pages/affine-focus/**/*.css" --cache --allow-empty-input',
    },
    {
      name: 'vitest',
      cmd: 'vitest run --passWithNoTests src/lib/affine-focus src/pages/affine-focus',
    },
  ],
  'interval-placement': [
    { name: 'typecheck', cmd: 'npm run typecheck' },
    { name: 'boundaries', cmd: 'npm run check:boundaries' },
    {
      name: 'format',
      cmd: 'oxfmt -c oxfmt.config.mjs --check --no-error-on-unmatched-pattern "src/lib/consonance/**/*.{ts,tsx}" "src/lib/interval-placement/**/*.{ts,tsx}" "src/pages/interval-placement/**/*.{ts,tsx}"',
    },
    {
      name: 'lint',
      cmd: 'oxlint -c oxlint.config.mjs --no-error-on-unmatched-pattern src/lib/consonance src/lib/interval-placement src/pages/interval-placement',
    },
    {
      name: 'stylelint',
      cmd: 'stylelint "src/pages/interval-placement/**/*.css" --cache --allow-empty-input',
    },
    {
      name: 'vitest',
      cmd: 'vitest run --passWithNoTests src/lib/consonance src/lib/interval-placement src/pages/interval-placement',
    },
  ],
  'ratio-rhythm': [
    { name: 'typecheck', cmd: 'npm run typecheck' },
    { name: 'boundaries', cmd: 'npm run check:boundaries' },
    {
      name: 'format',
      cmd: 'oxfmt -c oxfmt.config.mjs --check --no-error-on-unmatched-pattern "src/lib/ratio-rhythm/**/*.{ts,tsx}" "src/pages/ratio-rhythm/**/*.{ts,tsx}"',
    },
    {
      name: 'lint',
      cmd: 'oxlint -c oxlint.config.mjs --no-error-on-unmatched-pattern src/lib/ratio-rhythm src/pages/ratio-rhythm',
    },
    {
      name: 'stylelint',
      cmd: 'stylelint "src/pages/ratio-rhythm/**/*.css" --cache --allow-empty-input',
    },
    {
      name: 'vitest',
      cmd: 'vitest run --passWithNoTests src/lib/ratio-rhythm src/pages/ratio-rhythm',
    },
  ],
  gates: [
    { name: 'typecheck', cmd: 'npm run typecheck' },
    { name: 'boundaries', cmd: 'npm run check:boundaries' },
    { name: 'vitest', cmd: 'vitest run --passWithNoTests src/lib/gates' },
  ],
  foundation: [
    { name: 'typecheck', cmd: 'npm run typecheck' },
    { name: 'boundaries', cmd: 'npm run check:boundaries' },
    {
      name: 'format',
      cmd: 'oxfmt -c oxfmt.config.mjs --check --no-error-on-unmatched-pattern "src/lib/core/**/*.{ts,tsx}" "src/lib/commands/**/*.{ts,tsx}" "src/lib/audio/**/*.{ts,tsx}"',
    },
    {
      name: 'lint',
      cmd: 'oxlint -c oxlint.config.mjs --no-error-on-unmatched-pattern src/lib/core src/lib/commands src/lib/audio',
    },
    {
      name: 'vitest',
      cmd: 'vitest run --passWithNoTests src/lib/core src/lib/commands src/lib/audio',
    },
  ],
};
