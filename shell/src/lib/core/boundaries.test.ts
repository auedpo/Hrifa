import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(THIS_DIR, '../..');
const PAGES_ROOT = path.join(SRC_ROOT, 'pages');
const AUDIO_HOST_FILE = path.resolve(SRC_ROOT, 'lib/audio/contextHost.ts');

const IMPORT_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const RAW_AUDIO_CTX_RE = /\bnew\s+(?:globalThis\.|window\.)?(?:webkit)?AudioContext\s*\(/;

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

/** Returns the top-level page folder under `src/pages/` if `filePath` imports into one, or null. */
function targetPageDir(filePath: string): string | null {
  const rel = path.relative(PAGES_ROOT, filePath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  const parts = rel.split(path.sep);
  // Only folders (`pages/<pageDir>/...`) represent a page's private module tree.
  return parts.length > 1 ? parts[0] : null;
}

/** Converts `FooBar.page.tsx` to `foo-bar`, or `pages/<pageDir>/...` to `<pageDir>`. */
function ownerPageDir(filePath: string): string | null {
  const rel = path.relative(PAGES_ROOT, filePath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  const parts = rel.split(path.sep);
  if (parts.length > 1) {
    return parts[0];
  }
  const base = parts[0];
  if (base.endsWith('.page.tsx')) {
    const stem = base.slice(0, -'.page.tsx'.length);
    return stem.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  }
  return null;
}

describe('architecture boundaries', () => {
  it('enforces zero cross-page imports inside src/pages', () => {
    const violations: string[] = [];
    for (const file of walkSourceFiles(PAGES_ROOT)) {
      const owner = ownerPageDir(file);
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(IMPORT_RE)) {
        const spec = match[1] ?? match[2];
        if (!spec || !spec.startsWith('.')) {
          continue;
        }
        const resolved = path.resolve(path.dirname(file), spec);
        const target = targetPageDir(resolved);
        if (target && owner && target !== owner) {
          violations.push(`${path.relative(SRC_ROOT, file)} -> ${spec} (target page: ${target})`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('enforces zero raw AudioContext constructors outside lib/audio/contextHost.ts', () => {
    const violations: string[] = [];
    for (const file of walkSourceFiles(SRC_ROOT)) {
      if (/\.test\.(ts|tsx)$/.test(file) || path.resolve(file) === AUDIO_HOST_FILE) {
        continue;
      }
      const text = readFileSync(file, 'utf8');
      if (RAW_AUDIO_CTX_RE.test(text)) {
        violations.push(path.relative(SRC_ROOT, file));
      }
    }
    expect(violations).toEqual([]);
  });
});
