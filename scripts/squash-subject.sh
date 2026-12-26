#!/usr/bin/env bash
# Prints the subject that the merge of a pull request puts on its base branch.
#
#   PR_TITLE=<title> PR_NUMBER=<n> HEAD=<head branch> scripts/squash-subject.sh
#
# GitHub adds " (#<n>)" to the title when it squashes. An epic is rebase-merged, so its title never becomes a commit and is
# printed as it is.
set -euo pipefail

: "${PR_TITLE:?}" "${PR_NUMBER:?}" "${HEAD:?}"

case "$HEAD" in
  epic/*) printf '%s\n' "$PR_TITLE" ;;
  *)      printf '%s (#%s)\n' "$PR_TITLE" "$PR_NUMBER" ;;
esac
