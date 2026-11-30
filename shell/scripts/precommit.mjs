// Pre-commit checks, run by `.githooks/pre-commit` from `shell/`: `node scripts/precommit.mjs`.
//
// Checks only the staged `src/**` files (decisions GATES-1, D1 and D2 in arcs/gates/ARC.md):
//   format (oxfmt --check), lint (oxlint), stylelint on .css, boundaries, typecheck (two tsc commands).
// Boundaries and typecheck are project-wide: an error in a staged file BLOCKS the commit, an error anywhere else
// prints as a warning, because another session's unfinished edit must not block this commit.
// Partially staged files (also modified in the working tree) are checked as their staged content for format and
// lint; typecheck always sees the working tree.
//
// Test hook: PRECOMMIT_FILES=a.ts,b.css (paths relative to shell/) pretends those files are staged and nothing is
// partially staged. Used to time the full path without staging anything.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SHELL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Git commands run from the repo top: inside a hook git exports GIT_DIR (and GIT_INDEX_FILE, which must be kept so
// `git commit -- <paths>` is checked against its temporary index), and with GIT_DIR set git treats the cwd as the
// work tree root, so running them from shell/ would list `shell/...` paths and diff against the wrong tree.
const REPO_DIR = path.resolve(SHELL_DIR, '..');
const IS_WIN = process.platform === 'win32';

export const normalizePath = (p) => p.trim().replace(/\\/g, '/').replace(/^\.\//, '');

/** Repo-top paths (`shell/src/x.ts`) -> paths relative to shell/ (`src/x.ts`); paths outside shell/ are dropped. */
export const toShellRelative = (paths) =>
  paths
    .map(normalizePath)
    .filter((p) => p.startsWith('shell/'))
    .map((p) => p.slice('shell/'.length));

/** Split staged paths (relative to shell/) into what each tool gets. */
export function classifyStaged(staged) {
  const files = [...new Set(staged.map(normalizePath).filter(Boolean))];
  const inSrc = files.filter((f) => f.startsWith('src/'));
  return {
    files,
    src: inSrc,
    code: inSrc.filter((f) => /\.(ts|tsx)$/.test(f)),
    css: inSrc.filter((f) => f.endsWith('.css')),
  };
}

/** Staged files that also have unstaged changes in the working tree. */
export function findPartial(staged, unstaged) {
  const un = new Set(unstaged.map(normalizePath));
  return [...new Set(staged.map(normalizePath))].filter((f) => un.has(f));
}

/** `src/x.ts(12,3): error TS2322: msg` -> { file, text } (null for other lines). */
export function parseTscLine(line) {
  const m = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/.exec(line.trim());
  if (!m) return null;
  return { file: normalizePath(m[1]), text: line.trim() };
}

/** `  [tag] src/x.ts ...` -> { file, text } (null for other lines). A metadata line names a non-file token. */
export function parseBoundaryLine(line) {
  const m = /^\s*\[([\w-]+)\]\s+(\S+)/.exec(line);
  if (!m) return null;
  return { file: normalizePath(m[2]), text: line.trim() };
}

/** Sort tool output lines into blocking (names a staged file) and warnings (everything else). */
export function splitIssues(lines, stagedFiles, parse) {
  const staged = new Set(stagedFiles.map(normalizePath));
  const blocking = [];
  const warnings = [];
  for (const line of lines) {
    const parsed = parse(line);
    if (!parsed) continue;
    if (staged.has(parsed.file)) blocking.push(parsed.text);
    else warnings.push(parsed.text);
  }
  return { blocking, warnings };
}

export const formatFixCommand = (file) => `node_modules/.bin/oxfmt -c oxfmt.config.mjs ${file}`;

export function formatMessage(file) {
  return `oxfmt: ${file} is not formatted.\n  Fix: ${formatFixCommand(file)}  then \`git add ${file}\` again.`;
}

export function lintMessage(file, toolOutput) {
  return `oxlint: ${file} has lint errors:\n${toolOutput}\n  Fix the rule violations in ${file} (rule names are above), then \`git add ${file}\` again.`;
}

export function styleMessage(file, toolOutput) {
  return `stylelint: ${file} has style errors:\n${toolOutput}\n  Fix: node_modules/.bin/stylelint --fix ${file}  then \`git add ${file}\` again.`;
}

export function typeMessage(issue) {
  return `tsc: ${issue}\n  Fix the type error at that location, then \`git add\` the file again.`;
}

export function boundaryMessage(issue) {
  return `check-boundaries: ${issue}\n  Fix the violation in that file (rules: node scripts/check-boundaries.mjs, DECISIONS.md FOUNDATION-8), then \`git add\` it again.`;
}

export const PARTIAL_NOTE =
  'Note: typecheck used the working tree, not the staged content, for these partially staged files (known limit, GATES-1 D2):';

// ---------------------------------------------------------------------------------------------------------------
// Running tools

const quoteArg = (a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);

function runBin(bin, args, opts = {}) {
  const cmd = path.join(SHELL_DIR, 'node_modules', '.bin', IS_WIN ? `${bin}.cmd` : bin);
  const res = spawnSync(IS_WIN ? quoteArg(cmd) : cmd, IS_WIN ? args.map(quoteArg) : args, {
    encoding: 'utf8',
    shell: IS_WIN,
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  });
  return {
    code: res.status ?? 1,
    out: `${res.stdout ?? ''}${res.stderr ?? ''}`.trimEnd(),
  };
}

const git = (args, cwd) =>
  spawnSync('git', args, { encoding: 'utf8', cwd, maxBuffer: 64 * 1024 * 1024 })
    .stdout.split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
const gitText = (args, cwd) =>
  spawnSync('git', args, { encoding: 'utf8', cwd, maxBuffer: 64 * 1024 * 1024 }).stdout ?? '';

const indent = (s) =>
  s
    .split('\n')
    .map((l) => `    ${l}`)
    .join('\n');

function main() {
  const t0 = Date.now();
  const cwd = process.cwd();
  const override = process.env.PRECOMMIT_FILES;
  const staged = override
    ? override.split(',').map(normalizePath).filter(Boolean)
    : toShellRelative(git(['diff', '--cached', '--name-only', '--diff-filter=ACMR'], REPO_DIR));
  const { code, css, src } = classifyStaged(staged);
  if (src.length === 0) {
    console.log('pre-commit: no staged shell/src files, nothing to check.');
    return 0;
  }
  const partial = override
    ? []
    : findPartial(src, toShellRelative(git(['diff', '--name-only'], REPO_DIR)));
  const partialSet = new Set(partial);
  const blocks = [];
  const warns = [];
  const summary = [];
  const step = (name, fn) => {
    const s = Date.now();
    let failed = false;
    try {
      failed = fn() === false;
    } catch (e) {
      blocks.push(`${name}: internal error: ${e instanceof Error ? e.message : String(e)}`);
      failed = true;
    }
    summary.push(`${name} ${failed ? 'FAIL' : 'ok'} ${((Date.now() - s) / 1000).toFixed(1)}s`);
  };
  const stagedContent = (f) => gitText(['show', `:shell/${f}`], REPO_DIR);

  // 1. oxfmt
  step('format', () => {
    const bad = [];
    const whole = code.filter((f) => !partialSet.has(f));
    if (whole.length > 0) {
      const r = runBin('oxfmt', ['-c', 'oxfmt.config.mjs', '--list-different', ...whole]);
      // `--list-different` prints the offending paths; fall back to --check output if the flag is unknown.
      if (r.code !== 0) {
        const listed = r.out
          .split('\n')
          .map(normalizePath)
          .filter((l) => whole.includes(l));
        bad.push(...(listed.length > 0 ? listed : whole));
      }
    }
    for (const f of code.filter((x) => partialSet.has(x))) {
      const content = stagedContent(f);
      const r = runBin('oxfmt', ['-c', 'oxfmt.config.mjs', '--stdin-filepath', f], {
        input: content,
      });
      if (r.code !== 0 || r.out.replace(/\s+$/, '') !== content.replace(/\s+$/, '')) bad.push(f);
    }
    for (const f of bad) blocks.push(formatMessage(f));
    return bad.length === 0;
  });

  // 2. oxlint
  step('lint', () => {
    let ok = true;
    const whole = code.filter((f) => !partialSet.has(f));
    const report = (f, out) => {
      blocks.push(lintMessage(f, indent(out)));
      ok = false;
    };
    const run = (files, cwdDir, config) => {
      const r = runBin('oxlint', ['-c', config, ...files], { cwd: cwdDir });
      if (r.code !== 0) return r.out;
      if (/warning/i.test(r.out) && r.out.trim()) warns.push(`oxlint warnings:\n${indent(r.out)}`);
      return null;
    };
    if (whole.length > 0) {
      const out = run(whole, cwd, 'oxlint.config.mjs');
      if (out !== null) report(whole.join(', '), out);
    }
    const partialCode = code.filter((f) => partialSet.has(f));
    if (partialCode.length > 0) {
      // The staged content goes into a temp root that keeps the same src/... relative path, because the overrides
      // in oxlint.config.mjs are path globs (src/pages/**, ...).
      // The temp root must sit under shell/ (so `oxc-config-mantine` resolves) but not under node_modules (oxlint
      // ignores it), and holds a copy of the config (override globs resolve relative to the config file).
      const base = path.join(cwd, '.precommit-tmp');
      mkdirSync(base, { recursive: true });
      const tmp = mkdtempSync(path.join(base, `${process.pid}-`));
      try {
        copyFileSync(path.join(cwd, 'oxlint.config.mjs'), path.join(tmp, 'oxlint.config.mjs'));
        for (const f of partialCode) {
          const dest = path.join(tmp, f);
          mkdirSync(path.dirname(dest), { recursive: true });
          writeFileSync(dest, stagedContent(f));
        }
        const out = run(partialCode, tmp, 'oxlint.config.mjs');
        if (out !== null) report(partialCode.join(', '), `(checked the staged content)\n${out}`);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
        try {
          rmdirSync(base);
        } catch {
          // another run is using the folder; leave it
        }
      }
    }
    return ok;
  });

  // 3. stylelint
  step('stylelint', () => {
    if (css.length === 0) return true;
    let ok = true;
    for (const f of css) {
      const r = partialSet.has(f)
        ? runBin('stylelint', ['--stdin', '--stdin-filename', f], { input: stagedContent(f) })
        : runBin('stylelint', [f]);
      if (r.code !== 0) {
        blocks.push(styleMessage(f, indent(r.out)));
        ok = false;
      }
    }
    return ok;
  });

  // 4. boundaries (project-wide, blocks only for staged files)
  step('boundaries', () => {
    const r = spawnSync(process.execPath, ['scripts/check-boundaries.mjs'], {
      encoding: 'utf8',
      cwd,
    });
    const lines = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.split('\n');
    const { blocking, warnings } = splitIssues(lines, src, parseBoundaryLine);
    for (const b of blocking) blocks.push(boundaryMessage(b));
    for (const w of warnings) warns.push(`WARNING (not blocking, not in your staged files): ${w}`);
    if (r.status !== 0 && blocking.length === 0 && warnings.length === 0) {
      blocks.push(
        `check-boundaries failed with no readable violation:\n${indent(`${r.stdout}${r.stderr}`.trim())}`
      );
      return false;
    }
    return blocking.length === 0;
  });

  // 5. typecheck: both commands always run
  step('types', () => {
    const issues = [];
    for (const args of [
      ['-b', 'tsconfig.lib.json', '--pretty', 'false'],
      ['-p', 'tsconfig.app.json', '--noEmit', '--pretty', 'false'],
    ]) {
      const r = runBin('tsc', args);
      const lines = r.out.split('\n');
      issues.push(...lines);
      if (r.code !== 0 && !lines.some((l) => parseTscLine(l))) {
        blocks.push(`tsc ${args.join(' ')} failed with no readable error:\n${indent(r.out)}`);
      }
    }
    const { blocking, warnings } = splitIssues([...new Set(issues)], src, parseTscLine);
    for (const b of blocking) blocks.push(typeMessage(b));
    for (const w of warnings) warns.push(`WARNING (not blocking, not in your staged files): ${w}`);
    return blocking.length === 0;
  });

  for (const w of warns) console.warn(w);
  if (blocks.length > 0) {
    console.error('\npre-commit: BLOCKED. Fix these, re-stage, and commit again:\n');
    for (const b of blocks) console.error(`${b}\n`);
    if (partial.length > 0) {
      console.error(`${PARTIAL_NOTE} ${partial.join(', ')}`);
    }
  }
  const total = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(
    `pre-commit: ${summary.join(' | ')} | total ${total}s${blocks.length > 0 ? ' | BLOCKED' : ' | ok'}`
  );
  return blocks.length > 0 ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
