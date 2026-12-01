import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useStore, useStoreSelector } from './react';
import { createStore } from './store';

describe('core react hooks', () => {
  it('useStore updates when store state changes', () => {
    const store = createStore({ count: 0 });
    function Counter() {
      const state = useStore(store);
      return <span data-testid="count">{state.count}</span>;
    }

    render(<Counter />);
    expect(screen.getByTestId('count')).toHaveTextContent('0');

    act(() => {
      store.set({ count: 3 });
    });
    expect(screen.getByTestId('count')).toHaveTextContent('3');
  });

  it('useStoreSelector skips re-renders when selected slice is unchanged', () => {
    const store = createStore({ a: 1, b: 10 });
    let renders = 0;

    function OnlyA() {
      renders += 1;
      const a = useStoreSelector(store, (state) => state.a);
      return <span data-testid="a">{a}</span>;
    }

    render(<OnlyA />);
    expect(screen.getByTestId('a')).toHaveTextContent('1');
    const afterMount = renders;

    act(() => {
      store.set((prev) => ({ ...prev, b: 20 }));
    });
    expect(renders).toBe(afterMount);

    act(() => {
      store.set((prev) => ({ ...prev, a: 2 }));
    });
    expect(screen.getByTestId('a')).toHaveTextContent('2');
    expect(renders).toBe(afterMount + 1);
  });

  it('useStoreSelector returns the new slice when only the selector changes', () => {
    const store = createStore({ items: { a: 'first', b: 'second' } as Record<string, string> });
    function Pick({ id }: { id: string }) {
      const value = useStoreSelector(store, (state) => state.items[id]);
      return <span data-testid="value">{value}</span>;
    }

    const { rerender } = render(<Pick id="a" />);
    expect(screen.getByTestId('value')).toHaveTextContent('first');
    rerender(<Pick id="b" />);
    expect(screen.getByTestId('value')).toHaveTextContent('second');
  });
});
