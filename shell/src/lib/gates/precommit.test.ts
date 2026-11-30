import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(THIS_DIR, '../../../scripts/precommit.mjs');

interface Issue {
  file: string;
  text: string;
}
interface Classified {
  files: string[];
  src: string[];
  code: string[];
  css: string[];
}
interface Script {
  normalizePath(p: string): string;
  toShellRelative(paths: string[]): string[];
  classifyStaged(staged: string[]): Classified;
  findPartial(staged: string[], unstaged: string[]): string[];
  parseTscLine(line: string): Issue | null;
  parseBoundaryLine(line: string): Issue | null;
  splitIssues(
    lines: string[],
    staged: string[],
    parse: (line: string) => Issue | null
  ): { blocking: string[]; warnings: string[] };
  formatMessage(file: string): string;
  lintMessage(file: string, out: string): string;
  styleMessage(file: string, out: string): string;
  typeMessage(issue: string): string;
  boundaryMessage(issue: string): string;
  PARTIAL_NOTE: string;
}

let s: Script;
beforeAll(async () => {
  s = (await import(/* @vite-ignore */ pathToFileURL(SCRIPT).href)) as Script;
});

describe('toShellRelative', () => {
  it('maps repo-top git paths to shell/-relative and drops paths outside shell/', () => {
    const paths = [
      'shell/src/a.ts',
      'README.md',
      'research/x.py',
      'shell\\src\\b.css',
      'shellx/c.ts',
    ];
    expect(s.toShellRelative(paths)).toEqual(['src/a.ts', 'src/b.css']);
  });
});

describe('classifyStaged', () => {
  it('gives ts/tsx to format+lint and css to stylelint, ignores docs and non-src', () => {
    const r = s.classifyStaged([
      'src/a.ts',
      'src/pages/b.tsx',
      'src/ui/c.css',
      'arcs/gates/ARC.md',
      'scripts/x.mjs',
      'src/data/d.json',
    ]);
    expect(r.code).toEqual(['src/a.ts', 'src/pages/b.tsx']);
    expect(r.css).toEqual(['src/ui/c.css']);
    expect(r.src).toHaveLength(4);
  });
  it('docs-only staging has no src files (fast path)', () => {
    expect(s.classifyStaged(['arcs/gates/PROGRESS.md', 'DECISIONS.md']).src).toEqual([]);
  });
  it('normalizes Windows separators and dedupes', () => {
    const r = s.classifyStaged(['src\\a.ts', 'src/a.ts']);
    expect(r.code).toEqual(['src/a.ts']);
  });
});

describe('findPartial', () => {
  it('returns staged files that also have unstaged changes', () => {
    expect(s.findPartial(['src/a.ts', 'src/b.ts'], ['src/b.ts', 'src/z.ts'])).toEqual(['src/b.ts']);
  });
  it('returns nothing when the lists do not overlap', () => {
    expect(s.findPartial(['src/a.ts'], ['src/b.ts'])).toEqual([]);
  });
});

describe('tsc and boundaries parsing', () => {
  const tsc = 'src/x.ts(12,3): error TS2322: Type string is not assignable to number.';
  it('parses a tsc line and a Windows path', () => {
    expect(s.parseTscLine(tsc)?.file).toBe('src/x.ts');
    expect(s.parseTscLine('src\\lib\\y.ts(1,1): error TS1005: oops')?.file).toBe('src/lib/y.ts');
    expect(s.parseTscLine('Found 2 errors.')).toBeNull();
  });
  it('blocks on staged files and warns on others', () => {
    const lines = [tsc, 'src\\other\\y.ts(1,1): error TS1005: oops', 'noise'];
    const r = s.splitIssues(lines, ['src/x.ts'], s.parseTscLine);
    expect(r.blocking).toEqual([tsc]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain('y.ts');
  });
  it('a Windows-path error in a staged file blocks', () => {
    const r = s.splitIssues(
      ['src\\lib\\y.ts(1,1): error TS1005: oops'],
      ['src/lib/y.ts'],
      s.parseTscLine
    );
    expect(r.blocking).toHaveLength(1);
    expect(r.warnings).toHaveLength(0);
  });
  it('parses boundary violations; metadata lines naming no staged file warn', () => {
    const lines = [
      'check:boundaries: FAILED (2 violation(s)):',
      '  [cross-page] src/pages/a/b.ts imports another page',
      '  [allowlist] raf["src/gone.ts"] reason lacks a DECISIONS id',
    ];
    const r = s.splitIssues(lines, ['src/pages/a/b.ts'], s.parseBoundaryLine);
    expect(r.blocking).toHaveLength(1);
    expect(r.blocking[0]).toContain('[cross-page]');
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain('[allowlist]');
  });
});

describe('messages', () => {
  it('format message names the tool, file and exact fix command', () => {
    const m = s.formatMessage('src/a.ts');
    expect(m).toContain('oxfmt');
    expect(m).toContain('src/a.ts');
    expect(m).toContain('node_modules/.bin/oxfmt -c oxfmt.config.mjs src/a.ts');
  });
  it('every message names its tool and file and never suggests --no-verify', () => {
    const all = [
      s.formatMessage('src/a.ts'),
      s.lintMessage('src/a.ts', 'no-unused-vars'),
      s.styleMessage('src/a.css', 'color-no-hex'),
      s.typeMessage('src/x.ts(1,1): error TS1: bad'),
      s.boundaryMessage('[cross-page] src/x.ts'),
      s.PARTIAL_NOTE,
    ];
    for (const m of all) {
      expect(m).not.toContain('--no-verify');
    }
    expect(s.lintMessage('src/a.ts', 'no-unused-vars')).toContain('oxlint');
    expect(s.lintMessage('src/a.ts', 'no-unused-vars')).toContain('no-unused-vars');
    expect(s.styleMessage('src/a.css', 'x')).toContain('stylelint --fix src/a.css');
    expect(s.PARTIAL_NOTE).toContain('working tree');
  });
});
