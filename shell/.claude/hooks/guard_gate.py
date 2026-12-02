#!/usr/bin/env python3
"""PreToolUse guard (Bash and PowerShell): an arc gate run needs the human's explicit permission.

Rule (human, 2026-12-01, GOVERNANCE-14): "the gate is asked to be run - and requires the user's explicit
permission at the END of an arc ONLY." Agents ran gates after builders, before the human had tested,
several times; a written rule alone was bent.

Asks the human (permissionDecision "ask": the call waits for their yes or no) before any command that runs
an arc gate script, `check:<arc>` (check:workbench, check:hfl, check:foundation, ...), through yarn, npm or
the bundled yarn release (`node .yarn/releases/yarn-*.cjs run check:<arc>`).
Not gates, never asked: `check:fast` (fast loop on named files) and `check:boundaries` (static script).

Only text that would run is looked at: heredoc bodies and PowerShell here-strings are dropped first, so a
commit message or a file written with a heredoc that mentions `check:workbench` is not caught.

A crash exits non-zero but not 2, which Claude Code treats as "hook error, carry on".
"""
import json
import re
import sys

NOT_GATES = {"fast", "boundaries"}
HEREDOC = re.compile(r"<<-?[ \t]*(['\"]?)([A-Za-z_][A-Za-z0-9_]*)\1[^\n]*\n.*?\n[ \t]*\2[ \t]*(?=\n|$)", re.S)
PS_HERESTRING = re.compile(r"@(['\"])[ \t]*\r?\n.*?\r?\n\1@", re.S)
GATE_RUN = re.compile(r"(?:\byarn|\bnpm|\.cjs)\s+(?:run\s+)?check:([a-z][a-z0-9-]*)")


def gate_names(command):
    command = HEREDOC.sub(lambda m: m.group(0).split("\n", 1)[0], command)
    command = PS_HERESTRING.sub("@''@", command)
    return sorted({name for name in GATE_RUN.findall(command) if name not in NOT_GATES})


def main():
    payload = json.load(sys.stdin)
    command = (payload.get("tool_input") or {}).get("command") or ""
    names = gate_names(command)
    if not names:
        return 0
    reason = (
        "Gate run ("
        + ", ".join("check:" + n for n in names)
        + "). Rule GOVERNANCE-14: a gate runs only at the END of an arc and only with the human's"
        " explicit permission. Approve only if you asked for this run."
    )
    print(
        json.dumps(
            {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "permissionDecision": "ask",
                    "permissionDecisionReason": reason,
                }
            }
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
