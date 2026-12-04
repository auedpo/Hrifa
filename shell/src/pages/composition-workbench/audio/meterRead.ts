import type { Meter } from 'tone';

const meterReadCache = new WeakMap<Meter, { atMs: number; value: [number, number] }>();
const METER_CACHE_MS = 8;

/**
 * Configures a real Tone.js `Meter` with a 1024-sample (~21.3 ms at 48 kHz) analysis window and
 * 0.85 smoothing so low-frequency bass cycles do not cause 5 ms waveform phase jitter.
 */
export function configureLiveToneMeter(meter: Meter): void {
  const internal = meter as unknown as {
    smoothing?: number;
    _analyser?: { size?: number };
  };
  if (internal._analyser && typeof internal._analyser.size === 'number') {
    internal._analyser.size = 1024;
    internal.smoothing = 0.85;
  }
}

function parseMeterRaw(raw: number | number[]): [number, number] {
  if (Array.isArray(raw)) {
    const l = raw.length > 0 && Number.isFinite(raw[0]) ? raw[0] : Number.NEGATIVE_INFINITY;
    const rSrc = raw.length > 1 ? raw[1] : raw[0];
    const r = Number.isFinite(rSrc) ? rSrc : Number.NEGATIVE_INFINITY;
    return [l, r];
  }
  const scalar = Number.isFinite(raw) ? raw : Number.NEGATIVE_INFINITY;
  return [scalar, scalar];
}

/**
 * Reads `[leftDb, rightDb]` from a Tone.js `Meter`, caching real-analyser reads per animation frame
 * (~8 ms) so Arranger and Mixer views polling the same bus do not double-step Tone's internal decay.
 */
export function readMeterStereoDb(meter: Meter | undefined): [number, number] {
  if (!meter || typeof meter.getValue !== 'function') {
    return [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  }
  const hasRealAnalyser =
    typeof (meter as unknown as { _analyser?: unknown })._analyser !== 'undefined';
  if (hasRealAnalyser) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const cached = meterReadCache.get(meter);
    if (cached && now - cached.atMs < METER_CACHE_MS) {
      return cached.value;
    }
    const val = parseMeterRaw(meter.getValue() as number | number[]);
    meterReadCache.set(meter, { atMs: now, value: val });
    return val;
  }
  return parseMeterRaw(meter.getValue() as number | number[]);
}

export function readMeterDb(meter: Meter | undefined): number {
  const [l, r] = readMeterStereoDb(meter);
  return Math.max(l, r);
}
