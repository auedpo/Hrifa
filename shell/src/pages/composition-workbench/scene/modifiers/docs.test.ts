import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { modifierDefs } from './index';

const MODIFIER_DOCS_DIR = path.resolve(__dirname, '../../../../../docs/modifiers');

describe('modifier documentation', () => {
  const defs = modifierDefs();

  it('has one doc page per registered modifier and no stale pages', () => {
    const files = fs
      .readdirSync(MODIFIER_DOCS_DIR)
      .filter((name) => name.endsWith('.md') && name !== 'README.md')
      .map((name) => name.replace(/\.md$/, ''))
      .sort();
    const ids = defs.map((def) => def.id).sort();
    expect(files).toEqual(ids);
  });

  it.each(defs.map((def) => [def.id, def] as const))(
    '%s doc mentions label, flow, ref slots, default parameter keys, and control labels',
    (id, def) => {
      const content = fs.readFileSync(path.join(MODIFIER_DOCS_DIR, `${id}.md`), 'utf8');
      expect(content).toContain(def.label);
      expect(content).toContain(`\`${def.id}\``);
      expect(content).toContain(`${def.input} -> ${def.output}`);
      for (const slot of def.refSlots) {
        expect(content).toContain(`\`${slot.slot}\``);
      }
      for (const key of Object.keys(def.defaults())) {
        expect(content).toContain(`\`${key}\``);
      }
      for (const control of def.controls) {
        expect(content).toContain(control.label);
      }
    }
  );
});
