// Commit-msg check, run by `.githooks/commit-msg` from `shell/`: `node scripts/commit-msg.mjs <message file>`.
//
// Decision D6 (GATES-3): adding a line to a gate baseline file (`gate-baselines/*.txt`) needs a
// `Baseline-grow: <BACKLOG item, quoting the human's OK>` line in the commit message. Deletions are always allowed.
// Growth is the net added lines per file (a multiset: a moved or reordered line is not growth); blank lines and
// `#` comment lines are ignored.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SHELL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Git runs from the repo top (see precommit.mjs: inside a hook GIT_DIR is set, so the cwd is treated as the work tree
// root). GIT_INDEX_FILE stays as inherited so `git commit -- <paths>` sees its temporary index.
const REPO_DIR = path.resolve(SHELL_DIR, '..');

const ignorable = (line) => {
  const t = line.trim();
  return t === '' || t.startsWith('#');
};

/** Unified diff (`-U0`) -> the lines added beyond what was removed, per file: [{ file, line }]. */
export function netAddedLines(diffText) {
  const perFile = new Map();
  let current = null;
  let inHeader = false;
  const entry = (file) => {
    if (!perFile.has(file)) perFile.set(file, { added: [], removed: new Map() });
    return perFile.get(file);
  };
  for (const raw of diffText.split('\n')) {
    const text = raw.replace(/\r$/, '');
    if (text.startsWith('diff --git ')) {
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(text);
      current = m ? m[2] : null;
      inHeader = true;
      continue;
    }
    if (text.startsWith('@@')) {
      inHeader = false;
      continue;
    }
    if (inHeader || current === null) continue;
    if (text.startsWith('+')) {
      const line = text.slice(1);
      if (!ignorable(line)) entry(current).added.push(line);
    } else if (text.startsWith('-')) {
      const line = text.slice(1);
      if (!ignorable(line)) {
        const removed = entry(current).removed;
        removed.set(line, (removed.get(line) ?? 0) + 1);
      }
    }
  }
  const out = [];
  for (const [file, { added, removed }] of perFile) {
    const left = new Map(removed);
    for (const line of added) {
      const n = left.get(line) ?? 0;
      if (n > 0) left.set(line, n - 1);
      else out.push({ file, line });
    }
  }
  return out;
}

/** True when a non-comment message line reads `Baseline-grow: <something>`. */
export function hasBaselineGrow(message) {
  return message
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .filter((l) => !l.startsWith('#'))
    .some((l) => /^Baseline-grow:\s*\S/.test(l));
}

export function rejectionText(added) {
  const lines = added.map((a) => `    ${a.file}: ${a.line}`).join('\n');
  return [
    'commit-msg: this commit adds lines to a gate baseline file (known-red tests):',
    lines,
    '',
    "A baseline may only grow with the human's OK (GATES-3, D6). Add a line like this to the commit message:",
    "  Baseline-grow: <BACKLOG item, quoting the human's OK>",
    'Deleting baseline lines is always allowed. If the added lines are a mistake, unstage them:',
    '  git restore --staged shell/gate-baselines/<file>',
  ].join('\n');
}

function main() {
  const msgFile = process.argv[2];
  if (!msgFile) {
    console.error('usage: node scripts/commit-msg.mjs <message file>');
    process.exit(2);
  }
  const res = spawnSync('git', ['diff', '--cached', '-U0', '--', 'shell/gate-baselines/'], {
    encoding: 'utf8',
    cwd: REPO_DIR,
    maxBuffer: 64 * 1024 * 1024,
  });
  const added = netAddedLines(res.stdout ?? '');
  if (added.length === 0) process.exit(0);
  if (hasBaselineGrow(readFileSync(msgFile, 'utf8'))) process.exit(0);
  console.error(rejectionText(added));
  process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
