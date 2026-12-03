import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { modifierDefs } from '../scene/modifiers';

const COMPONENTS_DIR = __dirname;

function collectComponentSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectComponentSourceFiles(fullPath));
    } else if (
      entry.isFile() &&
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.test\.(ts|tsx)$/.test(entry.name)
    ) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

describe('modifier controls panel guard', () => {
  const sourceFiles = collectComponentSourceFiles(COMPONENTS_DIR);

  it('no non-test file in components/ imports a *_ID constant from scene/modifiers', () => {
    const violations: string[] = [];
    const importRe = /import\s+[^;]*?from\s+['"][^'"]*scene\/modifiers(?:\/[^'"]*)?['"]/g;
    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      const rel = path.relative(COMPONENTS_DIR, filePath);
      for (const match of content.matchAll(importRe)) {
        const statement = match[0];
        const idMatches = statement.match(/\b[A-Z0-9_]+_ID\b/g);
        if (idMatches) {
          violations.push(`${rel}: imports ${idMatches.join(', ')} from scene/modifiers`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('no non-test file in components/ branches on modifier .type', () => {
    const ids = modifierDefs().map((def) => def.id);
    const violations: string[] = [];

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      const rel = path.relative(COMPONENTS_DIR, filePath);
      for (const id of ids) {
        const literalComparison = new RegExp(
          `\\.type\\s*(?:===|!==)\\s*['"\`]${escapeRegExp(id)}['"\`]`
        );
        if (literalComparison.test(content)) {
          violations.push(`${rel}: compares .type against "${id}"`);
        }
      }
      if (/\.type\s*(?:===|!==)\s*(?:[A-Za-z0-9_$]+\.)?[A-Z0-9_]+_ID\b/.test(content)) {
        violations.push(`${rel}: compares .type against a *_ID constant`);
      }
    }

    expect(violations).toEqual([]);
  });
});
