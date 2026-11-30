import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(THIS_DIR, '../../../scripts/commit-msg.mjs');

interface Added {
  file: string;
  line: string;
}
interface Script {
  netAddedLines(diff: string): Added[];
  hasBaselineGrow(message: string): boolean;
  rejectionText(added: Added[]): string;
}

let s: Script;
beforeAll(async () => {
  s = (await import(/* @vite-ignore */ pathToFileURL(SCRIPT).href)) as Script;
});

const diff = (file: string, body: string[]) =>
  [
    `diff --git a/${file} b/${file}`,
    'index 111..222 100644',
    `--- a/${file}`,
    `+++ b/${file}`,
    '@@ -1,0 +1,1 @@',
    ...body,
    '',
  ].join('\n');

const F = 'shell/gate-baselines/workbench.txt';

describe('netAddedLines', () => {
  it('reports an added line', () => {
    expect(s.netAddedLines(diff(F, ['+a.test.ts :: x y']))).toEqual([
      { file: F, line: 'a.test.ts :: x y' },
    ]);
  });
  it('reports nothing for a deletion only', () => {
    expect(s.netAddedLines(diff(F, ['-a.test.ts :: x y']))).toEqual([]);
  });
  it('treats a moved or reordered line as no growth', () => {
    expect(s.netAddedLines(diff(F, ['-a :: one', '-b :: two', '+b :: two', '+a :: one']))).toEqual(
      []
    );
  });
  it('counts a duplicate beyond what was removed as growth', () => {
    expect(s.netAddedLines(diff(F, ['-a :: one', '+a :: one', '+a :: one']))).toEqual([
      { file: F, line: 'a :: one' },
    ]);
  });
  it('ignores blank and comment lines', () => {
    expect(s.netAddedLines(diff(F, ['+', '+   ', '+# note', '+  # indented note']))).toEqual([]);
  });
  it('does not take the +++ header for an added line', () => {
    expect(s.netAddedLines(diff(F, ['-a :: one']))).toEqual([]);
  });
  it('keeps files apart', () => {
    const two = diff(F, ['-a :: one']) + diff('shell/gate-baselines/foundation.txt', ['+a :: one']);
    expect(s.netAddedLines(two)).toEqual([
      { file: 'shell/gate-baselines/foundation.txt', line: 'a :: one' },
    ]);
  });
});

describe('hasBaselineGrow', () => {
  it('accepts a Baseline-grow line with text', () => {
    expect(s.hasBaselineGrow('gates: seed\n\nBaseline-grow: BACKLOG #12, human OK "yes"\n')).toBe(
      true
    );
  });
  it('rejects an empty Baseline-grow line', () => {
    expect(s.hasBaselineGrow('msg\n\nBaseline-grow:   \n')).toBe(false);
  });
  it('ignores a Baseline-grow inside a # comment line', () => {
    expect(s.hasBaselineGrow('msg\n# Baseline-grow: BACKLOG #12\n')).toBe(false);
  });
  it('rejects a message without the line', () => {
    expect(s.hasBaselineGrow('just a message')).toBe(false);
  });
});

describe('rejectionText', () => {
  const text = () => s.rejectionText([{ file: F, line: 'a.test.ts :: x y' }]);
  it('lists the added lines and names the required trailer', () => {
    expect(text()).toContain('a.test.ts :: x y');
    expect(text()).toContain('Baseline-grow:');
  });
  it('never suggests --no-verify', () => {
    expect(text()).not.toContain('--no-verify');
  });
});
