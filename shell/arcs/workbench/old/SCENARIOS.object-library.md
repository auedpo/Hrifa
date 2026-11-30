# SCENARIOS: Object Library & Linked Aliases (M5a)

Status: CONFIRMED by the human (2026-11-29). Visual refinements confirmed at M5a checkpoint:
- **Alias marker** on Arranger blocks = clean small chain-link icon in header (existing `ShareLinkIcon` position; no pill, italic, or dashed rail). An Alias never shows a second shared-data badge.
- **Non-alias shared data-block (`W-79`)** = existing sibling selection highlight + muted data-block dots icon (Properties Data icon shape, muted) only when not an Alias.
- **Arranger context menu** includes Bitwig-style hot-swap submenu (swap source Library Object on an Alias; swap data-block on a plain Object) alongside `Make Unique`, `Fit to source`, and `Add to Library`.

Automated tests in M5c will implement every row of Section 2 directly.

Words used here:
- **Library Object** = an ordinary `ObjectData` record with `trackRef: null`, `parentRef: null`, listed in no collection's `memberRefs`. Project-wide (not per scene), never plays in Arranger playback.
- **Alias** = a placed `ObjectData` whose optional `sourceObjectRef` points to a Library Object (one level only — never to another Alias). Shares source musical content & transforms; owns its own timeline placement.
- **Independent Copy** = a placed `ObjectData` with `sourceObjectRef: null` (or omitted), owning its own copy of all fields.

---

## 1. Confirmed Share / Keep Table

| Field | Owned by Source (shared across all Aliases) | Owned per Alias (independent) |
| --- | :---: | :---: |
| `primaryDataRef` | **Shared** | — |
| `modifiers` | **Shared** | — |
| `registerSpan`, `registerMapping` | **Shared** | — |
| `mapping` (`loop` / `stretch` / `one-shot`) | **Shared** | — |
| Future object automation | **Shared** | — |
| `trackRef`, `parentRef`, `lane` | — | **Per alias** |
| `timeSpan.start` | — | **Per alias** |
| `timeSpan.duration` (defaults to source duration on drop; **Fit to source** resets) | — | **Per alias** |
| `contentOffset` | — | **Per alias** |
| `mute` | — | **Per alias** |

---

## 2. Behavioral Scenario Table (Test Blueprint for M5c)

Project setup: Scene `"Song"` has Collection `"Piano"` with Tracks `"RH"` and `"LH"`. Library Object `"Verse Chords"` (`trackRef: null`, `parentRef: null`, in no collection) links `"Verse Chords Notes"` (4 bars), has modifier `"Transpose +2"`, `mapping: 'loop'`, `timeSpan.duration = 16 qn` (4 bars).

| # | Start | Action | Expected Result |
| --- | --- | --- | --- |
| 1 | `"Verse Chords"` has 2 Aliases on `"RH"` (`Alias A` at bar 1, `Alias B` at bar 5) | Edit `"Verse Chords"` modifier (or edit modifiers while `Alias A` is selected in Properties) from `+2` to `+5` | Source's `modifiers` updates to `+5`; **both `Alias A` and `Alias B`** evaluate and sound at `+5` immediately (sharing the evaluator's cycle cache). |
| 2 | `Alias A` (4 bars) and `Alias B` (4 bars) both point to `"Verse Chords"` | Trim `Alias A` right edge to 2 bars (or mute `Alias A`, or change `Alias A`'s `contentOffset`) | `Alias A` becomes 2 bars; **`Alias B` stays 4 bars** (and unmuted / offset 0); `"Verse Chords"` library length stays 4 bars. Clicking **Fit to source** on `Alias A` restores `Alias A` to 4 bars. |
| 3 | `Alias A` and `Alias B` point to `"Verse Chords"` | Run **Make Unique** on `Alias A`, then add/edit a modifier on `Alias A` | `Alias A` receives a deep copy of all shared fields (`primaryDataRef`, `modifiers`, `registerSpan`, `registerMapping`, `mapping`) and clears `sourceObjectRef`. Subsequent edits to `Alias A` affect **only `Alias A`**; `"Verse Chords"` and `Alias B` are unchanged. |
| 4 | `"Verse Chords"` has 2 Aliases (`Alias A`, `Alias B`) on the timeline | Delete `"Verse Chords"` from the Objects panel | `onRefDeleted` (and `deleteBlockFromProject`) **makes `Alias A` and `Alias B` unique first** (copying shared fields onto each and clearing `sourceObjectRef`), then removes `"Verse Chords"`. **Timeline output is bit-for-bit identical** — nothing goes silent or disappears. |
| 5 | Objects panel shows `"Verse Chords"` | **Alt-drag** `"Verse Chords"` onto Track `"LH"` at bar 3 | Creates an **independent copy** (`sourceObjectRef: null`) with copies of the shared fields. Editing `"Verse Chords"` later does **not** change the Alt-dragged copy. |
| 6 | `Alias A` is on Track `"RH"` at bar 1 | **Duplicate** `Alias A` (via `duplicateObject`, `duplicateObjectLinked`, `copyObject`, or duplicating Track `"RH"`) | New Object is **another Alias of `"Verse Chords"`** (`sourceObjectRef` preserved). Source's alias count increases by 1. |
| 7 | Project contains Library Object `"Verse Chords"` (with 2 Aliases) and unused Library Object `"Syncopated Fill"` (0 Aliases) | Save project to JSON and reload (running `migrateTracks` and validation) | Both Library Objects survive load with `trackRef: null`, `parentRef: null`, in no collection (`migrateTracks` does not claim them). Both Aliases retain valid `sourceObjectRef` and identical evaluated playback. |
| 8 | `"Syncopated Fill"` is a Library Object with playable notes and 0 Aliases (and `"Verse Chords"` is a Library Object with 2 Aliases) | Press Play in the Arranger | **Library Objects never sound directly** (evaluator walks only from the active scene's root collection). Only the 2 placed Aliases of `"Verse Chords"` play; `"Syncopated Fill"` produces 0 events in Arranger playback (it only plays when auditioned from its Objects panel card). |

### Additional Operation Checks
- **Add to Library** (Arranger context menu on a plain placed Object `O`): creates a new Library Object `L` holding `O`'s shared fields + `O`'s duration as default length, and converts `O` into `L`'s first Alias (`O.sourceObjectRef = ref(L.id)`). Timeline playback is unchanged.
- **One-level validation (`sceneTypes.ts`):** setting `sourceObjectRef` to an Object that itself has `sourceObjectRef != null` (or to self, or to a non-Object / placed Object) is rejected by validation — chains and cycles are impossible.
- **Desk isolation (`W-68`):** Library Objects never appear as Desk cards and are never counted in Desk `Unused` or removed by Desk `Purge`.

---

## 3. Consumer Table

| Panel or module | Reads | Shows or does |
| --- | --- | --- |
| `scene/sceneTypes.ts` validation | `sourceObjectRef` | Optional ref; one level only (target must be a Library Object, never an alias or self). |
| `scene/sceneTypes.ts` `refs` / `mapRefs` / `onRefDeleted` | Hand-written `source-object` slot | User counts, ref remapping, and make-unique-on-delete rule. |
| `scene/evaluateScene.ts` | `sourceObjectRef` | Resolves shared fields from source; cycle cache (keyed by data-block + modifier stack) shared across all aliases; exports audition helper around `computeStackCycle`. |
| `scene/libraryOps.ts` (new) | `ObjectData`, `sourceObjectRef` | `addLibraryObject`, `addToLibrary`, `placeAlias`, `placeCopy`, `makeUnique`, `fitToSource`. |
| `scene/sceneOps.ts` & `scene/trackOps.ts` | `sourceObjectRef` | `copyObject`, `duplicateObject`, `duplicateObjectLinked`, and duplicate Track keep aliases as aliases (no growth past `sceneOps.ts` `49,152 B` ceiling). |
| `scene/sharedData.ts` / W-79 badge | `primaryDataRef` | Unchanged; Alias marker kept visually separate. |
| `scene/outlinerRows.ts` | `sourceObjectRef` | Alias marker on Outliner row. |
| `components/PropertiesPanel.tsx` | `sourceObjectRef`, `trackRef === null` | Top strip `"Shared Object · N uses · Make Unique"`; routes shared edits to source & per-alias edits to alias; trackless view (no Track tab or path segment) for Library Objects. |
| Arranger (new helper beside `ArrangerPanel.tsx`) | Custom drag MIME (`application/x-hrifa-library-object-id`) | Plain drop = Alias, Alt-drop = Copy; context menu adds `Add to Library`, `Make Unique`, `Fit to source` (never grows `ArrangerPanel.tsx` past `63,488 B`). |
| `components/ObjectsPanel.tsx` (new) + `layout/workbenchWorkspaces.ts` & `workbenchPanels.tsx` | Trackless, collection-less Objects | Dedicated `objects` dock panel beside `desk`; cards (name, data-block, length, mapping, modifier count, alias count), audition, delete, drag source. |
| `projects.ts` & `scene/trackMigration.ts` | Whole stored list | Unchanged (optional field; `migrateTracks` skips collection-less objects); verified by round-trip test. |
| `demoProjects.ts`, `arrangerController.ts` | — | Checked; expected unchanged. |
