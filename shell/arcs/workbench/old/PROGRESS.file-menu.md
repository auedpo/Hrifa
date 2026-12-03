# PROGRESS: Workbench File menu (`file-menu`)

## Status
- Arc: workbench, topic `file-menu` (`arcs/workbench`); previous arc archived as `old/ARC.horizon-1.md`, `old/PROGRESS.horizon-1.md`
- Current milestone: none (arc CLOSED 2026-12-02)
- State: closed; branch `worktree-file-menu` pushed, awaiting the human's merge into `main`
- Worktree: `.claude/worktrees/file-menu`, branch `worktree-file-menu`

## Log
| Milestone | Result | Test status | Notes / decisions made |
| --------- | ------ | ----------- | ---------------------- |
| Setup (2026-12-02) | Archived `horizon-1`; `ARC.md` approved | - | human: "A: keep settings+layout", "New arc, archive horizon-1" |
| C0 (2026-12-02) | Locks: none. Other arcs unchanged since horizon-1 C0 (same day). Next `W-` id `W-153`. | - | No other page imports `ProjectMenu`/`ExportWavModal` |
| Tooling fix (2026-12-02) | Pre-commit size baseline was empty in a worktree (`GIT_DIR` exported to hooks) → `gitEnvForShell` in `check-boundaries.mjs` | `boundaries.test.ts` 18/18 | commit `320ffc1`; lock taken and released |
| M1 build (2026-12-02) | File trigger + `square-menu` icon, New project (option A), Export WAV… in the menu; header button removed | `projects.test.tsx` 30/30 (re-run by orchestrator); typecheck, oxfmt `--check`, oxlint clean | builder fresh, 94.7k tokens, 26 calls; human: "looks good" |
| M1b build (2026-12-02) | `square-code` on Developer; header left cell = [File][Developer] │ workspaces; both popovers `bottom-start` | `DeveloperMenu.test.tsx` 3/3; oxfmt `--check`, oxlint, stylelint clean | orchestrator direct (look only); human: "are the workspace buttons sitting off center vertically?" + Blender screenshot → menus and divider get the tabs' 3px top inset so labels share one line; human: "remove the button outlines for file / dev ... keep the space between them" → `.headerMenus` pulldown override (no fill/outline, `--panel-slot` on hover/open) + `UI-RULES.md` §3 exception; superseded by M2 before a look |
| M2a build (2026-12-02) | Popover → Mantine `Menu` per the M2 table; Save/Save as/Overwrite modals; Export (picker or download, `exportFileName`); Import add+open; status as bottom-left `Notification` (no `@mantine/notifications`) | `projects.test.tsx` 38/38, `projectExportFile.test.ts` 4/4, typecheck exit 0 (all re-run by orchestrator); oxfmt/oxlint clean | builder fresh, 133k tokens, 59 calls; open look items: status pop-up placement, current/unsaved indicator now only in Manage |
| M2b build (2026-12-02) | Manage projects modal → `components/ManageProjectsModal.tsx` (7.3 KB); `ProjectMenu.tsx` 23.5 KB | `projects.test.tsx` 38/38, typecheck exit 0 (re-run by orchestrator); oxfmt/oxlint clean | builder resumed, 147k tokens reported (incl. carried context), 12 calls; builder total ~280k → next run fresh |
| M2c (2026-12-02) | human: "can we get a confirm button for the load layout? with the text "Load layout into project?" ... change backup all projects to "Export all projects" otherwise - looks good!" → inline Layout confirm (same pattern as Delete), button renamed | `projects.test.tsx` 39/39 (+1 test); typecheck exit 0; oxfmt/oxlint clean | orchestrator direct; status pop-up + tab-title marker still open (human looking) |
| M2d (2026-12-02) | human: "top left ... pop and be dismissable or fade in a few seconds"; "could the tab really show that?"; "maybe also the file icon/tab could get an asterisk too?" → status top-left under the header, fade in/out, closable, auto-fade 4 s; `document.title` = `[* ]<name> — Composition Workbench` (restored on unmount); `File *` with the star's space always kept | `projects.test.tsx` 40/40 (+1); typecheck exit 0; oxfmt/oxlint clean; `ProjectMenu.tsx` 25.8 KB | orchestrator direct; human: "can the tab title after the project be called - comma? Thats my working name" → `APP_TAB_NAME = 'comma'` (40/40); human: "fading looks good ... doesnt go away completely until i mouse over it" → Mantine `Transition` (rAF-driven exit) replaced by a CSS opacity transition ending in `visibility: hidden` (40/40, typecheck 0); human: "looks good and that timing is fine" |
| Review + fixes (2026-12-02) | Reviewer PASS with 4 fixes by orchestrator: missing space in the Unsaved-changes sentence, Export disabled while the desk loads (status if unreadable), Save as unchanged name → Overwrite prompt, exported Untitled project named like its file (`exportProjectName`); + tests: full sentence, AbortError silent, multi-import, Save first before New, Save as overwrite | `projects.test.tsx` 44/44, `projectExportFile.test.ts` 5/5, typecheck exit 0, oxfmt/oxlint clean | reviewer fresh 74k tokens, 14 calls; `W-153`; page `ARCHITECTURE.md` updated; no `docs/` page names the menu; commit `fef3749`, locks released `3b8f35d` |
| Arc close (2026-12-02) | Gate on the human's yes ("yes") | `corepack yarn check:workbench` exit 0: 248/248 files, 3082 passed, 1 skipped; typecheck/boundaries/format/lint/stylelint clean; receipt `e3b0c44298fc1c14` in `RECEIPTS.md` | Gate ran twice: once directly, once via `gate-receipt.mjs` (the receipt script runs the gate itself) |

## Shared touches (locks taken)
- `src/pages/composition-workbench/` (menu files), `src/pages/CompositionWorkbench.page.tsx`, `UI-RULES.md`: taken 2026-12-02 for M1–M2, released after the M1–M2 commit.

## Open questions for human
- None.

## Next action
None: arc closed. The human merges `worktree-file-menu` into `main`; the next workbench arc starts from `BACKLOG.md` (Horizon 1 Etude Test item first).
