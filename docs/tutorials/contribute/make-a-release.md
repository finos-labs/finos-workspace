---
title: Make a release
sidebar_position: 8
---

# Make a release

A release is a pull request into `main` from a branch created from `develop`, which adds the release's entry to the changelog. Open it, get it approved and add it to the merge queue. The workflow `Release` does everything else. It determines the version, checks the changelog, writes the release notes and builds the images before the merge. After the merge, it publishes the images, the tag and the GitHub release. Then it opens the pull request that merges `main` back into `develop`.

## Open the pull request

Create a branch from `develop` and name it after the release:

```bash
git fetch origin && git switch --no-track -c release/v0.2.0 origin/develop
```

Add the release's entry at the top of `frontend/CHANGELOG.md`, with the heading `## Version 0.2.0 - <date>` and the sections `### New Features` and `### Bug Fixes and Improvements`, written like the entries below it. The web app shows this file as its changelog.

Set the version everywhere the code states it:

- `version` in `frontend/package.json` and `website/package.json`, and the two `version` fields at the top of their `package-lock.json`
- `version` in `backend-api/backend/pyproject.toml`
- the `version` that the agent's MCP server reports (`agent/mcp-server/src/app.ts`, twice), that the agent's MCP client reports (`agent/src/mcp/agent-mcp.ts`), and that the agent's API reference states (`agent/scripts/reference/index.ts`)
- the `version` that the web app's MCP clients report (`frontend/src/components/AI/hooks/mcp/useMcp.ts` and `frontend/src/components/Widgets/McpApp/McpAppWidget.tsx`)

Commit the changes with `git commit -s` and push the branch. Then open a pull request with the base `main`, with a description, and with no other work:

```bash
gh pr create --base main --head release/v0.2.0
```

Without a label, the workflow increments the number at the end of the latest `v` tag to get the version. To choose the version, put the label `release:X.Y.Z`, such as `release:0.2.0` or `release:0.2.0-alpha.1`, on the pull request. A version with a hyphen is a pre-release. The first entry of `frontend/CHANGELOG.md` and every file above must name the same version.

## What the workflow does

1. It takes the version from the label, or else it increments the number at the end of the latest `v` tag: `v0.1.0-alpha.1` becomes `0.1.0-alpha.2` and `v1.2.3` becomes `1.2.4`. It fails when the tag exists already.
2. It fails when the first entry of `frontend/CHANGELOG.md` is not `## Version <version> - …`, or when a file that states the version gives another one. It names those files. It lists the pull requests merged since the latest `v` tag, without the ones that bots opened and without the release pull request itself. That list is the text of the GitHub release. The web image shows `frontend/CHANGELOG.md` as it is in the release.
3. On the pull request and again in the merge queue it builds the four images, `backend`, `web`, `agent` and `agent-mcp`, and pushes none of them. The job `Ready to release` is green only when everything before it passed.
4. After the merge it pushes the four images to Docker Hub under the commit's SHA. When all four are there, it gives each one the tags `v<version>` and `latest`, and then it tags the merge commit and creates the GitHub release. `latest` moves to every release, pre-releases included. A release is marked as a pre-release when its version has a hyphen, and as the latest release when it has none.
5. When the release exists, it opens a pull request from `main` into `develop`, titled `Merge main back into develop after v<version>`. Through it, `develop` gets the merge commit and every other change that is only on `main`. It opens none when `develop` has everything already, or when such a pull request is open: that pull request follows `main`. Review it and merge it with a merge commit. Never use a squash or a rebase, which would make the two branches diverge again.

A failed run leaves no release tag and no release. Run its failed jobs again from the Actions tab: the last run for a commit that already has a `v` tag does nothing.

## Settings that the release needs

These are settings of the repository, so no workflow sets them:

- A merge queue on `main` that merges with a merge commit. A squash or a rebase would make `develop` and `main` diverge again, and the next release pull request would conflict.
- The check `Ready to release` as a required status check of `main`. The merge queue runs the workflow on its own commit, so the check has to be required there.
- **Allow GitHub Actions to create and approve pull requests**, under Settings, Actions, General, Workflow permissions. The workflow opens the pull request from `main` into `develop`, and it cannot open it without this setting. A pull request that the workflow opens does not start other workflows, so its checks do not run on their own.

## What the release does not cover

The workflow `docker-publish.yml` is the older way to publish the images. It still publishes the images when a person publishes a release by hand, and the releases that the workflow `Release` creates do not start it. The base image of the agent and the web app, `finos-node`, has its own workflow, which a tag named `finos-node-v<Node version>-<build>` starts. A release of the images uses the `finos-node` release that `docker-compose.yml` names.
