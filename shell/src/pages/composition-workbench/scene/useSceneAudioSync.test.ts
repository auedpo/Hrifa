import { describe, expect, it, vi } from 'vitest';
import { createInsertFxSlot, dbToLinearGain } from '../audio/audioSchema';
import { collectionBlock, sceneBlock, trackBlock } from './sceneTestHelpers';
import { syncSceneToAudioEngine } from './useSceneAudioSync';

describe('syncSceneToAudioEngine', () => {
  it('syncs Master, nested Collection GroupBuses, Tracks, Inserts, Sends, and SynthPatch live', () => {
    const configureGroupBus = vi.fn();
    const configureChannel = vi.fn();
    const setMasterGainDb = vi.fn();
    const setMasterMute = vi.fn();
    const setGroupInserts = vi.fn();
    const setChannelInserts = vi.fn();
    const setChannelParam = vi.fn();
    const setReverbPreset = vi.fn();

    const fx = createInsertFxSlot('fx-1', 'filter');
    const baseScene = sceneBlock('s', 'root');
    const baseTrack = trackBlock('trk', false, 'Lead');
    const blocks = [
      {
        ...baseScene,
        payload: {
          kind: 'record' as const,
          data: { ...(baseScene.payload.data as object), masterGainDb: 1.5, masterMute: true },
        },
      },
      collectionBlock('root', ['grp']),
      collectionBlock('grp', ['trk'], {
        gainDb: -6,
        pan: -0.25,
        solo: true,
        inserts: [fx],
      }),
      {
        ...baseTrack,
        payload: {
          kind: 'record' as const,
          data: {
            ...(baseTrack.payload.data as object),
            gainDb: 3,
            pan: 0.4,
            mute: false,
            solo: false,
            sends: [{ id: 'snd-1', targetBusId: 'reverb', gainDb: -6 }],
            synthPatch: {
              kind: 'pluck' as const,
              attackNoise: 1,
              dampeningHz: 4000,
              resonance: 0.9,
            },
          },
        },
      },
    ];

    syncSceneToAudioEngine(
      {
        configureGroupBus,
        configureChannel,
        setMasterGainDb,
        setMasterMute,
        setGroupInserts,
        setChannelInserts,
        setChannelParam,
        setReverbPreset,
      },
      blocks,
      's'
    );

    expect(setMasterGainDb).toHaveBeenCalledWith(1.5);
    expect(setMasterMute).toHaveBeenCalledWith(true);
    const grpCall = configureGroupBus.mock.calls.find((call) => call[0] === 'grp');
    expect(grpCall?.[1]).toMatchObject({
      parentGroupId: null,
      pan: -0.25,
      muted: false,
      solo: true,
    });
    expect(grpCall?.[1].gain).toBeCloseTo(dbToLinearGain(-6), 4);
    expect(setGroupInserts).toHaveBeenCalledWith('grp', [fx]);
    expect(configureGroupBus).toHaveBeenCalledWith(
      'reverb',
      expect.objectContaining({ parentGroupId: null, muted: false })
    );
    expect(configureChannel).toHaveBeenCalledWith(
      'trk',
      expect.objectContaining({
        groupId: 'grp',
        pan: 0.4,
        muted: false,
        solo: false,
        synthPatch: { kind: 'pluck', attackNoise: 1, dampeningHz: 4000, resonance: 0.9 },
      })
    );
    expect(configureChannel.mock.calls[0][1].gain).toBeCloseTo(dbToLinearGain(3), 4);
    expect(setChannelParam).toHaveBeenCalledWith('trk', 'send:reverb', expect.any(Number));
  });
});
