---
title: Run the stack from source
sidebar_position: 1
---

# Run the stack from source

Build FINOS Workspace from a clone of the repository, start it on your own computer, set a password for the first administrator, and sign in. This stack is for trying code that is not released yet and for development. To run the released images without a clone, follow the [Quick Start](../../quick-start/index.mdx) with the tab **From Docker Hub**. A deployment runs the same images on your own platform and sets the same variables through that platform's configuration.

At the end, the web app, the API, the background worker, the database and the AI agent are running. You are signed in as an administrator.

## What you need

- Git, to clone the repository.
- Docker with Docker Compose, with at least 8 GB of memory for Docker. The build of the web app alone gives Node 4.5 GB.
- Python 3.10 or later, to run the script that writes the configuration. The script fails on Python 3.9, which is the `/usr/bin/python3` of macOS.
- The ports 3000, 8000 and 7777 free on your computer. The [development stack](../contribute/run-the-development-stack.md) uses port 8000 too, so stop it first.
- A GitHub account that can read the packages of `finos-labs`, and a personal access token (classic) of that account with the `read:packages` scope. The images build on the `finos-node` base image, which GitHub's container registry serves to logged-in readers only.
- About 10 minutes for the first build.

## Clone the repository

You set up, build and start the stack from a clone of the [FINOS Workspace repository](https://github.com/finos-labs/finos-workspace). It holds the source of the images and the script that writes the configuration. It also holds `docker-compose.yml`, which describes how the containers run together. Clone it and go to its root folder, where the commands on this page run:

```bash
git clone https://github.com/finos-labs/finos-workspace.git
cd finos-workspace
```

## Log in to the container registry

Log in once, with your GitHub user name and the token. Docker keeps the login, so later builds need nothing more:

```bash
echo <token> | docker login ghcr.io -u <github-username> --password-stdin
```

## Create the configuration

FINOS Workspace needs secrets and addresses before it can start. A script writes all of them for you. Run it from the `backend-api/backend` directory of your clone, and give it the email address that the first administrator will use:

```bash
cd backend-api/backend
python3 -m scripts.create_local_env --admin-email <your-email>
cd ../..
```

The script writes four files that git does not track:

| File | What it holds |
|---|---|
| `backend-api/backend/envs/.env` | The settings of the API, the worker and the init step: `envs/.env.example` with random keys and the addresses of the stack |
| `backend-api/backend/scripts/cfgs/config.toml` | The organization and the administrators that the first start creates. It holds no password. |
| `backend-api/backend/user_create.json` | An empty file that the first start fills in |
| `agent/.env` | `agent/.env.example` with the secrets of the agent and its metering token |

The script takes these options:

| Option | What it does |
|---|---|
| `--admin-email <email>` | Required. The email address of the first administrator. |
| `--entity-name <name>` | The name of the organization. The default is `FINOS Workspace`. |
| `--no-extra-admins` | Leaves the three extra administrators out of `config.toml`. |
| `--force` | Replaces `envs/.env` and `config.toml`. Without it, the script stops when either exists. It keeps the other settings in `agent/.env` and gives the agent a new metering token. |
| `--config-only` | Writes only `config.toml`. |
| `--sqlite` | Writes `envs/.env.sqlite` from `envs/.env.sqlite.example` in place of `envs/.env`, and no `agent/.env`. This stack does not read that file. |

Unless you pass `--no-extra-admins`, `config.toml` names three administrators in addition to you: `workspace-dev1@example.com`, `workspace-dev2@example.com` and `workspace-dev3@example.com`. This stack runs with `MODE=local`, so the first start gives them the known passwords `WorkspaceDev!1`, `WorkspaceDev!2` and `WorkspaceDev!3`. These accounts are for AI tools that sign in at the same time as you. The stack publishes its ports on every network interface of your computer, so anyone who reaches port 3000 can sign in with these accounts.

The AI agent also needs a model. Open `agent/.env` and set `DEFAULT_MODEL` to a model in the form `<provider>:<model>`. Set the key of that model's provider, such as `OPENAI_API_KEY`, and save the file. [Pick the providers](../../features/agent/choose-the-agent-model.mdx#pick-the-providers) lists the providers and their keys. The stack starts without them, but the Agent then answers "No model is configured" and tells you to set `DEFAULT_MODEL`.

## Start the stack

From the root of the clone, build and start everything:

```bash
docker compose up --build
```

The web app, the agent and its MCP server are built for `linux/amd64`, because their Node base is released for that platform only. On a computer with Apple silicon the same command builds and runs them through emulation, which is slower but works. A native arm64 build of them needs a Node base released for arm64.

Compose builds the four images `workspace-api:local`, `workspace-web:local`, `workspace-agent:local` and `workspace-agent-mcp:local` from the clone. Then it starts MySQL, Valkey, the API, the worker, the web app, the agent and its MCP server. The first build takes several minutes. The command keeps running and shows the logs of every container. The stack is ready when `docker compose ps`, run in a second terminal in the root of the clone, shows the API as healthy. The first start also creates the organization and the administrator that `config.toml` names. The administrator has no password yet.

You can now reach three addresses. The web app is on [http://localhost:3000](http://localhost:3000), the API is on [http://localhost:8000](http://localhost:8000) and the agent is on [http://localhost:7777](http://localhost:7777).

## Set the administrator's password

Open a second terminal in the root of the clone and run this command. It asks you to type the password twice, and it does not show what you type:

```bash
docker compose run --rm init python -m scripts.init_users --new-password <your-email>
```

Use the same email address that you gave to the script. The password needs at least 8 characters and cannot contain spaces. It also needs an uppercase letter, a lowercase letter, a number and a special character other than the underscore. The password is in the database. Nothing prints or logs it, or stores it in a file. You can run the command again at any time to set a new password, which ends every session of the account.

## Sign in

Open [http://localhost:3000](http://localhost:3000). Enter your email address and the password, and select Login. The Apps page opens. It is empty because no backend is connected yet.

The sidebar on the left holds Apps, Connections, the Widgets and AI libraries, and your dashboards. Because you are an administrator, the main menu also offers Admin Portal, which opens the admin area at [http://localhost:3000/admin](http://localhost:3000/admin) on the Users page. Its sidebar offers Users, Roles and Access, Entities, Widgets, Apps, Theme and Account.

## What you can set

The stack reads its settings from these places:

| Where | What it sets |
|---|---|
| `backend-api/backend/envs/.env` | The [backend settings](../../reference/configuration/backend.mdx) of the API, the worker and the init step |
| `agent/.env` | The [variables of the agent and its MCP server](../../reference/configuration/agent.mdx). Both containers read the whole file. |
| `backend-api/backend/scripts/cfgs/` | The organizations and administrators that the init step creates. It reads every `.toml` file in the folder. |
| `.env` in the root of the clone, or your shell | The variables of `docker-compose.yml` in the next table |
| `docker-compose.yml` | The images, the ports, the volumes, and the variables that it sets itself |

`docker-compose.yml` sets these variables itself, and its values override the values in the files:

- For the API, the worker and the init step, `MODE` is `local`, `DB_HOST` is `mysql`, `REDIS_HOST` is `valkey`, `FOLDER_STORAGE_PATH` is `/opt/code/local_storage`, `WIDGET_PLUGINS_DIR` is `/opt/widget-plugins` and `DEFAULT_MCP_SERVERS` names the agent's MCP server.
- For the agent and its MCP server, it sets `WORKSPACE_API_URL`, `WORKSPACE_ORIGIN`, `WORKSPACE_PUBLIC_URL` and `REDIS_URL`.
- For the agent, it also sets `AGENT_CORS_ORIGINS` and `AGENT_MCP_URL`.

`docker-compose.yml` reads these variables from `.env` in the root of the clone or from your shell:

| Variable | Default | What it sets |
|---|---|---|
| `PLATFORM` | `linux/amd64` | The platform that the API, the worker and the init step are built and run for |
| `API_URL` | `http://localhost:8000` | The address at which the browser reaches the API, which the web app and the agent use |
| `AI_API_URL` | `http://localhost:7777` | The address at which the browser reaches the agent |
| `WEB_URL` | `http://localhost:3000` for the agent's `WORKSPACE_ORIGIN`, and `*` for its `AGENT_CORS_ORIGINS` | The address of the web app, from which the agent accepts requests |
| `AI_COPILOT_ENABLED` | `true` | `true` shows the Agent in the web app |
| `ALLOW_HTML_JS_EXECUTION` | `true` | `true` lets the scripts in HTML widgets and Agent artifacts run |
| `UI_SHOW_COMPANION_MCP_MODE` | `true` | `true` shows the MCP Companion in the web app |
| `MCP_APPS_SANDBOX_URL` | `http://*.sandbox.localhost:3001` | The address from which the web app frames [MCP Apps](../../features/widgets/add-an-mcp-app.md#run-the-sandbox-origin). The `*` gives each MCP server an origin of its own. |
| `MCP_APPS_HOST_ORIGINS` | `WEB_URL`, or `http://localhost:3000` without it | The origins that may frame the MCP App sandbox, separated by spaces |
| `AGENT_MEM_LIMIT` | `4g` | The memory limit of the agent's container and of its MCP server's container |
| `WORKSPACE_PLUGINS_DIR` | `./widget-plugins` | The folder on your computer that holds the installed widget plugins |

If that `.env` has a line `COMPOSE_FILE`, which an earlier version of the Quick Start wrote, remove it. It makes Compose take the images from Docker Hub instead of building them from the clone.

The web app's container gets only the variables of `docker-compose.yml`. To set any other [variable of the web app](../../reference/configuration/web-app.mdx), put it in a file `docker-compose.override.yml` next to `docker-compose.yml`, which Compose reads as well. Keep the file out of git:

```yaml title="docker-compose.override.yml"
services:
  web:
    environment:
      WL_NAME: Example Bank
```

After you change a setting, run `docker compose up -d` in the root of the clone: Compose recreates the containers whose settings changed. After you change the code, run `docker compose up --build -d`, which builds the images again and recreates the containers that use them.

## Stop the stack

Press `Ctrl+C` in the terminal that runs Compose, or run `docker compose down` in the root of the clone. This keeps your data, including the administrator's password, so the next `docker compose up` continues where you stopped. To remove the databases as well, run `docker compose down -v`, and set the password again after the next start.

## Where to go next

You now have a working FINOS Workspace to experiment with. [Web app configuration](../../reference/configuration/web-app.mdx), [Backend settings](../../reference/configuration/backend.mdx) and [Agent and MCP server](../../reference/configuration/agent.mdx) list every setting that you can change. To make the app look like your own, follow [Design and apply a theme in the admin area](../../features/administration/design-a-theme-in-the-admin-area.mdx).
