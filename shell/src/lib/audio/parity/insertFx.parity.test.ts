// GOVERNANCE-2 breakage test: one case per (field, break) in arcs/governance/old/BREAKAGE.governance.md ("Insert FX slots").
import { describe, expect, it } from 'vitest';
import { createInsertFxSlot, validateInsertFxList } from '../audioSchema';
import {
  defaultInsertFxParams,
  getInsertFxDescriptor,
  INSERT_FX_TYPES,
  type InsertFxTypeId,
} from '../insertFxRegistry';

// Normalized paths the validator accepts today although the value is broken. GOVERNANCE-2: this
// list may shrink, never grow (BACKLOG "Validator tightening").
const KNOWN_UNCHECKED = ['params.<missing key>'] as const;

const isUnchecked = (path: string): boolean =>
  (KNOWN_UNCHECKED as readonly string[]).includes(path);

const MISSING = Symbol('missing');

interface BreakCase {
  name: string;
  path: string;
  list: unknown;
}

function fixture(type: InsertFxTypeId): Record<string, unknown> {
  return { ...createInsertFxSlot('slot-1', type), mix: 0.5 };
}

function slotCase(
  type: InsertFxTypeId,
  field: string,
  label: string,
  value: unknown,
  path: string = field
): BreakCase {
  const slot = structuredClone(fixture(type));
  if (value === MISSING) {
    delete slot[field];
  } else {
    slot[field] = value;
  }
  return { name: `${type}.${field} = ${label} → reject`, path, list: [slot] };
}

function paramCase(type: InsertFxTypeId, key: string, label: string, value: unknown): BreakCase {
  const slot = structuredClone(fixture(type));
  const params = slot.params as Record<string, unknown>;
  if (value === MISSING) {
    delete params[key];
    return {
      name: `${type}.params.${key} = missing → accepted`,
      path: 'params.<missing key>',
      list: [slot],
    };
  }
  params[key] = value;
  return { name: `${type}.params.${key} = ${label} → reject`, path: `params.<key>`, list: [slot] };
}

const CASES: BreakCase[] = [];
for (const type of INSERT_FX_TYPES) {
  CASES.push(
    slotCase(type, 'id', 'missing', MISSING),
    slotCase(type, 'id', '42', 42),
    slotCase(type, 'id', "''", ''),
    slotCase(type, 'type', 'missing', MISSING),
    slotCase(type, 'type', '42', 42),
    slotCase(type, 'type', "'nope'", 'nope'),
    slotCase(type, 'enabled', 'missing', MISSING),
    slotCase(type, 'enabled', "'true'", 'true'),
    slotCase(type, 'params', 'missing', MISSING),
    slotCase(type, 'params', "'x'", 'x'),
    slotCase(type, 'params', '[]', []),
    slotCase(type, 'mix', "'0.5'", '0.5'),
    slotCase(type, 'mix', '-0.1', -0.1),
    slotCase(type, 'mix', '1.1', 1.1)
  );
  for (const spec of getInsertFxDescriptor(type).params) {
    CASES.push(
      paramCase(type, spec.key, "'1'", '1'),
      paramCase(type, spec.key, 'NaN', NaN),
      paramCase(type, spec.key, 'Infinity', Infinity),
      paramCase(type, spec.key, 'missing', MISSING)
    );
  }
}

const validSlot = fixture(INSERT_FX_TYPES[0]);
CASES.push(
  { name: "list = 'x' → reject", path: 'list', list: 'x' },
  { name: "list = ['x'] → reject", path: 'list.slot', list: ['x'] },
  {
    name: 'list with duplicate slot id → reject',
    path: 'list.id',
    list: [validSlot, structuredClone(validSlot)],
  }
);

describe('insert FX breakage (validateInsertFxList)', () => {
  it('accepts a valid fixture for every registry type', () => {
    for (const type of INSERT_FX_TYPES) {
      expect(validateInsertFxList([fixture(type)])).toBeNull();
    }
  });

  it('treats an undefined list as optional', () => {
    expect(validateInsertFxList(undefined)).toBeNull();
  });

  it.each(CASES.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    expect(validateInsertFxList(c.list) === null).toBe(isUnchecked(c.path));
  });

  it('accepts exactly the paths in KNOWN_UNCHECKED', () => {
    const accepted = new Set(
      CASES.filter((c) => validateInsertFxList(c.list) === null).map((c) => c.path)
    );
    expect([...accepted].sort()).toEqual([...KNOWN_UNCHECKED].sort());
  });
});

describe('insert FX descriptors are self-consistent', () => {
  it.each(INSERT_FX_TYPES.map((type) => [type] as const))('%s', (type) => {
    const descriptor = getInsertFxDescriptor(type);
    for (const spec of descriptor.params) {
      expect(spec.min).toBeLessThan(spec.max);
      expect(spec.default).toBeGreaterThanOrEqual(spec.min);
      expect(spec.default).toBeLessThanOrEqual(spec.max);
    }
    expect(Object.keys(defaultInsertFxParams(type)).sort()).toEqual(
      descriptor.params.map((p) => p.key).sort()
    );
  });
});
