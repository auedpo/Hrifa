#!/usr/bin/env node
/**
 * Gate receipts (GOVERNANCE-13 / D17).
 *
 * Record mode, from shell/:
 *   node scripts/gate-receipt.mjs <check-script> --arc <name>
 * Stage the milestone's code (only it), then run this. It hashes the staged code (outside
 * shell/arcs/, no Markdown; see stagedHash), runs `corepack yarn <check-script>`
 * (output streamed and captured) and appends one row
 *   | date | staged hash | command | exit code | pass/fail counts |
 * to shell/arcs/<name>/RECEIPTS.md. Exits with the gate's exit code (2 when the
 * arc has no ARC.md). Stage RECEIPTS.md with the tick.
 *
 * Check mode, called by .githooks/pre-commit from the repo root:
 *   node shell/scripts/gate-receipt.mjs --check-staged
 * Refuses (exit 1) a commit that turns a `[ ]` into `[x]` in a staged
 * shell/arcs/<name>/ARC.md unless the staged RECEIPTS.md beside it ends with a
 * receipt that has exit 0 and the current staged-diff hash.
 *
 * Not tamper-proof, but it makes the honest path the easy one.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RECEIPT_HEADER =
  '# Gate receipts\n\n' +
  'Written by `scripts/gate-receipt.mjs` (GOVERNANCE-13). The pre-commit hook checks the last row.\n\n' +
  '| Date | Staged hash | Command | Exit | Counts |\n' +
  '| --- | --- | --- | --- | --- |\n';

const ARC_MD_RE = /^shell\/arcs\/(?:[^/]+\/)+ARC\.md$/;

function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, maxBuffer: 1 << 28 });
  if (r.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${String(r.stderr)}`);
  }
  return r.stdout;
}

export function repoRoot() {
  const r = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (r.status !== 0) {
    throw new Error('not inside a git repository');
  }
  return r.stdout.trim();
}

/**
 * sha256 (16 hex chars) of the staged code: the staged diff outside shell/arcs/ and without
 * Markdown files, so the tick, RECEIPTS.md and doc edits made after the gate (DECISIONS.md,
 * BACKLOG.md, docs/) do not change it. During `git commit -- <paths>` git runs the hook on a
 * temporary index (HEAD plus those paths), so record with only the code you will commit staged.
 */
export function stagedHash(root) {
  const diff = git(root, [
    'diff',
    '--cached',
    '--binary',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--',
    '.',
    ':(exclude)shell/arcs',
    ':(exclude,glob)**/*.md',
  ]);
  return createHash('sha256').update(diff).digest('hex').slice(0, 16);
}

// `[x]` inside backticks is prose (e.g. the checkbox rule in ARC.template.md), not a box.
const withoutCode = (line) => line.replace(/`[^`]*`/g, '').trim();
const TICK_RE = /\[[xX]\]/;

/**
 * Added diff lines that carry a ticked box, minus lines that were only moved (an identical
 * line was removed). No net counting: a commit that collapses old ticked lines AND ticks a
 * new box still reports the new tick.
 */
export function tickedLines(diffText) {
  const lines = diffText.split('\n');
  const removed = new Set(
    lines
      .filter((l) => l.startsWith('-') && !l.startsWith('---'))
      .map((l) => withoutCode(l.slice(1)))
  );
  return lines
    .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
    .map((l) => withoutCode(l.slice(1)))
    .filter((l) => TICK_RE.test(l) && !removed.has(l));
}

export function addsTick(diffText) {
  return tickedLines(diffText).length > 0;
}

/** The last table row of a RECEIPTS.md as { hash, exit }, or null. */
export function parseLastReceipt(markdown) {
  let last = null;
  for (const raw of markdown.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith('|')) {
      continue;
    }
    const cells = line
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim());
    if (cells.length < 4 || cells[0] === 'Date' || /^[-:\s]+$/.test(cells[0])) {
      continue;
    }
    last = { hash: cells[1], exit: Number(cells[3]) };
  }
  return last;
}

// eslint-disable-next-line no-control-regex
const stripAnsi = (s) => s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');

/** vitest summary as `files 4 passed; tests 860 passed`, or `-`. */
export function summarizeCounts(output) {
  const text = stripAnsi(output);
  const parts = [];
  for (const [label, re] of [
    ['files', /^\s*Test Files\s+(.*)$/m],
    ['tests', /^\s*Tests\s+(.*)$/m],
  ]) {
    const m = text.match(re);
    if (m) {
      const nums = [...m[1].matchAll(/(\d+) (passed|failed|skipped)/g)].map(
        (x) => `${x[1]} ${x[2]}`
      );
      if (nums.length > 0) {
        parts.push(`${label} ${nums.join(', ')}`);
      }
    }
  }
  return parts.length > 0 ? parts.join('; ') : '-';
}

export function formatReceiptRow({ date, hash, command, exit, counts }) {
  return `| ${date} | ${hash} | ${command} | ${exit} | ${counts} |\n`;
}

function localIso(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function checkStaged() {
  const root = repoRoot();
  const names = git(root, ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR'])
    .toString('utf8')
    .split('\0')
    .filter((n) => ARC_MD_RE.test(n));
  let refused = false;
  let hash = null;
  for (const arcMd of names) {
    const diff = git(root, ['diff', '--cached', '-U0', '--', arcMd]).toString('utf8');
    if (!addsTick(diff)) {
      continue;
    }
    hash = hash ?? stagedHash(root);
    const dir = path.posix.dirname(arcMd);
    const arc = dir.replace(/^shell\/arcs\//, '');
    const fix = `run from shell/: node scripts/gate-receipt.mjs check:${arc} --arc ${arc}, then stage ${dir}/RECEIPTS.md`;
    const show = spawnSync('git', ['show', `:${dir}/RECEIPTS.md`], {
      cwd: root,
      maxBuffer: 1 << 26,
    });
    if (show.status !== 0) {
      console.error(
        `gate-receipt: ${arcMd} ticks a box but there is no staged RECEIPTS.md (${fix}).`
      );
      refused = true;
      continue;
    }
    const last = parseLastReceipt(String(show.stdout));
    if (!last) {
      console.error(
        `gate-receipt: ${arcMd} ticks a box but RECEIPTS.md has no receipt rows (${fix}).`
      );
      refused = true;
    } else if (last.exit !== 0) {
      console.error(
        `gate-receipt: ${arcMd} ticks a box but the last receipt has exit ${last.exit}, not 0 (${fix}).`
      );
      refused = true;
    } else if (last.hash !== hash) {
      console.error(
        `gate-receipt: ${arcMd} ticks a box but the last receipt is for other code (expected hash ${hash}, receipt hash ${last.hash}); ${fix}.`
      );
      refused = true;
    }
  }
  process.exit(refused ? 1 : 0);
}

function record(script, arc) {
  const root = repoRoot();
  const arcDir = path.join(root, 'shell', 'arcs', arc);
  if (!existsSync(path.join(arcDir, 'ARC.md'))) {
    console.error(`gate-receipt: shell/arcs/${arc}/ARC.md does not exist.`);
    process.exit(2);
  }
  const hash = stagedHash(root);
  const command = `corepack yarn ${script}`;
  const child = spawn(command, {
    cwd: path.join(root, 'shell'),
    shell: true,
    stdio: ['inherit', 'pipe', 'pipe'],
  });
  let captured = '';
  child.stdout.on('data', (b) => {
    captured += b;
    process.stdout.write(b);
  });
  child.stderr.on('data', (b) => {
    captured += b;
    process.stderr.write(b);
  });
  child.on('close', (code) => {
    const exit = code ?? 1;
    const file = path.join(arcDir, 'RECEIPTS.md');
    mkdirSync(arcDir, { recursive: true });
    if (!existsSync(file)) {
      writeFileSync(file, RECEIPT_HEADER);
    }
    const row = formatReceiptRow({
      date: localIso(),
      hash,
      command,
      exit,
      counts: summarizeCounts(captured),
    });
    const prior = readFileSync(file, 'utf8');
    writeFileSync(file, prior.endsWith('\n') ? prior + row : `${prior}\n${row}`);
    console.log(`gate-receipt: appended to shell/arcs/${arc}/RECEIPTS.md: ${row.trim()}`);
    process.exit(exit);
  });
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--check-staged')) {
    checkStaged();
    return;
  }
  const arcIdx = args.indexOf('--arc');
  const arc = arcIdx >= 0 ? args[arcIdx + 1] : undefined;
  const script = args.find((a, i) => !a.startsWith('--') && i !== arcIdx + 1);
  if (!script || !arc) {
    console.error(
      'usage: node scripts/gate-receipt.mjs <check-script> --arc <name> | --check-staged'
    );
    process.exit(2);
  }
  record(script, arc);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
