import { Row, ScrubNumber, Select, Switch } from '../../../ui';
import type { ModifierControl } from '../scene/modifiers';
import { CommitField } from './PropertiesShared';
import classes from './ScenePanels.module.css';

export interface ModifierControlFieldProps {
  control: ModifierControl;
  modifierLabel: string;
  objectId: string;
  modifierId: string;
  params: Record<string, unknown>;
  defaults: Record<string, unknown>;
  deskReason: string | null;
  setParam: (key: string, value: unknown, coalesceKey?: string) => string | null;
}

export function effectiveControlValue(
  control: ModifierControl,
  params: Record<string, unknown>,
  defaults: Record<string, unknown>
): string | number | boolean {
  const rawValue = params[control.key];
  if (control.kind === 'number') {
    const raw =
      typeof rawValue === 'number'
        ? rawValue
        : typeof rawValue === 'string' && rawValue.trim() !== ''
          ? Number(rawValue)
          : Number.NaN;
    const fallback = Number(defaults[control.key]);
    return Number.isFinite(raw) ? raw : fallback;
  }
  if (control.kind === 'choice') {
    return control.options.some((option) => option.value === rawValue)
      ? (rawValue as string)
      : String(defaults[control.key]);
  }
  if (control.kind === 'toggle') {
    return typeof rawValue === 'boolean' ? rawValue : Boolean(defaults[control.key]);
  }
  if (typeof rawValue === 'string') {
    return rawValue;
  }
  if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
    return String(rawValue);
  }
  return String(defaults[control.key]);
}

export function ModifierControlField({
  control,
  modifierLabel,
  objectId,
  modifierId,
  params,
  defaults,
  deskReason,
  setParam,
}: ModifierControlFieldProps) {
  const ariaLabel = `${control.label} of ${modifierLabel}`;
  const disabled = deskReason !== null;
  const info = deskReason ?? control.help;

  if (control.kind === 'number') {
    const fallback = Number(defaults[control.key]);
    const numeric = effectiveControlValue(control, params, defaults) as number;
    return (
      <Row name={control.label}>
        <div className={classes.grow} data-info={info}>
          <ScrubNumber
            aria-label={ariaLabel}
            value={numeric}
            step={control.step}
            defaultValue={fallback}
            suffix={control.suffix}
            disabled={disabled}
            onChange={(value) =>
              setParam(control.key, value, `${objectId}:mod:${modifierId}:${control.key}`)
            }
          />
        </div>
      </Row>
    );
  }

  if (control.kind === 'choice') {
    const current = effectiveControlValue(control, params, defaults) as string;
    const selectedLabel = control.options.find((option) => option.value === current)?.label ?? '';
    return (
      <Row name={control.label}>
        <div className={classes.grow} data-info={info}>
          <Select
            className={classes.grow}
            aria-label={ariaLabel}
            allowDeselect={false}
            disabled={disabled}
            data={control.options.map((option) => ({ value: option.value, label: option.label }))}
            value={current}
            searchValue={selectedLabel}
            onChange={(value) => value !== null && setParam(control.key, value)}
            comboboxProps={{ transitionProps: { duration: 0 } }}
          />
        </div>
      </Row>
    );
  }

  if (control.kind === 'toggle') {
    const checked = effectiveControlValue(control, params, defaults) as boolean;
    return (
      <Row name={control.label}>
        <div data-info={info}>
          <Switch
            aria-label={ariaLabel}
            checked={checked}
            disabled={disabled}
            onChange={(event) => setParam(control.key, event.currentTarget.checked)}
          />
        </div>
      </Row>
    );
  }

  const current = effectiveControlValue(control, params, defaults) as string;
  return (
    <Row name={control.label}>
      <div className={classes.grow} data-info={info}>
        <CommitField
          ariaLabel={ariaLabel}
          value={current}
          disabled={disabled}
          onCommit={(text) => setParam(control.key, text.trim())}
        />
      </div>
    </Row>
  );
}
