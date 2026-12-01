# PROGRESS: Workbench fixes

## Status
- Arc: workbench, topic `fixes` (`arcs/workbench`)
- Current milestone: M4d (panels redraw only for their own data), step 1 (consumer table) not started
- State: M1, M4a, M4c committed. Handoff for a context clear in `HANDOFF.md`. M1's Bitwig import test still pending from the human

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Draft (2026-12-01) | `ARC.md` drafted | - | human picked backlog items 1-3 (WAV "especially important"), Shift+Space stays (W-126), stylized labels OK |
| C0 (2026-12-01) | scan done | - | no other active arc in these paths; LOCKS empty; `wavEncoder` reaches `offlineBounce.ts` through the `src/lib/audio/index.ts` barrel; `rhythmPacketEdits` used by `RhythmRollEditor.tsx`, `dataBlocks/types/rhythm.ts`, `scene/modifiers/builtins.ts`. DIGEST.md to be written before M2 |
| M1 (2026-12-01, e231231) | WAV encoder: pad byte, EXTENSIBLE 24-bit, 4 GB guard, `encodeWavPcmReport` clip count; 16-bit stereo bytes pinned unchanged | foundation 25 / 970 passed; workbench 215 / 2760 passed, 1 skipped | builder 82k tokens, 18 calls; reviewer 42k (found `offlineBounce.test.ts` 24-bit size, fixed by orchestrator). Awaiting the Bitwig import test |
| M4a (2026-12-01, 91eef9a) | Space always plays/stops (W-127), Space and Play Arranger-only (W-128), clicks never take focus + Space at window capture (W-129) | workbench 217 / 2766 passed, 1 skipped; hfl gate red with 20-26 timeouts only (machine loaded: Bitwig, Reaper); all 13 failing hfl files rerun with the change in place: 147/147 passed | builder 102k tokens, 44 calls (over 100k); reviewer 50k; scouts 89k (over 50k) and 81k. Wasted: one gate stopped mid-run, one boundary failure (raw keydown). Human: "works now" |
| M4c (2026-12-01, 7c6061f) | Desk cards memoized, closed data-block menus build no rows (W-130); ships the approved menu icon work | workbench 218 / 2767 passed, 1 skipped (gate before the review fix); review fix (open popover gets the project as a prop) verified with 4 Desk/menu files, 20/20 | measured first with temporary timing (removed): Desk 158-165 → 5-27 ms dev; production release-to-frame 51-75 ms. builder 94k, 26 calls; reviewer 53k; scouts 81k and 56k. Human: "better - but there is still fat to trim" → M4d |

## Shared touches (locks taken)
- M1, M4a, M4c: committed, released. M4d: none yet

## Open questions for human
- M1: Bitwig import test of a 16-bit and a 24-bit export.
- Backlog: the menu `time` icon's 1px strokes sit on whole pixels (blurred); a look change for the human to judge.

## Next action
M4d step 1: write the consumer table (`Panel or op | Reads | Shows or does`) for every `useDesk()` and session/selection reader in `src/pages/composition-workbench` and every importing page (a scout can list the call sites; the orchestrator writes the table), and get the human's confirmation before any builder run. See `ARC.md` M4d and `HANDOFF.md`.
