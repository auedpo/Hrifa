# HANDOFF: etude-fixes arc (2026-12-03)

Read order after the clear: `shell/CLAUDE.md`, `shell/WORKFLOW.md`, then `arcs/workbench/ARC.md` and `PROGRESS.md` (the work log), `DIGEST.md`, and this file. Delete this file when the arc is archived.

## Where we are
Source: the human's 30-Second Etude Test. Arc = `arcs/workbench/ARC.md` (chunks 1 to 3; chunks 4 to 6 are in `BACKLOG.md` "Etude-test follow-up arc 2").

| Step | State | Commit |
| --- | --- | --- |
| M1 Arranger tool strip (Pointer, Time Selection), click-off deselect, single click opens the note editor, Time tool marker at selection start | done, W-154 | `d27604b` |
| G1 guard: no hand-made controls (`check-boundaries` ratchet, hook asks the human, pre-commit DECISIONS row), W-155 | done | `261ce31` |
| M2 headers under the playhead layer, Follow toggle with Page / Continuous picker (40% lane), live mixer gain, W-156 | done | `0b1f163` |
| M3 Master track selectable | **consumer table drafted, waiting for the human's 3 answers, nothing built** | |
| M4 Properties tabs always present, M5 clip edge drag, M6 loop length grows the data block | not started | |

No reviewer has run on M1, M2 or G1 (the human looked first). Nothing uncommitted except this file and a PROGRESS update.

## M3: what to do next (human asked for the handoff before answering)
The master is NOT a block: scene fields `masterGainDb`, `masterMute`, `masterInserts` (`scene/sceneTypes.ts:74-77`), Arranger row `components/ArrangerMasterRow.tsx` (`MASTER_ROW_ID = 'master'`, already has `onSelect` on the name, line 39), Mixer `MixerMasterStrip` (`components/MixerStrips.tsx` ~719, not selectable), no Outliner row (`scene/outlinerRows.ts`), Properties shows it only under the Scene tab (`components/PropertiesSceneTab.tsx:55-84`, `MasterChannelInspector` in `ChannelStripInspector.tsx`). Properties tabs come from the selected block's kind: `components/propertiesTarget.ts`, `scene/sceneSession.ts:42-65` (`PropertiesKind`, `liveTabs`, `resolvePropertiesTab`); a track shows the `collection` tab relabelled (`PropertiesCollectionTab.tsx:37`). Double-click on a track header does `updateSession({ selectedId })` plus `openDeviceChain?.()` (`ArrangerPanel.tsx:1235`).

Proposed design: selection id `'master'`, new `PropertiesKind` `'master'`, reuse `MasterChannelInspector`. Consumer table to confirm (write it into ARC.md M3 after the human confirms):

| Panel or op | Reads | Shows or does |
| --- | --- | --- |
| Arranger master row | `selectedId` | click selects the master with highlight; double-click selects and opens the device chain (master insert FX); no clips, no drops |
| Mixer master strip | `selectedId` | click selects, same highlight as a track strip |
| Outliner | scene fields | a "Master" row at the bottom with Mute, selectable; not draggable, renamable or deletable |
| Properties | kind `master` | master tab (Output: gain, mute; Insert FX); breadcrumb Scene > Master |
| Properties Scene tab | scene name, settings | master section moves out (one place) |
| Project save/restore | `selectedId` | `'master'` survives restore, never dropped as a stale block id |
| Other `selectedId` readers (play-start follow, note editor, Delete, Outliner reveal) | selected block | ignore `'master'`; no duplicate, no delete |

Three questions for the human (my recommendations in brackets): (1) move the master controls out of the Scene tab [yes, one place]; (2) double-click on the master opens the device chain with the master's inserts [yes]; (3) until M4, the master tab sits in the slot a track's collection tab uses, labelled "Master" [yes]. Then two builders (cost rule 4): (a) types, selection plumbing, restore, ignore-rules; (b) UI in Arranger, Mixer, Outliner, Properties. One concern per run, 100k cap, name the files above in the brief.

## Rules the human enforced this session (all are in the repo, not just here)
- **No invented controls (W-155).** Any new native `<button>`/`<input>`/widget role fails `node scripts/check-boundaries.mjs`; the human is the only authority for new controls; edits touching `ui-controls` files wait for their yes via a hook. Reuse the panel's sibling control (a text toggle is `Button size="compact-xs" variant="light|default"` + `aria-pressed`, like the mixer bar `MixerPanel.tsx:196`; menus are Mantine `Menu`). Put this in every UI brief with the reason.
- Briefs: reproduce first, restate the human's words, and quote them (the first M2a build chased a bug that did not exist as described; M1 had the Time/Pointer marker rules swapped). Tests must prove visible behavior; verify builders' claims by re-running one file.
- `ArrangerPanel.tsx` is over the 40 KiB cap (60,839 bytes): at most 1 KiB growth per commit, put new logic in `ArrangerTools.tsx` / `arrangerFollow.ts` / new files.
- Follow playback rules (W-156): every Play start resets; only real user input pauses for the rest of that play; no raw `addEventListener('keydown')` (use `listen` from `lib/core`, FOUNDATION-3).
- Not covered by the guard (stated, offered): Mantine controls restyled via CSS modules; offer the second ratchet.

## Environment
- Node 24 portable: `$env:PATH="$env:USERPROFILE\tools\node-v24.18.1-win-x64;$env:PATH"` before yarn/vitest; commits need `Agent: claude-code` plus the Co-Authored-By and Claude-Session lines.
- Dev servers: 5174 (human's saved work, theirs), 5173 (old tunnel config, not mine). **Mine, started this session:** vite on 127.0.0.1:5180 and a cloudflared quick tunnel to it (ephemeral URL, was `https://capacity-dentists-superintendent-jade.trycloudflare.com/Hrifa/`; the human tests through it; their saved projects are NOT there, different origin). Stop them (find by command line `5180`) when the human is done; the earlier 5181 test copy is already removed.
- The "audio won't play" scare was the Zen browser, not our code.
- File links: give the human `file:///C:/Data%20Files/Projects/Hrifa/...` URLs (they are clickable in their terminal; bare paths are not).

## Open items for the human
- "Grid selection for arranger" needs one concrete example (not in the arc until then).
- Pre/post fader default proposed: post-fader with a Pre/Post toggle per send (arc 2).
- Zoom readout `100%` is a hand-made button from before the guard; convert or leave.
- Playhead position in Continuous mode is 40% of the lane: the human said "looks good for now".
