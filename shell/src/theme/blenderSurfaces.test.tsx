import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ActionIcon,
  Button,
  Checkbox,
  Chip,
  InputBase,
  MantineProvider,
  Menu,
  MultiSelect,
  NativeSelect,
  NumberInput,
  Popover,
  Radio,
  SegmentedControl,
  Select,
  Switch,
  Tabs,
  Textarea,
  TextInput,
} from '@mantine/core';
import { createAppTheme } from './foundation';
import { semanticVariablesResolver } from './semantic';
import { defaultThemeTokens } from './tokens';

const appTheme = createAppTheme(defaultThemeTokens);

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SHELL_ROOT = path.resolve(THIS_DIR, '../..');
const mantineCss = readFileSync(
  path.join(SHELL_ROOT, 'node_modules/@mantine/core/styles.css'),
  'utf8'
);
const globalCss = readFileSync(path.join(THIS_DIR, 'global.css'), 'utf8');
const kitCss = readFileSync(path.join(SHELL_ROOT, 'src/ui/kit.module.css'), 'utf8');
const notesEditorCss = readFileSync(
  path.join(SHELL_ROOT, 'src/pages/composition-workbench/components/NotesEditor.module.css'),
  'utf8'
);

/**
 * Drop `@import` lines (each sheet is injected directly) and refuse at-rules jsdom's cascade skips.
 * jsdom 30 silently ignores every rule inside `@layer`, `@supports` and `@container`. A sheet using
 * `@layer` or `@supports` (for example after switching to `@mantine/core/styles.layer.css`) would
 * lose color/font rules and a shadowing bug could pass unseen, so fail loudly. `@container` is
 * allowed: Mantine's only uses are Pagination layout at `width <= 400px`, and jsdom has no layout.
 */
function prepareSheet(css: string, name: string): string {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const unsupported = withoutComments.match(/@(layer|supports)\b/);
  if (unsupported) {
    throw new Error(
      `${name} contains @${unsupported[1]}, which jsdom's cascade ignores; this test would stop seeing those rules`
    );
  }
  return withoutComments.replace(/@import\s+[^;]+;/g, '');
}

/** Properties that inherit from the parent when the element sets none (CSS spec). */
const INHERITED_PROPS = new Set([
  'color',
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
]);

function normalizeColor(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(trimmed)) {
    return trimmed;
  }
  const rgb = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (rgb) {
    const hex = [rgb[1], rgb[2], rgb[3]]
      .map((n) => Number.parseInt(n, 10).toString(16).padStart(2, '0'))
      .join('');
    return `#${hex}`;
  }
  return trimmed;
}

/**
 * Resolves a CSS property on `el` through the jsdom cascade (selector matching + specificity),
 * substituting `var()` by hand because jsdom does not inherit custom properties.
 *
 * Custom properties are read by walking `el -> parent -> ... -> :root`, so if Mantine redefines
 * `--input-bg` on `.m_6c018570[data-variant='default']` (an ancestor of `.mantine-Input-input`),
 * the walk finds Mantine's shadowed value before `:root`. The property itself is only looked up on
 * ancestors when it inherits (`INHERITED_PROPS`): `background` never comes from a parent.
 * Only a whole-value `var(--x)` / `var(--x, fallback)` is substituted, not `var()` inside `calc()`.
 */
function resolveComputedProp(el: Element, prop: string): string {
  const readVar = (start: Element, varName: string): string => {
    let node: Element | null = start;
    while (node) {
      const val = getComputedStyle(node).getPropertyValue(varName).trim();
      if (val) {
        return val;
      }
      node = node.parentElement;
    }
    return '';
  };

  const resolveValue = (start: Element, raw: string, depth = 0): string => {
    if (depth > 12) {
      return raw;
    }
    const trimmed = raw.trim();
    const varMatch = trimmed.match(/^var\(\s*(--[a-zA-Z0-9_-]+)(?:\s*,\s*(.+))?\)$/);
    if (varMatch) {
      const found = readVar(start, varMatch[1]);
      if (found) {
        return resolveValue(start, found, depth + 1);
      }
      if (varMatch[2]) {
        return resolveValue(start, varMatch[2], depth + 1);
      }
      return '';
    }
    return trimmed;
  };

  const inherits = INHERITED_PROPS.has(prop);
  let node: Element | null = el;
  while (node) {
    const val = getComputedStyle(node).getPropertyValue(prop).trim();
    if (val && val !== 'inherit') {
      return resolveValue(node, val);
    }
    if (!inherits && val !== 'inherit') {
      return '';
    }
    node = node.parentElement;
  }
  return '';
}

function resolveComputedBg(el: Element): string {
  const style = getComputedStyle(el);
  const bgColor = style.getPropertyValue('background-color').trim();
  const prop =
    bgColor && bgColor !== 'transparent' && bgColor !== 'rgba(0, 0, 0, 0)'
      ? 'background-color'
      : 'background';
  return normalizeColor(resolveComputedProp(el, prop));
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Enforces Blender's 2-tier widget surface grammar (UI-RULES.md §3) against the REAL cascade of
 * `@mantine/core/styles.css` + `src/theme/global.css`:
 * - Recessed darker well (`--surface`): ALL dropdowns/menus/popovers (`wcol_menu`) and ALL
 *   text/number entry fields (`wcol_text`, including `ScrubNumber` while typing).
 * - Raised lighter slot (`--panel-slot`): regular push buttons (`wcol_regular`), joined radio
 *   pickers (`wcol_radio`), and `ScrubNumber` at rest (`wcol_num`).
 */
describe('Blender 2-tier widget surfaces (UI-RULES.md §3)', () => {
  const injectedStyles: HTMLStyleElement[] = [];

  beforeAll(() => {
    // Load stylesheets in the exact order `main.tsx` loads them: Mantine first, then `global.css`.
    for (const css of [
      prepareSheet(mantineCss, '@mantine/core/styles.css'),
      prepareSheet(globalCss, 'global.css'),
    ]) {
      const styleEl = document.createElement('style');
      styleEl.textContent = css;
      document.head.appendChild(styleEl);
      injectedStyles.push(styleEl);
    }
  });

  afterAll(() => {
    for (const el of injectedStyles) {
      el.remove();
    }
  });

  it('dark theme places --surface strictly darker than --panel and --panel-slot', () => {
    const surface = defaultThemeTokens.dark[8]; // --surface (recessed inputs & dropdowns)
    const panel = defaultThemeTokens.dark[7]; // --panel
    const slot = defaultThemeTokens.dark[6]; // --panel-slot (raised buttons, scrubbers, segments)

    expect(hexLuminance(surface)).toBeLessThan(hexLuminance(panel));
    expect(hexLuminance(panel)).toBeLessThan(hexLuminance(slot));
  });

  it.each([
    {
      scheme: 'dark' as const,
      surface: defaultThemeTokens.dark[8].toLowerCase(), // #2a2825
      slot: defaultThemeTokens.dark[6].toLowerCase(), // #44413c
    },
    {
      scheme: 'light' as const,
      surface: defaultThemeTokens.gray[0].toLowerCase(), // #f3f0ea (never Mantine white)
      slot: defaultThemeTokens.gray[1].toLowerCase(), // #ece8e0
    },
  ])(
    '$scheme: recessed --surface ($surface) on EVERY input & dropdown, raised --panel-slot ($slot) on buttons/segments',
    ({ scheme, surface, slot }) => {
      document.documentElement.setAttribute('data-mantine-color-scheme', scheme);

      const { container } = render(
        <MantineProvider
          theme={appTheme}
          cssVariablesResolver={semanticVariablesResolver}
          forceColorScheme={scheme}
        >
          <TextInput aria-label="Object name" defaultValue="Csound Pad" />
          <TextInput aria-label="Filled input" variant="filled" defaultValue="Filled" />
          <NumberInput aria-label="Tempo" defaultValue={120} />
          <Select aria-label="Parent" data={['None', 'Object A']} defaultValue="None" />
          <NativeSelect aria-label="Scale" data={['31-EDO', '12-EDO']} defaultValue="31-EDO" />
          <MultiSelect aria-label="Tags" data={['Pad', 'Lead']} defaultValue={['Pad']} />
          <Textarea aria-label="Notes" defaultValue="Draft" />
          <InputBase component="button" type="button" aria-label="Source picker">
            Source
          </InputBase>
          <Menu>
            <Menu.Target>
              <Button variant="default">Rows: 31-EDO</Button>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item>12-EDO</Menu.Item>
            </Menu.Dropdown>
          </Menu>
          <Popover>
            <Popover.Target>
              <Button variant="default">View options</Button>
            </Popover.Target>
            <Popover.Dropdown>Options</Popover.Dropdown>
          </Popover>
          <Menu>
            <Menu.Target>
              <ActionIcon variant="default" aria-label="Color scheme">
                *
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item>Dark</Menu.Item>
            </Menu.Dropdown>
          </Menu>
          <Button variant="default">Fit</Button>
          <Button variant="default" disabled>
            1
          </Button>
          <SegmentedControl
            aria-label="Register mapping"
            data={['Show', 'Filter', 'Fold']}
            defaultValue="Show"
          />
        </MantineProvider>
      );

      const view = within(container);

      // Every text, number, and select/dropdown input MUST resolve to recessed --surface (never Mantine's shadowed dark-6 or white)
      expect(resolveComputedBg(view.getByRole('textbox', { name: 'Object name' }))).toBe(surface);
      expect(resolveComputedBg(view.getByRole('textbox', { name: 'Filled input' }))).toBe(surface);
      expect(resolveComputedBg(view.getByRole('textbox', { name: 'Tempo' }))).toBe(surface);
      expect(resolveComputedBg(view.getByRole('combobox', { name: 'Parent' }))).toBe(surface);
      expect(resolveComputedBg(view.getByRole('combobox', { name: 'Scale' }))).toBe(surface);
      expect(resolveComputedBg(view.getByRole('textbox', { name: 'Notes' }))).toBe(surface);
      expect(resolveComputedBg(view.getByRole('button', { name: 'Source picker' }))).toBe(surface);

      const multiInput = view
        .getByRole('combobox', { name: 'Tags' })
        .closest('.mantine-Input-input');
      expect(multiInput).not.toBeNull();
      expect(resolveComputedBg(multiInput!)).toBe(surface);

      // Mantine's `.m_6c018570[data-variant='default'|'filled']` (0,3,0) must NOT shadow `--input-bg`.
      // This is the only guard on that override: inputs paint `--surface` directly since aef0b7c.
      for (const name of ['Object name', 'Filled input']) {
        const wrapper = view.getByRole('textbox', { name }).closest('.mantine-Input-wrapper');
        expect(wrapper).not.toBeNull();
        expect(getComputedStyle(wrapper!).getPropertyValue('--input-bg').trim()).toBe(
          'var(--surface)'
        );
      }

      // Every Menu/Popover trigger button (wcol_menu) MUST resolve to recessed --surface
      expect(resolveComputedBg(view.getByRole('button', { name: 'Rows: 31-EDO' }))).toBe(surface);
      expect(resolveComputedBg(view.getByRole('button', { name: 'View options' }))).toBe(surface);
      expect(resolveComputedBg(view.getByRole('button', { name: 'Color scheme' }))).toBe(surface);

      // Plain push button (wcol_regular) and SegmentedControl (wcol_radio) MUST stay raised --panel-slot
      expect(resolveComputedBg(view.getByRole('button', { name: 'Fit' }))).toBe(slot);
      const segRoot = container.querySelector('.mantine-SegmentedControl-root');
      expect(segRoot).not.toBeNull();
      expect(resolveComputedBg(segRoot!)).toBe(slot);

      // Disabled default button MUST be visibly dimmed (never full-brightness enabled look)
      const disabledBtn = view.getByRole('button', { name: '1' });
      expect(Number.parseFloat(getComputedStyle(disabledBtn).opacity)).toBeLessThan(0.7);
    }
  );

  it('computes uniform 13px (--mantine-font-size-md) text across compact buttons, xs Switch/Checkbox/Radio labels, Tabs, Chips, and NotesEditor pickers', () => {
    document.documentElement.setAttribute('data-mantine-color-scheme', 'dark');

    render(
      <MantineProvider
        theme={appTheme}
        cssVariablesResolver={semanticVariablesResolver}
        forceColorScheme="dark"
      >
        <Button size="compact-xs" variant="subtle">
          Center playhead
        </Button>
        <Switch size="xs" label="Follow playback" />
        <Switch size="sm" label="Follow sm" />
        <Checkbox size="xs" label="Snap to grid" />
        <Radio size="xs" label="Equal" />
        <Tabs defaultValue="a">
          <Tabs.List>
            <Tabs.Tab value="a">Pitch</Tabs.Tab>
          </Tabs.List>
        </Tabs>
        <Chip size="sm" defaultChecked>
          Prime 5
        </Chip>
      </MantineProvider>
    );

    const mdFontSize = getComputedStyle(document.documentElement)
      .getPropertyValue('--mantine-font-size-md')
      .trim();
    expect(mdFontSize).toContain('0.8125rem');

    const expectMdFont = (el: Element | null) => {
      expect(el).not.toBeNull();
      expect(resolveComputedProp(el!, 'font-size')).toBe(mdFontSize);
    };

    expectMdFont(screen.getByRole('button', { name: 'Center playhead' }));
    expectMdFont(screen.getByText('Follow playback'));
    expectMdFont(screen.getByText('Follow sm'));
    expectMdFont(screen.getByText('Snap to grid'));
    expectMdFont(screen.getByText('Equal'));
    expectMdFont(screen.getByRole('tab', { name: 'Pitch' }));
    expectMdFont(screen.getByText('Prime 5').closest('.mantine-Chip-label'));

    expect(kitCss).toMatch(/\.scrub\s*\{[^}]*background:\s*var\(--panel-slot\)/);
    expect(kitCss).toMatch(/\.scrubInput\s*\{[^}]*background:\s*var\(--surface\)/);
    expect(kitCss).toMatch(/\.stripTitle\s*\{[^}]*font-weight:\s*var\(--font-weight-heading\)/);
    expect(kitCss).toMatch(/\.sectionTitle\s*\{[^}]*font-weight:\s*var\(--font-weight-heading\)/);
    expect(notesEditorCss).toMatch(
      /\.segmentedButton\s*\{[^}]*font-size:\s*var\(--mantine-font-size-md\)/
    );
  });

  it('uses 500 Medium strictly on filled active buttons and active segments while keeping default controls 400', () => {
    document.documentElement.setAttribute('data-mantine-color-scheme', 'dark');

    render(
      <MantineProvider
        theme={appTheme}
        cssVariablesResolver={semanticVariablesResolver}
        forceColorScheme="dark"
      >
        <Button variant="default">Regular Action</Button>
        <Button variant="filled">Primary Action</Button>
        <SegmentedControl data={['Set step', 'Chromatic']} defaultValue="Set step" />
      </MantineProvider>
    );

    expect(
      resolveComputedProp(screen.getByRole('button', { name: 'Regular Action' }), 'font-weight')
    ).toBe('400');
    expect(
      resolveComputedProp(screen.getByRole('button', { name: 'Primary Action' }), 'font-weight')
    ).toBe('500');
    const activeSeg = screen.getByText('Set step').closest('.mantine-SegmentedControl-label');
    const inactiveSeg = screen.getByText('Chromatic').closest('.mantine-SegmentedControl-label');
    expect(activeSeg).not.toBeNull();
    expect(inactiveSeg).not.toBeNull();
    expect(resolveComputedProp(activeSeg!, 'font-weight')).toBe('500');
    expect(resolveComputedProp(inactiveSeg!, 'font-weight')).toBe('400');
  });
});
