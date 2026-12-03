# ARC: Workbench File menu and New project (`arcs/workbench`, topic `file-menu`)

Rules: `shell/WORKFLOW.md`. Status: **APPROVED by human 2026-12-02** ("can we quickly go through an 'arc' that allows the user to create a new project?"). Previous arc archived as `old/ARC.horizon-1.md`, `old/PROGRESS.horizon-1.md` (its 30-Second Etude Test is in `BACKLOG.md`).

## Goal
A traditional File menu in the workbench header (New / Open › / Import / Save / Save as / Export / Demo projects › / Export audio), File and Developer as Blender-style pulldowns before the workspace tabs, and the project's unsaved state shown in the tab title and on the File menu.

## Parameters
- Owned paths: `arcs/workbench/`.
- Shared paths it touched (lock rows in `arcs/LOCKS.md`, released after the path-scoped commit): `src/pages/composition-workbench/` (`components/ProjectMenu.tsx`, `components/ManageProjectsModal.tsx` (new), `components/DeveloperMenu.tsx`, `components/ExportWavModal.tsx`, `projectExportFile.ts` (new), `CompositionWorkbench.module.css`, `ARCHITECTURE.md`, `projects.test.tsx`, `projectExportFile.test.ts`), `src/pages/CompositionWorkbench.page.tsx`, `UI-RULES.md`; setup fix `scripts/check-boundaries.mjs` + `src/lib/core/boundaries.test.ts` (`320ffc1`).
- Check command (arc close only, on the human's yes, `GOVERNANCE-14`): `corepack yarn check:workbench`.
- `DECISIONS.md`: `W-153`.
- Work happens in worktree `.claude/worktrees/file-menu` (branch `worktree-file-menu`), merged to `main` by the human.

## Non-goals
- No new storage keys or project format change; no change to `ExportWavModal` internals or the shared dock `WorkspaceTabs`.

## Finished milestones (detail: `PROGRESS.md` log, `W-153`, git history)
- M1: File trigger (`square-menu`), New project (option A: settings + layout kept), Export WAV moved into the menu. Human: "looks good".
- M1b: `[File][Developer] │ workspaces`, `square-code`, borderless pulldowns, labels on the tabs' line (`UI-RULES.md` §3 exception).
- M2a–M2d: traditional `Menu` with submenus, Save / Save as / Overwrite, Export (on-screen, save picker, `projectExportFile.ts`), Import (add + open), Manage projects window (Layout confirm, "Export all projects"), top-left fading status, `[* ]<name> — comma` tab title and `File *`. Human: "looks good and that timing is fine".
- Review: PASS with 4 fixes (sentence space, Export disabled while the desk loads, Save as unchanged → Overwrite prompt, exported project named like its file) + 4 tests.

## Arc close
- [x] `corepack yarn check:workbench` passes (on the human's yes; receipt via `node scripts/gate-receipt.mjs check:workbench --arc workbench`)

## Stop-and-ask conditions
- Gate red in files outside this arc's paths (rule 14); any new look decision.
