#!/usr/bin/env bash
# Prints the image tag for a branch build: <latest release reachable>-<branch slug>.<sha7>,
# for example v1.42.0-feat-762-assistant-floating-panel.06f7707.
# Usage: scripts/prerelease-tag.sh <branch> <full commit SHA>
set -euo pipefail

max_length=128   # the limit of an image tag

branch=${1:-} sha=${2:-}
[[ -n $branch && $sha =~ ^[0-9a-f]{40}$ ]] || { echo "usage: $0 <branch> <full commit SHA>" >&2; exit 64; }

# The last sed reads all lines, so git never gets a closed pipe.
version=$(git tag --merged "$sha" --list 'v*' --sort=-v:refname | sed -nE '/^v[0-9]+\.[0-9]+\.[0-9]+$/p' | sed -n 1p)
[[ -n $version ]] || { echo "no release tag vX.Y.Z is reachable from $sha" >&2; exit 1; }

slug=$(printf '%s' "$branch" | LC_ALL=C tr '[:upper:]' '[:lower:]' | LC_ALL=C tr -cs 'a-z0-9' '-')
slug=${slug#-}
slug=${slug:0:max_length - ${#version} - 9}   # 9 = "-", "." and the short SHA
slug=${slug%-}

echo "$version-${slug:-branch}.${sha:0:7}"
