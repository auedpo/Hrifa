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

export interface WavSizes {
  /** Bytes of the fmt chunk body (16 for format 1, 40 for EXTENSIBLE). */
  fmtSize: number;
  /** Bytes before the PCM data (RIFF header, fmt chunk, data chunk header). */
  headerBytes: number;
  dataBytes: number;
  /** 1 when the data size is odd (RIFF chunks are word aligned), else 0. */
  padBytes: number;
  /** Whole file size in bytes. */
  totalBytes: number;
  extensible: boolean;
}

export interface EncodeWavReport {
  buffer: ArrayBuffer;
  /** Samples whose absolute value exceeded full scale before quantization (after normalization). */
  clippedSamples: number;
  /** Largest absolute input sample before normalization. */
  peak: number;
}

/** Largest file a RIFF/WAVE header can describe (32-bit sizes). */
export const WAV_MAX_BYTES = 0xffffffff;

/** Pure size math for a WAV file, so the 4 GB limit can be checked without allocating. */
export function computeWavSizes(
  frameCount: number,
  numChannels: number,
  bitDepth: WavBitDepth
): WavSizes {
  const blockAlign = numChannels * (bitDepth === 16 ? 2 : 3);
  const extensible = bitDepth === 24 || numChannels > 2;
  const fmtSize = extensible ? 40 : 16;
  const headerBytes = 12 + 8 + fmtSize + 8;
  const dataBytes = frameCount * blockAlign;
  const padBytes = dataBytes % 2;
  return {
    fmtSize,
    headerBytes,
    dataBytes,
    padBytes,
    totalBytes: headerBytes + dataBytes + padBytes,
    extensible,
  };
}

function channelMask(numChannels: number): number {
  switch (numChannels) {
    case 1:
      return 0x4;
    case 2:
      return 0x3;
    case 3:
      return 0x7;
    case 4:
      return 0x33;
    case 5:
      return 0x37;
    case 6:
      return 0x3f;
    case 7:
      return 0x13f;
    case 8:
      return 0x63f;
    default:
      return 0;
  }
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
  return encodeWavPcmReport(channels, sampleRate, bitDepth, options).buffer;
}

/**
 * Like `encodeWavPcm`, but also reports how many samples clipped and the input peak.
 * 16-bit mono/stereo use plain format 1; 24-bit and more than 2 channels use WAVE_FORMAT_EXTENSIBLE.
 * Throws before allocating when the file would not fit 32-bit RIFF sizes (over 4 GB).
 */
export function encodeWavPcmReport(
  channels: readonly Float32Array[],
  sampleRate: number,
  bitDepth: WavBitDepth = 24,
  options: EncodeWavOptions = {}
): EncodeWavReport {
  const numChannels = Math.max(1, channels.length);
  const frameCount = channels.length > 0 ? channels[0].length : 0;
  const sr = Math.max(8000, Math.round(Number.isFinite(sampleRate) ? sampleRate : 48000));
  const bytesPerSample = bitDepth === 16 ? 2 : 3;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sr * blockAlign;
  const sizes = computeWavSizes(frameCount, numChannels, bitDepth);
  if (sizes.totalBytes > WAV_MAX_BYTES) {
    throw new Error(
      `WAV export is too large: ${sizes.totalBytes} bytes exceeds the 4 GB WAV limit. Shorten the bounce or lower the bit depth.`
    );
  }
  const { dataBytes, headerBytes, totalBytes, extensible, fmtSize } = sizes;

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

  let gain = 1;
  if (options.normalize && frameCount > 0 && peak > 1e-6) {
    const targetDb = options.targetPeakDb ?? -0.5;
    const targetLinear = 10 ** (Math.min(0, targetDb) / 20);
    gain = targetLinear / peak;
  }

  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);

  // RIFF header (the pad byte counts in the RIFF size, not in the data size)
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, totalBytes - 8, true);
  writeAscii(view, 8, 'WAVE');

  // fmt chunk
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, fmtSize, true);
  view.setUint16(20, extensible ? 0xfffe : 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  if (extensible) {
    view.setUint16(36, 22, true); // cbSize
    view.setUint16(38, bitDepth, true); // valid bits per sample
    view.setUint32(40, channelMask(numChannels), true);
    // KSDATAFORMAT_SUBTYPE_PCM: 00000001-0000-0010-8000-00aa00389b71
    view.setUint32(44, 1, true);
    view.setUint16(48, 0, true);
    view.setUint16(50, 0x10, true);
    const tail = [0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71];
    for (let i = 0; i < tail.length; i += 1) {
      view.setUint8(52 + i, tail[i]);
    }
  }

  // data chunk
  writeAscii(view, headerBytes - 8, 'data');
  view.setUint32(headerBytes - 4, dataBytes, true);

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

  let clippedSamples = 0;
  let offset = headerBytes;
  if (bitDepth === 16) {
    const scale = 32767;
    for (let i = 0; i < frameCount; i += 1) {
      for (let ch = 0; ch < numChannels; ch += 1) {
        const raw = channels[ch][i] * gain;
        if (Math.abs(raw) > 1) {
          clippedSamples += 1;
        }
        const s = clampSample(raw);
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
        const raw = channels[ch][i] * gain;
        if (Math.abs(raw) > 1) {
          clippedSamples += 1;
        }
        const s = clampSample(raw);
        const int24 = Math.max(-8388608, Math.min(8388607, Math.round(s * scale)));
        const u = int24 < 0 ? int24 + 0x1000000 : int24;
        view.setUint8(offset, u & 0xff);
        view.setUint8(offset + 1, (u >>> 8) & 0xff);
        view.setUint8(offset + 2, (u >>> 16) & 0xff);
        offset += 3;
      }
    }
  }

  return { buffer, clippedSamples, peak };
}
