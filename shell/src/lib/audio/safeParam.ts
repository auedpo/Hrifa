export interface SafeRampOptions {
  rampSeconds?: number;
  atAudioTime?: number;
  min?: number;
  max?: number;
  fallback?: number;
  onError?: (error: unknown) => void;
}

interface ParamLike {
  value?: number;
  units?: string;
  convert?: boolean;
  minValue?: number;
  maxValue?: number;
  rampTo?: (value: number, time: number) => void;
  linearRampTo?: (value: number, time: number) => void;
  setRampPoint?: (time?: number) => void;
  setValueAtTime?: (value: number, time: number) => void;
  linearRampToValueAtTime?: (value: number, time: number) => void;
}

/**
 * Clamps `value` to `[min, max]`, returning `fallback` (clamped) if non-finite.
 */
export function clampAudioNumber(
  value: number,
  min: number,
  max: number,
  fallback: number
): number {
  const safeFallback = Number.isFinite(fallback) ? Math.max(min, Math.min(max, fallback)) : min;
  if (!Number.isFinite(value)) {
    return safeFallback;
  }
  return Math.max(min, Math.min(max, value));
}

function resolveBounds(p: ParamLike, options?: SafeRampOptions): { min: number; max: number } {
  const optMin = options?.min;
  const optMax = options?.max;
  const paramMin =
    typeof p.minValue === 'number' && Number.isFinite(p.minValue) ? p.minValue : -Infinity;
  const paramMax =
    typeof p.maxValue === 'number' && Number.isFinite(p.maxValue) ? p.maxValue : Infinity;
  const min = optMin !== undefined ? Math.max(optMin, paramMin) : paramMin;
  const max = optMax !== undefined ? Math.min(optMax, paramMax) : paramMax;
  return min <= max ? { min, max } : { min: optMin ?? paramMin, max: optMax ?? paramMax };
}

/**
 * Safe WebAudio/Tone parameter writer and ramper (`W-102`).
 * - Clamps to finite spec bounds before calling native/Tone methods.
 * - Avoids Tone `Param.rampTo()` when `units === 'decibels'` or `value <= 0` so negative dB
 *   targets (e.g. `Compressor.threshold`) never trigger Web Audio `exponentialRampToValueAtTime`
 *   `RangeError`s.
 * - Anchors scheduled `atAudioTime` ramps with `setRampPoint` / `setValueAtTime` before calling
 *   `linearRampToValueAtTime`.
 */
export function safeRampParam(param: unknown, value: number, options?: SafeRampOptions): boolean {
  if (typeof param === 'number' || param === null || param === undefined) {
    return false;
  }
  const p = param as ParamLike;
  if (typeof p !== 'object') {
    return false;
  }

  const { min, max } = resolveBounds(p, options);
  const fallback =
    options?.fallback ?? (typeof p.value === 'number' && Number.isFinite(p.value) ? p.value : 0);
  const clamped = clampAudioNumber(value, min, max, fallback);
  if (!Number.isFinite(clamped)) {
    return false;
  }

  const rampSeconds =
    options?.rampSeconds !== undefined && Number.isFinite(options.rampSeconds)
      ? Math.max(0, options.rampSeconds)
      : 0.008;
  const atAudioTime = options?.atAudioTime;

  try {
    if (atAudioTime !== undefined && Number.isFinite(atAudioTime)) {
      if (typeof p.linearRampToValueAtTime === 'function') {
        if (typeof p.setRampPoint === 'function') {
          p.setRampPoint(Math.max(0, atAudioTime - rampSeconds));
        } else if (typeof p.setValueAtTime === 'function') {
          const anchorVal =
            typeof p.value === 'number' && Number.isFinite(p.value)
              ? clampAudioNumber(p.value, min, max, clamped)
              : clamped;
          p.setValueAtTime(anchorVal, Math.max(0, atAudioTime - rampSeconds));
        }
        p.linearRampToValueAtTime(clamped, atAudioTime);
        return true;
      }
      if (typeof p.setValueAtTime === 'function') {
        p.setValueAtTime(clamped, atAudioTime);
        return true;
      }
    }

    if (rampSeconds > 0) {
      if (typeof p.linearRampTo === 'function') {
        p.linearRampTo(clamped, rampSeconds);
        return true;
      }
      const canUseToneRampTo =
        typeof p.rampTo === 'function' &&
        clamped > 0 &&
        p.units !== 'decibels' &&
        p.units !== 'bpm' &&
        p.units !== 'frequency';
      if (canUseToneRampTo && p.rampTo) {
        p.rampTo(clamped, rampSeconds);
        return true;
      }
      if (
        typeof p.linearRampToValueAtTime === 'function' &&
        typeof p.setValueAtTime === 'function'
      ) {
        p.linearRampToValueAtTime(clamped, rampSeconds);
        return true;
      }
    }

    if ('value' in p) {
      p.value = clamped;
      return true;
    }
    if (typeof p.setValueAtTime === 'function') {
      p.setValueAtTime(clamped, 0);
      return true;
    }
    return false;
  } catch (error) {
    options?.onError?.(error);
    return false;
  }
}
