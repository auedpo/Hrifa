// Gate runner: `node scripts/run-gate.mjs <arc>` (every `check:<arc>` script calls it; arcs/gates, GATES-2).
//
// Runs EVERY step of the arc's gate (scripts/gates.config.mjs) in order, even after a failure, streams the tool output
// live, prints one summary line per step and writes a stamp to `.gate/<arc>.json` (gitignored).
// Exit code: 1 if any step failed, 2 for a usage error, else 0.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SHELL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_DIR = path.resolve(SHELL_DIR, '..');

const ANSI_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, 'g');
export const stripAnsi = (s) => s.replace(ANSI_RE, '');

const num = (s) => (s === undefined ? undefined : Number(s));

/** Best-effort count text for one step from its captured output; '-' when unknown. */
export function parseCounts(name, rawOutput) {
  const out = stripAnsi(rawOutput);
  if (name === 'vitest') {
    const m = /^\s*Tests\s+(.*)$/m.exec(out);
    if (!m) return '-';
    const line = m[1];
    const failed = /(\d+) failed/.exec(line)?.[1];
    const passed = /(\d+) passed/.exec(line)?.[1];
    if (failed === undefined && passed === undefined) return '-';
    return `${failed ?? 0} failed, ${passed ?? 0} passed`;
  }
  if (name === 'format') {
    const m = /Format issues found in above (\d+) files?/.exec(out);
    if (m) return `${m[1]} unformatted`;
    return /All matched files use the correct format/.test(out) ? '0 unformatted' : '-';
  }
  if (name === 'lint') {
    const m = /Found (\d+) warnings? and (\d+) errors?/.exec(out);
    if (m) return `${m[2]} errors, ${m[1]} warnings`;
    const errors = out.split('\n').filter((l) => /:\d+:\d+: error /.test(l)).length;
    const warnings = out.split('\n').filter((l) => /:\d+:\d+: warning /.test(l)).length;
    return `${errors} errors, ${warnings} warnings`;
  }
  if (name === 'typecheck') {
    return `${out.split('\n').filter((l) => /error TS\d+/.test(l)).length} errors`;
  }
  if (name === 'boundaries') {
    const m = /FAILED \((\d+) violation/.exec(out);
    if (m) return `${m[1]} violations`;
    return /check:boundaries: ok/.test(out) ? '0 violations' : '-';
  }
  if (name === 'stylelint') {
    return out.trim() === '' ? '0 problems' : '-';
  }
  return '-';
}

// ---- Known-failures baseline (arcs/gates, GATES-3, D5) ----------------------------------------------------------
export const FILE_FAILED = '(file failed to run)';
const isWin = () => process.platform === 'win32';
const fold = (s, ci) => (ci ? s.toLowerCase() : s);

/** Absolute (or already relative) test file path -> shell-relative posix path. */
export function toShellRelative(name, shellDir = SHELL_DIR, caseInsensitive = isWin()) {
  const n = name.replace(/\\/g, '/');
  const root = `${shellDir.replace(/\\/g, '/').replace(/\/+$/, '')}/`;
  if (fold(n, caseInsensitive).startsWith(fold(root, caseInsensitive))) return n.slice(root.length);
  return n;
}

/** `<file> :: <ancestors joined ' > '> > <title>`; no ancestors -> just the title. */
export const testKey = (file, ancestorTitles, title) =>
  `${file} :: ${[...(ancestorTitles ?? []), title].join(' > ')}`;

/**
 * Vitest JSON report -> [{ file, key, status }]. A file that failed with no failed assertion (it could not load)
 * becomes one failed entry `<file> :: (file failed to run)`.
 */
export function parseVitestJson(json, shellDir = SHELL_DIR, caseInsensitive = isWin()) {
  const tests = [];
  for (const tr of json?.testResults ?? []) {
    const file = toShellRelative(tr.name, shellDir, caseInsensitive);
    const asserts = tr.assertionResults ?? [];
    for (const a of asserts) {
      tests.push({ file, key: testKey(file, a.ancestorTitles, a.title), status: a.status });
    }
    if (tr.status === 'failed' && !asserts.some((a) => a.status === 'failed')) {
      tests.push({ file, key: `${file} :: ${FILE_FAILED}`, status: 'failed' });
    }
  }
  return tests;
}

/** Baseline text -> entries; blank lines and `#` comments ignored. Empty text (missing file) -> []. */
export function parseBaseline(text) {
  return (text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));
}

/**
 * Compare the full run with the baseline. `candidates` are failures that are not listed (they get one re-run alone).
 * `remove`: listed but passed. `stale`: listed but absent from the run.
 */
export function compareBaseline(tests, entries, caseInsensitive = isWin()) {
  const listed = new Set(entries.map((e) => fold(e, caseInsensitive)));
  const byKey = new Map(tests.map((t) => [fold(t.key, caseInsensitive), t]));
  const matched = [];
  const candidates = [];
  for (const t of tests) {
    if (t.status !== 'failed') continue;
    if (listed.has(fold(t.key, caseInsensitive))) matched.push(t.key);
    else candidates.push(t);
  }
  const remove = [];
  const stale = [];
  for (const e of entries) {
    const t = byKey.get(fold(e, caseInsensitive));
    if (!t) stale.push(e);
    else if (t.status === 'passed') remove.push(e);
  }
  return { matched, candidates, remove, stale };
}

/** Candidates + per-file re-run results (file -> tests of the alone run) -> { new, flaky } key lists. */
export function mergeRerun(candidates, rerunByFile, caseInsensitive = isWin()) {
  const fresh = [];
  const flaky = [];
  for (const c of candidates) {
    const rerun = rerunByFile.get(c.file) ?? [];
    const again = rerun.find((t) => fold(t.key, caseInsensitive) === fold(c.key, caseInsensitive));
    (again?.status === 'passed' ? flaky : fresh).push(c.key);
  }
  return { new: fresh, flaky };
}

/** The whole verdict from the full run's tests, baseline entries and the re-run results. */
export function evaluateBaseline(tests, entries, rerunByFile, caseInsensitive = isWin()) {
  const cmp = compareBaseline(tests, entries, caseInsensitive);
  const merged = mergeRerun(cmp.candidates, rerunByFile, caseInsensitive);
  const failed = cmp.matched.length + cmp.candidates.length;
  const ok = merged.new.length === 0 && cmp.remove.length === 0 && cmp.stale.length === 0;
  let counts = `${failed} failed: ${cmp.matched.length} baseline, ${merged.flaky.length} flaky, ${merged.new.length} new`;
  if (cmp.remove.length > 0) counts += `, ${cmp.remove.length} remove`;
  if (cmp.stale.length > 0) counts += `, ${cmp.stale.length} stale`;
  return {
    ok,
    counts,
    matched: cmp.matched,
    new: merged.new,
    flaky: merged.flaky,
    remove: cmp.remove,
    stale: cmp.stale,
  };
}

/** Sections printed after the summary, each only when non-empty. */
export function formatBaselineSections(b) {
  const sec = (title, lines, fmt = (l) => `  ${l}`) =>
    lines.length === 0 ? [] : ['', `${title} (${lines.length}):`, ...lines.map(fmt)];
  return [
    ...sec('NEW failures', b.new),
    ...sec('FLAKY (passed alone; fix, BACKLOG)', b.flaky),
    ...sec('Baseline: remove these lines', b.remove, (l) => `  remove this line: ${l}`),
    ...sec('Baseline: stale entries', b.stale, (l) => `  stale entry: ${l}`),
  ].join('\n');
}

/** `--print-baseline`: NEW + matched failures as ready-to-paste baseline lines. */
export const formatBaselineLines = (b) => [...b.matched, ...b.new].join('\n');

export const stepOk = (result) => (result.ok === undefined ? result.exitCode === 0 : result.ok);

/** Exit code for the whole gate from its step results. */
export const gateExitCode = (results) => (results.every(stepOk) ? 0 : 1);

const secs = (n) => n.toFixed(1);

/** The summary block printed at the end. */
export function formatSummary(arc, results) {
  const failed = results.filter((r) => !stepOk(r)).length;
  const total = results.reduce((a, r) => a + r.seconds, 0);
  const lines = [`gate ${arc}:`];
  for (const r of results) {
    lines.push(
      `  ${r.name.padEnd(10)} ${stepOk(r) ? 'ok  ' : 'FAIL'} ${(r.counts ?? '-').padEnd(24)} ${secs(r.seconds)}s`
    );
  }
  lines.push(
    `gate ${arc}: ${failed === 0 ? 'PASS' : 'FAIL'} (${failed} of ${results.length} steps failed) ${secs(total)}s`
  );
  return lines.join('\n');
}

/** The object written to `.gate/<arc>.json`. */
export function buildStamp({ arc, head, dirty, startedAt, finishedAt, results }) {
  return {
    arc,
    head,
    dirty,
    startedAt,
    finishedAt,
    ok: gateExitCode(results) === 0,
    steps: results.map((r) => ({
      name: r.name,
      cmd: r.cmd,
      ok: stepOk(r),
      exitCode: r.exitCode,
      seconds: Number(secs(r.seconds)),
      counts: r.counts ?? '-',
      ...(r.baseline ? { baseline: r.baseline } : {}),
    })),
  };
}

function runCmd(cmd, stream) {
  return new Promise((resolve) => {
    const started = Date.now();
    const binDir = path.join(SHELL_DIR, 'node_modules', '.bin');
    const env = { ...process.env, PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ''}` };
    if (process.platform === 'win32' && env.Path !== undefined) {
      env.Path = env.PATH;
    }
    const child = spawn(cmd, { cwd: SHELL_DIR, env, shell: true });
    let captured = '';
    const take = (s, sink) => {
      s.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        captured += text;
        if (stream) sink.write(text);
      });
    };
    take(child.stdout, process.stdout);
    take(child.stderr, process.stderr);
    child.on('error', (e) => {
      captured += String(e);
    });
    child.on('close', (code) => {
      resolve({ exitCode: code ?? 1, seconds: (Date.now() - started) / 1000, captured });
    });
  });
}

const readJson = (file) => {
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  } catch {
    return undefined;
  }
};

const gateFile = (name) => path.join(SHELL_DIR, '.gate', name);

async function runStep(step, arc) {
  const isVitest = step.name === 'vitest';
  const vitestOut = `${arc}.vitest.json`;
  const cmd = isVitest
    ? `${step.cmd} --reporter=default --reporter=json --outputFile.json=.gate/${vitestOut}`
    : step.cmd;
  if (isVitest) {
    mkdirSync(gateFile(''), { recursive: true });
    rmSync(gateFile(vitestOut), { force: true });
  }
  const run = await runCmd(cmd, true);
  const result = {
    name: step.name,
    cmd: step.cmd,
    exitCode: run.exitCode,
    seconds: run.seconds,
    counts: parseCounts(step.name, run.captured),
  };
  const json = isVitest ? readJson(gateFile(vitestOut)) : undefined;
  if (!json) return result;
  const baselineFile = path.join(SHELL_DIR, 'gate-baselines', `${arc}.txt`);
  const entries = parseBaseline(existsSync(baselineFile) ? readFileSync(baselineFile, 'utf8') : '');
  const tests = parseVitestJson(json);
  const cmp = compareBaseline(tests, entries);
  const rerunByFile = new Map();
  const rerunOut = `${arc}.rerun.json`;
  for (const file of new Set(cmp.candidates.map((c) => c.file))) {
    console.log(`\n> [vitest] re-running alone: ${file}`);
    rmSync(gateFile(rerunOut), { force: true });
    await runCmd(
      `vitest run --passWithNoTests ${file} --reporter=json --outputFile.json=.gate/${rerunOut}`,
      false
    );
    const again = readJson(gateFile(rerunOut));
    rerunByFile.set(file, again ? parseVitestJson(again) : []);
  }
  const b = evaluateBaseline(tests, entries, rerunByFile);
  result.ok = b.ok;
  result.counts = b.counts;
  result.verdict = b;
  result.baseline = {
    file: `gate-baselines/${arc}.txt`,
    matched: b.matched,
    new: b.new,
    flaky: b.flaky,
    remove: b.remove,
    stale: b.stale,
  };
  return result;
}

const gitOut = (args) =>
  spawnSync('git', args, { encoding: 'utf8', cwd: REPO_DIR }).stdout?.trim() ?? '';

async function main() {
  const args = process.argv.slice(2);
  const printBaseline = args.includes('--print-baseline');
  const arc = args.find((a) => !a.startsWith('--'));
  const { GATES } = await import(
    pathToFileURL(path.join(SHELL_DIR, 'scripts', 'gates.config.mjs')).href
  );
  if (!arc || !Object.prototype.hasOwnProperty.call(GATES, arc)) {
    console.error(
      `usage: node scripts/run-gate.mjs <arc> [--print-baseline]\narcs: ${Object.keys(GATES).join(', ')}`
    );
    return 2;
  }
  const startedAt = new Date().toISOString();
  const results = [];
  for (const step of GATES[arc]) {
    console.log(`\n> [${step.name}] ${step.cmd}`);
    results.push(await runStep(step, arc));
  }
  const finishedAt = new Date().toISOString();
  console.log(`\n${formatSummary(arc, results)}`);
  for (const r of results) {
    if (!r.verdict) continue;
    const sections = formatBaselineSections(r.verdict);
    if (sections) console.log(sections);
    if (printBaseline) {
      console.log(`\nBaseline lines for gate-baselines/${arc}.txt (paste after the human's OK):`);
      console.log(formatBaselineLines(r.verdict));
    }
  }
  const stamp = buildStamp({
    arc,
    head: gitOut(['rev-parse', 'HEAD']),
    dirty: gitOut(['status', '--porcelain']) !== '',
    startedAt,
    finishedAt,
    results,
  });
  try {
    mkdirSync(path.join(SHELL_DIR, '.gate'), { recursive: true });
    writeFileSync(
      path.join(SHELL_DIR, '.gate', `${arc}.json`),
      `${JSON.stringify(stamp, null, 2)}\n`
    );
  } catch (e) {
    console.error(`could not write the gate stamp: ${e instanceof Error ? e.message : String(e)}`);
  }
  return gateExitCode(results);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code));
}
