export type StaticInstrumentId =
  | 'preview.sine'
  | 'preview.triangle'
  | 'preview.triangle-soft'
  | 'preview.sawtooth'
  | 'preview.square'
  | 'preview.click'
  | 'preview.click-accent'
  | 'sound.click'
  | 'sound.pluck'
  | 'sound.woodblock'
  | 'sound.drum'
  | 'sound.tone'
  | 'gm.piano'
  | 'gm.guitar'
  | 'gm.harp'
  | 'gm.marimba'
  | 'gm.vibraphone'
  | 'gm.organ'
  | 'gm.flute'
  | 'gm.clarinet'
  | 'gm.violin'
  | 'gm.cello';

/** A voice from a SoundFont file the user opened: `sf2:<file>|<bank>:<program>` (see soundfontLibrary.ts). */
export type SoundfontVoiceId = `sf2:${string}`;

export type InstrumentId = StaticInstrumentId | SoundfontVoiceId;
