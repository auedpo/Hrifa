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
Also blocks (human, 2026-12-03: "they should not be getting run period"; it used to ask, and approving was the cost):
  - `check:fast` / `test:related` with no file names (it then takes every changed file, barrels included)
  - `vitest` with no file, a folder, a bare name filter, or a loop whose items are not literal test files (a whole
    suite or folder run). A loop over literal test files is read as one run per file and allowed.
The human can still run a broad suite themselves with `!`.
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
            return (BLOCK, f"`{prog}` with no file names runs `vitest related` on every changed file, barrels "
                           "included. Name the test file instead (`corepack yarn vitest <test file>`).")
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
            return (BLOCK, "this `vitest` run names no test file literally (a whole suite, a folder, a bare name "
                           "filter, or a loop over something that is not a literal list of test files). Never run "
                           "it: name each test file in its own command (`corepack yarn vitest <test file>`). The "
                           "human runs a broad suite themselves with `!` when they want one.")
        return None
    return None


MAX_LOOP_ITEMS = 50
PS_ASSIGN = re.compile(r"\$(\w+)\s*=\s*(?:\"([^\"$`]*)\"|'([^']*)')")
SH_ASSIGN = re.compile(r"(?<![\w$])(\w+)=(?:\"([^\"$`]*)\"|'([^']*)')")
PS_LOOP = re.compile(r"foreach\s*\(\s*\$(\w+)\s+in\s+(.*?)\)\s*\{", re.IGNORECASE)
SH_LOOP = re.compile(r"\bfor\s+(\w+)\s+in\s+(.*?)\s*;\s*do\b")
LOOP_ITEM = re.compile(r"\"([^\"]*)\"|'([^']*)'|([^\s,]+)")


def sub_vars(text, values):
    """Replace `$name` / `${name}` for each known name; unknown variables stay (and then fail the file test)."""
    def one(match):
        return values.get(match.group(1) or match.group(2), match.group(0))
    return re.sub(r"\$\{(\w+)\}|\$(\w+)(?!\w)", one, text)


def expand_loops(command):
    """A literal loop (`foreach ($f in "a.test.ts","b.test.ts") { ... vitest $f ... }`, or `for f in a b; do ...`)
    stands for one command per item, so the check reads each item as if it had been typed. Only when every item
    is a literal, file-looking path after substituting earlier plain `$x = "literal"` assignments; otherwise None
    (the loop is not understood and the normal check, which asks for an unnamed file, applies)."""
    values = {}
    for pattern in (PS_ASSIGN, SH_ASSIGN):
        for m in pattern.finditer(command):
            values[m.group(1)] = m.group(2) if m.group(2) is not None else m.group(3)
    for pattern in (PS_LOOP, SH_LOOP):
        m = pattern.search(command)
        if not m:
            continue
        var, raw = m.group(1), m.group(2)
        items = []
        for a, b, c in LOOP_ITEM.findall(raw):
            items.append(sub_vars(a or b or c, values))
        if not items or len(items) > MAX_LOOP_ITEMS:
            return None
        if any(re.search(r"[$`*?(){}]", i) or not re.search(r"\.[A-Za-z0-9]+$", i) for i in items):
            return None
        return [sub_vars(command, {var: item}) for item in items]
    return None


def unwrap_loops(command):
    """Turn loop headers and braces into `;` so the body's commands are checked as segments of their own (without
    this, a segment starting `foreach (...) { corepack yarn vitest ...` has `foreach` as its program and is skipped)."""
    command = PS_LOOP.sub(";", command)
    command = re.sub(r"\bfor\s+\w+\s+in\s+[^;]*;\s*do\b", ";", command)
    command = re.sub(r"\bdone\b", ";", command)
    return command.replace("{", ";").replace("}", ";")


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
    segments = []
    for variant in expand_loops(command) or [command]:
        segments.extend(split_command(unwrap_loops(strip_bodies(variant))))
    for segment in segments:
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
    asks = list(dict.fromkeys(asks))
    if asks:
        print(json.dumps({"hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "ask",
            "permissionDecisionReason": "Test-scope check (GOVERNANCE-19): " + " ".join(asks),
        }}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
