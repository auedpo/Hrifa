import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without types
import { checkHandMadeControls, countHandMadeControls } from '../../scripts/ui-controls.mjs';

type Entry = { count: number; reason: string };
type Result = { violations: string[]; warnings: string[] };
const check = checkHandMadeControls as (
  rel: string,
  src: string,
  base: Record<string, Entry>
) => Result;
const count = countHandMadeControls as (src: string) => number;

const entry = (n: number): Entry => ({ count: n, reason: 'W-155: legacy at G1 freeze' });
const FILE = 'src/pages/x/Panel.tsx';

describe('hand-made controls ratchet (W-155)', () => {
  it('fails a fresh file with a native button, naming the sibling controls', () => {
    const r = check('src/pages/x/New.tsx', 'const A = () => <button>go</button>;', {});
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0]).toContain('src/pages/x/New.tsx');
    expect(r.violations[0]).toContain('MuteButton');
    expect(r.violations[0]).toContain('ask the human');
  });

  it('passes a baselined file at its count, fails above it, notices below it', () => {
    const two = 'const A = () => <div><button /><input /></div>;';
    expect(check(FILE, two, { [FILE]: entry(2) })).toEqual({ violations: [], warnings: [] });
    expect(check(FILE, two, { [FILE]: entry(1) }).violations).toHaveLength(1);
    const below = check(FILE, two, { [FILE]: entry(3) });
    expect(below.violations).toEqual([]);
    expect(below.warnings[0]).toContain('lower the count');
  });

  it('fails role="switch" on a div but not role on Mantine components', () => {
    expect(count('const A = () => <div role="switch" aria-checked />;')).toBe(1);
    expect(count('const A = () => <Box role="switch" />;')).toBe(0);
    expect(check(FILE, '<span role="slider" />', {}).violations).toHaveLength(1);
  });

  it('does not count Mantine Button, strings or comments', () => {
    const src = [
      "import { Button } from '@mantine/core';",
      'const A = () => <Button size="compact-xs">x</Button>;',
      "const s = '<button>';",
      'const t = `<input role="switch">`;',
      '// <button />',
      '/* <select /> role="tab" */',
    ].join('\n');
    expect(count(src)).toBe(0);
  });

  it('ignores src/ui files, test files and non-tsx files', () => {
    const src = '<button />';
    expect(check('src/ui/Kit.tsx', src, {})).toEqual({ violations: [], warnings: [] });
    expect(check('src/pages/x/Panel.test.tsx', src, {})).toEqual({ violations: [], warnings: [] });
    expect(check('src/pages/x/panel.ts', src, {})).toEqual({ violations: [], warnings: [] });
  });
});
