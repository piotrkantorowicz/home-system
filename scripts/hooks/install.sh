#!/usr/bin/env bash
# Copy the git hooks from .husky to the hooks folder that all worktrees of this clone share.
# Used by: npm's `prepare` in src/ui. Run `npm --prefix src/ui run prepare` after a change in .husky.
# Copies, so that switching branches does not change which hooks run.
set -euo pipefail
cd "$(dirname "$0")/../.."
hooks=$(git rev-parse --path-format=absolute --git-common-dir)/hooks
mkdir -p "$hooks"
install -m 755 .husky/* "$hooks/"
# An earlier setup pointed git at .husky itself. Status 5: nothing was set.
git config --local --unset-all core.hooksPath || [ $? -eq 5 ]
# A path in the user's own git settings would still win over the default folder.
if git config --get core.hooksPath > /dev/null; then git config --local core.hooksPath "$hooks"; fi
