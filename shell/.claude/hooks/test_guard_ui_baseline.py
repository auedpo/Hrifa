#!/usr/bin/env python3
"""Tests for guard_ui_baseline.py: feeds each tool call to the hook as Claude Code does and checks the decision.

Run from anywhere: `python .claude/hooks/test_guard_ui_baseline.py` (exit 0 = all pass).
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HOOK = os.environ.get("GUARD_HOOK") or os.path.join(HERE, "guard_ui_baseline.py")

ASK = [
    ("Edit", {"file_path": "C:\\Data Files\\shell\\scripts\\ui-controls-baseline.json", "old_string": "a", "new_string": "b"}),
    ("Edit", {"file_path": "shell/scripts/ui-controls-baseline.json"}),
    ("Write", {"file_path": "/c/x/shell/scripts/ui-controls-baseline.json", "content": "{}"}),
    ("MultiEdit", {"file_path": "scripts/ui-controls-baseline.json", "edits": []}),
    ("Bash", {"command": "sed -i 's/3/4/' scripts/ui-controls-baseline.json"}),
    ("Bash", {"command": "echo '{}' > scripts/ui-controls-baseline.json"}),
    ("Bash", {"command": "python fix.py scripts/ui-controls-baseline.json"}),
    ("PowerShell", {"command": "Set-Content scripts\\ui-controls-baseline.json '{}'"}),
]
ASK += [
    ("Edit", {"file_path": "shell/scripts/ui-controls.mjs", "old_string": "a", "new_string": "b"}),
    ("Bash", {"command": "sed -i 's/x/y/' scripts/ui-controls.mjs"}),
    ("PowerShell", {"command": "Set-Content scripts\\ui-controls.mjs 'x'"}),
    ("Edit", {"file_path": "shell/scripts/check-boundaries.mjs", "old_string": "add(checkHandMadeControls(rel, text, config.uiControls ?? {}));", "new_string": ""}),
    ("Edit", {"file_path": "shell/scripts/check-boundaries.mjs", "old_string": "a", "new_string": "import './ui-controls.mjs'"}),
]
NO_ASK = [
    ("Edit", {"file_path": "shell/src/pages/composition-workbench/components/ArrangerPanel.tsx"}),
    ("Write", {"file_path": "shell/scripts/check-boundaries.mjs", "content": "x"}),
    ("Bash", {"command": "node scripts/check-boundaries.mjs"}),
    ("PowerShell", {"command": "git status"}),
    ("Read", {"file_path": "shell/DECISIONS.md"}),
]


def decision(tool, tool_input):
    payload = json.dumps({"tool_name": tool, "tool_input": tool_input})
    run = subprocess.run([sys.executable, "-I", HOOK], input=payload, text=True, capture_output=True)
    if run.returncode != 0:
        return "exit " + str(run.returncode)
    if not run.stdout.strip():
        return None
    out = json.loads(run.stdout)["hookSpecificOutput"]
    if "human is the only authority" not in out["permissionDecisionReason"]:
        return "wrong reason"
    return out["permissionDecision"]


def main():
    failures = []
    for tool, tool_input in ASK:
        got = decision(tool, tool_input)
        if got != "ask":
            failures.append(f"expected ask, got {got}: {tool} {tool_input}")
    for tool, tool_input in NO_ASK:
        got = decision(tool, tool_input)
        if got is not None:
            failures.append(f"expected no decision, got {got}: {tool} {tool_input}")
    total = len(ASK) + len(NO_ASK)
    for line in failures:
        print("FAIL " + line)
    print(f"{total - len(failures)} / {total} passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
