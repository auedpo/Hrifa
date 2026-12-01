import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerDataBlockType } from '../dataBlocks/registry';
import { collectionBlock, collectionTestType } from '../dataBlocks/testTypes';
import { claveBlock, objectBlock } from './sceneTestHelpers';
import { sceneViewBlocks } from './sceneViews';

let unregister: () => void;
beforeEach(() => {
  unregister = registerDataBlockType(collectionTestType);
});
afterEach(() => unregister());

const ids = (blocks: readonly { id: string }[]) => blocks.map((block) => block.id);

/** An object using `bundle`, which holds a reference to `deep`: `deep` is reached only through `bundle`. */
function desk(deepName = 'Deep') {
  return [
    objectBlock('o1', { start: 0, duration: 4, primaryDataRef: { id: 'bundle' } }, 'Lead'),
    collectionBlock('bundle', 'Bundle', [['a', 'part', 'deep']]),
    claveBlock('deep', deepName),
    claveBlock('stray', 'Stray'),
  ];
}

describe('scene views follow references through data-blocks', () => {
  it('includes a data-block reached only through another data-block, not an unused one', () => {
    const view = sceneViewBlocks('structure', desk());
    expect(ids(view)).toEqual(['o1', 'bundle', 'deep']);
  });

  it('follows a chain of references and ends on a cycle', () => {
    const list = [
      objectBlock('o1', { start: 0, duration: 4, primaryDataRef: { id: 'b1' } }, 'Lead'),
      collectionBlock('b1', 'One', [['a', 'part', 'b2']]),
      collectionBlock('b2', 'Two', [
        ['a', 'part', 'b1'],
        ['b', 'part', 'deep'],
      ]),
      claveBlock('deep'),
    ];
    expect(ids(sceneViewBlocks('arranger', list))).toEqual(['o1', 'b1', 'b2', 'deep']);
  });

  it('keeps identity for unchanged blocks and the list while only an unshown block changes', () => {
    const first = desk();
    const view = sceneViewBlocks('structure', first);
    const second = [...first.slice(0, 3), claveBlock('stray', 'Renamed stray')];
    expect(sceneViewBlocks('structure', second)).toBe(view);
  });

  it('a change to the reached block gives a new view list and keeps the other blocks', () => {
    const first = desk();
    const view = sceneViewBlocks('structure', first);
    const next = sceneViewBlocks('structure', [
      ...first.slice(0, 2),
      claveBlock('deep', 'Deep renamed'),
      first[3],
    ]);
    expect(next).not.toBe(view);
    expect(next[0]).toBe(view[0]);
    expect(next[1]).toBe(view[1]);
    expect(next[2].name).toBe('Deep renamed');
  });
});
