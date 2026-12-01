import { describe, expect, it } from 'vitest';
import { computeWavSizes, encodeWavPcm, encodeWavPcmReport } from './wavEncoder';

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}

describe('wavEncoder (16-bit & 24-bit PCM)', () => {
  it('writes valid 16-bit stereo RIFF/WAVE header and exact PCM samples without dither', () => {
    const left = new Float32Array([0, 0.5, -0.5, 1.0, -1.0]);
    const right = new Float32Array([0, -0.25, 0.25, -1.0, 1.0]);
    const buf = encodeWavPcm([left, right], 44100, 16, { dither: false });
    const view = new DataView(buf);

    expect(buf.byteLength).toBe(44 + 5 * 2 * 2);
    expect(readAscii(view, 0, 4)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(36 + 20);
    expect(readAscii(view, 8, 4)).toBe('WAVE');
    expect(readAscii(view, 12, 4)).toBe('fmt ');
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(2); // stereo
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint16(34, true)).toBe(16);
    expect(readAscii(view, 36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(20);

    // Frame 1: L=+0.5, R=-0.25
    expect(view.getInt16(44 + 4, true)).toBe(Math.round(0.5 * 32767));
    expect(view.getInt16(44 + 6, true)).toBe(Math.round(-0.25 * 32767));
  });

  it('writes valid 24-bit stereo PCM and normalizes to -0.5 dBFS when requested', () => {
    const left = new Float32Array([0, 0.25, -0.25]);
    const right = new Float32Array([0, 0.125, -0.125]);
    const buf = encodeWavPcm([left, right], 48000, 24, { normalize: true, targetPeakDb: -0.5 });
    const view = new DataView(buf);

    expect(buf.byteLength).toBe(68 + 3 * 2 * 3);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint16(34, true)).toBe(24);

    // Read signed 24-bit sample for frame 1 left (peak sample)
    const b0 = view.getUint8(68 + 6);
    const b1 = view.getUint8(68 + 7);
    const b2 = view.getUint8(68 + 8);
    let sample24 = b0 | (b1 << 8) | (b2 << 16);
    if (sample24 & 0x800000) {
      sample24 -= 0x1000000;
    }
    const expectedNorm = 10 ** (-0.5 / 20);
    expect(sample24 / 8388607).toBeCloseTo(expectedNorm, 4);
  });

  it('keeps 16-bit stereo output byte-identical to the pre-change encoder (format 1, 44-byte header)', () => {
    const l = new Float32Array([0, 0.5, -0.5, 1.2, -1.0, 0.1234, -0.77]);
    const r = new Float32Array([0, -0.25, 0.25, -1.0, 1.0, 0.9, 0.001]);
    // Captured from the encoder before the EXTENSIBLE/pad/guard change.
    const dithered = [
      82, 73, 70, 70, 64, 0, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0, 1, 0, 2, 0, 68,
      172, 0, 0, 16, 177, 2, 0, 4, 0, 16, 0, 100, 97, 116, 97, 28, 0, 0, 0, 1, 0, 255, 255, 255, 63,
      0, 224, 1, 192, 255, 31, 255, 127, 1, 128, 1, 128, 255, 127, 203, 15, 50, 115, 114, 157, 34,
      0,
    ];
    const plain = [
      82, 73, 70, 70, 64, 0, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0, 1, 0, 2, 0, 68,
      172, 0, 0, 16, 177, 2, 0, 4, 0, 16, 0, 100, 97, 116, 97, 28, 0, 0, 0, 0, 0, 0, 0, 0, 64, 0,
      224, 1, 192, 0, 32, 255, 127, 1, 128, 1, 128, 255, 127, 203, 15, 50, 115, 113, 157, 33, 0,
    ];
    expect(Array.from(new Uint8Array(encodeWavPcm([l, r], 44100, 16)))).toEqual(dithered);
    expect(Array.from(new Uint8Array(encodeWavPcm([l, r], 44100, 16, { dither: false })))).toEqual(
      plain
    );
  });

  it('writes byteRate and blockAlign for 16-bit stereo', () => {
    const view = new DataView(encodeWavPcm([new Float32Array(2), new Float32Array(2)], 44100, 16));
    expect(view.getUint32(28, true)).toBe(44100 * 4);
    expect(view.getUint16(32, true)).toBe(4);
  });

  it('writes WAVE_FORMAT_EXTENSIBLE for 24-bit stereo', () => {
    const buf = encodeWavPcm([new Float32Array(3), new Float32Array(3)], 48000, 24);
    const view = new DataView(buf);
    expect(buf.byteLength).toBe(68 + 18);
    expect(view.getUint32(4, true)).toBe(buf.byteLength - 8);
    expect(view.getUint32(16, true)).toBe(40);
    expect(view.getUint16(20, true)).toBe(0xfffe);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(28, true)).toBe(48000 * 6);
    expect(view.getUint16(32, true)).toBe(6);
    expect(view.getUint16(34, true)).toBe(24);
    expect(view.getUint16(36, true)).toBe(22);
    expect(view.getUint16(38, true)).toBe(24);
    expect(view.getUint32(40, true)).toBe(0x3);
    const guid = Array.from(new Uint8Array(buf, 44, 16));
    expect(guid).toEqual([1, 0, 0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71]);
    expect(readAscii(view, 60, 4)).toBe('data');
    expect(view.getUint32(64, true)).toBe(18);
  });

  it('writes EXTENSIBLE for 16-bit with more than 2 channels', () => {
    const chans = [0, 1, 2, 3, 4, 5].map(() => new Float32Array(2));
    const buf = encodeWavPcm(chans, 44100, 16);
    const view = new DataView(buf);
    expect(view.getUint16(20, true)).toBe(0xfffe);
    expect(view.getUint16(22, true)).toBe(6);
    expect(view.getUint16(38, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(0x3f);
    expect(view.getUint16(32, true)).toBe(12);
    expect(buf.byteLength).toBe(68 + 24);
  });

  it('keeps 16-bit mono as format 1', () => {
    const view = new DataView(encodeWavPcm([new Float32Array(3)], 44100, 16));
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint32(16, true)).toBe(16);
  });

  it('packs negative 24-bit samples as twos complement', () => {
    const tiny = -1 / 2 ** 23;
    const buf = encodeWavPcm([new Float32Array([-1, tiny])], 48000, 24);
    const bytes = new Uint8Array(buf, 68, 6);
    expect(Array.from(bytes.slice(0, 3))).toEqual([0x01, 0x00, 0x80]); // -8388607 = 0x800001
    expect(Array.from(bytes.slice(3, 6))).toEqual([0xff, 0xff, 0xff]); // -1 = 0xFFFFFF
  });

  it('adds a pad byte after odd-sized data, counted in the RIFF size but not the data size', () => {
    const buf = encodeWavPcm([new Float32Array(3)], 48000, 24); // 9 data bytes
    const view = new DataView(buf);
    expect(view.getUint32(64, true)).toBe(9);
    expect(buf.byteLength).toBe(68 + 9 + 1);
    expect(view.getUint32(4, true)).toBe(buf.byteLength - 8);
    expect(view.getUint8(buf.byteLength - 1)).toBe(0);
  });

  it('refuses files over 4 GB by size math before allocating', () => {
    expect(computeWavSizes(1000, 2, 24).totalBytes).toBe(68 + 6000);
    const fake = { length: 2 ** 31 } as unknown as Float32Array;
    expect(() => encodeWavPcmReport([fake], 48000, 24)).toThrow(/4 GB/);
  });

  it('counts clipped samples with Normalize off and reports the input peak', () => {
    const l = new Float32Array([0.5, 1.5, -2, 1]);
    const r = new Float32Array([0, 0.9, -1.0001, 0.2]);
    const report = encodeWavPcmReport([l, r], 48000, 24, { normalize: false });
    expect(report.clippedSamples).toBe(3);
    expect(report.peak).toBeCloseTo(2, 6);
    const view = new DataView(report.buffer);
    expect(view.getUint8(68 + 6 + 2)).toBe(0x7f); // 1.5 clamps to full scale
  });

  it('reports zero clipped samples when Normalize is on', () => {
    const l = new Float32Array([0.5, 1.5, -2, 1]);
    const report = encodeWavPcmReport([l], 48000, 16, { normalize: true });
    expect(report.clippedSamples).toBe(0);
    expect(report.peak).toBeCloseTo(2, 6);
  });

  it('dithers 16-bit by default and never 24-bit', () => {
    const quiet = new Float32Array(64).fill(0.1);
    const a16 = new Uint8Array(encodeWavPcm([quiet], 44100, 16, { dither: false }));
    const b16 = new Uint8Array(encodeWavPcm([quiet], 44100, 16));
    expect(Array.from(b16)).not.toEqual(Array.from(a16));
    const a24 = new Uint8Array(encodeWavPcm([quiet], 44100, 24, { dither: false }));
    const b24 = new Uint8Array(encodeWavPcm([quiet], 44100, 24, { dither: true }));
    expect(Array.from(b24)).toEqual(Array.from(a24));
  });
});
