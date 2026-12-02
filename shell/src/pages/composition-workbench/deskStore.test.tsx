import { useEffect, useState } from 'react';
import { act, render, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { captureDataBlock, type PacketBlock } from './dataBlock';
import {
  DeskProvider,
  useDesk,
  useDeskActions,
  useDeskBlock,
  useDeskSelector,
  useDeskStatus,
  type DeskActions,
} from './desk';
import { resetHistory } from './history';
import { packet } from './model';

function block(id: string): PacketBlock {
  const captured = captureDataBlock({
    id,
    createdAt: '2026-11-11T00:00:00Z',
    name: id,
    nodeInstance: 'mel-1',
    packet: packet(
      'list',
      'duration',
      [{ id: `${id}:0`, value: 1, provenance: [] }],
      [],
      undefined,
      { role: 'interOnset', frame: { topology: 'cyclic', unit: 'pulse', extent: 1 } }
    ),
  });
  if (!captured.ok) {
    throw new Error(captured.error);
  }
  return captured.dataBlock;
}

const counts = { block: 0, actions: 0, status: 0, legacy: 0, selector: 0 };
let actionsSeen: DeskActions[] = [];
let actionsRef: DeskActions | undefined;
let legacyIds: string[] = [];
let selectorIds: string[] = [];

function BlockReader({ id }: { id: string }) {
  useDeskBlock(id);
  counts.block += 1;
  return null;
}
function ActionsReader() {
  const actions = useDeskActions();
  actionsRef = actions;
  actionsSeen.push(actions);
  counts.actions += 1;
  return null;
}
function StatusReader() {
  useDeskStatus();
  counts.status += 1;
  return null;
}
function ListReaders() {
  const legacy = useDesk().dataBlocks.map((entry) => entry.id);
  const selected = useDeskSelector((snapshot) => snapshot.dataBlocks).map((entry) => entry.id);
  legacyIds = legacy;
  selectorIds = selected;
  counts.legacy += 1;
  counts.selector += 1;
  return <div data-testid="lists" data-legacy={legacy.join()} data-selector={selected.join()} />;
}

async function setup() {
  resetHistory();
  Object.assign(counts, { block: 0, actions: 0, status: 0, legacy: 0, selector: 0 });
  actionsSeen = [];
  actionsRef = undefined;
  const view = render(
    <DeskProvider>
      <BlockReader id="a" />
      <ActionsReader />
      <StatusReader />
      <ListReaders />
    </DeskProvider>
  );
  await waitFor(() => expect(counts.status).toBeGreaterThan(1));
  return view;
}

function actions(): DeskActions {
  if (!actionsRef) {
    throw new Error('no actions');
  }
  return actionsRef;
}

describe('desk selector store', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('a block reader redraws for its own block only', async () => {
    await setup();
    act(() => actions().addDataBlock(block('a')));
    act(() => actions().addDataBlock(block('b')));
    const before = counts.block;
    act(() => actions().renameDataBlock('b', 'B2'));
    expect(counts.block).toBe(before);
    act(() => actions().renameDataBlock('a', 'A2'));
    expect(counts.block).toBe(before + 1);
  });

  it('an actions reader never redraws on add, edit or remove, and keeps one identity', async () => {
    await setup();
    const before = counts.actions;
    act(() => actions().addDataBlock(block('a')));
    act(() => actions().renameDataBlock('a', 'A2'));
    act(() => actions().removeDataBlock('a'));
    expect(counts.actions).toBe(before);
    expect(new Set(actionsSeen).size).toBe(1);
  });

  it('a status reader redraws when loading ends, not on an edit', async () => {
    resetHistory();
    Object.assign(counts, { status: 0 });
    render(
      <DeskProvider>
        <StatusReader />
        <ActionsReader />
      </DeskProvider>
    );
    await waitFor(() => expect(counts.status).toBeGreaterThanOrEqual(2));
    const settled = counts.status;
    act(() => actions().addDataBlock(block('a')));
    act(() => actions().renameDataBlock('a', 'A2'));
    expect(counts.status).toBe(settled);
  });

  it('an effect in the commit of an add sees the new block through every reader', async () => {
    await setup();
    // What the page does on New data-block: the add and the open target render together, and a guard
    // effect checks the target is on the desk. Every reader's EFFECT must see the new block in that
    // same commit (a store published later in a layout effect showed the old list to effects).
    const seen: { target: string | null; selector: boolean; block: boolean; legacy: boolean }[] =
      [];
    let setTarget: (id: string | null) => void = () => undefined;
    let guardLoading = true;
    function Guard() {
      guardLoading = useDeskStatus().loading;
      const [target, setTargetState] = useState<string | null>(null);
      setTarget = setTargetState;
      const block = useDeskBlock(target);
      const inList = useDeskSelector((snapshot) =>
        snapshot.dataBlocks.some((entry) => entry.id === target)
      );
      const legacy = useDesk().dataBlocks.some((entry) => entry.id === target);
      useEffect(() => {
        seen.push({ target, selector: inList, block: block !== undefined, legacy });
      });
      return null;
    }
    render(
      <DeskProvider>
        <ActionsReader />
        <Guard />
      </DeskProvider>
    );
    // An add before the desk has loaded is refused, so wait for THIS provider to finish loading
    // (the load is async and takes longer on a slow machine).
    await waitFor(() => expect(guardLoading).toBe(false));
    seen.length = 0;
    act(() => {
      actions().addDataBlock(block('fresh'));
      setTarget('fresh');
    });
    const withTarget = seen.filter((entry) => entry.target === 'fresh');
    expect(withTarget.length).toBeGreaterThan(0);
    expect(withTarget.every((entry) => entry.selector && entry.block && entry.legacy)).toBe(true);
  });

  it('useDesk and a selector reader show the same list in every commit', async () => {
    await setup();
    act(() => actions().addDataBlock(block('a')));
    act(() => actions().addDataBlock(block('b')));
    act(() => actions().removeDataBlock('a'));
    expect(legacyIds).toEqual(['b']);
    expect(selectorIds).toEqual(['b']);
  });
});
