# PROGRESS: Workbench fixes

## Status
- Arc: workbench, topic `fixes` (`arcs/workbench`)
- Current milestone: M4c (laggy release after send-level and Desk drags), measure step next
- State: M1 committed (Bitwig import test still pending from the human); M4a committed and confirmed by the human in the broken project ("works now")

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Draft (2026-12-01) | `ARC.md` drafted | - | human picked backlog items 1-3 (WAV "especially important"), Shift+Space stays (W-126), stylized labels OK |
| C0 (2026-12-01) | scan done | - | no other active arc in these paths; LOCKS empty; `wavEncoder` reaches `offlineBounce.ts` through the `src/lib/audio/index.ts` barrel; `rhythmPacketEdits` used by `RhythmRollEditor.tsx`, `dataBlocks/types/rhythm.ts`, `scene/modifiers/builtins.ts`. DIGEST.md to be written before M2 |
| M1 (2026-12-01, e231231) | WAV encoder: pad byte, EXTENSIBLE 24-bit, 4 GB guard, `encodeWavPcmReport` clip count; 16-bit stereo bytes pinned unchanged | foundation 25 / 970 passed; workbench 215 / 2760 passed, 1 skipped | builder 82k tokens, 18 calls; reviewer 42k (found `offlineBounce.test.ts` 24-bit size, fixed by orchestrator). Awaiting the Bitwig import test |
| M4a (2026-12-01) | Space always plays/stops (W-127), Space and Play Arranger-only (W-128), clicks never take focus + Space at window capture (W-129) | workbench 217 / 2766 passed, 1 skipped; hfl gate red with 20-26 timeouts only (machine loaded: Bitwig, Reaper); all 13 failing hfl files rerun with the change in place: 147/147 passed | builder 102k tokens, 44 calls (over 100k); reviewer 50k (cable Space, node fallback); scouts 89k (over 50k) and 81k. Wasted: one gate stopped mid-run (started before the human tried the fix), one boundary failure (raw keydown). Human: "works now" |

## Shared touches (locks taken)
- M1: committed, released. M4a: `inputScope.ts` (+ `inputScope.focus.test.tsx`), `TransportBar.tsx` (+ `TransportBar.space.test.tsx`), `PositionScrub.tsx`, `CompositionCanvas.tsx`, `ArrangerPanel.seekLoop.test.tsx`, `src/ui/Kit.tsx`: committed, released

## Open questions for human
- M1: Bitwig import test of a 16-bit and a 24-bit export.

## Next action
M4c step 1: lock `desk.tsx`, `components/SceneEditorContext.tsx`, `scene/useSceneAudioSync.ts`; add temporary `performance.measure` console lines around the release commit, the `setDataBlocks` render and `syncSceneToAudioEngine`; ask the human for one send drag and one Desk drop in the slow project; fix only the measured top cost. Hold every gate until the human has tried the fix (gates are slow while Bitwig/Reaper run).
