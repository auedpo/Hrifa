#!/usr/bin/env python3
"""PreToolUse guard (Bash and PowerShell): block formatter and auto-fix runs that write files.

Why: `oxfmt` writes in place by default and formats the whole project when it is given no path, and
`format:write` covers every file. On 2026-11-16 one such run rewrote 34 unrelated files during a builder run.

Blocks (exit code 2, message on stderr; the tool call does not run):
  - oxfmt without --check and without --stdin-filepath (--help / --version are fine)
  - format:write (a yarn / npm script)
  - stylelint or oxlint with any --fix flag
  - prettier with --write or -w
Also blocks (GOVERNANCE-16, human 2026-12-01) whole-project checks: `oxlint` or `stylelint` with no file names
(this includes the `oxlint` / `stylelint` package scripts) and the `lint` / `format:test` package scripts.
Named files stay allowed: `oxlint -c oxlint.config.mjs src/a.ts`.
A package script named like a tool (`oxlint`, `stylelint`, `oxfmt`, `prettier`) run through yarn / npm / pnpm / bun
(incl. `node .yarn/releases/yarn-*.cjs run`) is judged by its own text with the extra arguments added at the end,
as yarn does: `yarn oxlint src/a.ts` runs `oxlint -c oxlint.config.mjs . src/a.ts`, which is the whole project
(gap found 2026-12-01, M4b). `npx` / `yarn exec` / `yarn dlx` / `node_modules/.bin/...` run the binary itself.
Other scripts (`check:<arc>`, `check:fast`, `vitest`) are not followed: a gate lints its own folders on purpose.
Tests: `python .claude/hooks/test_guard_formatter.py`.
Allows everything else, for example `oxfmt -c oxfmt.config.mjs --check src/a.ts`, `oxfmt --stdin-filepath a.ts`,
`corepack yarn check:hfl`, `git status`.

Only the program a command actually runs is looked at, so `git commit -m "oxfmt --write"` or
`grep format:write package.json` are not blocked.

ALLOW_EXPLICIT_FILES = True also allows `oxfmt [--write] <explicit files>`: every positional argument must be a
plain file path with an extension, no glob characters, and not a directory (it is checked against the real
folder when it exists). A run with no path, a directory, `.` or a glob is still blocked: that is how the
2026-11-16 incident happened. Set it to False to require --check or --stdin-filepath for every oxfmt run.

A crash in this script exits non-zero but not 2, which Claude Code treats as "hook error, carry on": it never
blocks ordinary work by accident.
"""
import json
import os
import re
import sys

ALLOW_EXPLICIT_FILES = True  # human, 2026-11-16: formatting named files is fine; directories, globs and no path are not
WHOLE_PROJECT = "[whole-project] "  # marks a GOVERNANCE-16 block (whole-project lint or format check)

# Words that only launch another program; skipped to find the program that really runs.
WRAPPERS = {
    "corepack", "yarn", "npx", "npm", "pnpm", "bunx", "run", "exec", "dlx", "node", "env", "call",
    "time", "cmd", "cmd.exe", "powershell", "powershell.exe", "pwsh", "&", ".", "--yes", "-y",
    "--no-install", "/c", "/k", "-command", "-c",
}
ENV_ASSIGN = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=")
TOKEN = re.compile(r"\"[^\"]*\"|'[^']*'|\S+")
SPLIT = re.compile(r"&&|\|\||;|\||\n|\r")  # naive splitter: only the fallback for an unbalanced quote
GLOB_CHARS = set("*?{}[]")
# Text that is data, not commands: bash heredoc bodies and PowerShell here-strings.
HEREDOC = re.compile(r"<<-?[ \t]*(['\"]?)([A-Za-z_][A-Za-z0-9_]*)\1[^\n]*\n.*?\n[ \t]*\2[ \t]*(?=\n|$)", re.S)
PS_HERESTRING = re.compile(r"@(['\"])[ \t]*\r?\n.*?\r?\n\1@", re.S)


def strip_bodies(command):
    command = HEREDOC.sub(lambda m: m.group(0).split("\n", 1)[0], command)
    return PS_HERESTRING.sub("@''@", command)


def split_command(command):
    """Split on && || ; | and newlines, but not inside quotes (so a quoted `a; b` is one piece of text)."""
    segments, buf, quote, i, n = [], [], None, 0, len(command)
    while i < n:
        c = command[i]
        if quote:
            buf.append(c)
            if c == quote:
                quote = None
            i += 1
            continue
        if c in "'\"":
            quote = c
            buf.append(c)
            i += 1
            continue
        if command.startswith(("&&", "||"), i):
            segments.append("".join(buf))
            buf = []
            i += 2
            continue
        if c in ";|\n\r":
            segments.append("".join(buf))
            buf = []
            i += 1
            continue
        buf.append(c)
        i += 1
    if quote is not None:  # unbalanced quote: stay safe and fall back to the naive split of the whole command
        return SPLIT.split(command)
    segments.append("".join(buf))
    return segments


def tokens_of(segment):
    out = []
    for t in TOKEN.findall(segment):
        if len(t) >= 2 and t[0] == t[-1] and t[0] in "\"'":
            t = t[1:-1]
        out.append(t)
    return out


def program_name(token):
    base = re.split(r"[\\/]", token)[-1].lower()
    for ext in (".cmd", ".exe", ".bat", ".ps1", ".mjs", ".cjs", ".js"):
        if base.endswith(ext):
            base = base[: -len(ext)]
    return base


YARN_RELEASE = re.compile(r"^yarn-[\d.]+$")  # node .yarn/releases/yarn-4.18.0.cjs run <script>
TOOL_SCRIPTS = ("oxlint", "stylelint", "oxfmt", "prettier")  # package scripts named like the tool they run
SCRIPT_RUNNERS = {"yarn", "npm", "pnpm", "bun"}
BINARY_RUNNERS = {"npx", "bunx", "exec", "dlx"}


def effective_program(tokens):
    """Index and name of the first token that is not a wrapper, an env assignment or a PowerShell $env: set."""
    for i, t in enumerate(tokens):
        low = t.lower()
        if low in WRAPPERS or ENV_ASSIGN.match(t) or low.startswith("$env:") or YARN_RELEASE.match(program_name(t)):
            continue
        return i, t
    return None, None


def runs_package_script(tokens, idx):
    """True when the launchers before the program run a package script (yarn x, npm run x), not the binary."""
    names = [program_name(t) for t in tokens[:idx]]
    if any(n in BINARY_RUNNERS for n in names):
        return False
    return any(n in SCRIPT_RUNNERS or YARN_RELEASE.match(n) for n in names)


def package_scripts(cwd):
    """The `scripts` of the nearest package.json at or above cwd, else of `<cwd>/shell/package.json` (a session
    started at the repo root, GOVERNANCE-20); {} when none is found or it cannot be read."""
    start = cwd or os.getcwd()
    d, candidates = start, []
    for _ in range(8):
        candidates.append(os.path.join(d, "package.json"))
        parent = os.path.dirname(d)
        if parent == d:
            break
        d = parent
    candidates.append(os.path.join(start, "shell", "package.json"))
    for p in candidates:
        if os.path.isfile(p):
            try:
                with open(p, encoding="utf8") as f:
                    return json.load(f).get("scripts") or {}
            except Exception:
                return {}
    return {}


REDIRECT = re.compile(r"^(?:\d+|\*|&)?(?:>>?|<)(\S*)$")  # 2>&1  *>&1  2>$null  >out.txt  2>/dev/null  >  <


def without_redirects(args):
    """Drop redirection tokens (and the target that follows a bare operator): they are not file arguments."""
    out, skip = [], False
    for a in args:
        if skip:
            skip = False
            continue
        m = REDIRECT.match(a)
        if m:
            skip = m.group(1) == ""
            continue
        out.append(a)
    return out


def explicit_files_only(args, cwd=""):
    args = without_redirects(args)
    positional = [a for a in args if not a.startswith("-")]
    # option values (the argument after -c / --config) are not positional paths
    skip = set()
    for i, a in enumerate(args):
        if a in ("-c", "--config", "-f", "--format", "--tsconfig") and i + 1 < len(args):
            skip.add(args[i + 1])
    positional = [a for a in positional if a not in skip]
    if not positional:
        return False
    for p in positional:
        if any(c in p for c in GLOB_CHARS) or p in (".", "..") or p.endswith(("/", "\\")):
            return False
        if not re.search(r"\.[A-Za-z0-9]+$", p):
            return False
        if cwd and os.path.isdir(os.path.join(cwd, p)):
            return False
    return True


def check_segment(segment, cwd="", depth=0):
    """Return a reason string when the segment must be blocked, else None."""
    toks = tokens_of(segment)
    # `bash -c "..."`, `powershell -Command "..."`, `cmd /c "..."`: look inside the quoted command text too.
    for i in range(len(toks) - 1):
        if toks[i].lower() in ("-c", "-command", "/c", "/k") and re.search(r"\s", toks[i + 1]):
            for sub in split_command(strip_bodies(toks[i + 1])):
                inner = check_segment(sub, cwd, depth)
                if inner:
                    return inner
    idx, prog = effective_program(toks)
    if prog is None:
        return None
    name = program_name(prog)
    args = toks[idx + 1:]
    low_args = [a.lower() for a in args]

    # `yarn oxlint <files>` runs the `oxlint` PACKAGE SCRIPT with the files added after its own `.` or glob.
    if name in TOOL_SCRIPTS and depth < 3 and runs_package_script(toks, idx):
        body = package_scripts(cwd).get(prog)
        if body is not None:
            extra = " ".join(f'"{a}"' if re.search(r"\s", a) else a for a in without_redirects(args))
            for sub in split_command(body + (" " + extra if extra else "")):
                inner = check_segment(sub, cwd, depth + 1)
                if inner and inner.startswith(WHOLE_PROJECT):
                    return (WHOLE_PROJECT + f"the `{prog}` package script is `{body}`; file names you add go after "
                            "its own `.` or glob, so it still checks the whole project. Run the tool itself with "
                            f"named files: `node_modules/.bin/{prog} -c {prog}.config.mjs <files>` (PowerShell: "
                            f"`node_modules\\.bin\\{prog}.cmd ...`).")
                if inner:
                    return inner
            return None

    if name == "format:write" or name.endswith(":write") and name.startswith("format"):
        return "`format:write` rewrites every file in the repo."
    if name == "oxfmt":
        if any(a in ("--help", "-h", "--version", "-v") for a in low_args):
            return None
        if "--check" in low_args or any(a.startswith("--stdin-filepath") for a in low_args):
            return None
        if ALLOW_EXPLICIT_FILES and explicit_files_only(args, cwd):
            return None
        return ("`oxfmt` writes files in place by default and formats the whole project when given no path, "
                "a directory or a glob. Name each file exactly (for example `oxfmt -c oxfmt.config.mjs src/a.ts`), "
                "or use `--check <files>` to test, or `--stdin-filepath <name>` to print formatted text.")
    if name in ("stylelint", "oxlint"):
        if any(a == "--fix" or a.startswith("--fix-") or a.startswith("--fix=") for a in low_args):
            return f"`{name} --fix` rewrites files."
        if any(a in ("--help", "-h", "--version", "-v") for a in low_args):
            return None
        if not explicit_files_only(args, cwd):
            return (WHOLE_PROJECT + f"`{name}` with no file names checks the whole project (the `{name}` "
                    f"package script passes `.` or a glob). Name the files: `{name} -c {name}.config.mjs <files>`.")
        return None
    if name in ("lint", "format:test"):
        return (WHOLE_PROJECT + f"the `{name}` package script checks every file in the project. Name the files: "
                "`oxlint -c oxlint.config.mjs <files>`, `oxfmt -c oxfmt.config.mjs --check <files>`, "
                "or `corepack yarn check:fast <files>`.")
    if name == "prettier":
        if "--write" in low_args or "-w" in low_args:
            return "`prettier --write` rewrites files."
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
    for segment in split_command(strip_bodies(command)):
        reason = check_segment(segment, cwd)
        if reason and reason.startswith(WHOLE_PROJECT):
            sys.stderr.write(
                "Blocked by guard_formatter.py (.claude/hooks): " + reason[len(WHOLE_PROJECT):] + "\n"
                "Rule GOVERNANCE-16 (human, 2026-12-01): no whole-project lint or format check from an agent; "
                "194 such runs cost about 29 minutes when the named files take 0.5 s. CI still runs them.\n"
            )
            return 2
        if reason:
            sys.stderr.write(
                "Blocked by guard_formatter.py (.claude/hooks): " + reason + "\n"
                "Rule (human, 2026-11-16): no formatter or auto-fix may write over the repo. "
                "Allowed: `oxfmt -c oxfmt.config.mjs <exact files>` or `--check <exact files>`. "
                "Ask the human before any directory, glob or whole-repo format.\n"
            )
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
