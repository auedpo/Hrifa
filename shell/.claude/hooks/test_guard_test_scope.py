#!/usr/bin/env python3
"""Tests for guard_test_scope.py: feeds each command to the hook as Claude Code does and checks the outcome.

Run from anywhere: `python .claude/hooks/test_guard_test_scope.py` (exit 0 = all pass).
BLOCK = exit 2; ASK = exit 0 with a permissionDecision "ask"; ALLOW = exit 0 and no output.
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HOOK = os.environ.get("GUARD_HOOK") or os.path.join(HERE, "guard_test_scope.py")
SHELL_DIR = os.path.dirname(os.path.dirname(HERE))

BLOCK = [
    # barrels through the import-following runners
    "corepack yarn check:fast src/pages/composition-workbench/scene/modifiers/index.ts",
    "corepack yarn check:fast src/ui/Kit.tsx src/pages/harmonic-field-lab/texts.ts",
    "corepack yarn test:related src/lib/harmonic-field/lattice.ts",
    "npm run check:fast -- src\\pages\\harmonic-field-lab\\labState.ts",
    "node scripts/check-fast.mjs --tests-only src/ui.tsx",
    "node .yarn/releases/yarn-4.18.0.cjs run check:fast src/pages/x/index.tsx",
    "$env:PATH=\"x\"; corepack yarn check:fast src/a/index.ts",
    "cd shell && corepack yarn check:fast src/a/index.ts",
    # vitest related in any form
    "npx vitest related src/ui/Kit.tsx",
    # a loop does not hide a blocked form
    "foreach ($f in \"src/a.ts\",\"src/b/index.ts\") { corepack yarn check:fast $f }",
    "foreach ($f in \"src/a.test.ts\") { corepack yarn vitest run $f }",
    "node_modules/.bin/vitest related --run src/a.ts",
    "corepack yarn vitest related src/a.ts",
    # the doubled `run`
    "corepack yarn vitest run src/ui/Kit.test.tsx",
    "yarn vitest run src/a.test.ts",
]

ASK = [
    "corepack yarn check:fast",
    "corepack yarn check:fast --types",
    "corepack yarn test:related",
    "corepack yarn vitest",
    "corepack yarn vitest src/pages/composition-workbench",
    "corepack yarn vitest ScenePanels",
    # loops the hook cannot read as literal file lists
    "foreach ($f in Get-ChildItem src) { corepack yarn vitest $f }",
    "foreach ($f in \"src/a.test.ts\",\"src/b\") { corepack yarn vitest $f }",
    "foreach ($f in $files) { corepack yarn vitest $f }",
    "corepack yarn vitest $f",
]

ALLOW = [
    "corepack yarn vitest src/ui/Kit.test.tsx",
    "corepack yarn vitest src/a.test.ts src/b.test.tsx",
    # literal loops: each item is checked as if typed
    "foreach ($f in \"src/a.test.ts\",\"src/b.test.tsx\") { corepack yarn vitest $f 2>&1 | Select-Object -First 5 }",
    "$b=\"src/pages/x\"; foreach ($f in \"$b/a.test.tsx\",\"$b/b.test.tsx\"){ \"== $f\"; corepack yarn vitest $f }",
    "for f in src/a.test.ts src/b.test.ts; do corepack yarn vitest $f; done",
    "corepack yarn vitest -t \"snaps to the set\" src/a.test.ts",
    "corepack yarn vitest --testTimeout 30000 src/a.test.ts",
    "npx vitest run src/a.test.ts",
    "corepack yarn check:fast src/ui/Kit.tsx",
    "corepack yarn check:fast src/pages/composition-workbench/scene/modifiers/defs/transpose.ts",
    "corepack yarn typecheck",
    "corepack yarn check:workbench",
    "git commit -m \"never run yarn vitest run x\"",
    "grep -n check:fast package.json",
]


def outcome(command):
    payload = json.dumps({"tool_name": "PowerShell", "tool_input": {"command": command}, "cwd": SHELL_DIR})
    r = subprocess.run([sys.executable, "-I", HOOK], input=payload, text=True, capture_output=True)
    if r.returncode == 2:
        return "BLOCK"
    if r.returncode != 0:
        return f"ERROR {r.returncode}: {r.stderr.strip()[-300:]}"
    if '"permissionDecision": "ask"' in r.stdout:
        return "ASK"
    return "ALLOW"


def main():
    failures = []
    # Broad runs (the old ASK list) are blocked outright now: the human should never have to approve them.
    for expected, commands in (("BLOCK", BLOCK + ASK), ("ALLOW", ALLOW)):
        for command in commands:
            got = outcome(command)
            if got != expected:
                failures.append(f"expected {expected}, got {got}: {command}")
    total = len(BLOCK) + len(ASK) + len(ALLOW)
    assert total == len(BLOCK + ASK) + len(ALLOW)
    for line in failures:
        print("FAIL " + line)
    print(f"{total - len(failures)} / {total} passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
