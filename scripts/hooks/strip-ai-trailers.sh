#!/usr/bin/env bash
# Strip AI attribution from a commit message file, in place (CLAUDE.md § Git Commit Policy).
# Human Co-Authored-By lines are kept. Usage: strip-ai-trailers.sh <commit-msg-file>
set -euo pipefail
ai='claude|anthropic|codex|openai|chatgpt|copilot|gemini|cursor'
kept=$(mktemp)
trap 'rm -f "$kept"' EXIT
# Not `sed -i`: GNU and macOS read its arguments differently, and macOS then changes nothing and reports no error.
# LC_ALL=C and -a: a message that is not valid UTF-8 is still text. Status 1 only means that no line is left.
# `[`, not `[[`: in the bash of macOS a failing `[[` does not end the script, and the message would be lost.
LC_ALL=C grep -aviE "^(Co-Authored-By:.*($ai)|($ai)-Session:|(🤖 )?Generated (with|by) .*($ai))" "$1" > "$kept" || [ $? -eq 1 ]
cat "$kept" > "$1"
