# PROGRESS: Workbench fixes

## Status
- Arc: workbench, topic `fixes` (`arcs/workbench`)
- Current milestone: M4d (panels redraw only for their own data): built and committed as a checkpoint; Properties follow-up ("Fix both") next
- State: M1, M4a, M4c committed. M1's Bitwig import test still pending from the human. Handoff for a context clear in `HANDOFF.md`

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Draft (2026-12-01) | `ARC.md` drafted | - | human picked backlog items 1-3 (WAV "especially important"), Shift+Space stays (W-126), stylized labels OK |
| C0 (2026-12-01) | scan done | - | no other active arc in these paths; `wavEncoder` reaches `offlineBounce.ts` through the audio barrel; `rhythmPacketEdits` used by `RhythmRollEditor.tsx`, `dataBlocks/types/rhythm.ts`, `scene/modifiers/builtins.ts`. DIGEST.md to be written before M2 |
| M1 (2026-12-01, e231231) | WAV encoder: pad byte, EXTENSIBLE 24-bit, 4 GB guard, clip count; 16-bit stereo bytes unchanged | foundation 25 / 970; workbench 215 / 2760, 1 skipped | builder 82k, reviewer 42k. Awaiting the Bitwig import test |
| M4a (2026-12-01, 91eef9a) | Space always plays/stops (W-127..W-129) | workbench 217 / 2766, 1 skipped | builder 102k; reviewer 50k; scouts 89k + 81k. Human: "works now" |
| M4c (2026-12-01, 7c6061f) | Desk cards memoized, closed menus build no rows (W-130) | workbench 218 / 2767, 1 skipped | builder 94k; reviewer 53k; scouts 81k + 56k. Human: "still fat to trim" → M4d |
| M4d checkpoint (2026-12-01, see git log "M4d checkpoint") | desk/settings/session/evaluation/playback stores written synchronously or derived on read; panels select only what they draw; parked panels skip redraws; audio sync and playback hosts; Properties reads mix fields whole; redraw guard + `[whole-read]` rule + hook (W-131); dev timing tool `hrifaRedrawTimings` | workbench 227 / 2809, 1 skipped; foundation 25 / 971; guard 3/3 | 7 builder runs (214k, 284k, 263k, 241k, 270k, 314k, 206k+) and 2 reviewers (194k, 191k), about 2.2M, mostly rework from orchestrator briefs. Human decisions: Play/Space work with the Arranger closed; no node work ("Keep, but no more"); Mixer node not needed |
| M4e (2026-12-01, "W-134 M4e") | Return tracks are tracks (W-134); no default returns; solo-return routing fix; Space open-ended on an empty plan (M3 b) | human tested "ITs fine"; gate NOT run (human: "no youre not running the tests"); last full run before the final fixes: workbench 2845 / 2847 (1 stale test, fixed), foundation 971 / 971 | builders (a) 108k, (b1) ~118k, (b2) 142k, (b3) 131k, fixes 162k; reviewer 131k: about 790k |
| M1 closed (2026-12-01) | Human's Bitwig import test OK ("the wav thing is good and can be closed") | - | - |
| Icon pixel snap (2026-12-01, uncommitted) | `time` family icon hands moved to half pixels (`DataBlockMenu.tsx`), human: "Moving them would be fine" | not run (batch) | orchestrator |

## Shared touches (locks taken)
- M4d: workbench folder, entry file, `src/lib/core/react.ts`, `src/components/PianoRoll/`, `.githooks/pre-commit`, `scripts/check-boundaries.mjs` (see `arcs/LOCKS.md`); held until the M4d close commit

## Open questions for human

## Next action
GOVERNANCE-14: NO gate until the arc's END, and then only on the human's explicit yes. Master FX order switch built; human: "IT FUCKING SOUNDS FINE". Splits done: `audio/insertSlotDiffs.ts` (audioGraph 39,990 B), `components/MixerInsertSlots.tsx` (Mixer ~40,150 B). GOVERNANCE-15 size rule built (`scripts/check-boundaries.mjs`: 40 KiB cap, files over it at HEAD may grow 1 KiB per commit); `node scripts/check-boundaries.mjs` is ok, 0 violations. `src/lib/core/boundaries.test.ts` updated, NOT run. Next: ONE commit (no gate) of the M4f + M4g batch, the splits, GOVERNANCE-14 and -15; then M4d (orchestrator writes the 5 guard rows first).
