#!/usr/bin/env python3
"""PreToolUse guard (Bash and PowerShell): tests are chosen by naming the test file, never by following imports.

Rule (GOVERNANCE-18 / GOVERNANCE-19; `shell/CLAUDE.md`, "Checks", hard rule): after an edit, run only the test
file that covers it with `corepack yarn vitest <test file>`. `check:fast`, `test:related` and `vitest related`
follow imports: given a barrel or widely imported file they pull in dozens of heavy page suites (one run: 46 files,
293 s, 3 timeouts). The human objected twice; a written rule alone was bent, so this hook enforces it.

Blocks (exit 2, message on stderr; the call does not run):
  - `check:fast` / `test:related` / `node scripts/check-fast.mjs` naming a barrel or widely imported file
    (BARREL_NAMES, BARREL_DIRS below)
  - `vitest related` in any form (raw `vitest related` also silently finds nothing on this checkout: path casing)
  - `yarn vitest run ...` (the `vitest` script is already `vitest run`, so it becomes `vitest run run ...`, where the
    extra `run` is a name filter that pulls in unrelated test files)
Asks the human (permissionDecision "ask") before:
  - `check:fast` / `test:related` with no file names (it then takes every changed file, barrels included)
  - `vitest` with no file, a folder, or a bare name filter (a whole suite or folder run: "broad runs only when the
    human asks")
Allows everything else, for example `corepack yarn vitest src/ui/Kit.test.tsx`, `corepack yarn check:fast
src/ui/Kit.tsx`, gate scripts (`check:<arc>`, asked by guard_gate.py) and `corepack yarn typecheck`.

Command parsing is shared with guard_formatter.py (same folder). Tests: `python .claude/hooks/test_guard_test_scope.py`.
A crash exits non-zero but not 2, which Claude Code treats as "hook error, carry on".
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from guard_formatter import (  # noqa: E402  (shared parsing; -I keeps the script folder off sys.path)
    effective_program,
    program_name,
    runs_package_script,
    split_command,
    strip_bodies,
    tokens_of,
    without_redirects,
)

# Keep in step with `shell/CLAUDE.md`, "Checks", hard rule. Compared case-insensitively.
BARREL_NAMES = {"index.ts", "index.tsx", "texts.ts", "ui.tsx", "labstate.ts"}
BARREL_DIRS = ("src/lib/harmonic-field/",)

FAST_SCRIPTS = {"check:fast", "test:related", "check-fast"}
# vitest options that take a separate value (that value is not a file filter)
VITEST_VALUE_OPTS = {
    "-t", "--testnamepattern", "-c", "--config", "--project", "--reporter", "--outputfile", "--pool",
    "--maxworkers", "--minworkers", "--root", "--dir", "--environment", "--shard", "--testtimeout", "--mode",
}
BLOCK, ASK = "block", "ask"


def is_barrel(path):
    p = path.replace("\\", "/").lower()
    return p.rsplit("/", 1)[-1] in BARREL_NAMES or any(d in "/" + p for d in BARREL_DIRS)


def positionals(args, value_opts=()):
    out, skip = [], False
    for a in without_redirects(args):
        if skip:
            skip = False
            continue
        low = a.lower()
        if low in value_opts:
            skip = True
            continue
        if a == "--" or a.startswith("-"):
            continue
        out.append(a)
    return out


def looks_like_file(arg, cwd):
    if cwd and os.path.isdir(os.path.join(cwd, arg)):
        return False
    return re.search(r"\.[A-Za-z0-9]+$", arg) is not None


def check_segment(segment, cwd=""):
    """Return (BLOCK or ASK, reason) when the segment must be stopped, else None."""
    toks = tokens_of(segment)
    for i in range(len(toks) - 1):  # `bash -c "..."`, `powershell -Command "..."`: look inside too
        if toks[i].lower() in ("-c", "-command", "/c", "/k") and re.search(r"\s", toks[i + 1]):
            for sub in split_command(strip_bodies(toks[i + 1])):
                inner = check_segment(sub, cwd)
                if inner:
                    return inner
    idx, prog = effective_program(toks)
    if prog is None:
        return None
    name = program_name(prog)
    args = toks[idx + 1:]

    if name in FAST_SCRIPTS:
        files = positionals(args)
        barrels = [f for f in files if is_barrel(f)]
        if barrels:
            return (BLOCK, f"`{prog}` follows imports, and {', '.join(barrels)} is a barrel or widely imported file: "
                           "it would pull in dozens of heavy page suites. Run the test file that covers your change "
                           "instead: `corepack yarn vitest <test file>`.")
        if not files:
            return (ASK, f"`{prog}` with no file names runs `vitest related` on every changed file, barrels "
                         "included. Approve only if you asked for this run; otherwise name the test file "
                         "(`corepack yarn vitest <test file>`).")
        return None

    if name == "vitest":
        files = positionals(args, VITEST_VALUE_OPTS)
        package = runs_package_script(toks, idx)
        if files and files[0].lower() == "related" or any(a.lower() == "--related" for a in args):
            return (BLOCK, "`vitest related` follows imports into heavy page suites (and raw `vitest related` "
                           "silently finds nothing on this checkout). Run the test file that covers your change: "
                           "`corepack yarn vitest <test file>`.")
        if package and files and files[0].lower() == "run":
            return (BLOCK, "the `vitest` package script is already `vitest run`, so `yarn vitest run <file>` runs "
                           "`vitest run run <file>`, where the extra `run` is a name filter that pulls in unrelated "
                           "test files. Drop the `run`: `corepack yarn vitest <test file>`.")
        if not package and files and files[0].lower() in ("run", "watch", "dev"):
            files = files[1:]  # `npx vitest run <file>`: the binary's own subcommand, not a filter
        if not files or any(not looks_like_file(f, cwd) for f in files):
            return (ASK, "this `vitest` run names no test file (a whole suite, a folder or a bare name filter). "
                         "Broad runs only when the human asks. Approve only if you asked for it; otherwise name "
                         "the test file (`corepack yarn vitest <test file>`).")
        return None
    return None


def main():
    try:
        data = json.load(sys.stdin)
    except Exception:
        return 0
    if data.get("tool_name") not in ("Bash", "PowerShell"):
        return 0
    command = (data.get("tool_input") or {}).get("command") or ""
    cwd = data.get("cwd") or ""
    asks = []
    for segment in split_command(strip_bodies(command)):
        found = check_segment(segment, cwd)
        if not found:
            continue
        kind, reason = found
        if kind == BLOCK:
            sys.stderr.write(
                "Blocked by guard_test_scope.py (.claude/hooks): " + reason + "\n"
                "Rule GOVERNANCE-19 (human, 2026-12-02): name the test file; never choose tests by following "
                "imports (`shell/CLAUDE.md`, Checks, hard rule).\n"
            )
            return 2
        asks.append(reason)
    if asks:
        print(json.dumps({"hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "ask",
            "permissionDecisionReason": "Test-scope check (GOVERNANCE-19): " + " ".join(asks),
        }}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
