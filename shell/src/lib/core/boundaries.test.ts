import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const CHECK_SCRIPT = path.resolve(THIS_DIR, '../../../scripts/check-boundaries.mjs');

interface Result {
  violations: string[];
  warnings: string[];
}
interface Config {
  toneCtx: Record<string, unknown>;
  audioCtx: Record<string, { max: number; reason: string }>;
  rawWebAudio: Record<string, { max: number; reason: string }>;
  raf: Record<string, { max: number; reason: string }>;
  localStorage: Record<string, { max: number; reason: string }>;
  keydown: Record<string, { max: number; reason: string }>;
  sizes: Record<string, { maxBytes: number; reason: string }>;
  typography: Record<string, unknown>;
}
interface Script {
  stripComments(s: string): string;
  collectDecisionIds(s: string): Set<string>;
  checkAllowlistMetadata(name: string, table: Record<string, unknown>, ids: Set<string>): string[];
  analyzeSource(rel: string, text: string, size: number, config?: Config): Result;
  analyzeImports(rel: string, text: string): string[];
  DEFAULT_CONFIG: Config;
}

let script: Script;
beforeAll(async () => {
  // The path is a variable so TypeScript does not try to type the .mjs file.
  script = (await import(/* @vite-ignore */ pathToFileURL(CHECK_SCRIPT).href)) as Script;
});

const emptyConfig = (): Config => ({
  toneCtx: {},
  audioCtx: {},
  rawWebAudio: {},
  raf: {},
  localStorage: {},
  keydown: {},
  sizes: {},
  typography: {},
});
const REL = 'src/pages/fixture/audio.ts';
const run = (text: string, config = emptyConfig()) =>
  script.analyzeSource(REL, text, text.length, config);
const rawAudio = (r: Result) => r.violations.filter((v) => v.startsWith('[raw-audio-context]'));

describe('architecture boundaries', () => {
  it('passes scripts/check-boundaries.mjs with zero violations', () => {
    const result = spawnSync(process.execPath, [CHECK_SCRIPT], { encoding: 'utf8' });
    const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
    expect(result.status === 0 ? null : output).toBeNull();
  });
});

describe('check-boundaries negative fixtures', () => {
  it('does not let a // or /* inside a string hide real code', () => {
    const url = `const u = 'https://example.com/x'; const c = new AudioContext();`;
    expect(rawAudio(run(url))).toHaveLength(1);
    const glob = `const g = 'audio/*';\nconst c = new AudioContext();\n/* later comment */`;
    expect(rawAudio(run(glob))).toHaveLength(1);
    expect(script.stripComments(`a; // note\nb; /* x\ny */ c;`)).toBe('a; \nb; \n c;');
  });

  it('rejects constructor aliasing (const Ctor = w.AudioContext ?? ...; new Ctor())', () => {
    const text = `const w = window as any;
const Ctor = w.AudioContext ?? w.webkitAudioContext;
const ctx = new Ctor();`;
    expect(rawAudio(run(text))).toHaveLength(1);
  });

  it('rejects new OfflineAudioContext(, self./globalThis. forms and the parenthesized form', () => {
    expect(rawAudio(run('const c = new OfflineAudioContext(2, 100, 44100);'))).toHaveLength(1);
    expect(rawAudio(run('const c = new self.AudioContext();'))).toHaveLength(1);
    expect(rawAudio(run('const c = new globalThis.webkitAudioContext();'))).toHaveLength(1);
    expect(
      rawAudio(run('const c = new (window.AudioContext || window.webkitAudioContext)();'))
    ).toHaveLength(1);
    expect(rawAudio(run("const C = globalThis['AudioContext'];"))).toHaveLength(1);
  });

  it('ignores a match that exists only inside comments', () => {
    const text = `// const c = new AudioContext();
/* const d = new OfflineAudioContext(1, 1, 1);
   w.AudioContext */
const ok = 1;`;
    expect(run(text).violations).toEqual([]);
  });

  it('does not trip on type-only usage or instanceof', () => {
    const text = `import type { AudioContextLike } from './x';
let a: AudioContext | null = null;
type T = typeof AudioContext;
const f = (c: OfflineAudioContext, d: AudioContextLike) => c instanceof AudioContext;`;
    expect(rawAudio(run(text))).toEqual([]);
  });

  it('rejects an unknown DECISIONS id and accepts a known one', () => {
    const ids = script.collectDecisionIds('| FOUNDATION-1 | 2026 | x |\n| W-5 | 2026 | y |\n');
    expect(ids.has('FOUNDATION-1')).toBe(true);
    const bad = script.checkAllowlistMetadata('T', { 'a.ts': { reason: 'NOPE-99: why' } }, ids);
    expect(bad).toHaveLength(1);
    expect(bad[0]).toContain('unknown DECISIONS.md id NOPE-99');
    const missing = script.checkAllowlistMetadata('T', { 'a.ts': { reason: 'no id here' } }, ids);
    expect(missing).toHaveLength(1);
    expect(script.checkAllowlistMetadata('T', { 'a.ts': { reason: 'W-5: ok' } }, ids)).toEqual([]);
  });

  it('every reason in the real tables cites an id that exists in DECISIONS.md', () => {
    const ids = script.collectDecisionIds(
      readFileSync(path.resolve(THIS_DIR, '../../../DECISIONS.md'), 'utf8')
    );
    for (const table of [
      script.DEFAULT_CONFIG.audioCtx,
      script.DEFAULT_CONFIG.rawWebAudio,
      script.DEFAULT_CONFIG.raf,
      script.DEFAULT_CONFIG.localStorage,
      script.DEFAULT_CONFIG.keydown,
      script.DEFAULT_CONFIG.sizes,
    ]) {
      expect(script.checkAllowlistMetadata('real', table, ids)).toEqual([]);
    }
    expect(ids.has('AUDITFIXES-1')).toBe(true);
    expect(ids.has('AUDITFIXES-2')).toBe(true);
  });

  it('rejects a count over max for rAF, localStorage and keydown, and a new file at zero', () => {
    const cfg = emptyConfig();
    cfg.raf[REL] = { max: 1, reason: 'FOUNDATION-2: x' };
    cfg.localStorage[REL] = { max: 1, reason: 'FOUNDATION-1: x' };
    cfg.keydown[REL] = { max: 1, reason: 'AUDITFIXES-1: x' };
    const text = `requestAnimationFrame(a); requestAnimationFrame(b);
localStorage.getItem('a'); localStorage.setItem('a', 'b');
window.addEventListener('keydown', f); document.addEventListener("keydown", g);`;
    const r = run(text, cfg);
    expect(r.violations.filter((v) => v.startsWith('[raw-raf]'))).toHaveLength(1);
    expect(r.violations.filter((v) => v.startsWith('[raw-local-storage]'))).toHaveLength(1);
    expect(r.violations.filter((v) => v.startsWith('[raw-keydown]'))).toHaveLength(1);
    const fresh = run('window.addEventListener("keydown", f);');
    expect(fresh.violations.filter((v) => v.startsWith('[raw-keydown]'))).toHaveLength(1);
  });

  it('accepts counts at max and warns (not fails) when the max or size ceiling is stale', () => {
    const cfg = emptyConfig();
    cfg.raf[REL] = { max: 3, reason: 'FOUNDATION-2: x' };
    cfg.sizes[REL] = { maxBytes: 5000, reason: 'FOUNDATION-7: x' };
    const r = script.analyzeSource(REL, 'requestAnimationFrame(a);', 100, cfg);
    expect(r.violations).toEqual([]);
    expect(r.warnings.some((w) => w.includes('lower max from 3 to 1'))).toBe(true);
    expect(r.warnings.some((w) => w.includes('lower maxBytes to 100'))).toBe(true);
    cfg.raf[REL] = { max: 2, reason: 'FOUNDATION-2: x' };
    const none = script.analyzeSource(REL, 'const a = 1;', 100, cfg);
    expect(none.warnings.some((w) => w.includes('no matches left'))).toBe(true);
  });

  it('rejects a file over its byte ceiling', () => {
    const cfg = emptyConfig();
    cfg.sizes[REL] = { maxBytes: 100, reason: 'FOUNDATION-7: x' };
    const r = script.analyzeSource(REL, 'const a = 1;', 101, cfg);
    expect(r.violations.some((v) => v.startsWith('[file-size]'))).toBe(true);
  });

  it('raw-web-audio: flags create* and new *Node( outside src/lib/audio/, not inside it', () => {
    const webAudio = (rel: string, text: string, cfg = emptyConfig()) =>
      script
        .analyzeSource(rel, text, text.length, cfg)
        .violations.filter((v) => v.startsWith('[raw-web-audio]'));
    expect(webAudio('src/pages/x/a.ts', 'const g = ctx.createGain();')).toHaveLength(1);
    expect(webAudio('src/pages/x/a.ts', 'const g = new GainNode(ctx);')).toHaveLength(1);
    expect(webAudio('src/lib/audio/a.ts', 'ctx.createGain(); new GainNode(ctx);')).toEqual([]);
    const commented = '// ctx.createGain(); new GainNode(ctx)\n/* ctx.createDelay( */';
    expect(webAudio('src/pages/x/a.ts', commented)).toEqual([]);
  });

  it('raw-web-audio: an allowlisted file passes at its max and fails above it', () => {
    const rel = 'src/pages/x/a.ts';
    const cfg = emptyConfig();
    cfg.rawWebAudio[rel] = { max: 2, reason: 'GOVERNANCE-3: x' };
    const two = 'ctx.createGain(); new GainNode(ctx);';
    expect(script.analyzeSource(rel, two, two.length, cfg).violations).toEqual([]);
    const three = `${two} ctx.createOscillator();`;
    const r = script.analyzeSource(rel, three, three.length, cfg);
    expect(r.violations.some((v) => v.startsWith('[raw-web-audio]'))).toBe(true);
  });

  it('layer-import: src/ui, src/components, src/theme never import src/pages', () => {
    const rel = script.analyzeImports('src/ui/Foo.tsx', "import { a } from '../pages/bar/baz';");
    expect(rel).toHaveLength(1);
    expect(rel[0]).toContain('[layer-import]');
    const alias = script.analyzeImports('src/ui/Foo.tsx', "import { a } from '@/pages/bar/baz';");
    expect(alias).toHaveLength(1);
    expect(alias[0]).toContain('[layer-import]');
    const theme = script.analyzeImports('src/theme/t.ts', "export * from '../pages/x/y';");
    expect(theme).toHaveLength(1);
    const okLib = script.analyzeImports('src/ui/Foo.tsx', "import { a } from '../lib/x';");
    expect(okLib).toEqual([]);
    const lib = script.analyzeImports('src/lib/x.ts', "import { a } from '../pages/x/y';");
    expect(lib).toEqual([]);
  });

  it('cross-page-import: resolves the @/ alias', () => {
    const bad = script.analyzeImports('src/pages/a/x.ts', "import { y } from '@/pages/b/y';");
    expect(bad).toHaveLength(1);
    expect(bad[0]).toContain('[cross-page-import]');
    const same = script.analyzeImports('src/pages/a/x.ts', "import { y } from '@/pages/a/y';");
    expect(same).toEqual([]);
    const rel = script.analyzeImports('src/pages/a/x.ts', "import { y } from '../b/y';");
    expect(rel).toHaveLength(1);
  });

  it('dnd-kit-import: only inside src/components/Sortable/', () => {
    // Split so this test file does not itself contain the import the rule forbids.
    const text = ["import { useSortable } from '@dnd-", "kit/sortable';"].join('');
    const bad = script.analyzeImports('src/pages/a/x.tsx', text);
    expect(bad).toHaveLength(1);
    expect(bad[0]).toContain('[dnd-kit-import]');
    expect(script.analyzeImports('src/components/Sortable/Sortable.tsx', text)).toEqual([]);
  });
});
