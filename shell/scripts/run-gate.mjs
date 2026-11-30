// Gate runner: `node scripts/run-gate.mjs <arc>` (every `check:<arc>` script calls it; arcs/gates, GATES-2).
//
// Runs EVERY step of the arc's gate (scripts/gates.config.mjs) in order, even after a failure, streams the tool output
// live, prints one summary line per step and writes a stamp to `.gate/<arc>.json` (gitignored).
// Exit code: 1 if any step failed, 2 for a usage error, else 0.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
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

export const stepOk = (result) => result.exitCode === 0;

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
    })),
  };
}

function runStep(step) {
  return new Promise((resolve) => {
    const started = Date.now();
    const binDir = path.join(SHELL_DIR, 'node_modules', '.bin');
    const env = { ...process.env, PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ''}` };
    if (process.platform === 'win32' && env.Path !== undefined) {
      env.Path = env.PATH;
    }
    const child = spawn(step.cmd, { cwd: SHELL_DIR, env, shell: true });
    let captured = '';
    const take = (stream, sink) => {
      stream.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        captured += text;
        sink.write(text);
      });
    };
    take(child.stdout, process.stdout);
    take(child.stderr, process.stderr);
    child.on('error', (e) => {
      captured += String(e);
    });
    child.on('close', (code) => {
      resolve({
        name: step.name,
        cmd: step.cmd,
        exitCode: code ?? 1,
        seconds: (Date.now() - started) / 1000,
        counts: parseCounts(step.name, captured),
      });
    });
  });
}

const gitOut = (args) =>
  spawnSync('git', args, { encoding: 'utf8', cwd: REPO_DIR }).stdout?.trim() ?? '';

async function main() {
  const arc = process.argv[2];
  const { GATES } = await import(
    pathToFileURL(path.join(SHELL_DIR, 'scripts', 'gates.config.mjs')).href
  );
  if (!arc || !Object.prototype.hasOwnProperty.call(GATES, arc)) {
    console.error(`usage: node scripts/run-gate.mjs <arc>\narcs: ${Object.keys(GATES).join(', ')}`);
    return 2;
  }
  const startedAt = new Date().toISOString();
  const results = [];
  for (const step of GATES[arc]) {
    console.log(`\n> [${step.name}] ${step.cmd}`);
    results.push(await runStep(step));
  }
  const finishedAt = new Date().toISOString();
  console.log(`\n${formatSummary(arc, results)}`);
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
