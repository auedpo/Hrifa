// One valid SynthPatch per kind (GOVERNANCE-2, arcs/governance/old/BREAKAGE.governance.md "Valid fixtures").
// Values are based on defaultPatchForKind in SynthPatchControls.tsx (src/lib may not import
// pages); modal ratios, sampler URLs and csound values are plain literals. Every optional field
// is filled so the breakage test can break it: add a new optional field here too. A new
// SynthPatch kind without a fixture here is a tsc error.
import type { SynthPatch } from '../audioSchema';

const envelope = { attack: 0.015, decay: 0.18, sustain: 0.65, release: 0.35 };

export const SYNTH_FIXTURES: { [K in SynthPatch['kind']]: Extract<SynthPatch, { kind: K }> } = {
  preset: { kind: 'preset', instrumentId: 'sound.tone' },
  subtractive: {
    kind: 'subtractive',
    oscillator: 'sawtooth',
    detuneCents: 0,
    subLevel: 0.25,
    filterCutoffHz: 2400,
    filterQ: 1.5,
    filterType: 'lowpass',
    envelope: { ...envelope },
  },
  fm: {
    kind: 'fm',
    harmonicity: 1.5,
    modulationIndex: 4,
    carrierType: 'sine',
    modulatorType: 'triangle',
    envelope: { ...envelope },
  },
  am: {
    kind: 'am',
    harmonicity: 2,
    carrierType: 'sine',
    modulatorType: 'sine',
    envelope: { ...envelope },
  },
  pluck: { kind: 'pluck', attackNoise: 1, dampeningHz: 4200, resonance: 0.9 },
  additive: { kind: 'additive', partials: [1, 0.5, 0.25, 0.125], envelope: { ...envelope } },
  sampler: {
    kind: 'sampler',
    sampleUrls: { C4: 'C4.mp3' },
    baseUrl: 'https://example.test/samples/',
    envelope: { ...envelope },
  },
  modal: {
    kind: 'modal',
    ratios: [1, 2.76, 5.4, 8.93],
    decaySec: 1.8,
    damping: 0.45,
    strikeHardness: 0.6,
    inharmonicity: 0,
    exciter: 'mallet',
    noiseTone: 0.55,
    attackSec: 0.12,
    bodyResonance: 0.25,
  },
  waveguide: {
    kind: 'waveguide',
    pluckPosition: 0.22,
    damping: 0.35,
    brightness: 0.65,
    exciter: 'pluck',
    stiffness: 0.15,
  },
  granular: {
    kind: 'granular',
    sampleId: 'fixture-sample',
    position: 0.35,
    grainSizeMs: 95,
    density: 16,
    scatter: 0.18,
    spray: 0.6,
    reverse: 0.15,
  },
  csound: {
    kind: 'csound',
    presetId: 'fixture',
    orc: 'instr 1\nendin',
    k1: 0.1,
    k2: 0.2,
    k3: 0.3,
    k4: 0.4,
  },
};
