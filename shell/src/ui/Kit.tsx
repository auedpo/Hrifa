/**
 * The inspector kit: thin wrappers over Mantine with the sizes fixed (tokens.ts) and theme roles for colour. Pieces:
 * `KitScope` (density), `Panel` and `Strip` (header strip, title left, tools right), `Section` (inset group with a
 * heading), `Row` (name left, value right), `Num`, `Toggle`, the four fields, `Actions`, `Tip`.
 * Where things go (ARCHITECTURE.md "How to add a panel"): view tools in the strip, the panel's commands in `Actions` at
 * the end of the body, long explanations in a `Tip`, never in a label.
 */
import {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react';
import {
  ActionIcon,
  Button,
  NativeSelect,
  NumberInput,
  SegmentedControl,
  Text,
  TextInput,
  Tooltip,
  type ActionIconProps,
  type ButtonProps,
} from '@mantine/core';
import { Data } from '../components/Data/Data';
import { createFifthsCounter, createNotchCounter, listenHeldWheel, SHIFT_FINE } from './heldWheel';
import { ChevronDownGlyph } from './Icons';
import { useTipDelay } from './settings';
import { DEFAULT_DENSITY, TIP_WIDTH, tokenStyle, type Density } from './tokens';
import classes from './kit.module.css';

const DensityContext = createContext<Density>(DEFAULT_DENSITY);
export const useDensity = () => useContext(DensityContext);

const PropertySplitContext = createContext<boolean>(false);

interface SectionGroupContextValue {
  soloTarget: { id: string; nonce: number } | null;
  soloExpand(id: string): void;
}
const SectionGroupContext = createContext<SectionGroupContextValue | null>(null);

/**
 * Coordinates sibling collapsible `Section`s so Blender's Ctrl+click solo-accordion gesture expands
 * the clicked section and collapses all its siblings inside the same group.
 */
export function SectionGroup({ children }: { children: ReactNode }) {
  const [soloTarget, setSoloTarget] = useState<{ id: string; nonce: number } | null>(null);
  return (
    <SectionGroupContext.Provider
      value={{
        soloTarget,
        soloExpand: (id) => setSoloTarget((cur) => ({ id, nonce: (cur?.nonce ?? 0) + 1 })),
      }}
    >
      {children}
    </SectionGroupContext.Provider>
  );
}

/** Writes the density's token set (one density, `compact`) as custom properties for everything inside. */
export function KitScope({
  density = DEFAULT_DENSITY,
  children,
  className,
  fill,
  propertySplit = false,
}: {
  density?: Density;
  children: ReactNode;
  className?: string;
  /** The scope takes the height its parent gives (a column of panels in a fixed region). */
  fill?: boolean;
  /** Opt-in Blender right-aligned 38/62 property-split layout for every `Row` inside this scope. */
  propertySplit?: boolean;
}) {
  return (
    <DensityContext.Provider value={density}>
      <PropertySplitContext.Provider value={propertySplit}>
        <div
          className={className ? `${classes.scope} ${className}` : classes.scope}
          data-kit-density={density}
          data-fill={fill ? 'true' : undefined}
          style={tokenStyle(density)}
        >
          {children}
        </div>
      </PropertySplitContext.Provider>
    </DensityContext.Provider>
  );
}

/* ---------------------------------------------------------------------------- strip and panel */

/** A thin header strip: title (an `h2`) left, tools right. Tools are `StripTool`s. */
export function Strip({ title, tools, id }: { title: ReactNode; tools?: ReactNode; id?: string }) {
  return (
    <div className={classes.strip} data-kit="strip">
      <h2 className={classes.stripTitle} id={id}>
        {title}
      </h2>
      {tools && <div className={classes.stripTools}>{tools}</div>}
    </div>
  );
}

/**
 * A header-strip tool: a subtle gray `sm` ActionIcon. The label is required (it is the accessible name). Extra props
 * and the ref go to the button, so a tool can be a Mantine `Menu.Target`.
 */
export const StripTool = forwardRef<
  HTMLButtonElement,
  { label: string } & Omit<ActionIconProps, 'size' | 'variant' | 'color'> &
    Omit<ComponentPropsWithoutRef<'button'>, 'color'>
>(function StripTool({ label, children, ...rest }, ref) {
  return (
    <ActionIcon
      {...rest}
      ref={ref}
      size="sm"
      variant="subtle"
      color="gray"
      aria-label={label}
      title={label}
    >
      {children}
    </ActionIcon>
  );
});

/** A panel: strip over a scrolling body of sections, rows and a final `Actions`. */
export function Panel({
  title,
  tools,
  children,
}: {
  title: ReactNode;
  tools?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={classes.panel} aria-labelledby={id} data-kit="panel">
      <Strip title={title} tools={tools} id={id} />
      <div className={classes.body}>{children}</div>
    </section>
  );
}

/**
 * An inset group with a heading (and optional small controls at the heading's right).
 * Pass `collapsible` for Blender-style flat horizontal-divider accordions (click toggles;
 * Ctrl/Cmd+click inside a `SectionGroup` expands this section and collapses its siblings).
 */
export function Section({
  heading,
  aside,
  collapsible = false,
  defaultOpen = true,
  open: controlledOpen,
  onOpenChange,
  divider,
  children,
}: {
  heading: ReactNode;
  aside?: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
  divider?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const group = useContext(SectionGroupContext);
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const [lastNonce, setLastNonce] = useState(0);

  if (collapsible && group?.soloTarget && group.soloTarget.nonce !== lastNonce) {
    setLastNonce(group.soloTarget.nonce);
    const shouldBeOpen = group.soloTarget.id === id;
    if (controlledOpen === undefined) {
      setUncontrolledOpen(shouldBeOpen);
    } else if (controlledOpen !== shouldBeOpen) {
      onOpenChange?.(shouldBeOpen);
    }
  }

  const isOpen = collapsible ? (controlledOpen ?? uncontrolledOpen) : true;
  const showDivider = divider ?? collapsible;

  function setOpen(next: boolean) {
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  }

  return (
    <div
      className={classes.section}
      role="group"
      aria-labelledby={id}
      data-kit="section"
      data-collapsible={collapsible ? 'true' : undefined}
      data-divider={showDivider ? 'true' : undefined}
      data-open={collapsible ? String(isOpen) : undefined}
    >
      <div className={classes.sectionHead}>
        {collapsible ? (
          <button
            type="button"
            className={classes.sectionToggle}
            aria-expanded={isOpen}
            onClick={(event) => {
              if ((event.ctrlKey || event.metaKey) && group) {
                group.soloExpand(id);
                return;
              }
              setOpen(!isOpen);
            }}
          >
            <ChevronDownGlyph size={12} className={classes.sectionChevron} />
            <h3 className={classes.sectionTitle} id={id}>
              {heading}
            </h3>
          </button>
        ) : (
          <h3 className={classes.sectionTitle} id={id}>
            {heading}
          </h3>
        )}
        {aside && <div className={classes.sectionAside}>{aside}</div>}
      </div>
      {collapsible ? <div className={classes.sectionBody}>{children}</div> : children}
    </div>
  );
}

/* ----------------------------------------------------------------------------- row and number */

const RowNameContext = createContext<string | undefined>(undefined);

/**
 * The parameter-list row. Contract: one row height (`--kit-row-height`), name left in muted text,
 * value right, both vertically centred; the name labels the control inside (fields read its id).
 * In `split` layout (or inside `<KitScope propertySplit>`), renders Blender's 38% right-aligned
 * label | 62% full-width control grid.
 */
export function Row({
  name,
  children,
  fill,
  layout,
}: {
  name: ReactNode;
  children: ReactNode;
  fill?: boolean;
  layout?: 'between' | 'split';
}) {
  const nameId = useId();
  const inheritedSplit = useContext(PropertySplitContext);
  const resolvedLayout = layout ?? (inheritedSplit ? 'split' : 'between');
  return (
    <div
      className={classes.row}
      data-kit="row"
      data-layout={resolvedLayout === 'split' ? 'split' : undefined}
    >
      <span className={classes.rowName} id={nameId} data-kit="row-name">
        {name}
      </span>
      <span className={classes.rowValue} data-kit="row-value" data-fill={fill ? 'true' : undefined}>
        <RowNameContext.Provider value={nameId}>{children}</RowNameContext.Provider>
      </span>
    </div>
  );
}

/** A number or identifier: DM Mono, tabular. */
export function Num({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return (
    <Data span className={classes.num} c={muted ? 'dimmed' : undefined} data-kit="num">
      {children}
    </Data>
  );
}

/* ------------------------------------------------------------------------------------ toggle */

/**
 * The only on/off control: a pressed button (`aria-pressed`, accent fill while on). A native button, so Enter and
 * Space toggle it and it is a tab stop. The label is one or two words naming what it toggles; longer meaning goes in
 * a `Tip` around it.
 */
export function Toggle({
  pressed,
  onPressedChange,
  children,
  disabled,
}: {
  pressed: boolean;
  onPressedChange: (next: boolean) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={classes.toggle}
      aria-pressed={pressed}
      disabled={disabled}
      data-kit="toggle"
      onClick={() => onPressedChange(!pressed)}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------------------------ fields */

/** Inside a `Row` the row's name labels the field; elsewhere pass `aria-label`. */
function useFieldLabel(ariaLabel?: string) {
  const nameId = useContext(RowNameContext);
  return ariaLabel ? { 'aria-label': ariaLabel } : { 'aria-labelledby': nameId };
}

export function TextField({
  value,
  onChange,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  'aria-label'?: string;
}) {
  return (
    <TextInput
      size="xs"
      className={classes.fieldFill}
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
      {...useFieldLabel(ariaLabel)}
    />
  );
}

/** Fixed width: 4 rem for counts, `wide` 4.5 rem for values like milliseconds. No spinner buttons. */
export function NumberField({
  value,
  onChange,
  wide,
  min,
  max,
  'aria-label': ariaLabel,
}: {
  value: number | string;
  onChange: (v: number | string) => void;
  wide?: boolean;
  min?: number;
  max?: number;
  'aria-label'?: string;
}) {
  return (
    <NumberInput
      size="xs"
      hideControls
      className={classes.fieldNumber}
      data-wide={wide ? 'true' : undefined}
      value={value}
      onChange={onChange}
      min={min}
      max={max}
      {...useFieldLabel(ariaLabel)}
    />
  );
}

/**
 * Blender `wcol_num`-style scrubbable numeric control:
 * - At rest / hover: raised `--panel-slot` fill; drag horizontally or vertically to scrub (Shift for 0.2x, M10 c).
 * - Ctrl+click (Cmd+click on Mac) without drag: switches to recessed `--panel-well` text entry with `--focus-ring`.
 *   A plain click, Enter and Space never open it (M4b, UI-RULES §3).
 * - Double-click: resets to `defaultValue` when provided.
 * - Pass `range={[min, max]}` for a genuinely bounded range (draws the `--accent` fill bar, unipolar or bipolar from 0).
 * - Pass `clamp={[min, max]}` for a safety clamp without a fill bar.
 */
export function ScrubNumber({
  value,
  onChange,
  onPreview,
  range,
  clamp: clampBounds,
  step = 1,
  defaultValue,
  detent,
  prefix = '',
  suffix = '',
  scale = 'linear',
  format,
  disabled = false,
  placeholder,
  onEmpty,
  label,
  description,
  style,
  className,
  'aria-label': ariaLabel,
}: {
  value: number | null;
  onChange: (next: number) => void;
  /** Optional live-drag callback: fires during pointermove while deferring `onChange` until pointerup. */
  onPreview?: (next: number) => void;
  /** Genuinely bounded `[min, max]` range: clamps values and draws the `--accent` progress fill bar. */
  range?: [number, number];
  /** Safety `[min, max]` clamp: clamps values without drawing a progress fill bar. */
  clamp?: [number, number];
  step?: number;
  defaultValue?: number;
  /** Magnetic snap target during non-Shift drags (e.g. `0` for pan/gain unity). */
  detent?: { value: number; threshold?: number };
  prefix?: string;
  suffix?: string;
  /** Perceptual drag & fill mapping (`'log'` uses positive `range` bounds). */
  scale?: 'linear' | 'log';
  /** Display formatter for non-editing readout & `aria-valuetext`. */
  format?: (value: number) => string;
  disabled?: boolean;
  placeholder?: string;
  onEmpty?: () => void;
  label?: ReactNode;
  description?: ReactNode;
  style?: React.CSSProperties;
  className?: string;
  'aria-label'?: string;
}) {
  const numValue = value ?? defaultValue ?? 0;
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [previewValue, setPreviewValue] = useState<number | null>(null);
  const [draft, setDraft] = useState(value === null ? '' : String(value));
  const inputRef = useRef<HTMLInputElement>(null);
  const scrubRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    startValue: number;
    lastValue: number;
    accumSteps: number;
    accumNorm: number;
    /** Held-wheel steps (M10): one notch is one step (a fifth with Shift), added to the drag's steps. */
    wheelSteps: number;
    pointerId: number;
    /** The press became a drag or a held-wheel change (so its release is not a click). */
    moved: boolean;
    /** Removes this press's held-wheel listener (M10); called wherever a press ends. */
    stopWheel: () => void;
  } | null>(null);
  const ctxLabelProps = useFieldLabel(ariaLabel);
  const labelId = useId();
  const labelProps = label && !ariaLabel ? { 'aria-labelledby': labelId } : ctxLabelProps;

  const bounds = range ?? clampBounds;
  const min = bounds?.[0];
  const max = bounds?.[1];
  const isLog = scale === 'log' && range !== undefined && range[0] > 0 && range[1] > range[0];

  const wholeStep = Number.isInteger(step);
  /** Shift + wheel on a Tab-focused whole-step field (M10 c): notches and fifths kept across wheel events. */
  const focusWheel = useRef({ notches: createNotchCounter(), fifths: createFifthsCounter() });
  /** Rounds to `step * factor` decimals (factor 1 = the step itself). */
  const roundToStep = (n: number, factor: number) => {
    // toPrecision drops float noise: 0.05 * 0.2 is 0.010000000000000002, which would count 6 decimals.
    const unit = Number((step * factor).toPrecision(12));
    const decimals = Math.max(0, (String(unit).split('.')[1] ?? '').length);
    return Number(n.toFixed(Math.min(6, decimals)));
  };

  const roundLogValue = (n: number) => {
    if (n >= 1000) {
      return Math.round(n);
    }
    if (n >= 100) {
      return Math.round(n * 10) / 10;
    }
    return Math.round(n * 1000) / 1000;
  };

  const clampValue = (n: number) => {
    let out = n;
    if (min !== undefined) {
      out = Math.max(min, out);
    }
    if (max !== undefined) {
      out = Math.min(max, out);
    }
    return out;
  };

  const applyDetent = (candidate: number, fine: boolean) => {
    if (detent && !fine) {
      const tol = detent.threshold ?? step * 1.5;
      if (Math.abs(candidate - detent.value) <= tol) {
        return clampValue(detent.value);
      }
    }
    return candidate;
  };

  const valueToNorm = (n: number): number => {
    if (!range || range[1] <= range[0]) {
      return 0;
    }
    const clamped = Math.max(range[0], Math.min(range[1], n));
    if (isLog) {
      return Math.log(clamped / range[0]) / Math.log(range[1] / range[0]);
    }
    return (clamped - range[0]) / (range[1] - range[0]);
  };

  const normToValue = (t: number): number => {
    if (!range || range[1] <= range[0]) {
      return numValue;
    }
    const u = Math.max(0, Math.min(1, t));
    if (isLog) {
      return range[0] * (range[1] / range[0]) ** u;
    }
    return range[0] + u * (range[1] - range[0]);
  };

  useEffect(() => () => dragRef.current?.stopWheel(), []);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  useEffect(() => {
    if (!dragging) {
      return undefined;
    }
    const revert = () => {
      const d = dragRef.current;
      if (!d) {
        return;
      }
      dragRef.current = null;
      d.stopWheel();
      setDragging(false);
      setPreviewValue(null);
      if (scrubRef.current?.hasPointerCapture?.(d.pointerId)) {
        scrubRef.current.releasePointerCapture(d.pointerId);
      }
      const revertVal = clampValue(d.startValue);
      if (onPreview) {
        onPreview(revertVal);
      } else {
        onChange(revertVal);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !dragRef.current) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      revert();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [dragging, onChange, onPreview]);

  const commitDraft = () => {
    const trimmed = draft.trim();
    if (trimmed === '' && onEmpty) {
      onEmpty();
    } else {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed) && trimmed !== '') {
        onChange(clampValue(parsed));
      }
    }
    setEditing(false);
  };

  if (editing && !disabled) {
    const inputEl = (
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        className={className ? `${classes.scrubInput} ${className}` : classes.scrubInput}
        style={style}
        value={draft}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitDraft();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setEditing(false);
          }
        }}
        {...labelProps}
      />
    );
    return label || description ? (
      <div className={classes.scrubField}>
        {label && (
          <span id={labelId} className={classes.scrubLabel}>
            {label}
          </span>
        )}
        {description && <span className={classes.scrubDescription}>{description}</span>}
        {inputEl}
      </div>
    ) : (
      inputEl
    );
  }

  const displayValue = previewValue ?? value;
  let fillStyle: { left: string; width: string } | null = null;
  let fillDir: 'left' | 'right' = 'right';
  if (displayValue !== null && range !== undefined && range[1] > range[0]) {
    const [rMin, rMax] = range;
    const span = rMax - rMin;
    const clamped = Math.max(rMin, Math.min(rMax, displayValue));
    if (!isLog && rMin < 0 && rMax > 0) {
      // Bipolar: grow left or right from zero so 0 reads empty.
      const zeroPct = ((0 - rMin) / span) * 100;
      const valPct = ((clamped - rMin) / span) * 100;
      fillDir = valPct < zeroPct ? 'left' : 'right';
      fillStyle = {
        left: `${Math.min(zeroPct, valPct)}%`,
        width: `${Math.abs(valPct - zeroPct)}%`,
      };
    } else {
      fillStyle = {
        left: '0%',
        width: `${valueToNorm(clamped) * 100}%`,
      };
    }
  }

  /** Turns a press's accumulated drag and wheel steps into a value, previewed (or committed) when it changes. */
  const emitScrub = (d: NonNullable<typeof dragRef.current>, fine: boolean) => {
    // M10 (c): whole-step fields stay whole; decimal fields move in fifths of a step with Shift.
    const fineDecimal = fine && !wholeStep;
    const dragSteps = fineDecimal
      ? Math.round(d.accumSteps / SHIFT_FINE) * SHIFT_FINE
      : Math.round(d.accumSteps);
    const next = isLog
      ? applyDetent(clampValue(roundLogValue(normToValue(d.accumNorm))), fine)
      : applyDetent(
          clampValue(
            roundToStep(
              d.startValue + (dragSteps + d.wheelSteps) * step,
              fineDecimal ? SHIFT_FINE : 1
            )
          ),
          fine
        );
    if (next === d.lastValue) {
      return;
    }
    d.lastValue = next;
    if (onPreview) {
      setPreviewValue(next);
      onPreview(next);
    } else {
      onChange(next);
    }
  };

  const formattedText = displayValue !== null && format ? format(displayValue) : undefined;

  const scrubEl = (
    <div
      ref={scrubRef}
      role="spinbutton"
      tabIndex={disabled ? -1 : 0}
      aria-valuenow={displayValue ?? undefined}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuetext={formattedText}
      aria-disabled={disabled || undefined}
      data-kit="scrub-number"
      data-dragging={dragging ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
      className={className ? `${classes.scrub} ${className}` : classes.scrub}
      style={style}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) {
          return;
        }
        e.currentTarget.setPointerCapture?.(e.pointerId);
        dragRef.current?.stopWheel();
        const wholeWheel = createFifthsCounter();
        const hold: NonNullable<typeof dragRef.current> = {
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          startValue: numValue,
          lastValue: numValue,
          accumSteps: 0,
          accumNorm: isLog ? valueToNorm(numValue) : 0,
          wheelSteps: 0,
          pointerId: e.pointerId,
          moved: false,
          stopWheel: () => undefined,
        };
        // Held wheel (M10, human 2026-12-02): while the button is down, each notch steps the value and the
        // panel does not scroll. Native and non-passive, because React's onWheel is passive (no preventDefault).
        hold.stopWheel = listenHeldWheel((notches, fine) => {
          if (dragRef.current !== hold) {
            return;
          }
          hold.moved = true;
          setDragging(true);
          if (isLog) {
            hold.accumNorm = Math.max(
              0,
              Math.min(1, hold.accumNorm + (notches * (fine ? SHIFT_FINE : 1)) / 30)
            );
          } else if (wholeStep) {
            hold.wheelSteps += wholeWheel(notches, fine);
          } else {
            hold.wheelSteps += notches * (fine ? SHIFT_FINE : 1);
          }
          emitScrub(hold, fine);
        });
        dragRef.current = hold;
      }}
      onPointerMove={(e) => {
        const d = dragRef.current;
        if (disabled || !d) {
          return;
        }
        // No pointer lock (M10, human 2026-12-02: Chrome's "Press Esc to show your cursor" notice). Pointer
        // capture keeps the drag going outside the window, over the address bar, until the screen edge.
        if (!d.moved && Math.hypot(e.clientX - d.startX, d.startY - e.clientY) < 3) {
          return;
        }
        d.moved = true;
        setDragging(true);
        const inc = e.clientX - d.lastX + (d.lastY - e.clientY);
        d.lastX = e.clientX;
        d.lastY = e.clientY;
        const factor = e.shiftKey ? SHIFT_FINE : 1;
        if (isLog) {
          d.accumNorm = Math.max(0, Math.min(1, d.accumNorm + (inc * factor) / 180));
        } else {
          // ~6px per step for crisp incremental control (right or up increases)
          d.accumSteps += (inc / 6) * factor;
        }
        emitScrub(d, e.shiftKey);
      }}
      onPointerUp={(e) => {
        const d = dragRef.current;
        dragRef.current = null;
        d?.stopWheel();
        setDragging(false);
        setPreviewValue(null);
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        if (!disabled && d) {
          if (d.moved) {
            if (onPreview && d.lastValue !== d.startValue) {
              onChange(d.lastValue);
            }
          } else if (e.detail < 2 && (e.ctrlKey || e.metaKey)) {
            setDraft(value === null ? '' : String(value));
            setEditing(true);
          }
        }
      }}
      onPointerCancel={(e) => {
        const d = dragRef.current;
        dragRef.current = null;
        d?.stopWheel();
        setDragging(false);
        setPreviewValue(null);
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        if (!disabled && d?.moved) {
          const revertVal = clampValue(d.startValue);
          if (onPreview) {
            onPreview(revertVal);
          } else {
            onChange(revertVal);
          }
        }
      }}
      onLostPointerCapture={(e) => {
        const d = dragRef.current;
        if (!d || d.pointerId !== e.pointerId) {
          return;
        }
        dragRef.current = null;
        d.stopWheel();
        setDragging(false);
        setPreviewValue(null);
        if (!disabled && d.moved && onPreview && d.lastValue !== d.startValue) {
          onChange(d.lastValue);
        }
      }}
      onBlur={() => {
        // A new focus starts with no leftover notch pixels or Shift fifths (M10 c review).
        focusWheel.current = { notches: createNotchCounter(), fifths: createFifthsCounter() };
      }}
      onWheel={(e) => {
        if (
          disabled ||
          editing ||
          dragRef.current || // a held wheel is handled by the press's own listener (M10)
          typeof document === 'undefined' ||
          document.activeElement !== scrubRef.current
        ) {
          return;
        }
        // Counts notches exactly like the held wheel (M10 c review: the old delta-based count made a Chrome
        // notch 1.6 steps here, so Shift was about 10x finer, not 5x). One notch = one step; Shift = 1/5,
        // and a whole-step field releases one unit per 5 Shift notches, never a fraction.
        const notches = focusWheel.current.notches(e.nativeEvent);
        if (notches === 0) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        const fine = e.shiftKey;
        let next: number;
        if (isLog) {
          const delta = (notches * (fine ? SHIFT_FINE : 1)) / 30;
          const nextNorm = Math.max(0, Math.min(1, valueToNorm(numValue) + delta));
          next = applyDetent(clampValue(roundLogValue(normToValue(nextNorm))), fine);
        } else if (wholeStep) {
          const units = focusWheel.current.fifths(notches, fine);
          if (units === 0) {
            return;
          }
          next = applyDetent(clampValue(roundToStep(numValue + units * step, 1)), fine);
        } else {
          next = applyDetent(
            clampValue(
              roundToStep(
                numValue + notches * step * (fine ? SHIFT_FINE : 1),
                fine ? SHIFT_FINE : 1
              )
            ),
            fine
          );
        }
        if (next !== value) {
          onChange(next);
        }
      }}
      onDoubleClick={() => {
        if (!disabled && defaultValue !== undefined) {
          setEditing(false);
          onChange(clampValue(defaultValue));
        }
      }}
      onKeyDown={(e) => {
        if (disabled) {
          return;
        }
        // Space and Enter do not open text entry (human 2026-12-01); Space must reach the transport.
        // Arrow keys are not scrubbing: their Shift tenth is left alone (M10 c).
        const arrowFactor = e.shiftKey ? 0.1 : 1;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
          e.preventDefault();
          onChange(clampValue(roundToStep(numValue + step * arrowFactor, arrowFactor)));
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
          e.preventDefault();
          onChange(clampValue(roundToStep(numValue - step * arrowFactor, arrowFactor)));
        }
      }}
      {...labelProps}
    >
      {fillStyle !== null && (
        <span
          className={classes.scrubFill}
          data-dir={fillDir}
          style={fillStyle}
          aria-hidden="true"
        />
      )}
      <span className={classes.scrubValue}>
        {displayValue === null ? (
          <span className={classes.scrubPlaceholder}>{placeholder ?? ''}</span>
        ) : formattedText !== undefined ? (
          formattedText
        ) : (
          <>
            {prefix}
            {displayValue}
            {suffix}
          </>
        )}
      </span>
    </div>
  );

  return label || description ? (
    <div className={classes.scrubField}>
      {label && (
        <span id={labelId} className={classes.scrubLabel}>
          {label}
        </span>
      )}
      {description && <span className={classes.scrubDescription}>{description}</span>}
      {scrubEl}
    </div>
  ) : (
    scrubEl
  );
}

/** A native select: fixed 6.875 rem, or the whole value cell with `fill`. */
export function SelectField({
  value,
  onChange,
  data,
  fill,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  data: readonly string[];
  fill?: boolean;
  'aria-label'?: string;
}) {
  return (
    <NativeSelect
      size="xs"
      className={fill ? classes.fieldFill : classes.fieldSelect}
      value={value}
      data={[...data]}
      onChange={(e) => onChange(e.currentTarget.value)}
      {...useFieldLabel(ariaLabel)}
    />
  );
}

/** A segmented control for a few mutually exclusive options; wants a `fill` row. */
export function SegmentedField({
  value,
  onChange,
  data,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  data: readonly string[];
  'aria-label'?: string;
}) {
  return (
    <SegmentedControl
      size="xs"
      classNames={{ root: classes.segRoot, label: classes.segLabel }}
      fullWidth
      value={value}
      data={[...data]}
      onChange={onChange}
      {...useFieldLabel(ariaLabel)}
    />
  );
}

/* ----------------------------------------------------------------------------- actions, tips */

/** A panel's commands (Apply, Reset): right-aligned, at the end of the body, the primary one last. */
export function Actions({ children }: { children: ReactNode }) {
  return (
    <div className={classes.actions} data-kit="actions">
      {children}
    </div>
  );
}

/** An in-body command: an `xs` default Button. */
export function ActionButton(
  props: Omit<ButtonProps, 'size' | 'variant'> & { onClick?: () => void }
) {
  return <Button size="xs" variant="default" {...props} />;
}

/**
 * A tooltip in the one Stage style: 300 wide, on top, open delay from the Stage developer option (default 330 ms),
 * opens on hover, focus and touch. `as="label"` wraps text in a dotted-underline button; `as="control"` wraps a
 * control as it is.
 */
export function Tip({
  term,
  text,
  children,
  as = 'label',
}: {
  term: string;
  text: string;
  children: ReactNode;
  as?: 'label' | 'control';
}) {
  const delay = useTipDelay();
  return (
    <Tooltip
      multiline
      w={TIP_WIDTH}
      openDelay={delay}
      position="top"
      events={{ hover: true, focus: true, touch: true }}
      label={
        <>
          <Text span display="block">
            {term}
          </Text>
          {text}
        </>
      }
    >
      {as === 'label' ? (
        <button type="button" className={classes.tip} data-kit="tip">
          {children}
        </button>
      ) : (
        <span data-kit="tip">{children}</span>
      )}
    </Tooltip>
  );
}
