---
title: Release a plugin
sidebar_position: 9
---

# Release a plugin

A server never builds a plugin. It installs a released package, so every server gets exactly the same files, and FINOS Workspace approves that version by the digest of its files. This page releases a plugin of [`finos-labs/finos-workspace-plugins`](https://github.com/finos-labs/finos-workspace-plugins) and installs the release on a server.

## How a release is made

A release is a GitHub Release that holds the built package. Pushing a git tag named `<plugin folder>-v<version>` starts `.github/workflows/release.yml`, which builds and checks that plugin once and publishes the release. The tag also marks the commit that the package was built from.

Each release carries three files:

- `<id>-<version>.tgz`, the package,
- `<id>-<version>.tgz.sha256`, the archive's SHA-256,
- `<id>-<version>.digest`, the version digest that FINOS Workspace computes.

## 1. Set the version

A version is released once and never rebuilt, so each change that you release needs a new `version` in the plugin's `package.json`. The release workflow stops when the tag's version and `package.json` differ.

In the plugin's folder, raise the version and commit the result together with your change:

```bash
npm version patch --no-git-tag-version   # or minor, or major
```

`npm version` updates `version` in both `package.json` and `package-lock.json`. The option `--no-git-tag-version` stops it from making its own commit and tag, because you tag the merged commit in step 3.

## 2. Build and check

From the plugin's folder, run what CI and the release workflow run:

```bash
npm ci && npm test && npm run build && npm run verify
```

## 3. Tag the merged commit

Once the change is merged into `main`, tag that commit and push the tag. For example, after raising `mermaid` from `0.1.0` to `0.1.1`:

```bash
git checkout main && git pull
git tag mermaid-v0.1.1
git push origin mermaid-v0.1.1
```

## 4. Install the release on a server

`scripts/install-release.sh` downloads a release with `gh`, checks the archive's SHA-256 and the version digest, and moves the package into the plugins directory in one step. It approves nothing. The plugins repository is public, so `gh` needs no token.

```bash
# on the server, from a checkout of finos-workspace-plugins or a copy of the script
PLUGINS_DIR=/srv/workspace-plugins \
GITHUB_REPO=finos-labs/finos-workspace-plugins \
  scripts/install-release.sh mermaid 0.1.1
```

- `PLUGINS_DIR` is the host folder that the API mounts as `WIDGET_PLUGINS_DIR`.
- The script refuses a version folder that already exists with other files. Raise the version instead of overwriting one.
- It prints `installed <id>@<version>`, the version digest and a line for `WIDGET_PLUGINS_PINS`, which [Deploy a widget plugin](deploy-a-plugin.md#2-pin-the-version) explains.
- On a server without internet access, copy the three release files over and set `RELEASE_DIR=<folder>` instead of `GITHUB_REPO`.

Then rescan, review and approve the version, as [Review and enable a widget plugin](review-and-enable-a-plugin.md) describes.
