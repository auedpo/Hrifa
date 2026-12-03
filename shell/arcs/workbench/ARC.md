# ARC: Workbench File menu and New project (`arcs/workbench`, topic `file-menu`)

Rules: `shell/WORKFLOW.md`. Status: **APPROVED by human 2026-12-02** ("can we quickly go through an 'arc' that allows the user to create a new project?"). Previous arc archived as `old/ARC.horizon-1.md`, `old/PROGRESS.horizon-1.md` (its 30-Second Etude Test is in `BACKLOG.md`).

## Goal
The header's Projects popover becomes a **File** menu: trigger is the Lucide `square-menu` icon (ported to 16×16) with the text "File"; it gains **New project**; and **Export WAV** moves into it (the separate header button goes away; the existing `ExportWavModal` is reused).

## Human's words (quote in every brief)
- "allows the user to create a new project"
- "change the bookmark icon for the projects menu? maybe lucid ... square-menu with the text "File""
- "we can also put export wave modal in there"

## Parameters
- Owned paths: `arcs/workbench/`.
- Shared paths it may touch (lock rows in `arcs/LOCKS.md` while edited, released after the path-scoped commit): `src/pages/composition-workbench/` (only `components/ProjectMenu.tsx`, `components/ExportWavModal.tsx`, `projects.ts` and their tests), `src/pages/CompositionWorkbench.page.tsx` (remove the header `ExportWavButton`).
- Check command (arc close only, on the human's yes, `GOVERNANCE-14`): `corepack yarn check:workbench`. No `package.json` change.
- Tests while building: ONLY the named test files (`corepack yarn vitest <file>`); format/lint by named files (`oxfmt -c oxfmt.config.mjs --check <files>`, `oxlint -c oxlint.config.mjs <files>`) plus `corepack yarn typecheck`.
- `DECISIONS.md` prefix: `W` (next id `W-153`).
- Work happens in worktree `.claude/worktrees/file-menu` (branch `worktree-file-menu`), merged to `main` by the human.

## Non-goals
- No change to Save/Open/Rename/Delete/Import/Export-to-file/Demo behavior; no new storage keys; no change to `ExportWavModal` internals.

## Milestones

### M1: File menu, New project, Export WAV inside
- Scope: `ProjectMenu.tsx` (+ its test), `projects.ts` (a `newProjectRecord()` or `openNewProject` helper if needed, + its test), `ExportWavModal.tsx` (only if the trigger needs exporting differently), `CompositionWorkbench.page.tsx` (drop `<ExportWavButton />`).
- Behavior (checkpoint decision, human 2026-12-02, option A): **New project clears scenes, tracks and the desk; transport + preview voices (settings) and the workspace layout stay.** Mechanism: `openProjectRecord({ project: { entries: {}, desk: [] , ...}, includeSettings: false, includeLayout: false })`, current project marker → Untitled (`id: ''`, not dirty), then reload. Unsaved changes → the existing "Unsaved changes" dialog (Cancel / Discard / Save first), same as Open.
- Scenarios:

  | Start | Action | Result |
  | --- | --- | --- |
  | Saved project "Etude", not dirty, tempo 90, 3 workspaces, 40 desk blocks | File → New project | Reload; Untitled, not dirty; no scenes/tracks beyond first-visit defaults; desk empty; tempo 90 and 3 workspaces kept; "Etude" still in the project list |
  | Same, but with unsaved changes | File → New project | "Unsaved changes" dialog; Cancel = nothing; Discard = as above; Save first = saves "Etude" then as above |
  | Any | File → Export WAV… | Menu closes, existing Export WAV modal opens |
  | Header | Look | No separate "Export WAV" button; trigger reads [square-menu icon] File |

- Acceptance:
  - [ ] Test: New project calls the open path with an empty record, `includeSettings: false`, `includeLayout: false`, writes an Untitled marker and reloads
  - [ ] Test: dirty → dialog; Discard runs New project; Cancel does not
  - [ ] Test: File → Export WAV opens the modal (dialog titled "Export WAV")
  - [ ] Header has no standalone Export WAV button; trigger has accessible name "File"
  - [ ] `W-153` row in `DECISIONS.md`
  - [ ] Human looked: "<quote>"
- Human checkpoint after: yes (look)

### Arc close
- Gate `corepack yarn check:workbench` on the human's yes.

## Stop-and-ask conditions
- A criterion can't be met after 2 builder attempts; any look decision not above; a needed path outside Scope.

## Budget
One builder run, 100k tokens, ~50 tool calls; max 2 attempts.
