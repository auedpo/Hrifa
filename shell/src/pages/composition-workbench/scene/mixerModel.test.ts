import { describe, expect, it } from 'vitest';
import { arrangerLanes } from './arrangerLanes';
import { buildSceneMixerSnapshot } from './mixerModel';
import { collectionBlock, sceneBlock, trackBlock } from './sceneTestHelpers';

describe('buildSceneMixerSnapshot', () => {
  it('computes open group || flags, closing group tabs, nesting, and folded counts', () => {
    const baseScene = sceneBlock('s', 'root');
    const blocks = [
      {
        ...baseScene,
        payload: {
          kind: 'record' as const,
          data: { ...(baseScene.payload.data as object), masterGainDb: -2, masterMute: false },
        },
      },
      collectionBlock('root', ['drums', 'synths', 'bass']),
      collectionBlock('drums', ['kick', 'hats'], { gainDb: -1 }, 'DRUMS'),
      trackBlock('kick', false, 'kick'),
      trackBlock('hats', false, 'hats'),
      collectionBlock('synths', ['leads', 'pads'], {}, 'SYNTHS'),
      collectionBlock('leads', ['saw', 'wiggle'], {}, 'LEADS'),
      trackBlock('saw', false, 'saw beef'),
      trackBlock('wiggle', false, 'wiggle 1'),
      collectionBlock('pads', ['halo'], {}, 'PADS'),
      trackBlock('halo', false, 'halonring'),
      trackBlock('bass', true, 'sub bass'),
    ];

    const openSnap = buildSceneMixerSnapshot(blocks, 's');
    expect(openSnap.masterGainDb).toBe(-2);
    expect(openSnap.masterMute).toBe(false);
    expect(openSnap.strips.map((s) => [s.id, s.kind, s.depth, s.groupOpen])).toEqual([
      ['drums', 'group', 0, true],
      ['kick', 'track', 1, false],
      ['hats', 'track', 1, false],
      ['synths', 'group', 0, true],
      ['leads', 'group', 1, true],
      ['saw', 'track', 2, false],
      ['wiggle', 'track', 2, false],
      ['pads', 'group', 1, true],
      ['halo', 'track', 2, false],
      ['bass', 'track', 0, false],
    ]);
    // hats closes DRUMS; wiggle closes LEADS; halo closes both PADS and SYNTHS
    expect(openSnap.strips.find((s) => s.id === 'hats')?.closingGroups.map((g) => g.id)).toEqual([
      'drums',
    ]);
    expect(openSnap.strips.find((s) => s.id === 'wiggle')?.closingGroups.map((g) => g.id)).toEqual([
      'leads',
    ]);
    expect(openSnap.strips.find((s) => s.id === 'halo')?.closingGroups.map((g) => g.id)).toEqual([
      'pads',
      'synths',
    ]);
    expect(openSnap.strips.find((s) => s.id === 'bass')?.closingGroups).toEqual([]);

    // Fold SYNTHS -> hides LEADS/PADS subtree, closes groupOpen flag, preserves total descendantCount = 5
    const foldedSnap = buildSceneMixerSnapshot(blocks, 's', new Set(['synths']));
    expect(foldedSnap.strips.map((s) => s.id)).toEqual(['drums', 'kick', 'hats', 'synths', 'bass']);
    const synths = foldedSnap.strips.find((s) => s.id === 'synths')!;
    expect(synths.folded).toBe(true);
    expect(synths.groupOpen).toBe(false);
    expect(synths.descendantCount).toBe(5);
  });

  it('drops orphaned sends for deleted return tracks and carries live return track colors', () => {
    const blocks = [
      sceneBlock('s', 'root'),
      collectionBlock('root', ['t1', 'ret-live']),
      {
        ...trackBlock('t1', false, 'Lead'),
        payload: {
          kind: 'record' as const,
          data: {
            mute: false,
            sends: [
              { id: 'send-live', targetBusId: 'ret-live', gainDb: -6 },
              { id: 'send-ghost', targetBusId: 'ret-deleted', gainDb: -3 },
            ],
          },
        },
      },
      {
        ...trackBlock('ret-live', false, 'Plate'),
        payload: {
          kind: 'record' as const,
          data: { mute: false, isReturn: true, color: 'orange:deep' },
        },
      },
    ];

    const snap = buildSceneMixerSnapshot(blocks, 's');
    expect(snap.sendBuses).toEqual([{ id: 'ret-live', label: 'Plate', colorHue: 'orange:deep' }]);
    expect(snap.strips[0]?.sends.map((s) => s.targetBusId)).toEqual(['ret-live']);
  });

  it('assigns uncolored tracks the exact same default palette hue as arrangerLanes even with groups', () => {
    const blocks = [
      sceneBlock('s', 'root'),
      collectionBlock('root', ['grp', 't2']),
      collectionBlock('grp', ['t1']),
      trackBlock('t1', false, 'Kick'),
      trackBlock('t2', false, 'Bass'),
    ];
    const lanes = arrangerLanes(blocks, 's');
    const snap = buildSceneMixerSnapshot(blocks, 's');
    const mixerTracks = snap.strips.filter((strip) => strip.kind === 'track');
    expect(mixerTracks.map((strip) => [strip.id, strip.color])).toEqual(
      lanes.map((lane) => [lane.id, lane.color])
    );
  });
});
