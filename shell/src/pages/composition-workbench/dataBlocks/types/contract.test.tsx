import { act, render, screen, userEvent, waitFor, within } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pitchFromMidicents } from '../../../../lib/pitch-output/pitch';
import { DataBlockOperatorsPanel } from '../../components/DataBlockOperatorsPanel';
import { SequenceEditor } from '../../components/SequenceEditor';
import { CompositionSettingsProvider } from '../../compositionSettings';
import { captureDataBlock, type PacketBlock } from '../../dataBlock';
import { dataBlockEditorFor, dataBlockPropertiesFor } from '../../dataBlockEditors';
import { operatorsOf } from '../../dataBlockTypes';
import { DeskProvider, useDesk } from '../../desk';
import { generateFractioning, fractioningDurationPacket } from '../../fractioning';
import { resetHistory } from '../../history';
import {
  householderCandidatesPacket,
  householderSelectedPacket,
  type HouseholderCandidate,
} from '../../householder';
import { interferenceGeneratorDurationPacket } from '../../interference';
import { melodicize } from '../../melodicization';
import { defaultMistSettings, mistChordsPacket, mistVoicesPacket, sampleMist } from '../../mist';
import { packet, type DataPacket } from '../../model';
import { musicalDuration, musicalPosition, rational } from '../../musicalTime';
import { readEditorChannel } from '../../noteEditorChannel';
import { generatePairComposition, pairCompositionDurationPacket } from '../../pairComposition';
import { interpretPitchList } from '../../pitch';
import {
  melodicFormsPacket,
  scalePitchClassPacket,
  scaleSequence,
  scaleSequencePacket,
} from '../../scaleConstruction';
import {
  evolveScale,
  scaleEvolutionStagesPacket,
  stagePitchClassesPacket,
} from '../../scaleEvolution';
import {
  DATA_BLOCK_SCHEMA_VERSION,
  dataBlockTypes,
  registerDataBlockType,
  type BlankRequest,
  type DataBlockContainer,
} from '../registry';
import './index';

vi.mock('../../audio/AudioEngineProvider', () => ({
  useAudioEngine: () => ({
    playing: false,
    play: async () => undefined,
    subscribe: () => () => undefined,
    setTransport: () => undefined,
    stopAll: () => undefined,
  }),
}));

const CANONICAL_CONTAINERS: readonly DataBlockContainer[] = [
  'sequence',
  'events',
  'curve',
  'table',
  'scene',
];

const blankRequest: BlankRequest = {
  id: 'contract-blank',
  createdAt: '2026-11-27T00:00:00Z',
  name: 'Contract Sample',
  length: rational(4),
};

let desk: ReturnType<typeof useDesk>;

function PanelHarness({ block }: { block: PacketBlock }) {
  desk = useDesk();
  const active = (desk.dataBlocks[0] as PacketBlock | undefined) ?? block;
  return (
    <>
      <SequenceEditor dataBlock={active} />
      <DataBlockOperatorsPanel dataBlock={active} />
    </>
  );
}

async function renderWithDesk(block: PacketBlock) {
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <PanelHarness block={block} />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
  await waitFor(() => expect(desk.loading).toBe(false));
  act(() => {
    desk.addDataBlock(block);
  });
}

function filledSamplePacket(typeId: string): PacketBlock {
  const base = dataBlockTypes()
    .find((t) => t.id === typeId)!
    .createBlank(blankRequest) as PacketBlock;
  let samplePacket: DataPacket;
  switch (typeId) {
    case 'notes':
      samplePacket = packet(
        'events',
        'note',
        [
          {
            id: 'n1',
            value: {
              onset: musicalPosition(0),
              interOnset: musicalDuration(1),
              duration: musicalDuration(1),
              pitches: [pitchFromMidicents(6000)],
              velocity: 0.8,
            },
            provenance: [],
          },
          {
            id: 'n2',
            value: {
              onset: musicalPosition(1),
              interOnset: musicalDuration(1),
              duration: musicalDuration(1),
              pitches: [pitchFromMidicents(6400)],
              velocity: 0.8,
            },
            provenance: [],
          },
        ],
        [],
        undefined,
        { frame: base.payload.packet.frame }
      );
      break;
    case 'rhythm':
      samplePacket = packet('list', 'duration', [
        { id: 'r1', value: 2, provenance: [] },
        { id: 'r2', value: 1, provenance: [] },
      ]);
      break;
    case 'pitch-set':
      samplePacket = packet('list', 'pitch', [
        { id: 'p1', value: 6000, provenance: [] },
        { id: 'p2', value: 6400, provenance: [] },
      ]);
      break;
    case 'pitch-classes':
      samplePacket = packet('list', 'pitchClass', [
        { id: 'pc1', value: 0, provenance: [] },
        { id: 'pc2', value: 4, provenance: [] },
      ]);
      break;
    case 'values':
      samplePacket = packet('list', 'integer', [
        { id: 'v1', value: 3, provenance: [] },
        { id: 'v2', value: 5, provenance: [] },
      ]);
      break;
    case 'bank':
      samplePacket = packet('bank', 'interval', [
        { id: 'bk1', value: [2, 1], provenance: [] },
        { id: 'bk2', value: [3, 2], provenance: [] },
      ]);
      break;
    default:
      samplePacket = packet('list', 'symbol', [
        { id: 'l1', value: 'a', provenance: [] },
        { id: 'l2', value: 'b', provenance: [] },
      ]);
      break;
  }
  return { ...base, payload: { kind: 'packet', packet: samplePacket } };
}

beforeEach(() => {
  localStorage.clear();
  resetHistory();
});

describe('zero-drift 5-container data-block contract (W-95)', () => {
  it('declares a canonical container on every registered type', () => {
    for (const def of dataBlockTypes()) {
      expect(CANONICAL_CONTAINERS).toContain(def.container);
    }
  });

  it('binds a real editor and non-empty operators to every PacketDataBlockType', () => {
    const packetTypes = dataBlockTypes().filter((def) => def.payload === 'packet');
    expect(packetTypes.length).toBeGreaterThanOrEqual(7);
    for (const def of packetTypes) {
      const sample = def.createBlank(blankRequest) as PacketBlock;
      expect(def.editorId).toBeTruthy();
      expect(dataBlockEditorFor(sample)).toBeTruthy();
      expect(Boolean(def.propertiesId && !dataBlockPropertiesFor(sample))).toBe(false);
      expect(def.operators?.length ?? 0).toBeGreaterThan(0);
    }
  });

  it.each(
    dataBlockTypes()
      .filter((def) => def.payload === 'packet')
      .map((def) => def.id)
  )('renders enabled Inspector operators for every %s block', async (typeId) => {
    await renderWithDesk(filledSamplePacket(typeId));
    const group = await screen.findByRole('group', { name: 'Operators' });
    const actionButtons = within(group)
      .getAllByRole('button')
      .filter((btn) => !btn.hasAttribute('aria-expanded'));
    expect(actionButtons.some((btn) => !(btn as HTMLButtonElement).disabled)).toBe(true);
  });

  it('automatically renders any newly registered custom Operator group, params, and presets without UI code changes', async () => {
    const remove = registerDataBlockType({
      id: 'custom-curve-test',
      label: 'Custom Curve',
      container: 'curve',
      family: 'generic',
      channels: [],
      payload: 'packet',
      editorId: 'sequence-editor',
      accepts: () => false,
      createBlank: (request) => ({
        schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
        id: request.id,
        typeId: 'custom-curve-test',
        name: request.name,
        createdAt: request.createdAt,
        payload: {
          kind: 'packet',
          packet: packet('curve', 'rational', [{ id: 'c1', value: 4, provenance: [] }]),
        },
      }),
      operators: [
        {
          id: 'custom-mirror',
          label: 'Mirror Curve',
          group: 'Geometry',
          params: [{ id: 'axis', label: 'Axis', type: 'number', default: 0 }],
          presets: [{ label: 'Zero axis', ariaLabel: 'Mirror around 0', params: { axis: 0 } }],
          applies: (held) => held.items.length > 0,
          run(held, _ctx, params) {
            const axis = Number(params.axis ?? 0);
            return {
              ok: true,
              packet: {
                ...held,
                items: held.items.map((item) => ({
                  ...item,
                  value: 2 * axis - Number(item.value),
                })),
              },
            };
          },
        },
      ],
    });

    try {
      const customBlock: PacketBlock = {
        schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
        id: 'cc1',
        typeId: 'custom-curve-test',
        name: 'Custom Curve 1',
        createdAt: '2026-11-27T00:00:00Z',
        payload: {
          kind: 'packet',
          packet: packet('curve', 'rational', [{ id: 'c1', value: 4, provenance: [] }]),
        },
      };
      await renderWithDesk(customBlock);
      expect(document.querySelector('[data-section="geometry"]')).toBeInTheDocument();
      const input = screen.getByRole('textbox', { name: 'Mirror Curve Axis' });
      await userEvent.clear(input);
      await userEvent.type(input, '5');
      await userEvent.click(screen.getByRole('button', { name: 'Apply Mirror Curve' }));
      expect(desk.dataBlocks[0].payload.packet.items[0].value).toBe(6);
    } finally {
      remove();
    }
  });

  it('captures every real node producer into a type with a bound editor and applicable operators', () => {
    const pitchPacket = interpretPitchList({
      instanceId: 'pl',
      format: 'midi-note',
      inlineText: '60, 64, 67',
    }).packet;
    const rhythmPacket = pairCompositionDurationPacket(
      generatePairComposition(3, 2, 'balancing'),
      'pair'
    );
    const cyclicMelody = melodicize({
      instanceId: 'mel-cyclic',
      rhythm: rhythmPacket,
      pitches: pitchPacket,
      allocation: 'cycle',
      pulseUnit: musicalDuration(1, 4),
      articulationPercent: 100,
    }).packet;
    const linearMelody = {
      ...cyclicMelody,
      frame: {
        ...cyclicMelody.frame!,
        topology: 'linear' as const,
        extent: 4,
      },
    };
    const candidates: HouseholderCandidate[] = [
      { durations: [1, 2], units: [1, 2], score: 0, movement: 0, isInput: true },
      { durations: [2, 1], units: [2, 1], score: 1, movement: 1, isInput: false },
    ];
    const mist = sampleMist(defaultMistSettings());
    const evo = evolveScale([3, 2, 2, 1, 1, 3]);

    const outputs: [string, DataPacket][] = [
      ['melodicize-cyclic', cyclicMelody],
      ['melodicize-linear', linearMelody],
      ['pair-composition', rhythmPacket],
      [
        'householder-pick',
        householderSelectedPacket(candidates[1], rhythmPacket, [], 'h', 'reflect', {}),
      ],
      [
        'householder-bank',
        householderCandidatesPacket(candidates, rhythmPacket, [], 'h', 'reflect', {}),
      ],
      [
        'interference-gen',
        interferenceGeneratorDurationPacket([2, 1, 1], { id: 'g1', label: 'A' }, 0),
      ],
      ['fractioning', fractioningDurationPacket(generateFractioning(4, 3), 4, 3, 'frac')],
      ['pitch-list', pitchPacket],
      ['scale-intervals', scaleSequencePacket(scaleSequence([2, 2, 1]), 'sc')],
      ['scale-pcs', scalePitchClassPacket([2, 2, 1, 2, 2, 2, 1], 0, 'sc')],
      ['scale-forms', melodicFormsPacket([2, 2, 1], 'circular', 'sc')],
      ['scale-evolution-stages', scaleEvolutionStagesPacket(evo, 'se')],
      ['scale-evolution-pcs', stagePitchClassesPacket(evo, 0, 'se')],
      ['mist-chords', mistChordsPacket('m', defaultMistSettings(), mist)],
      ['mist-voices', mistVoicesPacket('m', defaultMistSettings(), mist)],
    ];

    const failures: string[] = [];
    for (const [label, produced] of outputs) {
      const captured = captureDataBlock({
        id: `cap-${label}`,
        createdAt: '2026-11-27T00:00:00Z',
        name: label,
        packet: produced,
        nodeInstance: label,
      });
      if (!captured.ok) {
        failures.push(`${label}: capture refused (${captured.error})`);
        continue;
      }
      const block = captured.dataBlock as PacketBlock;
      if (!dataBlockEditorFor(block)) {
        failures.push(`${label}: missing bound editor`);
      }
      const ops = operatorsOf(block);
      if (!ops.some((op) => op.applies(block.payload.packet))) {
        failures.push(`${label}: no applicable operator`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('lets SequenceEditor select, edit inline, add, and apply Inspector operators to nested banks', async () => {
    const bankBlock = filledSamplePacket('bank');
    await renderWithDesk(bankBlock);
    expect(screen.getByRole('region', { name: 'Bank sequence editor' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Select item 2' }));
    expect(readEditorChannel(bankBlock.id)?.selection.ids).toEqual(['bk2']);

    const item1Input = screen.getByRole('textbox', { name: 'Item 1 value' });
    await userEvent.clear(item1Input);
    await userEvent.type(item1Input, '4, 1{Enter}');
    expect(desk.dataBlocks[0].payload.packet.items[0].value).toEqual([4, 1]);

    await userEvent.click(screen.getByRole('button', { name: '+ Add item' }));
    expect(desk.dataBlocks[0].payload.packet.items).toHaveLength(3);

    await userEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reverse order' }));
    expect(desk.dataBlocks[0].payload.packet.items[0].value).toEqual([1]);
    expect(desk.dataBlocks[0].payload.packet.items[2].value).toEqual([4, 1]);
  });

  it('a bad sequence row entry reverts to the last valid value and writes nothing (W-148)', async () => {
    const bankBlock = filledSamplePacket('bank');
    await renderWithDesk(bankBlock);
    const input = screen.getByRole('textbox', { name: 'Item 1 value' });
    const before = (input as HTMLInputElement).value;
    const block = desk.dataBlocks[0];
    await userEvent.clear(input);
    await userEvent.type(input, 'xyz{Enter}');
    expect(input).toHaveValue(before);
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(desk.dataBlocks[0]).toBe(block);
  });

  it('toggles explicit selection, updates live pitch hints, and offsets nested values arrays', async () => {
    const pitchBlock = filledSamplePacket('pitch-set');
    await renderWithDesk(pitchBlock);
    expect(screen.getByText('C4')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Select item 1' }));
    expect(readEditorChannel(pitchBlock.id)?.selection.ids).toEqual(['p1']);
    // Clicking an input does not alter explicit selection; clicking #1 again clears it.
    await userEvent.click(screen.getByRole('textbox', { name: 'Item 2 value' }));
    expect(readEditorChannel(pitchBlock.id)?.selection.ids).toEqual(['p1']);
    await userEvent.click(screen.getByRole('button', { name: 'Select item 1' }));
    expect(readEditorChannel(pitchBlock.id)?.selection.ids).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Octave up' }));
    expect(screen.getByText('C5')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '+ Add item' }));
    expect(screen.getByText('C4')).toBeInTheDocument();
  });

  it('offsets nested values arrays (e.g. Swirling Mists chords) inside SequenceEditor', async () => {
    const mistValuesBlock: PacketBlock = {
      ...filledSamplePacket('values'),
      id: 'val-arr',
      payload: {
        kind: 'packet',
        packet: packet('list', 'integer', [{ id: 'm1', value: [60, 64, 67], provenance: [] }]),
      },
    };
    await renderWithDesk(mistValuesBlock);
    await userEvent.click(screen.getByRole('button', { name: 'Offset plus 1' }));
    expect(desk.dataBlocks[0].payload.packet.items[0].value).toEqual([61, 65, 68]);
  });
});
