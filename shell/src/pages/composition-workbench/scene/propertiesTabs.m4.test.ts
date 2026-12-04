import { describe, expect, it } from 'vitest';
import { liveTabs, PROPERTIES_TABS, resolvePropertiesTab } from './sceneSession';

const session = (propertiesTab: (typeof PROPERTIES_TABS)[number]) => ({
  propertiesTab,
  lastObjectTab: propertiesTab,
  lastCollectionTab: propertiesTab,
});

describe('Properties tabs per selection (M4, human 2026-12-03)', () => {
  it('a clip on Track Bass in Collection Verse: scene, collection, track, object, modifiers, data', () => {
    expect(liveTabs('object', { collectionId: 'verse', trackId: 'bass' })).toEqual([
      'scene',
      'collection',
      'track',
      'object',
      'modifiers',
      'data',
    ]);
  });

  it('a track shows Collection only when it sits in one', () => {
    expect(liveTabs('track', { collectionId: 'verse', trackId: 'bass' })).toEqual([
      'scene',
      'collection',
      'track',
    ]);
    expect(liveTabs('track', { trackId: 'bass' })).toEqual(['scene', 'track']);
  });

  it('a collection, the master and nothing', () => {
    expect(liveTabs('collection', { collectionId: 'verse' })).toEqual(['scene', 'collection']);
    expect(liveTabs('master', { trackId: 'master' })).toEqual(['scene', 'track']);
    expect(liveTabs('none')).toEqual(['scene']);
  });

  it('resolves: the open tab when it applies, else the kind default', () => {
    const scope = { collectionId: 'verse', trackId: 'bass' };
    expect(resolvePropertiesTab(session('track'), 'object', scope)).toBe('track');
    expect(resolvePropertiesTab(session('collection'), 'object', scope)).toBe('collection');
    // An old saved 'collection' with a root track falls back to the Track tab.
    expect(resolvePropertiesTab(session('collection'), 'track', { trackId: 'bass' })).toBe('track');
    expect(resolvePropertiesTab(session('object'), 'collection', { collectionId: 'v' })).toBe(
      'collection'
    );
    expect(resolvePropertiesTab(session('data'), 'none')).toBe('scene');
    expect(resolvePropertiesTab(session('object'), 'master', { trackId: 'master' })).toBe('track');
  });
});
