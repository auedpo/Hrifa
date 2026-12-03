# PROGRESS

## Status
- Arc: workbench / etude-fixes (`arcs/workbench`)
- Current milestone: M2 scenarios (ARC.md approved by the human 2026-12-03 with two amendments: M1 gains a Pointer + Time Selection toolbar; M5 is about the data block's length/loop)
- State: M1 committed; M2 scenarios awaiting human confirmation

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| M1 | DONE 2026-12-03, human: "Looks good onto m2"; W-154 (builder ~158k tokens over 4 runs, resumed; no reviewer run, human looked first) | `ArrangerPanel.tools.test.tsx` 6/6 (re-run by orchestrator), `playStart` 11/11, `ArrangerPanel.test` 27 pass 1 skipped, typecheck clean | New `ArrangerTools.tsx`; ArrangerPanel.tsx 60,842 B (over cap, +993 B); tool state not saved |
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
None yet.

## Open questions for human
- "Grid selection for arranger" (original list) is not in the arc until the human gives one concrete example (box-select clips, or select a grid cell/range?).
- Pre/post fader default proposed: post-fader, with a Pre/Post toggle per send (second arc).

## Next action
Confirm M2 scenarios with the human (track headers vs playback offset; live volume in the mixer), then brief one builder per concern.
