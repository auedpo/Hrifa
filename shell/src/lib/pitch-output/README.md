# pitch-output

Pure helpers that turn a pitch into sound. No React, DOM or Tone.

- `monzo.ts`: `monzoToOctaves`, `monzoToHz`, `monzoToCents`, `REF_HZ_C4`.
  A monzo (`Record<string, number>`, prime as key) is evaluated as
  sum of exp * log2(prime), never by multiplying prime powers into integers,
  so large primes stay finite and tiny commas stay distinct.
- `pitch.ts`: canonical `Pitch` discriminated union (`monzo`, `edo`, `cents`),
  all relative to `0 = C4 (1/1)`, with `pitchToOctaves`, `pitchToHz(pitch, refHz = REF_HZ_C4)`,
  `pitchToCents`, `pitchToMidicents`, exact transposition helpers, and `sanitizePitch`.
- `adapter.ts`: types `PitchEvent` and `PitchOutputAdapter` (`noteOn`, `noteOff`,
  optional `updatePitch`, `dispose`) that every sound output implements.
- `voiceSlots.ts`: `DynamicVoiceSlotAllocator` maps a voice id to a member
  channel and a 7-bit note number. `exclusiveChannels: true` is the MPE rule (one
  voice per channel); `false` only keeps (channel, note7) unique. Free channel =
  fewest live voices, then least recently used, then lowest. At the limit it
  steals the oldest voice (earliest allocated; same note7 only when not
  exclusive) and returns `stolenVoiceId` so the output can send its note off.
- 1/1 (the empty monzo) sits at `REF_HZ_C4` (C4, 261.6255653005986 Hz) unless a
  reference is passed.
