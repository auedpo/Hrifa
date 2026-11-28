import { parseTypedStep, type Direction } from '../../../lib/harmonic-field';
import { Button, SegmentedControl } from '../../../ui';
import type { BandMode, MetaCenter, MetaContext, RelativeMode } from './relativeMenuMath';
import classes from './relativeMenu.module.css';

export interface RelativeFooterProps {
  bodyW: number;
  bandMode: BandMode;
  isMonzo: boolean;
  metaOn: boolean;
  mode: RelativeMode;
  dir: Direction;
  alt: boolean;
  isUnison: boolean;
  places: readonly { label: string }[];
  monzoLine: string | null;
  readoutLine: string | null;
  onBandMode: (mode: BandMode) => void;
  onMode: (mode: RelativeMode) => void;
  onOpenNear: (ctx: MetaContext, center: MetaCenter) => void;
  onCloseMeta: () => void;
  onRemove: () => void;
}

export function RelativeFooter({
  bodyW,
  bandMode,
  isMonzo,
  metaOn,
  mode,
  dir,
  alt,
  isUnison,
  places,
  monzoLine,
  readoutLine,
  onBandMode,
  onMode,
  onOpenNear,
  onCloseMeta,
  onRemove,
}: RelativeFooterProps) {
  return (
    <div className={classes.footer} style={{ width: bodyW }}>
      <div className={classes.footRow}>
        <SegmentedControl
          size="xs"
          aria-label="Bands start at"
          value={bandMode}
          disabled={isMonzo}
          onChange={(v) => onBandMode(v === 'fixed' ? 'fixed' : 'from')}
          data={[
            { value: 'from', label: 'Bands: From note' },
            { value: 'fixed', label: 'Fixed' },
          ]}
        />
        <SegmentedControl
          size="xs"
          aria-label="Picker style"
          value={metaOn ? 'near' : mode}
          onChange={(v) => {
            if (v === 'near') {
              // the meta ring on 1/1 (everything near the clicked note itself), with the Near button's settings
              const unison = parseTypedStep('1/1');
              onMode('rings');
              if (unison.ok) {
                onOpenNear('nearButton', { note: unison.ratio, text: unison.label });
              }
              return;
            }
            onCloseMeta();
            onMode(v === 'monzo' ? 'monzo' : 'rings');
          }}
          data={[
            { value: 'rings', label: 'Rings' },
            { value: 'near', label: 'Near' },
            { value: 'monzo', label: 'Monzo' },
          ]}
        />
        <div className={classes.dirHint} data-testid="relative-dir" data-dir={dir}>
          {isMonzo ? 'Negative = below' : alt ? 'Below' : 'Above · hold Alt'}
        </div>
        {/* 1/1 always stays (the reference), so its modal has no Remove button; the slot keeps its space */}
        <div className={classes.removeSlot}>
          {!isUnison && (
            <Button
              size="compact-xs"
              variant="default"
              color="red"
              data-testid="relative-remove"
              onClick={onRemove}
            >
              Remove this note
            </Button>
          )}
        </div>
      </div>
      <div className={classes.footLine} data-testid="relative-rings">
        {isMonzo
          ? 'Hover to preview · click or drag to paint · Ctrl line · double-click or Enter to add · hold Alt for the inverse · hold 1 / 4 / 5 to hear'
          : metaOn
            ? 'Esc: back to rings · click a dot to add (Alt: below) · hold 1 / 4 / 5 to hear'
            : `Rings ${places.map((g) => g.label).join(' · ')} · 2/3 ring, Shift prime, Ctrl+Shift 5 · Ctrl+click: near ratios · inner dot: click subset, Shift from it, right-click remove · hold 1/4/5 to hear`}
      </div>
      <div className={classes.line} data-testid="relative-line" aria-live="polite">
        {isMonzo ? monzoLine : readoutLine}
      </div>
    </div>
  );
}
