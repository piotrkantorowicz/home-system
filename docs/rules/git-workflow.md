# Git workflow

> The general rules (issues, branches, commits, pull requests, epic lanes, merging) are in the plugin skill
> `common:conventions`. This page holds what is specific to this repo.

## Where the rules are enforced

| What | Where |
|---|---|
| Commit types, lower-case subject, header of at most 72 characters, body lines of at most 100 | `src/ui/commitlint.config.js` |
| Branch name, `epic/` and `dependabot/*` included | `.husky/pre-push` |
| Checks before a commit | `.husky/pre-commit`, explained in `frontend-tooling.md` |
| Commits, PR title, branch name, base branch, linked issue | `.github/workflows/pr-hygiene.yml` |
| Required checks, linear history, PR only | the GitHub rulesets `main` and `epic` |

- Merge commits are switched off in the repository settings. Rebase and merge is on for epics only; `guard-git.sh` refuses it for
  every other branch.
- GitHub deletes a branch when its PR is merged.
- A squash commit gets the PR's title as its subject and the messages of the PR's commits as its body, not the PR's description:
  its lines may be longer than commitlint allows. The repository settings say so.
- GitHub adds ` (#<number>)` to that subject, and the limit of 72 characters includes it. The title of an epic's PR is checked
  without it.
- A feature that reaches `main` before it is complete stays hidden behind a setting.

## Releases

Releases are **tags on `main`**, created by `.github/workflows/release.yml` (semantic-release, configured in
`release.config.js`) after every push to `main`. The commits since the last tag decide the version:

| Commit type | Version bump |
|---|---|
| `feat` | Minor (`v1.3.0`) |
| `fix`, `perf`; `refactor`, `hotfix` and `revert`, also with `!` or a `BREAKING CHANGE:` footer | Patch (`v1.2.1`) |
| `type!` or a `BREAKING CHANGE:` footer, except for `refactor`, `hotfix` and `revert` | Major (`v2.0.0`) |
| `docs`, `style`, `test`, `chore`, `ci`, `build` | none |

- A release is the tag `vX.Y.Z`, a GitHub Release with notes grouped by type, and a "released in vX.Y.Z" comment on each closed
  issue and merged PR. Nothing is committed back: no `CHANGELOG.md`, no version in `package.json` or `Directory.Build.props`.
- When a push released a version and both images are published, the job `staging` asks home-lab to deploy `vX.Y.Z` to staging. A
  push without a release publishes `sha-<commit>` images and leaves staging alone. The request needs the secret `HOME_LAB_DISPATCH_TOKEN`, a fine-grained token for home-lab
  only with *Actions: write* and nothing more. It is a secret of the environment `staging`, which only workflow runs on `main` can
  use, and never a repository secret.
- If an image job fails, staging stays where it is. Repair it with *Re-run failed jobs* on the Release run, which also deploys.
  Running an image workflow by hand only publishes the image. The re-run of a release that is no longer the newest does not deploy, so
  it cannot move staging back.
- A squash-merged PR contributes its title, so **the PR title decides the bump**. A rebase-merged epic contributes every child
  commit.
- Preview the next version: `GITHUB_TOKEN=$(gh auth token) npm run release:preview`, in the repo root.

### Deploy a branch to staging

To try a branch on staging without merging it, start `deploy-branch.yml` on `main` with the branch as input:

```bash
gh workflow run deploy-branch.yml --ref main -f branch=feat/762-assistant-floating-panel
```

- It builds, smoke-tests and scans both images from the branch's head and publishes them as
  `<latest release>-<branch>.<short sha>`, for example `v1.42.0-feat-762-assistant-floating-panel.06f7707`. Then it asks
  home-lab to deploy that tag to staging.
- The tag can never be promoted to prod. Merge first.
- Read the branch's diff first: its own smoke tests and `.trivyignore` are used. Rebase it onto `main` too, because old code may
  not work with the newer schema on staging.
- The next release moves staging back to `main`. To go back without one, re-run the job *Deploy to staging* of the Release run that
  made the newest version. When a release and a branch deployment overlap, the last request wins.
- **The branch's migrations stay in the staging database** when staging moves back, and `main` has to work with them.
- **Never edit, rename or regenerate a migration that was deployed this way**; add a new one. Staging remembers the old one, so
  the changed one fails or is skipped, also after the merge, until the database is repaired.
- Runs queue one at a time. In a burst, only the newest waiting one is kept.

## Hotfixes

A hotfix is a temporary mitigation of an urgent production problem. If the real fix is easy and safe, skip the hotfix and make
a normal `fix/` branch.

1. **Two issues before any code:** the hotfix (label `hotfix`), and the real fix (label `tech-debt`). The first names the second:
   `Follow-up: #<n>`.
2. The branch is `hotfix/<n>-<slug>`. The commit message says that the fix is temporary and names both issues.
3. The PR says so too:

   ```markdown
   ## ⚠️ Temporary fix
   This is a mitigation only. It does not address the root cause.
   Follow-up: #<n>
   ```

4. The follow-up issue has a **milestone** before the hotfix is merged. Its PR names the hotfix PR.
5. `release.yml` tags the patch release after the merge. Deploy from that tag.
