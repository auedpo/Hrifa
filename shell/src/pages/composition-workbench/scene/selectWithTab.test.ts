import { describe, expect, it } from 'vitest';
import { selectionPatch, tabForClick } from './selectWithTab';

describe('which Properties tab a click picks (M4)', () => {
  it('a clip keeps Object, Modifiers or Data and jumps from any other tab to Object', () => {
    expect(tabForClick('modifiers', 'object')).toBe('modifiers');
    expect(tabForClick('data', 'object')).toBe('data');
    expect(tabForClick('object', 'object')).toBe('object');
    expect(tabForClick('track', 'object')).toBe('object');
    expect(tabForClick('scene', 'object')).toBe('object');
    expect(tabForClick('collection', 'object')).toBe('object');
  });

  it('a track or the master picks Track, a collection picks Collection', () => {
    expect(tabForClick('object', 'track')).toBe('track');
    expect(tabForClick('track', 'track')).toBe('track');
    expect(tabForClick('modifiers', 'master')).toBe('track');
    expect(tabForClick('track', 'collection')).toBe('collection');
    expect(tabForClick('collection', 'collection')).toBe('collection');
  });

  it('the patch sets the selection and the tab together', () => {
    expect(selectionPatch('bass', 'track', 'object')).toEqual({
      selectedId: 'bass',
      propertiesTab: 'track',
    });
    expect(selectionPatch('clip', 'object', 'modifiers')).toEqual({
      selectedId: 'clip',
      propertiesTab: 'modifiers',
    });
  });
});
