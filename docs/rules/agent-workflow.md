# Agent workflow: board, labels, hooks

> The general rules (issue → branch → PR → review → merge, epic lanes, who reviews and who merges) are in the plugin
> skill `common:conventions`. This page holds what is specific to this repo.

The owner has two gates: approving the list of issues, and approving the PR.

## Issues and labels

| Thing | Rule |
|---|---|
| Templates | `epic` (goal, done-when, epic lane or not), `feature` (one PR), `bug`, `tech-debt`, in `.github/ISSUE_TEMPLATE/` |
| Epic and children | Children are **sub-issues** of the epic (`scripts/board.sh link <epic> <child>`), not a checklist in the body |
| Labels | `.github/labels.json` is the source of truth, applied by `scripts/sync-labels.sh` (`--prune` deletes unused extras). Every issue has exactly one **type**, at least one **area** or **module**, and one **priority**. The descriptions in the file say which is which, and which commit type a type label stands for |

## Project board

Every issue is on https://github.com/users/piotrkantorowicz/projects/3. `scripts/board.sh` moves the Status column.

| Status | Meaning | Set by |
|---|---|---|
| `Backlog` | Filed, not planned | `board.yml`, when an issue is opened |
| `Todo` | Approved by the owner | the agent, for the approved issues and their epic; `board.yml`, when an issue is reopened or its PR is closed without a merge |
| `In Progress` | Has a branch | the agent |
| `In Review` | Has a PR | the agent; `board.yml`, for every issue the PR's body names with `Closes`, `Fixes`, `Resolves`, `Refs` or `Part of` |
| `Done` | Merged or closed | `board.yml`, when the issue is closed |

- **Token:** the board belongs to a user, which a fine-grained token cannot reach. The script reads a classic one (scopes
  `repo` and `project`) from `BOARD_TOKEN` or `~/.config/home-system/board-token`. The login of `gh` stays separate. Without
  the token the script warns and does nothing. The workflow `board.yml` uses the repo secret `BOARD_TOKEN`.
- A status the board does not have: the script exits 1 and lists the ones it has. Add the column on the board.
- **Views:** *Board* (by Status), *Epics* (table of `label:epic` with the sub-issues progress), *By epic* (grouped by parent
  issue), *Now* (Todo, In Progress and In Review, by priority).

## Epic branches in CI

- `backend-ci`, `frontend-ci` and `pr-hygiene` run for `epic/**` as they do for `main`.
- PR Hygiene checks the base: an `epic/*` branch targets `main`; every other branch targets `main` or an `epic/*` branch.
- The ruleset for `epic/*` accepts changes through a PR only. An epic that conflicts with `main` therefore gets a new
  `-v2` branch (`common:ship-epic`); the old one is never rewritten.

## Worktrees

`.worktrees/<n>-<slug>`, which is git-ignored. A new worktree needs `npm --prefix src/ui ci` before its first commit.

## Hooks (`.claude/settings.json` → `scripts/hooks/`)

| Hook | Does |
|---|---|
| `guard-git.sh` (before Bash) | Enforces G1 to G5 of `common:conventions` |
| `guard-rules.sh` (before an edit) | Refuses the first edit in an area until the agent that makes it has read its doc in `docs/rules/`, in any worktree. A subagent reads it itself |
| `format-on-edit.sh` (after an edit) | Runs Prettier on files under `src/ui` and `e2e` |

- `guard-git.sh` checks the branch of the checkout that the command targets: `git -C <dir>` first, then a leading `cd <dir>`, then
  the session's folder. A variable set inside the same command is not expanded, so write the
  path of a worktree in full.
- **Codex:** register `guard-git.sh` and `format-on-edit.sh` in `~/.codex/hooks.json` (`PreToolUse` and `PostToolUse`, same
  JSON shape). `guard-rules.sh` reads a Claude Code transcript.

## Releases

Every push to `main` may release a version: `git-workflow.md`.
