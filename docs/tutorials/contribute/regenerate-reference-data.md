---
title: Regenerate the reference data
sidebar_position: 6
---

# Regenerate the reference data

Many reference pages are generated from the code, so that they cannot differ from it. Each part of FINOS Workspace that the reference describes writes JSON files into a folder named `reference-data`, and the site's generator reads them. Git does not track the folders, so nothing generated is committed, and the data always comes from the code of the commit that you build. This guide shows how to write the data and what to do when the site stops because the data is missing.

Write the data before you generate or build the site. Write it again after a change to one of these parts:

- The API
- The settings
- The database models
- The plugin manifest
- The [`widgets.json`](../../reference/schemas/widgets-json.mdx) schema
- The admin CLI
- The [FINOS Workspace bridge](../../reference/protocols/workspace-bridge.mdx)
- The agent
- The plugin runtime of the web app

## Write all the data

From `website`, run the script that writes the data of the three parts in turn:

```bash
cd website
npm run reference
```

The script builds the image of the local stack, `workspace-api:local`. It runs the backend's exporter in a container of that image, as the next section describes. The backend therefore needs Docker and nothing else on your machine. Then the script runs `npm ci` in `agent` and in `frontend`, so it replaces their `node_modules`. The sections below show how to write the data of one part.

## Write the backend's data

1. From the root of the repository, build the image that the local stack runs, and run the exporter in a container of it. Docker's cache makes the build copy only the code when the dependencies did not change. The container mounts `backend-api/backend`, so the exporter reads the current code. It runs as your user, so the files that it writes belong to you. The variable `USER` gives Python that user's name, because the image has no entry for the user. The exporter needs the variables of the `env` block of `pytest.ini`, so the command passes them with `-e`:

   ```bash
   docker compose build init
   docker run --rm --platform "${PLATFORM:-linux/amd64}" --user "$(id -u):$(id -g)" -e "USER=$(id -un)" $(sed -n 's/^    \([A-Z_]*=.*\)$/-e \1/p' backend-api/backend/pytest.ini) -v "$PWD/backend-api/backend:/opt/code" workspace-api:local python -m scripts.export_reference_data
   ```

   The exporter writes nine files into `backend-api/backend/reference-data`: `openapi.json`, `widgets_schema.json`, `plugin_manifest_schema.json`, `database_schema.json`, `settings.json`, `admin_cli.json`, `widget_plugins.json`, `workspace_bridge.json` and `api_metrics.json`. The last file lists the metrics that the API serves. A test compares it with the metrics that the API's instrumentation registers. Pass `-o <folder>` to write the files to another folder.

   A test fails when one of these items has no description, so a new item needs its description in the code:

   - A setting
   - A manifest field
   - A widgets.json property
   - A field of a bridge command
   - A route of the API
   - A parameter of a route
   - A field of an API model

   A route gets its `summary` and `description` in its decorator. A parameter gets its description from `Path` or `Query`, and a model field gets it from `Field`.

2. The page about the FINOS Workspace MCP server is generated from the fixture `tests/fixtures/workspace_mcp_sidecar_surface.json`. The repository does keep this fixture, because it records the contract of that server. The second exporter writes the fixture into the mounted folder. If the tools, resources or prompts of the server changed on purpose, run this exporter in the same container and commit the fixture:

   ```bash
   docker run --rm --platform "${PLATFORM:-linux/amd64}" --user "$(id -u):$(id -g)" -e "USER=$(id -un)" $(sed -n 's/^    \([A-Z_]*=.*\)$/-e \1/p' backend-api/backend/pytest.ini) -v "$PWD/backend-api/backend:/opt/code" workspace-api:local python -m scripts.export_workspace_mcp_surface
   ```

## Write the agent's data

From `agent`, install the dependencies and run the exporter on Node 26.15.1. It writes `agent/reference-data/reference.json`. This file holds the routes, the metrics, the MCP tools, the [query protocol](../../reference/protocols/agent-query.mdx) and the limits of the agent. It also holds the [`agents.json`](../../reference/schemas/agents-json.mdx) file that the agent serves.

```bash
cd agent
npm ci --ignore-scripts
npm run reference
```

The descriptions of the agent's environment variables are in `agent/src/lib/env-reference.ts`, and a test fails when the code reads a variable that the file does not describe.

## Write the web app's data

From `frontend`, install the dependencies and run the script below. It runs the tests that write the data. The data consists of these files in `frontend/reference-data`:

- `plugin-reference.json` holds the plugin runtime's messages, limits, permissions and policy rules.
- `workspace-bridge-reference.json` holds the limits, the errors and the commands of the bridge in the tab.
- `web-app-reference.json` holds the numbers, names and lists of the web app's interface that the how-to guides quote. Examples are the file types that a dashboard accepts and the maximum length of a folder name.
- `apps-schema.json` is the JSON Schema of [`apps.json`](../../reference/schemas/apps-json.mdx). A test fails when a field of an `apps.json` entry has no description.
- `widget-args-reference.json` holds the schemas that `get_widget_schema` builds for the `data_args` and the `ui_args` of a widget.
- `agents-reference.json` holds the schema of an entry of `agents.json` and the features that the web app knows. A test fails when a field of an agent has no description, or when the code reads a feature that `AI_FEATURE_DESCRIPTIONS` does not describe.
- `widget-request-reference.json` holds the requests that the request builder makes for each kind of value, and the problems that it reports.
- `iframe-reference.json` holds the messages of the [iframe protocol](../../reference/protocols/iframe-widget.mdx), with the schema of each. A test fails when a field of a message has no description.
- `widgets-contract-reference.json` holds the message of each check of the widgets.json contract that the schema cannot express.
- `raw-rows-reference.json` holds what the reader of a widget's rows returns for each kind of response.
- `mcp-link-reference.json` holds when the [MCP tool link](../../reference/protocols/mcp-tool-link.md) of a widget is active and which widget an answer cites for a call.

```bash
cd frontend
npm ci --ignore-scripts
npm run reference
```

## Generate the site's data

The site reads the three folders. It writes what its components render to `website/src/generated`, which git does not track. To refresh that data, run the generator:

```bash
cd website
npm run generate
```

When a file is missing, the generator stops and shows the command that writes the data. The commands `npm start`, `npm run build` and `npm run typecheck` run it first, so a changed folder needs no other step. The generator also checks that the web app and the API agree on the rules of a plugin and of the bridge. These rules are the permissions, the versions, the policy of a frame, the commands and the errors. The generator also checks that the hand-written pages mention what the code defines, for example every command that a widget plugin can call and every kind of typed result. When a check fails, the generator stops and lists what disagrees or is missing.

The Docs workflow runs the same exporters before it builds the site, as [Write and preview documentation](write-docs.md#how-the-site-is-published) describes.
