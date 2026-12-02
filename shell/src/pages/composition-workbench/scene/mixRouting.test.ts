import { describe, expect, it } from 'vitest';
import { computeSceneMixRouting } from './mixRouting';
import { collectionBlock, returnTrackBlock, sceneBlock, trackBlock } from './sceneTestHelpers';

describe('computeSceneMixRouting (nested Collection solo/mute)', () => {
  function nestedScene(patches: Record<string, { mute?: boolean; solo?: boolean }> = {}) {
    return [
      sceneBlock('scene', 'root'),
      collectionBlock('root', ['grp-1', 't-outside']),
      collectionBlock('grp-1', ['grp-sub', 't-a'], {
        mute: patches['grp-1']?.mute ?? false,
        solo: patches['grp-1']?.solo ?? false,
      }),
      collectionBlock('grp-sub', ['t-sub'], {
        mute: patches['grp-sub']?.mute ?? false,
        solo: patches['grp-sub']?.solo ?? false,
      }),
      trackBlock('t-a', patches['t-a']?.mute ?? false, 'Track A'),
      trackBlock('t-sub', patches['t-sub']?.mute ?? false, 'Track Sub'),
      trackBlock('t-outside', patches['t-outside']?.mute ?? false, 'Outside'),
    ].map((block) => {
      const patch = patches[block.id];
      if (patch?.solo !== undefined && block.payload.kind === 'record') {
        return {
          ...block,
          payload: {
            kind: 'record' as const,
            data: { ...(block.payload.data as Record<string, unknown>), solo: patch.solo },
          },
        };
      }
      return block;
    });
  }

  it('soloing a Collection solos its nested subtree and silences outside tracks', () => {
    const routing = computeSceneMixRouting(nestedScene({ 'grp-1': { solo: true } }), 'scene');
    expect(routing.anySolo).toBe(true);
    expect(routing.buses.get('grp-1')?.audible).toBe(true);
    expect(routing.buses.get('grp-sub')?.inheritedSolo).toBe(true);
    expect(routing.buses.get('t-a')?.inheritedSolo).toBe(true);
    expect(routing.buses.get('t-sub')?.audible).toBe(true);
    expect(routing.buses.get('t-outside')?.audible).toBe(false);
    expect(routing.buses.get('t-outside')?.inheritedMute).toBe(true);
  });

  it('soloing a nested Track passes through ancestor Group Buses while silencing siblings', () => {
    const routing = computeSceneMixRouting(nestedScene({ 't-sub': { solo: true } }), 'scene');
    expect(routing.buses.get('t-sub')?.audible).toBe(true);
    expect(routing.buses.get('grp-sub')?.passThroughSolo).toBe(true);
    expect(routing.buses.get('grp-sub')?.audible).toBe(true);
    expect(routing.buses.get('grp-1')?.passThroughSolo).toBe(true);
    expect(routing.buses.get('grp-1')?.audible).toBe(true);
    expect(routing.buses.get('t-a')?.audible).toBe(false);
    expect(routing.buses.get('t-outside')?.audible).toBe(false);
  });

  it('explicit mute on an ancestor Collection or Track overrides solo', () => {
    const routing = computeSceneMixRouting(
      nestedScene({ 'grp-1': { mute: true }, 't-sub': { solo: true } }),
      'scene'
    );
    expect(routing.buses.get('t-sub')?.inheritedMute).toBe(true);
    expect(routing.buses.get('t-sub')?.audible).toBe(false);
  });

  it('a soloed return track with no clips keeps every other track audible (W-134)', () => {
    const routing = computeSceneMixRouting(
      [
        sceneBlock('scene', 'root'),
        collectionBlock('root', ['t-a', 'ret']),
        trackBlock('t-a', false, 'Track A'),
        returnTrackBlock('ret', 'Reverb', { solo: true }),
      ],
      'scene'
    );
    expect(routing.anySolo).toBe(false);
    expect(routing.buses.get('t-a')?.audible).toBe(true);
  });
});
