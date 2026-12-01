// GOVERNANCE-2 breakage test: one case per (field, break) in arcs/governance/old/BREAKAGE.governance.md.
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { validateSynthPatch } from '../audioSchema';
import { SYNTH_FIXTURES } from './synthFixtures';

// Paths the validator accepts today although the value is broken. GOVERNANCE-2: this list may
// shrink, never grow (BACKLOG "Validator tightening").
const KNOWN_UNCHECKED = ['sampler.baseUrl', 'sampler.envelope'] as const;

type FieldType = 'number' | 'string' | 'enum' | 'array' | 'object';
interface Field {
  name: string;
  type: FieldType;
  optional?: boolean;
  extras?: unknown[];
}

const num = (name: string, extras?: unknown[]): Field => ({ name, type: 'number', extras });
const opt = (field: Field): Field => ({ ...field, optional: true });
const str = (name: string, extras?: unknown[]): Field => ({ name, type: 'string', extras });
const oneOf = (name: string, extras: unknown[]): Field => ({ name, type: 'enum', extras });
const env: Field = { name: 'envelope', type: 'object' };

const BAD_WAVE = ['noise'];
const FIELDS: Record<keyof typeof SYNTH_FIXTURES, Field[]> = {
  preset: [str('instrumentId', [''])],
  subtractive: [
    oneOf('oscillator', ['noise']),
    num('detuneCents'),
    num('subLevel'),
    num('filterCutoffHz', [0]),
    num('filterQ'),
    oneOf('filterType', ['notch']),
    env,
  ],
  fm: [
    num('harmonicity', [0]),
    num('modulationIndex'),
    oneOf('carrierType', BAD_WAVE),
    oneOf('modulatorType', BAD_WAVE),
    env,
  ],
  am: [
    num('harmonicity', [0]),
    oneOf('carrierType', BAD_WAVE),
    oneOf('modulatorType', BAD_WAVE),
    env,
  ],
  pluck: [num('attackNoise'), num('dampeningHz'), num('resonance')],
  additive: [{ name: 'partials', type: 'array', extras: [[], ['1'], [NaN]] }, env],
  sampler: [
    { name: 'sampleUrls', type: 'object', extras: [{ C4: 42 }] },
    opt(str('baseUrl')),
    opt({ name: 'envelope', type: 'object' }),
  ],
  modal: [
    {
      name: 'ratios',
      type: 'array',
      extras: [[], Array.from({ length: 25 }, () => 1), [0], [-1], [NaN], ['1']],
    },
    num('decaySec', [0]),
    num('damping'),
    num('strikeHardness'),
    num('inharmonicity'),
    opt(oneOf('exciter', ['pluck'])),
    opt(num('noiseTone')),
    opt(num('attackSec')),
    opt(num('bodyResonance')),
  ],
  waveguide: [
    num('pluckPosition'),
    num('damping'),
    num('brightness'),
    oneOf('exciter', ['mallet']),
    num('stiffness'),
  ],
  granular: [
    opt(str('sampleId')),
    num('position'),
    num('grainSizeMs'),
    num('density'),
    num('scatter'),
    num('spray'),
    num('reverse'),
  ],
  csound: [str('presetId', ['']), opt(str('orc')), num('k1'), num('k2'), num('k3'), num('k4')],
};

const ENVELOPE_FIELDS: Field[] = [
  num('attack', [-1]),
  num('decay', [-1]),
  num('sustain', [-0.1, 1.5]),
  num('release', [-1]),
];

const WRONG_TYPE: Record<FieldType, unknown> = {
  number: '1',
  string: 42,
  enum: 42,
  array: 'x',
  object: 'x',
};

const MISSING = Symbol('missing');

interface Case {
  name: string;
  path: string;
  kind: keyof typeof SYNTH_FIXTURES;
  keys: string[];
  value: unknown;
}

function show(value: unknown): string {
  if (Array.isArray(value) && value.length > 5) {
    return `${value.length} entries`;
  }
  return inspect(value, { breakLength: Infinity });
}

const cases: Case[] = [];

function addCase(kind: keyof typeof SYNTH_FIXTURES, keys: string[], label: string, value: unknown) {
  const path = [kind, ...keys].join('.');
  cases.push({ name: `${path} ${label}`, path, kind, keys, value });
}

function addField(kind: keyof typeof SYNTH_FIXTURES, parents: string[], field: Field) {
  const keys = [...parents, field.name];
  if (!field.optional) {
    addCase(kind, keys, 'missing', MISSING);
  }
  addCase(kind, keys, `wrongType ${show(WRONG_TYPE[field.type])}`, WRONG_TYPE[field.type]);
  if (field.type === 'number' && !field.optional) {
    addCase(kind, keys, 'NaN', NaN);
  }
  for (const extra of field.extras ?? []) {
    addCase(kind, keys, `= ${show(extra)}`, extra);
  }
}

for (const kind of Object.keys(FIELDS) as (keyof typeof SYNTH_FIXTURES)[]) {
  addCase(kind, ['kind'], '= "nope"', 'nope');
  addCase(kind, ['kind'], 'missing', MISSING);
  addCase(kind, ['kind'], '= 42', 42);
  for (const field of FIELDS[kind]) {
    addField(kind, [], field);
    if (field.name === 'envelope' && !field.optional) {
      for (const inner of ENVELOPE_FIELDS) {
        addField(kind, ['envelope'], inner);
      }
    }
  }
}

function broken(testCase: Case): unknown {
  const patch = structuredClone(SYNTH_FIXTURES[testCase.kind]) as unknown as Record<
    string,
    unknown
  >;
  let target = patch;
  for (const key of testCase.keys.slice(0, -1)) {
    target = target[key] as Record<string, unknown>;
  }
  const last = testCase.keys[testCase.keys.length - 1];
  if (testCase.value === MISSING) {
    delete target[last];
  } else {
    target[last] = testCase.value;
  }
  return patch;
}

function isUnchecked(path: string): boolean {
  return (KNOWN_UNCHECKED as readonly string[]).includes(path);
}

describe('SynthPatch breakage (GOVERNANCE-2)', () => {
  it('every fixture passes validateSynthPatch', () => {
    for (const patch of Object.values(SYNTH_FIXTURES)) {
      expect({ kind: patch.kind, result: validateSynthPatch(patch) }).toEqual({
        kind: patch.kind,
        result: null,
      });
    }
  });

  // A field added to an existing kind (and to its fixture) must get rows in FIELDS.
  it('FIELDS lists every field of every fixture', () => {
    for (const [kind, patch] of Object.entries(SYNTH_FIXTURES)) {
      const listed = FIELDS[kind as keyof typeof SYNTH_FIXTURES].map((f) => f.name).sort();
      const keys = Object.keys(patch)
        .filter((k) => k !== 'kind')
        .sort();
      expect({ kind, keys }).toEqual({ kind, keys: listed });
    }
  });

  it("rejects a patch that is not an object ('x')", () => {
    expect(typeof validateSynthPatch('x')).toBe('string');
  });

  it.each(cases)('$name', (testCase) => {
    const result = validateSynthPatch(broken(testCase));
    expect(result === null).toBe(isUnchecked(testCase.path));
  });

  it('accepts exactly the KNOWN_UNCHECKED paths and nothing else', () => {
    const accepted = new Set(
      cases.filter((c) => validateSynthPatch(broken(c)) === null).map((c) => c.path)
    );
    expect([...accepted].sort()).toEqual([...KNOWN_UNCHECKED].sort());
  });
});
