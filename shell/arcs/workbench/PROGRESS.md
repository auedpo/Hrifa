# PROGRESS: Workbench fixes

## Status
- Arc: workbench, topic `fixes` (`arcs/workbench`)
- Current milestone: M1 (WAV encoder) committed, at its human checkpoint (Bitwig import test); M4a diagnosis in progress
- State: `ARC.md` approved 2026-12-01 ("Approve as is"); M4 checkpoint decision written (preview through the selected track, soft triangle fallback); new M4a (spacebar bug) added, repro pending

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Draft (2026-12-01) | `ARC.md` drafted | - | human picked backlog items 1-3 (WAV "especially important"), Shift+Space stays (W-126), stylized labels OK |
| C0 (2026-12-01) | scan done | - | no other active arc in these paths (foundation, stage, structure closed; pitch-output paused; interval-placement and ratio-rhythm elsewhere); LOCKS empty; W-117/119/122/126 and AUDITFIXES-6 read. `wavEncoder` reaches `offlineBounce.ts` through the `src/lib/audio/index.ts` barrel (locked for M1 too); `rhythmPacketEdits` used by `RhythmRollEditor.tsx`, `dataBlocks/types/rhythm.ts`, `scene/modifiers/builtins.ts`. DIGEST.md to be written before M2 (M1 is in `src/lib/audio`, not the page) |

| M1 code (2026-12-01) | WAV encoder: pad byte, EXTENSIBLE 24-bit, 4 GB guard, `encodeWavPcmReport` clip count; 16-bit stereo bytes pinned unchanged | foundation 25 files / 970 passed; workbench 215 files / 2760 passed, 1 skipped | builder 82k tokens, 18 calls, fresh; reviewer 42k, 11 calls (found `offlineBounce.test.ts` 24-bit size, fixed by orchestrator); scout for M4a 89k, 36 calls (over its 50k budget). Awaiting the Bitwig import test |

## Shared touches (locks taken)
- M1: `src/lib/audio/wavEncoder.ts`, `src/lib/audio/wavEncoder.test.ts`, `src/lib/audio/index.ts`, `audio/offlineBounce.test.ts` (committed, released)

## Open questions for human
- none open. M4a rule set by the human ("SPACEBAR SHOULD ALWAYS PLAY AND STOP PLAYBACK"); M4a runs right after M1's commit, during the Bitwig test.

## Next action
Wait for the human's Bitwig import test of a 16-bit and a 24-bit export (M1 checkpoint), and their DevTools console result for M4a (hidden `[role=menu|dialog]` in the broken project; header Play works there, Space does not, so the `when` gate or a swallowed key is the cause, not a stuck session or refusal). Then brief the M4a builder (locks: `inputScope.ts`, `TransportBar.tsx`, `src/lib/commands/typing.ts`, the ScrubNumber/PositionScrub Space handlers, plus whatever the console result names).
