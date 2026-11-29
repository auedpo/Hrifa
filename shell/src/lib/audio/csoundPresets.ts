/**
 * Curated microtonal Csound orchestra (`.orc`) presets (`W-120`).
 *
 * Every preset implements `instr 1` accepting:
 * - `p3`: note duration in seconds (negative for held `noteOn`, released via `i -1.<id>`)
 * - `p4`: exact fundamental frequency in Hz (supporting arbitrary JI / EDO / Sagittal tunings)
 * - `p5`: velocity (`0..1`)
 * - Control channels `k1`..`k4` (`0..1` normalized macros) via `chnget`
 */

export interface CsoundPreset {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly kLabels: readonly [string, string, string, string];
  readonly defaultK: readonly [number, number, number, number];
  readonly orc: string;
}

export const CSOUND_PRESETS: readonly CsoundPreset[] = [
  {
    id: 'wgbow-string',
    label: 'Bowed String (wgbow)',
    description: 'Physical-modeled bowed string with wooden body resonance & vibrato.',
    kLabels: ['Pressure', 'Position', 'Vib Depth', 'Body'],
    defaultK: [0.55, 0.28, 0.2, 0.45],
    orc: `sr = 48000
ksmps = 64
nchnls = 2
0dbfs = 1

instr 1
  iFreq = p4
  iVel  = p5
  kPres chnget "k1"
  kPos  chnget "k2"
  kVib  chnget "k3"
  kBody chnget "k4"

  kP = 1.5 + kPres * 3.5
  kB = 0.04 + kPos * 0.42
  kV = kVib * 0.012
  aEnv madsr 0.08, 0.15, 0.88, 0.32
  aSig wgbow iVel * 0.55, iFreq, kP, kB, 5.2, kV, -1
  aBody1 butterbp aSig, 275, 65
  aBody2 butterbp aSig, 490, 95
  aBody3 butterbp aSig, 2350, 750
  aMix = aSig * (1 - kBody * 0.35) + (aBody1 + aBody2 + aBody3 * 0.6) * kBody * 0.9
  aOut = tanh(aMix * aEnv)
  outs aOut * 0.92, aOut * 0.92
endin`,
  },
  {
    id: 'ji-fm-bell',
    label: 'JI FM Bell (foscili)',
    description: 'Pure-ratio FM bell with velocity-sensitive index decay and stereo shimmer.',
    kLabels: ['Mod Ratio', 'Index', 'Decay', 'Shimmer'],
    defaultK: [0.5, 0.55, 0.6, 0.35],
    orc: `sr = 48000
ksmps = 64
nchnls = 2
0dbfs = 1

instr 1
  iFreq = p4
  iVel  = p5
  kRatN chnget "k1"
  kIdxN chnget "k2"
  kDecN chnget "k3"
  kShmN chnget "k4"

  iModRat = 1.0 + int(i(kRatN) * 6.99) * 0.5
  iDec = 0.3 + i(kDecN) * 3.2
  aAmp madsr 0.004, iDec, 0.08, 0.45
  kIdx = (0.5 + kIdxN * 7.5) * iVel * aAmp
  aL foscili iVel * 0.45 * aAmp, iFreq, 1, iModRat, kIdx, -1
  aR foscili iVel * 0.45 * aAmp, iFreq * (1 + kShmN * 0.003), 1, iModRat, kIdx, -1
  outs tanh(aL), tanh(aR)
endin`,
  },
  {
    id: 'ladder-pad',
    label: 'Analog Ladder Pad (moogladder)',
    description: 'Detuned dual sawtooth pad through a warm 24 dB/oct Moog ladder filter.',
    kLabels: ['Cutoff', 'Resonance', 'Detune', 'Attack'],
    defaultK: [0.45, 0.35, 0.3, 0.35],
    orc: `sr = 48000
ksmps = 64
nchnls = 2
0dbfs = 1

instr 1
  iFreq = p4
  iVel  = p5
  kCutN chnget "k1"
  kResN chnget "k2"
  kDetN chnget "k3"
  kAtkN chnget "k4"

  iAtk = 0.015 + i(kAtkN) * 0.85
  aEnv madsr iAtk, 0.4, 0.72, 0.65
  kDet = 1.0 + kDetN * 0.008
  a1 vco2 iVel * 0.32, iFreq * kDet, 0
  a2 vco2 iVel * 0.32, iFreq / kDet, 0
  kCut = 140 * (64 ^ kCutN)
  kRes = kResN * 0.88
  aL moogladder a1 + a2 * 0.6, kCut, kRes
  aR moogladder a2 + a1 * 0.6, kCut * 1.03, kRes
  outs tanh(aL * aEnv), tanh(aR * aEnv)
endin`,
  },
  {
    id: 'wgpluck-harp',
    label: 'Plucked Harp (wgpluck2)',
    description: 'Microtonal waveguide plucked string with controllable pluck point & damping.',
    kLabels: ['Pluck Pos', 'Damping', 'Reflect', 'Warmth'],
    defaultK: [0.25, 0.3, 0.4, 0.5],
    orc: `sr = 48000
ksmps = 64
nchnls = 2
0dbfs = 1

instr 1
  iFreq = p4
  iVel  = p5
  kPosN chnget "k1"
  kDmpN chnget "k2"
  kRefN chnget "k3"
  kWrmN chnget "k4"

  iPlk = 0.05 + i(kPosN) * 0.85
  iPick = 0.25
  kRef = 0.1 + kRefN * 0.75
  aEnv madsr 0.002, 0.2, 0.9, 0.35
  aSig wgpluck2 iPlk, iVel * 0.7, iFreq, iPick, kRef
  kTone = 800 + (1 - kDmpN) * 9000
  aFilt tone aSig, kTone
  aOut = tanh((aFilt * (0.6 + kWrmN * 0.4)) * aEnv)
  outs aOut, aOut
endin`,
  },
];

export const DEFAULT_CSOUND_PRESET_ID = CSOUND_PRESETS[0].id;

export function getCsoundPreset(presetId: string | undefined): CsoundPreset {
  return CSOUND_PRESETS.find((p) => p.id === presetId) ?? CSOUND_PRESETS[0];
}
