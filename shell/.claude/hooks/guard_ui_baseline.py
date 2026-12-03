#!/usr/bin/env python3
"""PreToolUse guard (Edit, Write, MultiEdit, Bash, PowerShell): a hand-made control needs the human's yes.

Rule (human, 2026-12-03, W-155): "I will be the authority on new components." A sentence in the rules is not
a guard; scripts/check-boundaries.mjs fails when a file has more hand-made controls than its frozen count in
scripts/ui-controls-baseline.json, so raising that count is how an agent would get around it. This hook makes
any tool call that touches the baseline wait for the human (permissionDecision "ask").

Every call is asked when any of its text (path, command, old or new string, content) contains "ui-controls",
"checkHandMadeControls" or "uiControls": the baseline, ui-controls.mjs and the check-boundaries.mjs wiring.
Bash and PowerShell: asks when the command text mentions ui-controls-baseline.json at all (sed, python, echo
redirects, cp, git checkout), so even a read-looking command is asked: it is cheap and cannot be bypassed by
quoting tricks. Edits of any other file never ask.

A crash exits non-zero but not 2, which Claude Code treats as "hook error, carry on".
"""
import json
import sys

NAME = "ui-controls-baseline.json"
REASON = (
    "Approve a new hand-made control or baseline change? "
    "The human is the only authority for new controls."
)


TOKENS = ("ui-controls", "checkHandMadeControls", "uiControls")


def strings(value):
    if isinstance(value, str):
        yield value.replace("\\", "/")
    elif isinstance(value, dict):
        for item in value.values():
            yield from strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from strings(item)


def touches_baseline(tool_input):
    """Any string in the call (path, command, old/new text, content) naming the baseline, ui-controls.mjs or the wiring."""
    return any(token in text for text in strings(tool_input) for token in TOKENS)


def main():
    payload = json.load(sys.stdin)
    tool_input = payload.get("tool_input") or {}
    if not touches_baseline(tool_input):
        return 0
    print(
        json.dumps(
            {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "permissionDecision": "ask",
                    "permissionDecisionReason": REASON,
                }
            }
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
