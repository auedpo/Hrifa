import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ActionIcon, Button, Menu, NumberInput, Popover, Select, TextInput } from '@mantine/core';
import { AppThemeProvider } from './ThemeProvider';
import { defaultThemeTokens } from './tokens';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SHELL_ROOT = path.resolve(THIS_DIR, '../..');
const globalCss = readFileSync(path.join(THIS_DIR, 'global.css'), 'utf8');
const kitCss = readFileSync(path.join(SHELL_ROOT, 'src/ui/kit.module.css'), 'utf8');
const notesEditorCss = readFileSync(
  path.join(SHELL_ROOT, 'src/pages/composition-workbench/components/NotesEditor.module.css'),
  'utf8'
);

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Enforces Blender's 2-tier widget surface grammar (UI-RULES.md §3):
 * - Recessed darker well (`--input-bg`): ALL dropdowns/menus/popovers (`wcol_menu`) and ALL
 *   text/number entry fields (`wcol_text`, including `ScrubNumber` while typing).
 * - Raised lighter slot (`--panel-slot`): regular push buttons (`wcol_regular`), joined radio
 *   pickers (`wcol_radio`), and `ScrubNumber` at rest (`wcol_num`).
 */
describe('Blender 2-tier widget surfaces (UI-RULES.md §3)', () => {
  it('dark theme places --input-bg (--surface) strictly darker than --panel and --panel-slot', () => {
    const surface = defaultThemeTokens.dark[8]; // --surface / --input-bg
    const panel = defaultThemeTokens.dark[7]; // --panel
    const slot = defaultThemeTokens.dark[6]; // --panel-slot

    expect(hexLuminance(surface)).toBeLessThan(hexLuminance(panel));
    expect(hexLuminance(panel)).toBeLessThan(hexLuminance(slot));
  });

  it('pins all inputs and dropdown/menu/popover triggers to recessed var(--input-bg) in global.css', () => {
    // Text, Select, NativeSelect, NumberInput (wcol_text / wcol_menu)
    expect(globalCss).toMatch(
      /\.mantine-Input-input\s*\{[^}]*background-color:\s*var\(--input-bg\)/
    );

    // Dropdown / Menu / Popover trigger buttons (wcol_menu)
    expect(globalCss).toMatch(
      /\.mantine-Button-root\[data-variant='default'\]\[aria-haspopup\],\s*\.mantine-ActionIcon-root\[data-variant='default'\]\[aria-haspopup\]\s*\{[^}]*background:\s*var\(--input-bg\)/
    );

    // Plain push buttons stay raised on --panel-slot (wcol_regular)
    expect(globalCss).toMatch(
      /\.mantine-Button-root\[data-variant='default'\],\s*\.mantine-ActionIcon-root\[data-variant='default'\]\s*\{[^}]*background:\s*var\(--panel-slot\)/
    );

    // ScrubNumber typing input uses recessed --input-bg while resting scrubber sits on --panel-slot
    expect(kitCss).toMatch(/\.scrub\s*\{[^}]*background:\s*var\(--panel-slot\)/);
    expect(kitCss).toMatch(/\.scrubInput\s*\{[^}]*background:\s*var\(--input-bg\)/);
  });

  it('renders Mantine Menu/Popover triggers with aria-haspopup so global wcol_menu styling applies, unlike plain buttons', () => {
    render(
      <AppThemeProvider>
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
        <Button variant="default">Apply</Button>
        <TextInput aria-label="Name" defaultValue="Phrase 1" />
        <NumberInput aria-label="Tempo" defaultValue={120} />
        <Select aria-label="Mapping" data={['Repeat', 'Stretch']} defaultValue="Repeat" />
      </AppThemeProvider>
    );

    // Dropdown / menu / popover triggers match [data-variant='default'][aria-haspopup] -> var(--input-bg)
    const rowsMenu = screen.getByRole('button', { name: 'Rows: 31-EDO' });
    expect(rowsMenu).toHaveAttribute('data-variant', 'default');
    expect(rowsMenu).toHaveAttribute('aria-haspopup', 'menu');

    const viewPopover = screen.getByRole('button', { name: 'View options' });
    expect(viewPopover).toHaveAttribute('data-variant', 'default');
    expect(viewPopover).toHaveAttribute('aria-haspopup', 'dialog');

    const iconMenu = screen.getByRole('button', { name: 'Color scheme' });
    expect(iconMenu).toHaveAttribute('data-variant', 'default');
    expect(iconMenu).toHaveAttribute('aria-haspopup', 'menu');

    // Plain push button has NO aria-haspopup -> stays raised var(--panel-slot)
    const applyButton = screen.getByRole('button', { name: 'Apply' });
    expect(applyButton).toHaveAttribute('data-variant', 'default');
    expect(applyButton).not.toHaveAttribute('aria-haspopup');

    // Text, number, and select inputs all carry .mantine-Input-input -> recessed var(--input-bg)
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveClass('mantine-Input-input');
    expect(screen.getByRole('textbox', { name: 'Tempo' })).toHaveClass('mantine-Input-input');
    expect(screen.getByRole('combobox', { name: 'Mapping' })).toHaveClass('mantine-Input-input');
  });

  it('keeps font sizes uniform (--mantine-font-size-md) across compact buttons, switches, and NotesEditor pickers', () => {
    expect(globalCss).toMatch(
      /\.mantine-Button-root\[data-size='compact-xs'\]\s*\{[^}]*font-size:\s*var\(--mantine-font-size-md\)/
    );
    expect(globalCss).toMatch(/--switch-label-font-size-xs:\s*var\(--mantine-font-size-md\)/);
    expect(notesEditorCss).toMatch(
      /\.segmentedButton\s*\{[^}]*font-size:\s*var\(--mantine-font-size-md\)/
    );
  });
});
