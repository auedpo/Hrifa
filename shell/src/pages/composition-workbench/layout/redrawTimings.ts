/**
 * Development-only redraw timing (M4d). In the browser console:
 *
 *   hrifaRedrawTimings(true)   // start: after each action, logs every panel that redrew and its render time
 *   hrifaRedrawTimings(false)  // stop
 *
 * An "action" is a burst of panel commits with less than 250 ms between them (a release, a drop, a click). Each burst
 * logs one table: panel, number of redraws, total render ms (React Profiler `actualDuration`, the same measure as the
 * M4c timing lines). Numbers are from the development build, about 5x the production build: compare dev with dev.
 */
import { setPanelCommitProbe } from './panelProbe';

const QUIET_MS = 250;

interface PanelTiming {
  redraws: number;
  ms: number;
  /** Each commit in order: "u" for an update, "M" for a mount, then its ms (e.g. "u 3.1"). */
  commits: string[];
}

function startTimings(): void {
  let burst = new Map<string, PanelTiming>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    const rows = [...burst.entries()]
      .map(([panel, t]) => ({
        panel,
        redraws: t.redraws,
        ms: Math.round(t.ms * 10) / 10,
        commits: t.commits.join(', '),
      }))
      .sort((a, b) => b.ms - a.ms);
    const total = rows.reduce((sum, row) => sum + row.ms, 0);
    // eslint-disable-next-line no-console -- the console IS this development tool's output (M4d)
    console.log(
      `[redraw] ${rows.length} panel(s), ${Math.round(total * 10) / 10} ms render in total`
    );
    // eslint-disable-next-line no-console -- see above
    console.table(rows);
    burst = new Map();
  };
  setPanelCommitProbe((panelId, renderMs, phase) => {
    const entry = burst.get(panelId) ?? { redraws: 0, ms: 0, commits: [] };
    entry.redraws += 1;
    entry.ms += renderMs;
    entry.commits.push(`${phase === 'mount' ? 'M' : 'u'} ${Math.round(renderMs * 10) / 10}`);
    burst.set(panelId, entry);
    clearTimeout(timer);
    timer = setTimeout(flush, QUIET_MS);
  });
  // eslint-disable-next-line no-console -- see flush()
  console.log('[redraw] timing on: do one action at a time; hrifaRedrawTimings(false) stops.');
}

/** Exposes `hrifaRedrawTimings(on)` on `window` in development builds only. */
export function installRedrawTimings(): void {
  if (!import.meta.env.DEV || typeof window === 'undefined') {
    return;
  }
  (window as unknown as { hrifaRedrawTimings?: (on: boolean) => void }).hrifaRedrawTimings = (
    on: boolean
  ) => {
    if (on) {
      startTimings();
    } else {
      setPanelCommitProbe(null);
      // eslint-disable-next-line no-console -- see flush()
      console.log('[redraw] timing off.');
    }
  };
}
