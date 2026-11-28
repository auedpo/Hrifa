import { useEffect, useState, type ReactNode } from 'react';
import { Button, SegmentedControl } from '../../../ui';
import { FIRST_DOZEN_PRIMES, primeColor } from '../state/intervalColor';
import { PrimeFilterChips } from './PrimeFilterChips';
import { RelativeColorControls } from './RelativeColorMenu';
import { META_RANGES, type MetaCenter, type MetaSettings } from './relativeMenuMath';
import { Hint, Tip } from './ui';
import classes from './relativeMenu.module.css';

/** A small number box that keeps what is typed and commits (clamped) on blur or Enter. */
function MetaNum({
  label,
  value,
  min,
  max,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onCommit: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);
  const commit = () => {
    const n = Number(draft);
    if (draft.trim() !== '' && Number.isFinite(n)) {
      onCommit(Math.min(max, Math.max(min, Math.round(n))));
    }
    setDraft(String(value));
  };
  return (
    <label className={classes.metaField}>
      <span>{label}</span>
      <input
        className={classes.metaInput}
        inputMode="numeric"
        value={draft}
        aria-label={label}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

export interface RelativeMetaPanelProps {
  meta: MetaCenter;
  mSet: MetaSettings;
  legend: ReactNode;
  entropyBuilding: boolean;
  showLegend: boolean;
  nearCounts: { total: number; shown: number } | null;
  onCloseMeta: () => void;
  onChangeMSet: (patch: Partial<MetaSettings>) => void;
}

export function RelativeMetaPanel({
  meta,
  mSet,
  legend,
  entropyBuilding,
  showLegend,
  nearCounts,
  onCloseMeta,
  onChangeMSet,
}: RelativeMetaPanelProps) {
  return (
    <div className={classes.metaPanel} data-testid="relative-meta-panel">
      <Button
        size="compact-xs"
        variant="default"
        data-testid="relative-meta-back"
        onClick={onCloseMeta}
      >
        Back to rings
      </Button>
      <div className={classes.metaTitle}>Near {meta.text}</div>
      <SegmentedControl
        size="xs"
        aria-label="Radius scale"
        title="Scale: Linear (radius by the Radius value), Log (by its log), Even (for Tenney by the count-like size, square root of n x d, so the dots spread evenly; the other Radius values have no count-like size, so Even is Linear)"
        value={mSet.scale}
        onChange={(v) =>
          onChangeMSet({ scale: v === 'linear' ? 'linear' : v === 'log' ? 'log' : 'even' })
        }
        data={[
          { value: 'linear', label: 'Linear' },
          { value: 'log', label: 'Log' },
          { value: 'even', label: 'Even' },
        ]}
      />
      <SegmentedControl
        size="xs"
        aria-label="Where 0 c sits"
        title="Noon, or the true angle of the pitch it adds (with Span 1200 and Arc 360 every dot sits at its true pitch)"
        value={mSet.zero}
        onChange={(v) => onChangeMSet({ zero: v === 'landing' ? 'landing' : 'noon' })}
        data={[
          { value: 'noon', label: '0 at noon' },
          { value: 'landing', label: '0 at pitch' },
        ]}
      />
      <MetaNum
        label="Span (c)"
        value={mSet.spanC}
        min={META_RANGES.spanC[0]}
        max={META_RANGES.spanC[1]}
        onCommit={(n) => onChangeMSet({ spanC: n })}
      />
      <MetaNum
        label="Ceiling (odd)"
        value={mSet.oddCap}
        min={META_RANGES.oddCap[0]}
        max={META_RANGES.oddCap[1]}
        onCommit={(n) => onChangeMSet({ oddCap: n })}
      />
      <div className={classes.metaPrimes} data-active={mSet.mask.some((on) => !on)}>
        <PrimeFilterChips
          mask={mSet.mask}
          onToggle={(slot) =>
            onChangeMSet({ mask: mSet.mask.map((on, i) => (i === slot ? !on : on)) })
          }
          onAll={(on) => onChangeMSet({ mask: mSet.mask.map(() => on) })}
        />
      </div>
      <MetaNum
        label="Arc (deg)"
        value={mSet.arc}
        min={META_RANGES.arc[0]}
        max={META_RANGES.arc[1]}
        onCommit={(n) => onChangeMSet({ arc: n })}
      />
      <SegmentedControl
        size="xs"
        aria-label="Connect the dots"
        title="Connect: Off, Order (one zigzag by complexity), By prime (one thread per largest prime), Parents (hover a dot to see its whole Stern-Brocot ancestry: each step is joined to its two simpler parents; dashed to a ghost dot where a parent would be but is filtered out)"
        value={mSet.connect}
        onChange={(v) =>
          onChangeMSet({
            connect:
              v === 'off' ? 'off' : v === 'prime' ? 'prime' : v === 'parents' ? 'parents' : 'order',
          })
        }
        data={[
          { value: 'off', label: 'Off' },
          { value: 'order', label: 'Order' },
          { value: 'prime', label: 'By prime' },
          { value: 'parents', label: 'Parents' },
        ]}
      />
      <RelativeColorControls monzo={false} near legend={legend} />
      <Hint label="Faint circles at round complexity values">
        <label className={classes.metaCheck}>
          <input
            type="checkbox"
            checked={mSet.rings}
            onChange={(e) => onChangeMSet({ rings: e.currentTarget.checked })}
          />
          Complexity rings
        </label>
      </Hint>
      <Hint label="Spokes at round cent offsets">
        <label className={classes.metaCheck}>
          <input
            type="checkbox"
            checked={mSet.cents}
            onChange={(e) => onChangeMSet({ cents: e.currentTarget.checked })}
          />
          Cents lines
        </label>
      </Hint>
      <Tip k="heNear" as="control" block>
        <label className={classes.metaCheck}>
          <input
            type="checkbox"
            data-testid="relative-meta-entropy-check"
            checked={mSet.entropy}
            onChange={(e) => onChangeMSet({ entropy: e.currentTarget.checked })}
          />
          Entropy curve
        </label>
      </Tip>
      {mSet.entropy && entropyBuilding && <div className={classes.metaNote}>Building entropy…</div>}
      {showLegend && (
        <div className={classes.metaLegend} data-testid="relative-meta-legend">
          {FIRST_DOZEN_PRIMES.map((p) => (
            <span key={p}>
              <span className={classes.metaSwatch} style={{ background: primeColor(p) }} />
              {p}
            </span>
          ))}
          <span className={classes.metaLegendNote}>43+ repeat the hues, fainter per dozen</span>
        </div>
      )}
      <div className={classes.metaNote}>
        {nearCounts && nearCounts.total > nearCounts.shown
          ? `Showing ${nearCounts.shown} of ${nearCounts.total}`
          : `${nearCounts?.total ?? 0} ratios`}
      </div>
    </div>
  );
}
