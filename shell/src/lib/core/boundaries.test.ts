import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const CHECK_SCRIPT = path.resolve(THIS_DIR, '../../../scripts/check-boundaries.mjs');

describe('architecture boundaries', () => {
  it('passes scripts/check-boundaries.mjs with zero violations', () => {
    const result = spawnSync(process.execPath, [CHECK_SCRIPT], { encoding: 'utf8' });
    const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
    expect(result.status === 0 ? null : output).toBeNull();
  });
});
