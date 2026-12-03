#!/usr/bin/env python3
"""Tests for guard_formatter.py: feeds each command to the hook as Claude Code does and checks the exit code.

Run from anywhere: `python .claude/hooks/test_guard_formatter.py` (exit 0 = all pass). The hook resolves package
scripts from the real `shell/package.json`, so the cases follow that file's `oxlint` / `stylelint` scripts.
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HOOK = os.environ.get("GUARD_HOOK") or os.path.join(HERE, "guard_formatter.py")  # GUARD_HOOK: test another copy
SHELL_DIR = os.path.dirname(os.path.dirname(HERE))

BLOCK = [
    # GOVERNANCE-16 gap (2026-12-01, M4b): the package script appends `.`, so named files still mean the whole project
    "corepack yarn oxlint src/a.ts",
    "corepack yarn oxlint -c oxlint.config.mjs src/a.ts",
    "yarn run oxlint src/a.ts",
    "npm run oxlint -- src/a.ts",
    "corepack yarn stylelint src/a.css",
    "node .yarn/releases/yarn-4.18.0.cjs run oxlint src/a.ts",
    "$env:PATH=\"x\"; corepack yarn oxlint src/ui/Kit.tsx",
    # whole-project checks (GOVERNANCE-16)
    "corepack yarn oxlint",
    "oxlint -c oxlint.config.mjs .",
    "corepack yarn lint",
    "corepack yarn format:test",
    "stylelint \"**/*.css\"",
    # writers (2026-11-16)
    "oxfmt src",
    "corepack yarn oxfmt -c oxfmt.config.mjs",
    "corepack yarn format:write",
    "oxlint --fix src/a.ts",
    "prettier --write src/a.ts",
]

ALLOW = [
    "node_modules/.bin/oxlint -c oxlint.config.mjs src/a.ts",
    "..\\node_modules\\.bin\\oxlint.cmd -c ..\\oxlint.config.mjs ui/Kit.tsx pages/x.test.tsx",
    "npx oxlint -c oxlint.config.mjs src/a.ts",
    "corepack yarn exec oxlint -c oxlint.config.mjs src/a.ts",
    "corepack yarn oxfmt -c oxfmt.config.mjs --check src/a.ts",
    "oxfmt --stdin-filepath src/a.ts",
    "corepack yarn vitest src/ui/Kit.test.tsx",
    "corepack yarn check:workbench",
    "corepack yarn check:fast src/ui/Kit.tsx",
    "corepack yarn typecheck",
    "git commit -m \"yarn oxlint src\"",
    "grep format:write package.json",
]


# A session started at the repo root (GOVERNANCE-20): no package.json there, the hook falls back to shell/'s.
REPO_ROOT = os.path.dirname(SHELL_DIR)
ROOT_BLOCK = [
    "cd shell && corepack yarn oxlint src/a.ts",
    "Set-Location shell; corepack yarn lint",
    "cd shell; oxfmt src",
]


def exit_code(command, cwd=SHELL_DIR):
    payload = json.dumps({"tool_name": "PowerShell", "tool_input": {"command": command}, "cwd": cwd})
    return subprocess.run([sys.executable, "-I", HOOK], input=payload, text=True, capture_output=True).returncode


def main():
    failures = []
    for command in BLOCK:
        code = exit_code(command)
        if code != 2:
            failures.append(f"expected BLOCK (2), got {code}: {command}")
    for command in ROOT_BLOCK:
        code = exit_code(command, REPO_ROOT)
        if code != 2:
            failures.append(f"expected BLOCK (2) from the repo root, got {code}: {command}")
    for command in ALLOW:
        code = exit_code(command)
        if code != 0:
            failures.append(f"expected ALLOW (0), got {code}: {command}")
    total = len(BLOCK) + len(ROOT_BLOCK) + len(ALLOW)
    for line in failures:
        print("FAIL " + line)
    print(f"{total - len(failures)} / {total} passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
