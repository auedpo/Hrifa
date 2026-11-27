# PROGRESS

## Status
- Arc: pitch-output (`arcs/pitch-output`). ARC.md approved by the human 2026-11-26 (setup commit `cc9a5f2`, `check:pitch-output` green, no files yet).
- Current milestone: none active. M1, M2, M3a, M3b, M4t done and committed; the human listened to M4t and confirmed it sounds right (2026-11-26).
- State: PAUSED by the human. M5 (MPE) and phase 3 are PARKED until there is a target to deliver against; M4 proper (a real monzo source, W-44) is open but not scheduled. No locks held. To resume, see "Next action".

## C0 scan result (2026-11-26, read-only)
- **Other arcs:** `workbench` ARC.md is a DRAFT awaiting the human, C0 not started, no `runtime/` or `audio/` change planned in it (its C0 only notes Scale Explorer imports `composition-workbench/audio/*`). `stage`, `affine-focus`, `interval-placement`, `ratio-rhythm`, `structure`, `harmonic-field-lab`: none mention `audio/` or `PerformanceEvent`. No arc is editing `src/pages/composition-workbench/audio/` today.
- **Locks:** `arcs/LOCKS.md` empty (our `package.json` row released after `cc9a5f2`; the row removal itself is still uncommitted).
- **Decisions:** `W-44` (decided, not built): optional `exact: { m: monzo, c }` or `{ edo, step }` on note items, `PlacedNote`, `ChordInsertRequest`, packet encodings; midicents stay the playback value; time-only edits keep `exact`, pitch edits drop it; fractional midicents allowed (revises W-1). It lands with the integration plan's "X2 pitch seam" and affects lab Emit. BACKLOG (workbench, "Items carry their ratio or monzo", H-1) and the integration-plan item (`[shared]`, 2026-11-18) say the same. So the monzo field on `PerformanceEvent` is the playback end of W-44; the note and packet end is not built.
- **`PerformanceEvent` builders** (all set `pitchMidicents`): `audio/performancePlans.ts` (:71, :109, :163, :225), `mixer.ts` (:65, :350), `rhythmRealization.ts:217`, `transport.ts` (:193, :239), `scene/evaluateScene.ts:179` (octave shift rebuilds the event: a monzo would need the octave added to it, or dropped), `dataBlocks/auditionPlans.ts`, `dataBlocks/types/rhythm.ts`. Cross-arc consumer: `scale-explorer/playback.ts` (:131, :235) builds events too.
- **Importers of `audio/*`:** Mixer, Interference and Rhythm nodes, `DeskView`, `useScenePlayback`, `arrangerPreview`, `useNodePreview`, `sounds.ts`, `AudioEngineProvider`, `scale-explorer` (`PlaybackPanel`, `playback`, `usePlayback`, settings), plus `raga-explorer`, `affine-focus` and `segment-tangent-construction` hits that are their own audio files (not the workbench types; to confirm in M3a's table).
- **Other Tone users already in Hz:** lab `audio/engine.ts` (`hzOf(baseHz, cents)`), `interval-placement/sonify.ts` (`note.frequency` in Hz). Out of scope, unchanged.
- **Wrinkle for M3a:** `evaluateScene.ts:179` shifts pitch by octaves on a copied event. With a monzo it must add the shift to the exponent of 2 (or drop the monzo), a case the consumer-check table has to decide.

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| C0 | done | n/a (read-only) | see scan above |
| M4t | done | `DeveloperMenu.test.tsx` 3, `exactPitchTest.test.ts` 3, tsc and oxfmt clean (targeted checks only, the human said the full gate was not needed for this thin slice); the human listened and confirmed | temporary Developer-menu test: three pairs (81/80 at C4, 10001/10000 at C6, whole-semitone control); builder 79k tokens, 16 calls; the builder's `DeveloperMenu.test.tsx` failure (no provider) fixed by the orchestrator with an engine mock |
| M3b | done (listening confirmed via M4t) | `check:pitch-output` green (19 tests); full `check:workbench` green, exit 0: 141 files, 2,152 tests, 131 s, 4 workers; `eventFrequency.test.ts` 4, `ToneAudioEngine.test.ts` 30; oxfmt check on touched files clean | design B (PITCHOUTPUT-2): `eventFrequencyHz` at both `triggerAttackRelease` sites; `triggerAttackRelease` scheduling unchanged. Builder 81k tokens, 19 calls (fresh); the format check was in the brief this time and passed first time |
| M3a | done | `check:pitch-output` green (exit 0, 2 files, 19 tests incl. tsc); `mixer.test.ts` 22, `evaluateScene.test.ts` 37; format check on touched files clean. `check:workbench` skipped by the human's order, saved for M3b | `monzo?` on `PerformanceEventBase` and `ChannelEvent`; `mixer.ts` and `applyRegister` add the key only when defined; `monzoAddOctaves`; PITCHOUTPUT-1; ARCHITECTURE sentence. Builder 84k tokens, 28 calls (fresh); it skipped the format check, so two spacing slips were fixed by hand by the orchestrator |
| M2 | done | `check:pitch-output` green (exit 0): 2 files, 14 tests | `adapter.ts` (types), `voiceSlots.ts` (steal-oldest, `exclusiveChannels` mode for MPE, returns `stolenVoiceId`), 9 scenario tests; human decided steal-oldest 2026-11-26; builder 77k tokens, 9 calls (fresh) |
| M1 | done | `check:pitch-output` green: 1 file, 5 tests | `monzo.ts` (`REF_HZ_C4`, `monzoToOctaves`, `monzoToHz`, `monzoToCents`), test, README; builder 67k tokens, 4 calls (fresh) |

## Shared touches (locks taken)
- `package.json`: taken and released 2026-11-26 after `cc9a5f2`; no DECISIONS id.
- M4t (taken and released 2026-11-26 after `a116976`): `components/DeveloperMenu.tsx`, `DeveloperMenu.test.tsx`, new `audio/exactPitchTest.ts` and test.
- M3b (taken and released 2026-11-26 after the M3b commit; PITCHOUTPUT-2): `audio/ToneAudioEngine.ts`, `ToneAudioEngine.test.ts`, new `audio/eventFrequency.ts` and `eventFrequency.test.ts`.
- M3a (all taken and released 2026-11-26 after `a9b6dff`; PITCHOUTPUT-1): `audio/types.ts`, `mixer.ts`, `mixer.test.ts`, `scene/evaluateScene.ts`, `scene/evaluateScene.test.ts`, shell `ARCHITECTURE.md`.

## Open questions for human
- M4 / W-44: first real monzo source (build W-44, or a thin test-only path). The M3b listening check cannot be done in the app until a source exists: no note carries a monzo, so nothing in the workbench plays differently yet. Proven by tests only.

## Next action
Nothing to do until the human names a delivery target (unparks M5 / phase 3) or starts W-44 (M4 proper, then delete the temporary Developer-menu test). Backlog items carry the detail.
