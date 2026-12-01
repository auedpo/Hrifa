import { createContext, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import type { ReadonlyStore } from '../../lib/core/store';
import { createParkGate, gateStore, type ParkGate as Gate } from './panelParking';

const PanelParkContext = createContext<Gate | null>(null);

/**
 * Wraps one view panel of the dock. While the dock has the panel's host parked (`data-parked`), the
 * desk and scene-session selectors below do not redraw it; it redraws once, with current data, when it
 * is shown. Not React `<Activity>`: effects keep running. Never wrap a panel that must keep publishing
 * (canvas, desk, node detail) or the audio sync and scene evaluation. Outside the dock nothing is parked.
 */
export function ParkGate({ children }: { children: ReactNode }) {
  const gate = useMemo(createParkGate, []);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current?.closest<HTMLElement>('[data-panel-host]') ?? null;
    if (!host) {
      return undefined;
    }
    const sync = () => gate.set(host.dataset.parked === 'true');
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(host, { attributes: true, attributeFilter: ['data-parked'] });
    return () => observer.disconnect();
  }, [gate]);
  return (
    <PanelParkContext.Provider value={gate}>
      <div ref={ref} style={{ display: 'contents' }}>
        {children}
      </div>
    </PanelParkContext.Provider>
  );
}

/** The store as this reader may see it: held back while the enclosing panel is parked. */
export function useGatedStore<T>(store: ReadonlyStore<T>): ReadonlyStore<T> {
  const gate = useContext(PanelParkContext);
  return useMemo(() => (gate ? gateStore(store, gate) : store), [store, gate]);
}
