import { describe, expect, it } from 'vitest';
import { encodeWavPcm } from './wavEncoder';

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

    expect(buf.byteLength).toBe(44 + 3 * 2 * 3);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint16(34, true)).toBe(24);

    // Read signed 24-bit sample for frame 1 left (peak sample)
    const b0 = view.getUint8(44 + 6);
    const b1 = view.getUint8(44 + 7);
    const b2 = view.getUint8(44 + 8);
    let sample24 = b0 | (b1 << 8) | (b2 << 16);
    if (sample24 & 0x800000) {
      sample24 -= 0x1000000;
    }
    const expectedNorm = 10 ** (-0.5 / 20);
    expect(sample24 / 8388607).toBeCloseTo(expectedNorm, 4);
  });
});
