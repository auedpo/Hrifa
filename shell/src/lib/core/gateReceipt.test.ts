import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(THIS_DIR, '../../../scripts/gate-receipt.mjs');

interface Script {
  addsTick(diff: string): boolean;
  tickedLines(diff: string): string[];
  parseLastReceipt(md: string): { hash: string; exit: number } | null;
  summarizeCounts(output: string): string;
  formatReceiptRow(r: {
    date: string;
    hash: string;
    command: string;
    exit: number;
    counts: string;
  }): string;
}

let script: Script;
beforeAll(async () => {
  // The path is a variable so TypeScript does not try to type the .mjs file.
  script = (await import(/* @vite-ignore */ pathToFileURL(SCRIPT).href)) as Script;
});

const HEADER =
  '| Date | Staged hash | Command | Exit | Counts |\n| --- | --- | --- | --- | --- |\n';

describe('addsTick', () => {
  it('detects a box turned from [ ] to [x]', () => {
    const diff = '@@ -3 +3 @@\n- [ ] a\n+ [x] a\n';
    expect(script.addsTick(diff)).toBe(true);
  });

  it('ignores an already ticked line that only moved', () => {
    const diff = '@@ -3,2 +3,2 @@\n- [x] a\n- [ ] b\n+ [ ] b\n+ [x] a\n';
    expect(script.addsTick(diff)).toBe(false);
  });

  it('does not treat unticking as a tick', () => {
    expect(script.addsTick('- [x] a\n+ [ ] a\n')).toBe(false);
  });

  it('lists ticks in a newly added file', () => {
    expect(script.tickedLines('+++ b/ARC.md\n+- [X] a\n+- [x] b\n')).toEqual([
      '- [X] a',
      '- [x] b',
    ]);
  });

  it('ignores [x] inside backticks (a new ARC.md copied from the template)', () => {
    const diff =
      '+++ b/ARC.md\n+Checkbox rule: a box is ticked `[x]` only with a receipt.\n+- [ ] a\n';
    expect(script.addsTick(diff)).toBe(false);
  });

  it('still sees a new tick when the same commit collapses old ticked lines', () => {
    const diff =
      '- Acceptance: [x] one; [x] two; [x] three\n' +
      '+### M1: DONE\n' +
      '- Acceptance: [ ] four\n' +
      '+- Acceptance: [x] four\n';
    expect(script.addsTick(diff)).toBe(true);
  });
});

describe('parseLastReceipt', () => {
  it('returns null for a header-only table', () => {
    expect(script.parseLastReceipt(`# Gate receipts\n\n${HEADER}`)).toBeNull();
  });

  it('picks the last row and parses the exit as a number', () => {
    const rows = [
      '| 2026-11-30 10:00:00 | aaaa | corepack yarn check:x | 1 | - |',
      '| 2026-11-30 11:00:00 | bbbb | corepack yarn check:x | 0 | files 4 passed |',
    ].join('\n');
    const md = `${HEADER}${rows}\n`;
    expect(script.parseLastReceipt(md)).toEqual({ hash: 'bbbb', exit: 0 });
  });
});

describe('summarizeCounts', () => {
  it('reads an ANSI-colored vitest summary', () => {
    const out =
      '\u001b[2m Test Files \u001b[22m \u001b[1m\u001b[32m4 passed\u001b[39m\u001b[22m\u001b[90m (4)\u001b[39m\n' +
      '\u001b[2m      Tests \u001b[22m \u001b[1m\u001b[32m860 passed\u001b[39m\u001b[22m\u001b[90m (860)\u001b[39m\n';
    expect(script.summarizeCounts(out)).toBe('files 4 passed; tests 860 passed');
  });

  it('returns - when there is no summary', () => {
    expect(script.summarizeCounts('boundaries ok')).toBe('-');
  });
});

describe('formatReceiptRow', () => {
  it('round-trips through parseLastReceipt', () => {
    const row = script.formatReceiptRow({
      date: 'd',
      hash: 'abc',
      command: 'c',
      exit: 0,
      counts: '-',
    });
    expect(script.parseLastReceipt(HEADER + row)).toEqual({ hash: 'abc', exit: 0 });
  });
});
