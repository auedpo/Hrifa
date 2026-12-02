import { describe, expect, it } from 'vitest';
import { formatBars, formatTime, parseBars, parseTime } from './transportPosition';

const s = { tempo: 120, meter: '4/4' };
// 4/4: one beat is one quarter; 120 BPM: one quarter is 0.5 s.
const bars = (text: string) => parseBars(text, s);
const time = (text: string) => parseTime(text, s);

describe('formatting', () => {
  it('shows bar 1 and zero time at quarter 0', () => {
    expect(formatBars(0, s)).toBe('1.1.0');
    expect(formatTime(0, s)).toBe('00:00:000');
  });
  it('shows 1.3.480 and 00:01:250', () => {
    expect(formatBars(2.5, s)).toBe('1.3.480');
    expect(formatTime(2.5, s)).toBe('00:01:250');
  });
  it('counts the beat of the meter (6/8: eighth-note beats)', () => {
    expect(formatBars(1.5, { ...s, meter: '6/8' })).toBe('1.4.0');
  });
  it('grows minutes to 3 digits from 100 minutes', () => {
    expect(formatTime(100 * 120, s)).toBe('100:00:000');
    expect(formatTime(99 * 120, s)).toBe('99:00:000');
  });
  it('rounds at the edges: never tick 960, never 1000 ms, never negative (M8 review)', () => {
    expect(formatBars(0.9999999, s)).toBe('1.2.0');
    expect(formatBars(3.9999999, s)).toBe('2.1.0');
    expect(formatTime(1.9999999, s)).toBe('00:01:000');
    expect(formatTime(119.9999999, s)).toBe('01:00:000');
    expect(formatBars(-2, s)).toBe('1.1.0');
    expect(formatTime(-2, s)).toBe('00:00:000');
  });
});

describe('M8 parsing table, bar readout', () => {
  it('3 -> 3.1.0', () => expect(bars('3')).toBe(8));
  it('3.2 -> 3.2.0', () => expect(bars('3.2')).toBe(9));
  it('3.2.240 -> 3.2.240', () => expect(bars('3.2.240')).toBe(9.25));
  it('3.5 with 4 beats carries to 4.1.0', () => expect(bars('3.5')).toBe(12));
  it('0 and -1 are refused', () => {
    expect(bars('0')).toBeNull();
    expect(bars('-1')).toBeNull();
  });
  it('letters and empty are refused', () => {
    expect(bars('abc')).toBeNull();
    expect(bars('')).toBeNull();
  });
});

describe('M8 parsing table, time readout', () => {
  it('90 is seconds -> 01:30:000', () => expect(formatTime(time('90') ?? -1, s)).toBe('01:30:000'));
  it('1:30 -> 01:30:000', () => expect(formatTime(time('1:30') ?? -1, s)).toBe('01:30:000'));
  it('1:30:250 -> 01:30:250', () =>
    expect(formatTime(time('1:30:250') ?? -1, s)).toBe('01:30:250'));
  it('1:30:5 is 5 ms', () => expect(formatTime(time('1:30:5') ?? -1, s)).toBe('01:30:005'));
  it('1:30.25 is decimal seconds', () =>
    expect(formatTime(time('1:30.25') ?? -1, s)).toBe('01:30:250'));
  it('letters and empty are refused', () => {
    expect(time('x')).toBeNull();
    expect(time('')).toBeNull();
  });
});

describe('round trips', () => {
  it('bars format then parse returns the same tick', () => {
    for (const meter of ['4/4', '6/8', '7/8', '3/4']) {
      for (const q of [0, 0.3125, 2.5, 17.77, 123.456]) {
        const st = { tempo: 97, meter };
        const text = formatBars(q, st);
        const back = parseBars(text, st);
        expect(back).not.toBeNull();
        expect(formatBars(back ?? 0, st)).toBe(text);
      }
    }
  });
  it('time format then parse returns the same millisecond', () => {
    for (const q of [0, 0.3, 2.5, 17.77, 5000.123]) {
      const st = { tempo: 97, meter: '4/4' };
      const text = formatTime(q, st);
      const back = parseTime(text, st);
      expect(formatTime(back ?? 0, st)).toBe(text);
    }
  });
});

describe('M12 carry and subdivision', () => {
  const sub = { tempo: 120, meter: '4/4', format: 'subdivision' as const };
  const ticks = { tempo: 120, meter: '4/4', format: 'ticks' as const };

  it('typed beats and ticks carry', () => {
    expect(parseBars('1.5', ticks)).toBe(4);
    expect(parseBars('1.9', ticks)).toBe(8);
    expect(parseBars('2.4.960', ticks)).toBe(8);
    expect(parseBars('1.7', { ...ticks, meter: '6/8' })).toBe(3);
  });
  it('bar and beat 0 are refused in both formats', () => {
    expect(parseBars('1.0', ticks)).toBeNull();
    expect(parseBars('1.0.1', sub)).toBeNull();
    expect(parseBars('1.1.0', sub)).toBeNull();
    expect(parseBars('0.1.1.0', sub)).toBeNull();
    expect(parseBars('1.-1', sub)).toBeNull();
    expect(parseBars('a', sub)).toBeNull();
    expect(parseBars('', sub)).toBeNull();
  });
  it('formats bar.beat.sub.percent', () => {
    expect(formatBars(0, sub)).toBe('1.1.1.00');
    // beat 2, third sixteenth (2/4 of a beat), 47% to the fourth: 1 + 2/4 + 0.47/4 quarters.
    expect(formatBars(1 + 2 / 4 + 0.47 / 4, sub)).toBe('1.2.3.47');
    expect(formatBars(4, sub)).toBe('2.1.1.00');
  });
  it('quintuplets: 4/4,5 has five parts per beat', () => {
    const q = { ...sub, subdivision: 5 };
    expect(formatBars(2 / 5, q)).toBe('1.1.3.00');
    expect(parseBars('1.1.3', q)).toBeCloseTo(2 / 5);
    expect(parseBars('1.1.6', q)).toBe(1);
  });
  it('6/8 defaults to two parts per beat', () => {
    expect(formatBars(0.25, { ...sub, meter: '6/8' })).toBe('1.1.2.00');
    expect(parseBars('1.7', { ...sub, meter: '6/8' })).toBe(3);
  });
  it('percent rounding carries: never prints 100', () => {
    expect(formatBars(0.99996 / 4, sub)).toBe('1.1.2.00');
    expect(formatBars(1.99999, sub)).toBe('1.3.1.00');
  });
  it('subdivision typing carries', () => {
    expect(parseBars('1.2.5', sub)).toBe(2);
    expect(parseBars('1.2.3.150', sub)).toBeCloseTo(parseBars('1.2.4.50', sub) ?? -1);
  });
  it('round trips in both formats', () => {
    for (const settings of [sub, ticks, { ...sub, subdivision: 5 }, { ...sub, meter: '7/8' }]) {
      for (const q of [0, 0.3125, 2.5, 17.77, 123.456]) {
        const text = formatBars(q, settings);
        expect(formatBars(parseBars(text, settings) ?? -1, settings)).toBe(text);
      }
    }
  });
});
