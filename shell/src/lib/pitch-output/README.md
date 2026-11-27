# pitch-output

Pure helpers that turn a pitch into sound. No React, DOM or Tone.

- `monzo.ts`: `monzoToOctaves`, `monzoToHz`, `monzoToCents`, `REF_HZ_C4`.
  A monzo (`Record<string, number>`, prime as key) is evaluated as
  sum of exp * log2(prime), never by multiplying prime powers into integers,
  so large primes stay finite and tiny commas stay distinct.
- 1/1 (the empty monzo) sits at `REF_HZ_C4` (C4, 261.6255653005986 Hz) unless a
  reference is passed.
