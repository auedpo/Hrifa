/**
 * Pure, zero-dependency stereo/multi-channel PCM WAV encoder (`W-119`).
 *
 * Produces standard RIFF/WAVE little-endian linear PCM buffers at 16-bit or 24-bit depth,
 * with optional peak normalization (default -0.5 dBFS headroom) and optional TPDF dither
 * for 16-bit output. React-free and DOM-free so it compiles under `tsconfig.lib.json`.
 */

export type WavBitDepth = 16 | 24;

export interface EncodeWavOptions {
  /** Normalize peak amplitude to `targetPeakDb` (default `-0.5 dBFS`) when non-silent. */
  normalize?: boolean;
  /** Peak ceiling in dBFS when `normalize` is true (default `-0.5`). */
  targetPeakDb?: number;
  /** Apply triangular-PDF (TPDF) dither when quantizing to 16-bit PCM (default `true`). */
  dither?: boolean;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i) & 0xff);
  }
}

function clampSample(v: number): number {
  if (!Number.isFinite(v)) {
    return 0;
  }
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

/**
 * Encodes planar floating-point audio channels (`-1..+1`) into a standard RIFF/WAVE PCM `ArrayBuffer`.
 */
export function encodeWavPcm(
  channels: readonly Float32Array[],
  sampleRate: number,
  bitDepth: WavBitDepth = 24,
  options: EncodeWavOptions = {}
): ArrayBuffer {
  const numChannels = Math.max(1, channels.length);
  const frameCount = channels.length > 0 ? channels[0].length : 0;
  const sr = Math.max(8000, Math.round(Number.isFinite(sampleRate) ? sampleRate : 48000));
  const bytesPerSample = bitDepth === 16 ? 2 : 3;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sr * blockAlign;
  const dataBytes = frameCount * blockAlign;
  const totalBytes = 44 + dataBytes;

  let gain = 1;
  if (options.normalize && frameCount > 0) {
    let peak = 0;
    for (let ch = 0; ch < numChannels; ch += 1) {
      const buf = channels[ch];
      for (let i = 0; i < frameCount; i += 1) {
        const a = Math.abs(buf[i]);
        if (Number.isFinite(a) && a > peak) {
          peak = a;
        }
      }
    }
    if (peak > 1e-6) {
      const targetDb = options.targetPeakDb ?? -0.5;
      const targetLinear = 10 ** (Math.min(0, targetDb) / 20);
      gain = targetLinear / peak;
    }
  }

  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);

  // RIFF header
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');

  // fmt chunk (PCM = format 1)
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);

  // data chunk
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);

  const useDither = bitDepth === 16 && (options.dither ?? true);
  let rng = 0x13579bdf >>> 0;
  const nextTriangularLsb = (): number => {
    let x = rng;
    x ^= (x << 13) >>> 0;
    x ^= x >>> 17;
    x ^= (x << 5) >>> 0;
    const u1 = (x >>> 0) / 0xffffffff;
    x ^= (x << 13) >>> 0;
    x ^= x >>> 17;
    x ^= (x << 5) >>> 0;
    rng = x >>> 0;
    const u2 = rng / 0xffffffff;
    return u1 - u2; // [-1, 1] triangular PDF
  };

  let offset = 44;
  if (bitDepth === 16) {
    const scale = 32767;
    for (let i = 0; i < frameCount; i += 1) {
      for (let ch = 0; ch < numChannels; ch += 1) {
        const s = clampSample(channels[ch][i] * gain);
        const dithered = useDither ? s * scale + nextTriangularLsb() : s * scale;
        const int16 = Math.max(-32768, Math.min(32767, Math.round(dithered)));
        view.setInt16(offset, int16, true);
        offset += 2;
      }
    }
  } else {
    const scale = 8388607; // 2^23 - 1
    for (let i = 0; i < frameCount; i += 1) {
      for (let ch = 0; ch < numChannels; ch += 1) {
        const s = clampSample(channels[ch][i] * gain);
        const int24 = Math.max(-8388608, Math.min(8388607, Math.round(s * scale)));
        const u = int24 < 0 ? int24 + 0x1000000 : int24;
        view.setUint8(offset, u & 0xff);
        view.setUint8(offset + 1, (u >>> 8) & 0xff);
        view.setUint8(offset + 2, (u >>> 16) & 0xff);
        offset += 3;
      }
    }
  }

  return buffer;
}
