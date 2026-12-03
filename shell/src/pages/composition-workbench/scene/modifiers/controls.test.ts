import { describe, expect, it } from 'vitest';
import { modifierDefs, type ModifierDef } from './index';

function collectModifierControlViolations(def: ModifierDef): string[] {
  const issues: string[] = [];
  const defaults = def.defaults();
  const defaultKeys = Object.keys(defaults);
  const controlKeys = def.controls.map((control) => control.key);

  // (a) 1:1 correspondence between defaults() keys and controls, with no duplicate keys.
  if (new Set(controlKeys).size !== controlKeys.length) {
    issues.push(`${def.id}: duplicate control keys (${controlKeys.join(', ')})`);
  }
  const sortedControls = [...controlKeys].sort();
  const sortedDefaults = [...defaultKeys].sort();
  if (
    sortedControls.length !== sortedDefaults.length ||
    sortedControls.some((key, index) => key !== sortedDefaults[index])
  ) {
    issues.push(
      `${def.id}: control keys [${sortedControls.join(', ')}] != default keys [${sortedDefaults.join(', ')}]`
    );
  }

  // (b) validateParams(defaults()) is null.
  const defaultsErr = def.validateParams(defaults);
  if (defaultsErr !== null) {
    issues.push(`${def.id}: defaults() failed validateParams: ${defaultsErr}`);
  }

  for (const control of def.controls) {
    // (f) Non-empty label and help on every control.
    if (control.label.trim().length === 0) {
      issues.push(`${def.id}.${control.key}: empty label`);
    }
    if (control.help.trim().length === 0) {
      issues.push(`${def.id}.${control.key}: empty help`);
    }

    const defaultVal = defaults[control.key];

    if (control.kind === 'number') {
      // (c) number: step > 0, default finite and within min..max, and validateParams agrees with bounds.
      if (!Number.isFinite(control.step) || control.step <= 0) {
        issues.push(`${def.id}.${control.key}: step must be > 0`);
      }
      if (typeof defaultVal !== 'number' || !Number.isFinite(defaultVal)) {
        issues.push(`${def.id}.${control.key}: default must be a finite number`);
      } else {
        if (control.min !== undefined) {
          if (!Number.isFinite(control.min)) {
            issues.push(`${def.id}.${control.key}: min must be finite`);
          }
          if (defaultVal < control.min) {
            issues.push(`${def.id}.${control.key}: default ${defaultVal} < min ${control.min}`);
          }
          if (def.validateParams({ ...defaults, [control.key]: control.min }) !== null) {
            issues.push(`${def.id}.${control.key}: validateParams rejected min ${control.min}`);
          }
          if (
            def.validateParams({ ...defaults, [control.key]: control.min - control.step }) === null
          ) {
            issues.push(
              `${def.id}.${control.key}: validateParams accepted min - step (${control.min - control.step})`
            );
          }
        }
        if (control.max !== undefined) {
          if (!Number.isFinite(control.max)) {
            issues.push(`${def.id}.${control.key}: max must be finite`);
          }
          if (control.min !== undefined && control.min > control.max) {
            issues.push(`${def.id}.${control.key}: min ${control.min} > max ${control.max}`);
          }
          if (defaultVal > control.max) {
            issues.push(`${def.id}.${control.key}: default ${defaultVal} > max ${control.max}`);
          }
          if (def.validateParams({ ...defaults, [control.key]: control.max }) !== null) {
            issues.push(`${def.id}.${control.key}: validateParams rejected max ${control.max}`);
          }
          if (
            def.validateParams({ ...defaults, [control.key]: control.max + control.step }) === null
          ) {
            issues.push(
              `${def.id}.${control.key}: validateParams accepted max + step (${control.max + control.step})`
            );
          }
        }
      }
    } else if (control.kind === 'choice') {
      // (d) choice: >= 2 options, non-empty labels/values, default in options, all options valid, unknown rejected.
      if (control.options.length < 2) {
        issues.push(`${def.id}.${control.key}: choice must have at least 2 options`);
      }
      const values = control.options.map((option) => option.value);
      if (new Set(values).size !== values.length) {
        issues.push(`${def.id}.${control.key}: duplicate option values`);
      }
      for (const option of control.options) {
        if (option.value.trim().length === 0 || option.label.trim().length === 0) {
          issues.push(`${def.id}.${control.key}: empty option value or label`);
        }
        if (def.validateParams({ ...defaults, [control.key]: option.value }) !== null) {
          issues.push(`${def.id}.${control.key}: option "${option.value}" failed validateParams`);
        }
      }
      if (typeof defaultVal !== 'string' || !values.includes(defaultVal)) {
        issues.push(`${def.id}.${control.key}: default "${String(defaultVal)}" not in options`);
      }
      if (
        def.validateParams({ ...defaults, [control.key]: '__invalid_choice_option__' }) === null
      ) {
        issues.push(`${def.id}.${control.key}: unknown string accepted by validateParams`);
      }
    } else if (control.kind === 'toggle') {
      if (typeof defaultVal !== 'boolean') {
        issues.push(`${def.id}.${control.key}: toggle default must be boolean`);
      }
      if (def.validateParams({ ...defaults, [control.key]: true }) !== null) {
        issues.push(`${def.id}.${control.key}: toggle true failed validateParams`);
      }
      if (def.validateParams({ ...defaults, [control.key]: false }) !== null) {
        issues.push(`${def.id}.${control.key}: toggle false failed validateParams`);
      }
      if (def.validateParams({ ...defaults, [control.key]: 'invalid' }) === null) {
        issues.push(`${def.id}.${control.key}: non-boolean toggle accepted by validateParams`);
      }
    } else {
      if (typeof defaultVal !== 'string' || defaultVal.trim().length === 0) {
        issues.push(`${def.id}.${control.key}: ratio default must be a non-empty string`);
      }
      if (def.validateParams({ ...defaults, [control.key]: '' }) === null) {
        issues.push(`${def.id}.${control.key}: empty ratio accepted by validateParams`);
      }
    }

    // (e) showWhen: existing choice/toggle key on the same modifier, not self-referential, valid equals value.
    if (control.showWhen !== undefined) {
      const { key: targetKey, equals } = control.showWhen;
      if (targetKey === control.key) {
        issues.push(`${def.id}.${control.key}: self-referential showWhen`);
      }
      const target = def.controls.find((candidate) => candidate.key === targetKey);
      if (!target) {
        issues.push(`${def.id}.${control.key}: missing showWhen target "${targetKey}"`);
      } else if (target.kind === 'toggle') {
        if (typeof equals !== 'boolean') {
          issues.push(`${def.id}.${control.key}: showWhen equals for toggle must be boolean`);
        }
      } else if (target.kind === 'choice') {
        const optionValues = target.options.map((option) => option.value);
        if (typeof equals !== 'string' || !optionValues.includes(equals)) {
          issues.push(
            `${def.id}.${control.key}: showWhen equals "${String(equals)}" not in "${targetKey}" options`
          );
        }
      } else {
        issues.push(
          `${def.id}.${control.key}: showWhen target "${targetKey}" must be choice or toggle`
        );
      }
    }
  }

  return issues;
}

function makeSyntheticBaseDef(): ModifierDef {
  return {
    id: 'synthetic-mod',
    label: 'Synthetic',
    input: 'notes',
    output: 'notes',
    refSlots: [],
    controls: [
      {
        key: 'mode',
        label: 'Mode',
        kind: 'choice',
        options: [
          { value: 'a', label: 'Option A' },
          { value: 'b', label: 'Option B' },
        ],
        help: 'Selects the mode.',
      },
      {
        key: 'enabled',
        label: 'Enabled',
        kind: 'toggle',
        help: 'Toggles the feature.',
      },
      {
        key: 'amount',
        label: 'Amount',
        kind: 'number',
        step: 1,
        min: 1,
        max: 4,
        showWhen: { key: 'mode', equals: 'a' },
        help: 'Amount from 1 to 4.',
      },
    ],
    defaults: () => ({ mode: 'a', enabled: true, amount: 2 }),
    validateParams: (params) => {
      if (params.mode !== 'a' && params.mode !== 'b') {
        return 'Invalid mode.';
      }
      if (typeof params.enabled !== 'boolean') {
        return 'Invalid toggle.';
      }
      const amount = params.amount;
      if (!Number.isInteger(amount) || (amount as number) < 1 || (amount as number) > 4) {
        return 'Invalid amount.';
      }
      return null;
    },
    run: (input) => ({ ok: true, packet: input }),
  };
}

describe('declared modifier controls contract', () => {
  const defs = modifierDefs();

  it('covers all 8 built-in modifiers', () => {
    expect(defs.length).toBeGreaterThanOrEqual(8);
  });

  it.each(defs.map((def) => [def.id, def] as const))(
    '%s satisfies guards (a)-(f) between controls, defaults(), and validateParams',
    (_id, def) => {
      expect(collectModifierControlViolations(def)).toEqual([]);
    }
  );

  it('catches synthetic control/validator mismatches across guards (a)-(f)', () => {
    const valid = makeSyntheticBaseDef();
    expect(collectModifierControlViolations(valid)).toEqual([]);

    // (a) missing control key / repeated key
    expect(
      collectModifierControlViolations({ ...valid, controls: valid.controls.slice(0, 2) })
    ).not.toEqual([]);
    expect(
      collectModifierControlViolations({
        ...valid,
        controls: [...valid.controls, valid.controls[0]],
      })
    ).not.toEqual([]);

    // (b) invalid defaults
    expect(
      collectModifierControlViolations({
        ...valid,
        defaults: () => ({ mode: 'a', enabled: true, amount: 99 }),
      })
    ).not.toEqual([]);

    // (c) number range disagrees with validateParams (min=0 rejected, min-step accepted, max+step accepted)
    expect(
      collectModifierControlViolations({
        ...valid,
        controls: valid.controls.map((c) => (c.key === 'amount' ? { ...c, min: 0 } : c)),
      })
    ).not.toEqual([]);
    expect(
      collectModifierControlViolations({
        ...valid,
        controls: valid.controls.map((c) => (c.key === 'amount' ? { ...c, min: 2 } : c)),
      })
    ).not.toEqual([]);
    expect(
      collectModifierControlViolations({
        ...valid,
        controls: valid.controls.map((c) => (c.key === 'amount' ? { ...c, max: 3 } : c)),
      })
    ).not.toEqual([]);

    // (d) choice option rejected by validateParams
    expect(
      collectModifierControlViolations({
        ...valid,
        controls: valid.controls.map((c) =>
          c.key === 'mode' && c.kind === 'choice'
            ? { ...c, options: [...c.options, { value: 'c', label: 'Option C' }] }
            : c
        ),
      })
    ).not.toEqual([]);

    // (e) self-referential or invalid showWhen target/value
    expect(
      collectModifierControlViolations({
        ...valid,
        controls: valid.controls.map((c) =>
          c.key === 'mode' ? { ...c, showWhen: { key: 'mode', equals: 'a' } } : c
        ),
      })
    ).not.toEqual([]);
    expect(
      collectModifierControlViolations({
        ...valid,
        controls: valid.controls.map((c) =>
          c.key === 'amount' ? { ...c, showWhen: { key: 'mode', equals: 'nonexistent' } } : c
        ),
      })
    ).not.toEqual([]);

    // (f) empty label or help
    expect(
      collectModifierControlViolations({
        ...valid,
        controls: valid.controls.map((c) => (c.key === 'enabled' ? { ...c, help: '   ' } : c)),
      })
    ).not.toEqual([]);
  });
});
