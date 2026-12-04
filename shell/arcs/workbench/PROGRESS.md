# PROGRESS

## Status
- Arc: workbench / etude-fixes (`arcs/workbench`)
- Current milestone: arc close (M1 to M8 and G1 all confirmed by the human)
- State: M8 committed (W-163); next: gate ask, docs, archive

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| M3 | DONE 2026-12-03, W-157, human: "good! confirmed". Human answers: master is "just a track", controls only on the track tab, double-click opens device chain. M3a ~88k, M3b ~100k | Mix 3/3, ChannelStrip 2/2, redrawGuard 4/4, Arranger 28, Mixer 3, ScenePanels 27, typecheck exit 0, boundaries ok (orchestrator re-ran the first three plus typecheck/boundaries) | New OutlinerMasterRow.tsx; ArrangerPanel.tsx +1 line |
| Gate 1 | RED 2026-12-04 (receipt in RECEIPTS.md): 1 failed of 3173, `returnTracks.page.test.tsx` "inside a group the toggle is disabled": my M4 regression, a track inside a collection opened on the Collection tab (stale lastCollectionTab). Fixed in `resolvePropertiesTab` (track and Master use their own tab), file now 4/4, M4 unit 4/4. Rerun needs the human's yes | gate 259/260 files | |
| M8 | DONE 2026-12-04, W-163, human: "looks good". Part 1 (orchestrator) + draggable brace (builder ~75k, `useLoopBandEdit.ts`, NotesEditor +146 B). RhythmRollEditor.tsx passes `endMarker` and `loopBand` to the shared PianoRoll | RhythmRollEditor.test.tsx 4/4 (2 new), typecheck 0, boundaries ok, oxfmt read-only diff clean | Display only; brace not draggable, same as Notes |
| M7 | DONE 2026-12-03, W-162, human: "good". M7a (rhythmWindow.ts, ~55k) + M7b rhythm panel (PropertyRows.tsx shared rows, ~80k) | rhythmWindow 8, rhythmPropertiesPanel 5, notesPropertiesPanel 30, loopLength 7, types 33, audition 36, evaluateScene 40, rhythmPacketEdits 14, loopEdge 4; orchestrator re-ran rhythmWindow, rhythmPropertiesPanel, typecheck, boundaries | Rhythm with modifiers not windowed; a rhythm with no stored window shows Looping on |
| M6 | DONE 2026-12-03, W-161, human: "looks good". Builder ~40k. Also fixed the Notes panel label column ("Playback start" wrapped onto the Looping button, `.fieldWide`) | notesPropertiesPanel 30, loopLength 7, typecheck, boundaries, stylelint on the css (orchestrator re-ran panel test + stylelint) | Typing a longer loop length used to clamp; it now grows the block |
| M5 | DONE 2026-12-03, W-160, human: "ok onto m6". M5a op `dataBlocks/loopLength.ts` (~85k), M5b edge zones `arrangerClipEdge.ts` (~60k) | loopLength 7, loopEdge 4, Arranger 28, lanes 17, playStart 11, types 33, audition 36, evaluateScene 40; orchestrator re-ran loopLength, loopEdge, typecheck | bottom zone cursor col-resize (no loop cursor in repo); alias edits the shared block |
| M4 | DONE 2026-12-03, W-158, human: "i think that works for me". Separate Track and Collection tabs (human choice). Builder ~125k | m4 ts 4, m4 tsx 5, mix 3, ScenePanels 27, inspectorParity 3, redraw 18, redrawGuard 4; orchestrator re-ran m4 tsx, typecheck, boundaries | Breadcrumb click switches tab, keeps selection; root-level track hides Collection tab |
| G1 | DONE 2026-12-03, `261ce31`, W-155; guard against hand-made controls, 137 controls in 70 files frozen; builder ~99k | `uiControlsGuard.test.ts` 5/5, hook test 18/18, check:boundaries ok; probe `<button>` fails with the reuse message | Locks released after the commit. Not covered: Mantine controls restyled in CSS modules (second ratchet offered) |
| M2 | DONE 2026-12-03, W-156; human: "Looks good for now. Onto m3". M2a headers + Follow (Page/Continuous), M2b live mixer gain. Builders ~152k (M2a, 5 resumes) and ~108k (M2b) | `arrangerFollow.test.ts` 20/20, `ArrangerPanel.follow.test.tsx` 3/3, `tools` 11/11, `gainPreview` 2/2, `mixerGainPreview` 3/3, check:boundaries ok, typecheck exit 0 (orchestrator re-ran follow, boundaries, typecheck) | First M2a build could not reproduce the bug (no timeline-start concept): restated by the human. DOM input listeners and visual lock untested (jsdom) |
| M1 | DONE 2026-12-03, `d27604b`, human: "Looks good onto m2"; W-154 (builder ~158k tokens over 4 runs, resumed; no reviewer run, human looked first) | `ArrangerPanel.tools.test.tsx` 11/11 (re-run by orchestrator), `playStart` 11/11, typecheck clean | New `ArrangerTools.tsx`; ArrangerPanel.tsx 60,536 B (+687 B over HEAD, cap 1,024); tool state not saved |
| C0 | Scan done 2026-12-03, no locks, no other active arcs | n/a | See "C0 findings" below |

## C0 findings (file pointers under `src/pages/composition-workbench/`)
- Arranger has an `ArrangerToolbar` (`components/ArrangerTrackHeader.tsx:374`, used `ArrangerPanel.tsx:1479`) but it is only a status message and a zoom readout: no tools. Time selection exists only in the note editor (`src/components/PianoRoll/PianoRoll.tsx:1040,1453`, `NotesEditor.tsx:147,416,798`).
- Empty click never deselects: `selectedId` is set to null only in `ObjectsPanel.tsx:136` and `OutlinerPanel.tsx:211,222`.
- Note editor follows only `editorTarget` (`CompositionWorkbench.page.tsx:144`), set by `openDataBlockEditor` (`:370-376`), which the Arranger calls only on double-click (`ArrangerPanel.tsx:1305-1314`). That is the cause of "takes a double-click".
- Master is not a track: scene fields `masterGainDb/masterMute/masterInserts` (`scene/sceneTypes.ts:74-77`), row `ArrangerMasterRow.tsx`, no Outliner row, no master kind in `propertiesTarget.ts`; Properties tab list in `scene/sceneSession.ts:42-47`.
- Header/timeline offset: `NAME_REM = 14rem` (`components/arrangerController.ts:29`), `timelineLayout` / `layout.origin` in `ArrangerPanel.tsx:425,1516,1536`; definition not traced yet (M2 builder).
- Volume: Properties commits `setGainDb` only on release (`ChannelStripInspector.tsx:527-543`, `Kit.tsx:783-820`); the mixer reads committed scene data (`MixerStrips.tsx:127`). Fix: feed the preview value to the mixer.
- Overlap to read before M3/M4: `old/ARC.fixes-2.md`, `old/HANDOFF.fixes-2.md`. BACKLOG: time-selection styling item, arrow keys for time selection.

## Shared touches (locks taken)
G1 locks (check-boundaries.mjs, ui-controls-baseline.json, .claude hooks and both settings.json, .githooks/pre-commit) taken and released 2026-12-03, commit 261ce31, W-155.

## Open questions for human
- "Grid selection for arranger" (original list) is not in the arc until the human gives one concrete example (box-select clips, or select a grid cell/range?).
- Pre/post fader default proposed: post-fader, with a Pre/Post toggle per send (second arc).

## Next action
Arc close: ask the human for the arc-end gate (`node scripts/gate-receipt.mjs check:workbench --arc workbench`, GOVERNANCE-14; run only on their yes), then update docs/ (Properties tabs, Master track, clip edge, rhythm fields, loop brace), archive ARC/PROGRESS as old/ARC.etude-fixes.md and old/PROGRESS.etude-fixes.md, delete HANDOFF.md, refresh DIGEST.md. Backlog candidates not yet written: rhythm to notes with a drum mapping.
