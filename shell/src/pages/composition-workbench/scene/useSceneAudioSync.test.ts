import { describe, expect, it, vi } from 'vitest';
import { createInsertFxSlot, dbToLinearGain } from '../audio/audioSchema';
import { collectionBlock, objectBlock, sceneBlock, trackBlock } from './sceneTestHelpers';
import { syncSceneToAudioEngine } from './useSceneAudioSync';

describe('syncSceneToAudioEngine', () => {
  it('syncs Master, nested Collection GroupBuses, Tracks, Inserts, Sends, and SynthPatch live', () => {
    const configureGroupBus = vi.fn();
    const configureChannel = vi.fn();
    const setMasterGainDb = vi.fn();
    const setMasterMute = vi.fn();
    const setMasterInserts = vi.fn();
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
          data: {
            ...(baseScene.payload.data as object),
            masterGainDb: 1.5,
            masterMute: true,
            masterInserts: [fx],
          },
        },
      },
      collectionBlock('root', ['grp', 'reverb']),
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
      // The send target is a return track (M4e): configured as a return group, never as a channel.
      {
        ...trackBlock('reverb', false, 'Reverb'),
        payload: { kind: 'record' as const, data: { mute: false, isReturn: true, gainDb: 0 } },
      },
      objectBlock('clip', { trackRef: { id: 'reverb' } }),
    ];

    syncSceneToAudioEngine(
      {
        configureGroupBus,
        configureChannel,
        setMasterGainDb,
        setMasterMute,
        setMasterInserts,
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
    expect(setMasterInserts).toHaveBeenCalledWith([fx]);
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
    const trkCall = configureChannel.mock.calls.find((call) => call[0] === 'trk');
    expect(trkCall?.[1].gain).toBeCloseTo(dbToLinearGain(3), 4);
    expect(setChannelParam).toHaveBeenCalledWith('trk', 'send:reverb', expect.any(Number));
    expect(configureGroupBus).toHaveBeenCalledWith(
      'reverb',
      expect.objectContaining({ isReturn: true })
    );
    // A return track's own clips play on a channel of the same id that feeds its group at unity.
    const reverbChannel = configureChannel.mock.calls.find((call) => call[0] === 'reverb');
    expect(reverbChannel?.[1]).toMatchObject({ groupId: 'reverb', gain: 1, pan: 0, muted: false });
  });

  function withTrackData(id: string, data: object) {
    const base = trackBlock(id);
    return {
      ...base,
      payload: { kind: 'record' as const, data: { ...(base.payload.data as object), ...data } },
    };
  }

  function run(blocks: ReturnType<typeof trackBlock>[]) {
    const engine = {
      configureGroupBus: vi.fn(),
      configureChannel: vi.fn(),
      setMasterGainDb: vi.fn(),
      setMasterMute: vi.fn(),
      setGroupInserts: vi.fn(),
      setChannelInserts: vi.fn(),
      setChannelParam: vi.fn(),
    };
    syncSceneToAudioEngine(engine, blocks as never, 's');
    return engine;
  }

  it('gives a send target that is a normal track an input group, and keeps other tracks plain', () => {
    const fx = createInsertFxSlot('fx-b', 'filter');
    const engine = run([
      sceneBlock('s', 'root'),
      collectionBlock('root', ['a', 'b', 'c']),
      withTrackData('a', { sends: [{ id: 'snd', targetBusId: 'b', gainDb: -3 }] }),
      withTrackData('b', { gainDb: -6, pan: 0.2, solo: true, inserts: [fx] }),
      withTrackData('c', { gainDb: 2 }),
    ] as never);
    const group = engine.configureGroupBus.mock.calls.find((call) => call[0] === 'b');
    expect(group?.[1]).toMatchObject({ parentGroupId: null, pan: 0.2, solo: true });
    expect(group?.[1].isReturn).toBe(false);
    expect(group?.[1].gain).toBeCloseTo(dbToLinearGain(-6), 4);
    expect(engine.setGroupInserts).toHaveBeenCalledWith('b', [fx]);
    // Its own clips: a unity channel into the group, with no inserts of its own.
    const channel = engine.configureChannel.mock.calls.find((call) => call[0] === 'b');
    expect(channel?.[1]).toMatchObject({ groupId: 'b', gain: 1, pan: 0, muted: false, solo: true });
    expect(engine.setChannelInserts).toHaveBeenCalledWith('b', []);
    expect(engine.setChannelParam).toHaveBeenCalledWith('a', 'send:b', expect.any(Number));
    // A track that is not a send target stays a plain channel with no group.
    const plain = engine.configureChannel.mock.calls.find((call) => call[0] === 'c');
    expect(plain?.[1]).toMatchObject({ groupId: null });
    expect(plain?.[1].gain).toBeCloseTo(dbToLinearGain(2), 4);
    expect(engine.configureGroupBus.mock.calls.some((call) => call[0] === 'c')).toBe(false);
    expect(engine.configureGroupBus.mock.calls.some((call) => call[0] === 'a')).toBe(false);
  });

  it('a return track with no clips gets its group only, no clip channel', () => {
    const engine = run([
      sceneBlock('s', 'root'),
      collectionBlock('root', ['r']),
      withTrackData('r', { isReturn: true }),
    ] as never);
    expect(engine.configureGroupBus.mock.calls.some((call) => call[0] === 'r')).toBe(true);
    expect(engine.configureChannel.mock.calls.some((call) => call[0] === 'r')).toBe(false);
  });

  it('drops the send that closes a loop instead of hanging', () => {
    const engine = run([
      sceneBlock('s', 'root'),
      collectionBlock('root', ['a', 'b']),
      withTrackData('a', { sends: [{ id: 'x', targetBusId: 'b', gainDb: 0 }] }),
      withTrackData('b', { sends: [{ id: 'y', targetBusId: 'a', gainDb: 0 }] }),
    ] as never);
    expect(engine.setChannelParam).toHaveBeenCalledWith('a', 'send:b', expect.any(Number));
    expect(engine.setChannelParam.mock.calls.some((call) => call[1] === 'send:a')).toBe(false);
  });
});

describe('syncSceneToAudioEngine: topology changes between syncs', () => {
  const tdata = (id: string, data: object) => {
    const base = trackBlock(id);
    return {
      ...base,
      payload: { kind: 'record' as const, data: { ...(base.payload.data as object), ...data } },
    };
  };
  const newEngine = () => ({
    configureGroupBus: vi.fn(),
    configureChannel: vi.fn(),
    removeGroupBus: vi.fn(),
    removeChannel: vi.fn(),
    setMasterGainDb: vi.fn(),
    setMasterMute: vi.fn(),
    setGroupInserts: vi.fn(),
    setChannelInserts: vi.fn(),
    setChannelParam: vi.fn(),
  });
  const send = [{ id: 'snd', targetBusId: 'x', gainDb: 0 }];
  const scene = (a: object, b: object) =>
    [
      sceneBlock('s', 'root'),
      collectionBlock('root', ['a', 'b', 'x']),
      tdata('a', a),
      tdata('b', b),
      tdata('x', {}),
    ] as never;

  it('a plain track that becomes a send target stops feeding its old targets from its clip channel', () => {
    const engine = newEngine();
    syncSceneToAudioEngine(engine, scene({}, { sends: send }), 's');
    expect(engine.setChannelParam).toHaveBeenCalledWith('b', 'send:x', expect.any(Number));
    engine.setChannelParam.mockClear();
    // a now sends to b, so b becomes a group; b's channel must stop sending to x.
    syncSceneToAudioEngine(
      engine,
      scene({ sends: [{ id: 'q', targetBusId: 'b', gainDb: 0 }] }, { sends: send }),
      's'
    );
    const calls = engine.setChannelParam.mock.calls;
    const zeroIndex = calls.findIndex((c) => c[0] === 'b' && c[1] === 'send:x' && c[2] === 0);
    expect(zeroIndex).toBeGreaterThanOrEqual(0);
    // The zero lands before the group exists (before configureGroupBus('b')), so it hits the channel.
    const zeroOrder = engine.setChannelParam.mock.invocationCallOrder[zeroIndex];
    const groupCall = engine.configureGroupBus.mock.calls.findIndex((c) => c[0] === 'b');
    expect(zeroOrder).toBeLessThan(engine.configureGroupBus.mock.invocationCallOrder[groupCall]);
  });

  it('a send target that goes back to plain loses its group before the walk, in the same sync', () => {
    const engine = newEngine();
    syncSceneToAudioEngine(
      engine,
      scene({ sends: [{ id: 'q', targetBusId: 'b', gainDb: 0 }] }, { sends: send }),
      's'
    );
    expect(engine.configureGroupBus.mock.calls.some((c) => c[0] === 'b')).toBe(true);
    engine.setChannelParam.mockClear();
    syncSceneToAudioEngine(engine, scene({}, { sends: send }), 's');
    expect(engine.removeGroupBus).toHaveBeenCalledWith('b');
    const remove = engine.removeGroupBus.mock.invocationCallOrder[0];
    const writeIndex = engine.setChannelParam.mock.calls.findIndex(
      (c) => c[0] === 'b' && c[1] === 'send:x' && c[2] === 1
    );
    expect(writeIndex).toBeGreaterThanOrEqual(0);
    expect(remove).toBeLessThan(engine.setChannelParam.mock.invocationCallOrder[writeIndex]);
  });

  it('a send-target track that is not a return writes isReturn false, so a stale return flag clears', () => {
    const engine = newEngine();
    syncSceneToAudioEngine(
      engine,
      scene({ sends: [{ id: 'q', targetBusId: 'b', gainDb: 0 }] }, {}),
      's'
    );
    const group = engine.configureGroupBus.mock.calls.find((c) => c[0] === 'b');
    expect(group?.[1].isReturn).toBe(false);
  });

  it('a group that sends to its own member is dropped as a loop', () => {
    const engine = newEngine();
    syncSceneToAudioEngine(
      engine,
      [
        sceneBlock('s', 'root'),
        collectionBlock('root', ['g']),
        collectionBlock('g', ['t'], { sends: [{ id: 'q', targetBusId: 't', gainDb: 0 }] }),
        tdata('t', {}),
      ] as never,
      's'
    );
    expect(engine.setChannelParam.mock.calls.some((c) => c[0] === 'g' && c[1] === 'send:t')).toBe(
      false
    );
  });
});
