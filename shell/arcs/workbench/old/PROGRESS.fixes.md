# PROGRESS: Workbench fixes

## Status
- Arc: workbench, topic `fixes` (`arcs/workbench`)
- Current milestone: none; M4d closed (W-137). Arc to be archived and restarted for the open items
- No gate until the arc's end, and only on the human's yes (GOVERNANCE-14)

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
| M4f + M4g (2026-12-01, 479e19e) | Master row and returns pinned at the Arranger bottom (W-135); master Insert FX, sum -> FX -> fader -> limiter (W-136); splits for size; GOVERNANCE-14 (gate only at arc end, hook), GOVERNANCE-15 (size vs HEAD, +1 KiB) | no gate (GOVERNANCE-14); human looked and listened | order-switch builder 78k (60k cap) |
| Icon pixel snap (2026-12-01, in 479e19e) | `time` family icon hands moved to half pixels (`DataBlockMenu.tsx`), human: "Moving them would be fine" | not run (batch) | orchestrator |
| M4d follow-up (2026-12-01, "W-137 M4d") | Properties one component per sub-tab, memoized Mixer strips and sections, Mantine Select fix, menu ceilings (W-137); GOVERNANCE-16 | no gate; MixerPanel 2/2, ChannelStripInspector 2/2, boundaries 17/17, guard 4/4, typecheck clean | human re-measure: strip click Properties 1 redraw / 30.2 ms (was 25 / 217.5) |

## Shared touches (locks taken)
- None held (M4d and GOVERNANCE-16 locks released after the "W-137 M4d" commit)

## Open questions for human

## Next action
Archive this arc (`old/ARC.fixes.md`, `old/PROGRESS.fixes.md`, `old/HANDOFF.fixes.md`) and draft a short new `ARC.md` for the open items (see `HANDOFF.md`); the human approves it and picks the first item.
