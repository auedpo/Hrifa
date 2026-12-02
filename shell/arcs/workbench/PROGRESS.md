# PROGRESS: Workbench fixes, part 2

## Status
- Arc: workbench, topic `fixes-2` (`arcs/workbench`); previous arc archived as `old/ARC.fixes.md`, `old/PROGRESS.fixes.md`
- Current milestone: M6 to M9 overnight (human 2026-12-02 01:48: "attempt to complete steps M6 - M9 on your own while I go to bed. I will review them all in the am"; a 6:00 am session timer resumes anything a usage limit stopped)
- State: M7 built and committed (awaiting look); M6 building (builder, fresh)
- No gate until the arc's end, and only on the human's yes (GOVERNANCE-14); that gate also covers the ungated M4d to M4g work

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| M7 (2026-12-02, "W-141 M7") | Pulse in the Metronome options popover; double-click Stop to bar 1 | TransportBar.m7 4/4, refusal 3/3; lint, format clean | orchestrator; built without a look (overnight); single-click-while-stopped reading to confirm |
| M6 review + commit (2026-12-02, "W-142 M6") | pass with human check (listen); fixed by the orchestrator: beat edges compared in beats at both ends (6/8 and x/2 dropped or doubled a click a hair past a beat; new test), a wrong comment, the M9 acceptance line the orchestrator's ARC edit had dropped. Open, low: `start()` twice would double a count-in (unreachable today) | meterClicks 7, rollingScheduler.clicks 13; format, lint clean | reviewer 81.6k measured, 31 calls |
| M6 build (2026-12-02) | scheduler clicks via `getClicks` (`audio/meterClicks.ts`), count-in in `start()`; host test from Space | meterClicks 6, rollingScheduler.clicks 13 (re-run by orchestrator), rollingScheduler 8, ScenePlaybackHost 4; typecheck clean; lint, format clean (re-checked by orchestrator) | builder fresh; first run stopped by the 5-hour usage limit (~02:00), resumed 06:00: resume 132.2k measured, 20 calls |
| M6 scenarios (2026-12-02) | 9 rows confirmed, count-in accents follow the bar grid | - | human: "confirmed - A" |
| Draft (2026-12-01) | `ARC.md` drafted from the fixes arc's open items; M6 to M9 added | - | human: archive, then draft, M4b first; approved "yes go ahead" |
| C0 (2026-12-01) | scan done | - | other arcs: interval-placement paused at M3 (no M4b hits in its tests), pitch-output paused, ratio-rhythm research, the rest closed; no locks held; 30 click-to-type test uses in 11 files (6 workbench/ui, 5 lab): list in the M4b brief |
| M4b build (2026-12-01, uncommitted) | `Kit.tsx:760`, `PositionScrub.tsx:200` open typing only on Ctrl/Meta; table rows tested; 11 test files moved | 11 files green, run singly (Kit 18/18 re-run by orchestrator); typecheck clean; lint 0 errors, format clean on 13 files (orchestrator) | builder fresh, 99.9k tokens measured (self-reported ~60k), 31 calls; one whole-project lint from the orchestrator's wrong brief line (`yarn oxlint` script appends `.`) |
| M4b review (2026-12-01) | FAIL: 2 helpers still plain-clicked (`notesPropertiesPanel.test.tsx:136`, `HarmonicFieldLab.audio.test.tsx:335`; the scan missed helpers taking the field as a parameter), 2 stale comments, no Ctrl+double-click row; all fixed by the orchestrator | notesPropertiesPanel 26/26 (12 failed before), HFL.audio 20/20, Kit 18/18; lint 0 errors, format clean | reviewer 53k measured. Wider scan found no other helper |
| M4b closed (2026-12-01, "W-138 M4b") | human tried it: "yes, that works" | no gate (arc end) | - |
| M10 (b) build (2026-12-02, uncommitted) | shared `src/ui/heldWheel.ts`; PositionScrub, Mixer gain/pan/send, VuGainPill on the held wheel; 3 `cursor: none` removed; theme docs rewritten (orchestrator) | heldWheel 4, PositionScrub 19, mixerDrag 7 (re-run by orchestrator), VuGainPill 5, Kit 18; typecheck clean; lint/format/stylelint clean | builder fresh, 121.8k measured (self-reported ~100k), 42 calls |
| M10 closed (2026-12-02, "W-140 M10 c") | W-140; ARC M10 collapsed; BACKLOG "Revisit scrubber feel" | no gate (arc end) | human: "it feels okay for now but will definitely need to be revisited" |
| M10 (c) review (2026-12-02) | pass with human check: 2 Shift-drag tests also passed under the old factor (now 20 px, which tells them apart); the focused wheel counted delta for plain and notches for Shift (Shift ~10x there): now notches for both, one notch = one step; the 5 hard-coded twice (now from SHIFT_FINE); focused counters reset on blur. `roundToStep` decimals unchanged for literal steps (1, 0.5, 0.05, 0.01, 0.001). Other pages' tests do no Shift scrubbing | Kit 23, heldWheel 4, PositionScrub 22; typecheck, lint, format clean | reviewer 62.2k measured; fixes by the orchestrator. `wheelDeltaToSteps` (lib/core) now has no caller |
| M10 (c) build (2026-12-02, uncommitted) | `SHIFT_FINE = 0.2` everywhere; fifths counter for whole units; orchestrator added the focused-wheel Shift, `createNotchCounter`, and a `roundToStep` float-noise fix (0.05 x 0.2 counted 6 decimals) | Kit 23, heldWheel 4, PositionScrub 22, mixerDrag 14, VuGainPill 7; typecheck, lint, format clean | builder fresh, 109.3k measured (self-reported ~70k), 31 calls |
| M10 (b) committed (2026-12-02, "W-139 M10 a b") | W-139; shell ARCHITECTURE.md row for `heldWheel.ts`; theme docs | no gate (arc end) | human: "m10 a/b work" |
| M10 (b) review (2026-12-02) | FAIL: PositionScrub had no pointercancel/lostpointercapture (held-wheel listener leaked, page wheel dead); mixer drags leaked when the strip unmounts mid-press; end paths untested; Shift on a send is lost on release (rounded to whole %), Shift on pan does not move its label. Leaks and comments fixed by the orchestrator; end-path tests by the same builder (resumed) | Kit 19, PositionScrub 20, mixerDrag 11 (re-run by orchestrator), VuGainPill 6; typecheck clean; lint, format clean on all 11 M10 files (orchestrator) | reviewer 63.8k; builder resume 133k measured (self-reported ~30k: a resume re-reads its context); builder total ~255k, next builder fresh |
| M10 (a) (2026-12-02, "M10 (a)") | ScrubNumber: pointer lock tried and dropped (Chrome's Esc notice, no flag), hold-and-wheel (1 notch = 1 step), pointer visible while dragging; the edge lock that ended drags removed | Kit 18/18; typecheck, lint, format, stylelint clean | orchestrator; human: "okay, works", "that works" |
| GOVERNANCE-17 (2026-12-01, cf55b77, 5010ea4) | formatter hook follows tool-named package scripts (`yarn oxlint <files>` = whole project) | hook test 29/29; the old hook fails 7 | human: "no you'll fix the hooks gap now" |

## Shared touches (locks taken)
- `redrawGuard.page.test.tsx` (2026-12-01, comment points at `old/ARC.fixes.md`), committed 3891aea, released
- M10 (2026-12-01 to 12-02): `src/ui/` (Kit, kit.module.css, heldWheel), workbench `components/` scrubbers, `src/theme/THEMING.md` + `semantic.ts`, shell `ARCHITECTURE.md` row; released after "W-140 M10 c"
- M4b (2026-12-01): `src/ui/Kit.tsx` + test, `PositionScrub.tsx` and workbench tests, 6 harmonic-field-lab test files; released after the "W-138 M4b" commit

## Open questions for human
- M4b table confirmed ("table looks good"). M6 to M9 added with the human's answers (readout format, Ctrl+click entry, loop and playhead saved, count-in). Open: approve `ARC.md`; the M8 parsing table (before M8); double-click Stop read as "double-click only, bar 1 even with the loop on" (unconfirmed).

## Next action
M6 builder running (brief: scheduler-generated clicks via a `getClicks` dep, count-in in `start()`); then review, commit, then M8 (parsing table: recommended choices adopted overnight, to confirm), then M9 (consumer check written, adopted overnight, to confirm).
