import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SHELL = path.resolve(THIS_DIR, '../../..');
const RUN_GATE = path.join(SHELL, 'scripts/run-gate.mjs');
const CONFIG = path.join(SHELL, 'scripts/gates.config.mjs');
const C0 = path.join(SHELL, 'arcs/gates/C0.gates-before.md');

interface Step {
  name: string;
  cmd: string;
}
interface Result extends Step {
  exitCode: number;
  seconds: number;
  counts?: string;
}
interface Stamp {
  arc: string;
  head: string;
  dirty: boolean;
  startedAt: string;
  finishedAt: string;
  ok: boolean;
  steps: {
    name: string;
    cmd: string;
    ok: boolean;
    exitCode: number;
    seconds: number;
    counts: string;
  }[];
}
interface Runner {
  stripAnsi(s: string): string;
  parseCounts(name: string, output: string): string;
  gateExitCode(results: Result[]): number;
  formatSummary(arc: string, results: Result[]): string;
  buildStamp(input: {
    arc: string;
    head: string;
    dirty: boolean;
    startedAt: string;
    finishedAt: string;
    results: Result[];
  }): Stamp;
}

let runner: Runner;
let gates: Record<string, Step[]>;
beforeAll(async () => {
  runner = (await import(/* @vite-ignore */ pathToFileURL(RUN_GATE).href)) as Runner;
  const cfg = (await import(/* @vite-ignore */ pathToFileURL(CONFIG).href)) as {
    GATES: Record<string, Step[]>;
  };
  gates = cfg.GATES;
});

/** Parse `## check:<arc>` sections with numbered backtick steps out of C0.gates-before.md. */
function parseC0(): Record<string, string[]> {
  const text = readFileSync(C0, 'utf8');
  const out: Record<string, string[]> = {};
  let arc = '';
  for (const line of text.split('\n')) {
    const h = /^## check:(\S+)\s*$/.exec(line);
    if (h) {
      arc = h[1] ?? '';
      out[arc] = [];
      continue;
    }
    const s = /^\d+\. `(.*)`$/.exec(line);
    if (s && arc) {
      out[arc]?.push(s[1] ?? '');
    }
  }
  return out;
}

describe('gates.config matches the pre-M2 commands', () => {
  // A gate added after M2 (a new arc) needs no snapshot entry; a C0 gate whose steps change on purpose updates
  // `arcs/gates/C0.gates-before.md` in the same commit (GATES-2).
  it('keeps every gate of C0.gates-before.md', () => {
    const missing = Object.keys(parseC0()).filter((arc) => !(arc in gates));
    expect(missing).toEqual([]);
  });
  it('every gate has exactly the C0 commands in the C0 order', () => {
    const c0 = parseC0();
    for (const [arc, cmds] of Object.entries(c0)) {
      expect({ arc, cmds: gates[arc]?.map((s) => s.cmd) }).toEqual({ arc, cmds });
    }
  });
  it('step names are from the known set', () => {
    const known = new Set(['typecheck', 'boundaries', 'format', 'lint', 'stylelint', 'vitest']);
    for (const steps of Object.values(gates)) {
      for (const s of steps) {
        expect(known.has(s.name)).toBe(true);
      }
    }
  });
});

describe('parseCounts', () => {
  it('vitest', () => {
    const fail =
      '\n Test Files  1 failed (1)\n      Tests  1 failed | 1 passed (2)\n   Duration  420ms\n';
    expect(runner.parseCounts('vitest', fail)).toBe('1 failed, 1 passed');
    expect(runner.parseCounts('vitest', '      Tests  12 passed (12)\n')).toBe(
      '0 failed, 12 passed'
    );
    expect(runner.parseCounts('vitest', 'no tests')).toBe('-');
  });
  it('format', () => {
    const bad =
      'Checking formatting...\n\nsrc/a.ts (7ms)\n\nFormat issues found in above 1 files. Run without `--check` to fix.\n';
    expect(runner.parseCounts('format', bad)).toBe('1 unformatted');
    expect(runner.parseCounts('format', 'All matched files use the correct format.\n')).toBe(
      '0 unformatted'
    );
  });
  it('lint, from the summary line or from the error lines', () => {
    expect(runner.parseCounts('lint', 'Found 3 warnings and 2 errors.\n')).toBe(
      '2 errors, 3 warnings'
    );
    const lines =
      "src/a.ts:1:7: error eslint(no-unused-vars): Variable 'a' is declared but never used.\n" +
      'src/a.ts:1:1: error eslint(no-var): Unexpected var\n';
    expect(runner.parseCounts('lint', lines)).toBe('2 errors, 0 warnings');
    expect(runner.parseCounts('lint', '')).toBe('0 errors, 0 warnings');
  });
  it('typecheck counts error TS lines', () => {
    const out =
      "src/x.ts(2,14): error TS2322: Type 'string' is not assignable to type 'number'.\nsrc/y.ts(1,1): error TS1005: x\n";
    expect(runner.parseCounts('typecheck', out)).toBe('2 errors');
    expect(runner.parseCounts('typecheck', '')).toBe('0 errors');
  });
  it('boundaries', () => {
    expect(
      runner.parseCounts('boundaries', 'check:boundaries: FAILED (2 violation(s)):\n  [x] a\n')
    ).toBe('2 violations');
    expect(
      runner.parseCounts(
        'boundaries',
        'check:boundaries: ok (10 files checked, 0 violations, 0 warning(s))'
      )
    ).toBe('0 violations');
  });
  it('strips ANSI colors before parsing', () => {
    const esc = String.fromCharCode(27);
    expect(runner.stripAnsi(`${esc}[31mred${esc}[39m`)).toBe('red');
    expect(
      runner.parseCounts(
        'vitest',
        `${esc}[2m      Tests${esc}[22m  ${esc}[31m1 failed${esc}[39m (1)`
      )
    ).toBe('1 failed, 0 passed');
  });
});

const mixed: Result[] = [
  { name: 'typecheck', cmd: 'a', exitCode: 0, seconds: 4.04, counts: '0 errors' },
  { name: 'format', cmd: 'b', exitCode: 1, seconds: 0.5, counts: '1 unformatted' },
  { name: 'vitest', cmd: 'c', exitCode: 1, seconds: 10, counts: '3 failed, 9 passed' },
];

describe('summary, exit code and stamp', () => {
  it('prints one line per step and a PASS/FAIL footer', () => {
    const text = runner.formatSummary('demo', mixed);
    const lines = text.split('\n');
    expect(lines[0]).toBe('gate demo:');
    expect(lines).toHaveLength(5);
    expect(lines[1]).toMatch(/^ {2}typecheck\s+ok\s+0 errors\s+4\.0s$/);
    expect(lines[2]).toMatch(/^ {2}format\s+FAIL\s+1 unformatted\s+0\.5s$/);
    expect(lines[3]).toMatch(/^ {2}vitest\s+FAIL\s+3 failed, 9 passed\s+10\.0s$/);
    expect(lines[4]).toBe('gate demo: FAIL (2 of 3 steps failed) 14.5s');
  });
  it('all-green summary says PASS', () => {
    const green = mixed.map((r) => ({ ...r, exitCode: 0 }));
    expect(runner.formatSummary('demo', green)).toContain('gate demo: PASS (0 of 3 steps failed)');
  });
  it('exit code is 1 if any step failed, else 0', () => {
    expect(runner.gateExitCode(mixed)).toBe(1);
    expect(runner.gateExitCode(mixed.map((r) => ({ ...r, exitCode: 0 })))).toBe(0);
  });
  it('stamp has the contracted shape', () => {
    const stamp = runner.buildStamp({
      arc: 'demo',
      head: 'abc123',
      dirty: true,
      startedAt: '2026-11-30T00:00:00.000Z',
      finishedAt: '2026-11-30T00:00:15.000Z',
      results: mixed,
    });
    expect(Object.keys(stamp).sort()).toEqual(
      ['arc', 'dirty', 'finishedAt', 'head', 'ok', 'startedAt', 'steps'].sort()
    );
    expect(stamp.ok).toBe(false);
    expect(stamp.steps).toHaveLength(3);
    expect(stamp.steps[1]).toEqual({
      name: 'format',
      cmd: 'b',
      ok: false,
      exitCode: 1,
      seconds: 0.5,
      counts: '1 unformatted',
    });
  });
});
