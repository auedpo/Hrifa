import type { Monzo } from '../harmonic-field/types';

/** One note to sound: an exact pitch (monzo), a 0..1 velocity and a start time in seconds. */
export interface PitchEvent {
  voiceId: string;
  monzo: Monzo;
  velocity: number;
  time: number;
}

/** A sound output that takes exact pitches (Tone frequency, MPE, MIDI 2.0, ...). */
export interface PitchOutputAdapter {
  /** Start a voice. */
  noteOn(event: PitchEvent): void;
  /** Stop a voice at a time in seconds. */
  noteOff(voiceId: string, time: number): void;
  /** Retune a sounding voice, when the output can. */
  updatePitch?(voiceId: string, monzo: Monzo, time: number): void;
  /** Release everything the adapter holds. */
  dispose(): void;
}
