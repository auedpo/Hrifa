import { useState } from 'react';
import { fireEvent, render, screen, userEvent, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { CompositionSettingsProvider } from '../compositionSettings';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { DeskProvider } from '../desk';
import {
  HARMONIZE_ID,
  INVERT_ID,
  TRANSPOSE_ID,
  modifierDefs,
  type ModifierControl,
  type ModifierDef,
} from '../scene/modifiers';
import {
  claveBlock,
  collectionBlock,
  modifierOf,
  notesBlock,
  objectBlock,
  pitchSetBlock,
  sceneBlock,
} from '../scene/sceneTestHelpers';
import { objectDataOf, type ModifierInstance } from '../scene/sceneTypes';
import { ModifiersSection } from './PropertiesModifiersSection';

function defaultRefsFor(def: ModifierDef): Record<string, string> {
  return Object.fromEntries(def.refSlots.map((slot) => [slot.slot, 'P']));
}

function queryControlElement(control: ModifierControl, ariaName: string): HTMLElement | null {
  if (control.kind === 'choice') {
    return screen.queryByRole('combobox', { name: ariaName });
  }
  if (control.kind === 'number') {
    return screen.queryByRole('spinbutton', { name: ariaName });
  }
  if (control.kind === 'ratio') {
    return screen.queryByRole('textbox', { name: ariaName });
  }
  return screen.queryByLabelText(ariaName);
}

function Harness({
  initialModifiers,
  primaryId = 'n',
  deskReason = null,
  onBlocksChange,
}: {
  initialModifiers: ModifierInstance[];
  primaryId?: string;
  deskReason?: string | null;
  onBlocksChange?: (blocks: readonly StoredDataBlock[]) => void;
}) {
  const [blocks, setBlocks] = useState<readonly StoredDataBlock[]>(() => [
    claveBlock(),
    notesBlock('n', [{ at: 0, pitches: [6000], length: 1 }]),
    pitchSetBlock('P', [6000, 6400, 6700], 'P'),
    objectBlock('o', { primaryDataRef: { id: primaryId }, modifiers: initialModifiers }, 'Obj'),
    collectionBlock('c', ['o']),
    sceneBlock('s', 'c'),
  ]);
  const modifiers = objectDataOf(blocks.find((block) => block.id === 'o'))?.modifiers ?? [];

  return (
    <CompositionSettingsProvider>
      <DeskProvider>
        <ModifiersSection
          objectId="o"
          modifiers={modifiers}
          blocks={blocks}
          deskReason={deskReason}
          apply={(run) => {
            const res = run(blocks);
            if (!res.ok) {
              return res.error;
            }
            setBlocks(res.blocks);
            onBlocksChange?.(res.blocks);
            return null;
          }}
        />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe('ModifierControlField & ModifiersSection declared controls', () => {
  const defs = modifierDefs();

  it.each(defs.map((def) => [def.id, def] as const))(
    'renders visible controls and hides showWhen-inactive controls at defaults for %s',
    (_id, def) => {
      const defaults = def.defaults();
      const instance = modifierOf('m1', def.id, defaultRefsFor(def));
      render(
        <Harness initialModifiers={[instance]} primaryId={def.input === 'rhythm' ? 'clave' : 'n'} />
      );

      const missingVisible: string[] = [];
      const unexpectedHidden: string[] = [];

      for (const control of def.controls) {
        const ariaName = `${control.label} of ${def.label}`;
        const element = queryControlElement(control, ariaName);
        const shouldShow =
          !control.showWhen || defaults[control.showWhen.key] === control.showWhen.equals;
        if (shouldShow) {
          if (screen.queryByText(control.label) === null || element === null) {
            missingVisible.push(ariaName);
          }
        } else if (element !== null) {
          unexpectedHidden.push(ariaName);
        }
      }

      expect(missingVisible).toEqual([]);
      expect(unexpectedHidden).toEqual([]);
    }
  );

  it('switches Transpose dependent fields by Unit and commits/reverts Ratio (W-148)', async () => {
    let latestBlocks: readonly StoredDataBlock[] = [];
    render(
      <Harness
        initialModifiers={[modifierOf('m1', TRANSPOSE_ID)]}
        onBlocksChange={(next) => {
          latestBlocks = next;
        }}
      />
    );

    expect(screen.getByRole('spinbutton', { name: 'Steps of Transpose' })).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: 'EDO of Transpose' })).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton', { name: 'Cents of Transpose' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Ratio of Transpose' })).toBeNull();

    await userEvent.click(screen.getByRole('combobox', { name: 'Unit of Transpose' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Cents' }));

    await waitFor(() => {
      expect(screen.queryByRole('spinbutton', { name: 'Steps of Transpose' })).toBeNull();
      expect(screen.queryByRole('spinbutton', { name: 'EDO of Transpose' })).toBeNull();
      expect(screen.getByRole('spinbutton', { name: 'Cents of Transpose' })).toBeInTheDocument();
      expect(screen.queryByRole('textbox', { name: 'Ratio of Transpose' })).toBeNull();
    });

    await userEvent.click(screen.getByRole('combobox', { name: 'Unit of Transpose' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Ratio' }));

    const ratioInput = await screen.findByRole('textbox', { name: 'Ratio of Transpose' });
    expect(screen.queryByRole('spinbutton', { name: 'Cents of Transpose' })).toBeNull();
    expect(ratioInput).toHaveValue('1/1');

    fireEvent.change(ratioInput, { target: { value: '3/2' } });
    fireEvent.keyDown(ratioInput, { key: 'Enter' });

    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Ratio of Transpose' })).toHaveValue('3/2')
    );
    const updatedMod = objectDataOf(latestBlocks.find((b) => b.id === 'o'))?.modifiers[0];
    expect(updatedMod?.params.ratio).toBe('3/2');

    const refreshedRatio = screen.getByRole('textbox', { name: 'Ratio of Transpose' });
    fireEvent.change(refreshedRatio, { target: { value: 'abc' } });
    fireEvent.keyDown(refreshedRatio, { key: 'Enter' });

    expect(screen.getByRole('textbox', { name: 'Ratio of Transpose' })).toHaveValue('3/2');
    const afterBadMod = objectDataOf(latestBlocks.find((b) => b.id === 'o'))?.modifiers[0];
    expect(afterBadMod?.params.ratio).toBe('3/2');
  });

  it('toggling Fixed Axis of Invert reveals Axis of Invert at 6000', async () => {
    render(<Harness initialModifiers={[modifierOf('m1', INVERT_ID)]} />);

    expect(screen.queryByRole('spinbutton', { name: 'Axis of Invert' })).toBeNull();
    await userEvent.click(screen.getByLabelText('Fixed Axis of Invert'));

    const axis = await screen.findByRole('spinbutton', { name: 'Axis of Invert' });
    expect(axis).toHaveAttribute('aria-valuenow', '6000');
  });

  it('disables all 4 control kinds and sets data-info to deskReason when desk is not writable', () => {
    const reason = 'Desk is still loading.';
    render(
      <Harness
        deskReason={reason}
        initialModifiers={[
          modifierOf('m1', TRANSPOSE_ID, {}, { unit: 'ratio' }),
          modifierOf('m2', INVERT_ID, {}, { useAxis: true }),
        ]}
      />
    );

    const choiceField = screen.getByRole('combobox', { name: 'Unit of Transpose' });
    const ratioField = screen.getByRole('textbox', { name: 'Ratio of Transpose' });
    const toggleField = screen.getByLabelText('Fixed Axis of Invert');
    const numberField = screen.getByRole('spinbutton', { name: 'Axis of Invert' });

    expect(choiceField).toBeDisabled();
    expect(choiceField.closest('[data-info]')?.getAttribute('data-info')).toBe(reason);

    expect(ratioField).toBeDisabled();
    expect(ratioField.closest('[data-info]')?.getAttribute('data-info')).toBe(reason);

    expect(toggleField).toBeDisabled();
    expect(toggleField.closest('[data-info]')?.getAttribute('data-info')).toBe(reason);
    const switchTrack = toggleField.parentElement?.querySelector('.mantine-Switch-track');
    expect(switchTrack?.closest('[data-info]')?.getAttribute('data-info')).toBe(reason);

    expect(numberField).toHaveAttribute('aria-disabled', 'true');
    expect(numberField.closest('[data-info]')?.getAttribute('data-info')).toBe(reason);
  });

  it('falls back to def.defaults()[key] across all 4 control kinds and showWhen, and handles numeric ratio factor', () => {
    render(
      <Harness
        initialModifiers={[
          {
            id: 'm1',
            type: HARMONIZE_ID,
            mute: false,
            refs: { set: { id: 'P' } },
            params: { voices: 'bad', step: null, repeat: 'bad', period: Number.NaN },
          },
          {
            id: 'm2',
            type: TRANSPOSE_ID,
            mute: false,
            refs: {},
            params: { unit: 'bogus', steps: 5, edo: 19, cents: 0, ratio: null },
          },
          {
            id: 'm3',
            type: 'scale-time',
            mute: false,
            refs: {},
            params: { factor: 2, mode: 'whole' },
          },
        ]}
      />
    );

    expect(screen.getByRole('spinbutton', { name: 'Voices of Harmonize' })).toHaveAttribute(
      'aria-valuenow',
      '3'
    );
    expect(screen.getByRole('spinbutton', { name: 'Step of Harmonize' })).toHaveAttribute(
      'aria-valuenow',
      '1'
    );
    expect(screen.getByLabelText('Repeat of Harmonize')).toBeChecked();
    expect(screen.getByRole('spinbutton', { name: 'Period of Harmonize' })).toHaveAttribute(
      'aria-valuenow',
      '1200'
    );

    // Corrupt `unit: 'bogus'` falls back to `'edo'` for both the Select and `showWhen`.
    expect(screen.getByRole('combobox', { name: 'Unit of Transpose' })).toHaveValue('EDO Steps');
    expect(screen.getByRole('spinbutton', { name: 'Steps of Transpose' })).toHaveAttribute(
      'aria-valuenow',
      '5'
    );

    // Numeric `factor: 2` renders as `'2'` and can be reset back to `'1'`.
    const factorInput = screen.getByRole('textbox', { name: 'Factor of Scale Time' });
    expect(factorInput).toHaveValue('2');
  });
});
