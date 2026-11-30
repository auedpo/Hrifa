import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SHELL = path.resolve(THIS_DIR, '../../..');
const RUN_GATE = path.join(SHELL, 'scripts/run-gate.mjs');

interface TestRow {
  file: string;
  key: string;
  status: string;
}
interface Verdict {
  ok: boolean;
  counts: string;
  matched: string[];
  new: string[];
  flaky: string[];
  remove: string[];
  stale: string[];
}
interface Runner {
  toShellRelative(name: string, shellDir: string, ci: boolean): string;
  testKey(file: string, ancestors: string[] | undefined, title: string): string;
  parseVitestJson(json: unknown, shellDir: string, ci: boolean): TestRow[];
  parseBaseline(text: string | undefined): string[];
  compareBaseline(
    tests: TestRow[],
    entries: string[],
    ci: boolean
  ): { matched: string[]; candidates: TestRow[]; remove: string[]; stale: string[] };
  evaluateBaseline(
    tests: TestRow[],
    entries: string[],
    rerun: Map<string, TestRow[]>,
    ci: boolean
  ): Verdict;
  formatBaselineSections(v: Verdict): string;
  formatBaselineLines(v: Verdict): string;
}

let r: Runner;
beforeAll(async () => {
  r = (await import(/* @vite-ignore */ pathToFileURL(RUN_GATE).href)) as Runner;
});

const SHELL_WIN = 'C:/Data Files/Projects/Hrifa/shell';
const row = (
  file: string,
  title: string,
  status: string,
  ancestors: string[] = ['S']
): TestRow => ({
  file,
  key: `${file} :: ${[...ancestors, title].join(' > ')}`,
  status,
});
const A = 'src/a.test.ts';
const B = 'src/b.test.ts';
const noRerun = new Map<string, TestRow[]>();

describe('keys from the vitest JSON report', () => {
  it('joins ancestors and the title with " > "', () => {
    expect(r.testKey(A, ['One', 'Two'], 'does it')).toBe(`${A} :: One > Two > does it`);
  });

  it('uses just the title when there are no ancestors', () => {
    expect(r.testKey(A, [], 'top level')).toBe(`${A} :: top level`);
    expect(r.testKey(A, undefined, 'top level')).toBe(`${A} :: top level`);
  });

  it('makes a Windows absolute path shell-relative posix', () => {
    expect(
      r.toShellRelative('C:\\Data Files\\Projects\\Hrifa\\shell\\src\\a.test.ts', SHELL_WIN, true)
    ).toBe('src/a.test.ts');
  });

  it('strips the shell prefix case-insensitively only when asked', () => {
    const abs = 'c:/data files/projects/hrifa/shell/src/a.test.ts';
    expect(r.toShellRelative(abs, SHELL_WIN, true)).toBe('src/a.test.ts');
    expect(r.toShellRelative(abs, SHELL_WIN, false)).toBe(abs);
  });

  it('parses assertions and turns a file that failed to load into one failed entry', () => {
    const json = {
      testResults: [
        {
          name: `${SHELL_WIN}/src/a.test.ts`,
          status: 'failed',
          assertionResults: [
            { ancestorTitles: ['S'], title: 'ok', status: 'passed' },
            { ancestorTitles: ['S', 'T'], title: 'bad', status: 'failed' },
          ],
        },
        { name: `${SHELL_WIN}/src/b.test.ts`, status: 'failed', assertionResults: [] },
      ],
    };
    expect(r.parseVitestJson(json, SHELL_WIN, true)).toEqual([
      { file: A, key: `${A} :: S > ok`, status: 'passed' },
      { file: A, key: `${A} :: S > T > bad`, status: 'failed' },
      { file: B, key: `${B} :: (file failed to run)`, status: 'failed' },
    ]);
  });
});

describe('baseline file', () => {
  it('ignores blank lines and comments; missing text is empty', () => {
    expect(r.parseBaseline('# header\n\n  src/a.test.ts :: S > x  \r\n#more\n')).toEqual([
      'src/a.test.ts :: S > x',
    ]);
    expect(r.parseBaseline(undefined)).toEqual([]);
  });
});

describe('baseline verdicts', () => {
  it('a listed failure is matched and the gate passes without a re-run', () => {
    const tests = [row(A, 'bad', 'failed')];
    const v = r.evaluateBaseline(tests, [tests[0].key], noRerun, false);
    expect(v.ok).toBe(true);
    expect(v.matched).toEqual([tests[0].key]);
    expect(v.counts).toBe('1 failed: 1 baseline, 0 flaky, 0 new');
    expect(r.compareBaseline(tests, [tests[0].key], false).candidates).toEqual([]);
  });

  it('a new failure that fails again alone fails the gate', () => {
    const t = row(A, 'bad', 'failed');
    const v = r.evaluateBaseline([t], [], new Map([[A, [t]]]), false);
    expect(v.ok).toBe(false);
    expect(v.new).toEqual([t.key]);
    expect(v.counts).toBe('1 failed: 0 baseline, 0 flaky, 1 new');
    expect(r.formatBaselineSections(v)).toContain('NEW failures');
  });

  it('a failure that passes alone is FLAKY, not new, and does not fail the gate', () => {
    const t = row(A, 'bad', 'failed');
    const v = r.evaluateBaseline([t], [], new Map([[A, [row(A, 'bad', 'passed')]]]), false);
    expect(v.ok).toBe(true);
    expect(v.flaky).toEqual([t.key]);
    expect(v.new).toEqual([]);
    expect(v.counts).toBe('1 failed: 0 baseline, 1 flaky, 0 new');
    expect(r.formatBaselineSections(v)).toContain('FLAKY (passed alone; fix, BACKLOG)');
  });

  it('a listed test that passed fails with "remove this line"', () => {
    const t = row(A, 'fixed', 'passed');
    const v = r.evaluateBaseline([t], [t.key], noRerun, false);
    expect(v.ok).toBe(false);
    expect(v.remove).toEqual([t.key]);
    expect(r.formatBaselineSections(v)).toContain(`remove this line: ${t.key}`);
  });

  it('a listed test that is not in the run fails with "stale entry"', () => {
    const gone = `${A} :: S > gone`;
    const v = r.evaluateBaseline([row(A, 'other', 'passed')], [gone], noRerun, false);
    expect(v.ok).toBe(false);
    expect(v.stale).toEqual([gone]);
    expect(r.formatBaselineSections(v)).toContain(`stale entry: ${gone}`);
  });

  it('a file that failed to load can be baselined, and is stale once it loads again', () => {
    const entry = `${B} :: (file failed to run)`;
    const failing = [{ file: B, key: entry, status: 'failed' }];
    expect(r.evaluateBaseline(failing, [entry], noRerun, false).ok).toBe(true);
    expect(r.evaluateBaseline([row(B, 'x', 'passed')], [entry], noRerun, false).stale).toEqual([
      entry,
    ]);
  });

  it('matches keys case-insensitively only when asked (Windows)', () => {
    const t = row('src/Ab.test.ts', 'bad', 'failed');
    const entry = t.key.toLowerCase();
    expect(r.evaluateBaseline([t], [entry], noRerun, true).matched).toEqual([t.key]);
    expect(r.evaluateBaseline([t], [entry], new Map([[t.file, [t]]]), false).ok).toBe(false);
  });

  it('prints no sections when everything is clean, and paste-ready baseline lines otherwise', () => {
    const t = row(A, 'bad', 'failed');
    const clean = r.evaluateBaseline([row(A, 'ok', 'passed')], [], noRerun, false);
    expect(r.formatBaselineSections(clean)).toBe('');
    const v = r.evaluateBaseline([t], [], new Map([[A, [t]]]), false);
    expect(r.formatBaselineLines(v)).toBe(t.key);
  });
});
