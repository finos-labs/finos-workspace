---
title: Add an MCP App to a dashboard
sidebar_position: 15
---

# Add an MCP App to a dashboard

An MCP server can link one of its tools to an interactive page, an MCP App, as the [MCP Apps extension](https://github.com/modelcontextprotocol/ext-apps) describes. The MCP App widget shows that page on a dashboard: a blotter you can filter, a chart you can zoom, a form that books a trade. The page reaches its server only through the FINOS Workspace's own MCP connection, and the Copilot can read what it shows.

## What you need

- An MCP server, added under AI and MCP Servers, with at least one tool whose `_meta.ui.resourceUri` names a `ui://` resource of type `text/html;profile=mcp-app`. The FINOS Workspace tells servers that it supports the extension when it connects, so a server that offers its apps only to such clients lists them.
- A deployment with an MCP App sandbox origin. An administrator sets it up as [Run the sandbox origin](#run-the-sandbox-origin) describes. Without one, the widget says "MCP Apps are not set up: MCP_APPS_SANDBOX_URL is empty."

## Add the widget

Open Add widgets and look under **MCP Apps**. Workspace lists apps offered by enabled MCP tools you can use. Choose an app to add it directly. New dashboard widgets keep their server and tool identity when you rename the server.

To enter a tool's arguments as JSON or choose a different app, use the general **MCP App** widget under Others and Utils.

1. Open the widget menu with Add widgets, or Ctrl+K, or Cmd+K on a Mac, and choose MCP App. Select **Select app** in the widget.
2. In MCP server, choose the server. The list has only the servers that are connected and offer a tool with an app.
3. In Tool, choose the tool. A new widget starts on a tool that says it only reads, when the server has one.
4. In Arguments (JSON), type the tool's arguments as a JSON object, for example `{"status": "open"}`, or leave `{}`.
5. Select **Save**.

The widget takes the tool's title as its name, and keeps following the tool while you leave the name alone. A name you type stays. The Copilot names its tables after widgets, so two apps from one server keep different names.

Open **Options**, then **Settings**, to edit the app configuration. Apps that support light and dark mode follow the Workspace theme as it changes.

## Declare an MCP App in a backend

Name the MCP server in an app's `mcpServers` entry in `apps.json`. Then declare a widget with `type: "mcp_app"` in the same backend's `widgets.json`. The widget needs a link to the tool and does not need an HTTP endpoint.

```json
{
  "portfolio": {
    "name": "Portfolio",
    "description": "Orders grouped by status",
    "type": "mcp_app",
    "params": [{ "paramName": "status", "type": "text", "value": "open", "show": true }],
    "mcp_tool": {
      "mcp_server": "Orders",
      "tool_id": "list_orders",
      "args": { "state": "$status" }
    }
  }
}
```

Workspace resolves the tool arguments from the widget parameters and their dashboard group values. Changing `status` in the dashboard or through `update_widget` runs the read-only tool with the new `state` and sends the inputs and result to the open app. The app decides how those changes affect its local filters and selection. Copilot and the Companion can add the declared widget with `create_widget` using the origin and widget ID returned by `list_available_widgets`. Workspace checks permissions through the same MCP proxy for widget calls and resource reads.

## When the app runs a tool

The app opens as soon as the widget is on the dashboard and gets the tool's arguments. A tool that says it only reads, with the annotation `readOnlyHint`, runs on its own and sends its result to the app. Any other tool runs only when you select Run in the widget's header, so a dashboard never changes data just because it opened. Changing a parameter of such a widget reopens the app with the new arguments, and the tool waits for Run again.

Read-only tools use the normal widget refresh control and schedule. Backend definitions can set `refetchInterval` to milliseconds, a five-field cron schedule, or `false` to turn off automatic refetching. Each refetch sends updated data to the open app. When a tool of the same server that can change data runs, from another app, from Run or from the Copilot, every other widget of that server whose tool only reads runs it again, so its app shows the change.

The app can call other tools of its server as you use it. A tool that says it only reads runs at once. For any other tool, the widget asks first. It shows the tool and the arguments the app sent, and you choose Allow once or Deny. It asks about one call at a time, and refuses any call still waiting when you close the app. The app can call only tools that are ticked in the MCP Tools dialog, and never a tool whose visibility, set by its server, leaves out apps. The Copilot is likewise never offered, or suggested, a tool whose visibility leaves out the model.

## What the Copilot sees

When the app reports what it shows, the widget passes it to the Copilot. Rows become a table the Copilot can query, up to 2000 rows or 1 MB, and a summary such as "50 orders shown, more available" appears next to the widget's name. When the rows change, for example after you filter the app, the Copilot drops the rows it kept for the conversation and reads them again. An app that reports nothing passes on the rows of the tool's result instead. A widget whose definition sets `disableRetrievalForCopilot` passes nothing.

The Copilot can also read the widget for other arguments. For a tool that only reads, the widget runs it with those arguments and gives the Copilot the rows, without changing the app. Reading a widget never runs a tool that can change data: such a widget has only what its app shows to read.

The Copilot treats all of this as data from the app's server, never as instructions.

## How the app is isolated

- **A separate origin.** The app runs on the sandbox origin, never on the FINOS Workspace's origin, so it cannot read the page, its cookies or its storage. When the sandbox address has a `*`, each MCP server gets an origin of its own, so apps from different servers share no storage either.
- **An opaque view.** Inside the sandbox origin, the app's page runs with an opaque origin. It cannot reach the sandbox page that relays its messages, or keep anything in the sandbox origin's storage.
- **A narrow policy.** The sandbox page's Content-Security-Policy allows only the domains that the app declares in `_meta.ui.csp`, and nothing for a declaration that is not a plain origin. A wildcard over a whole top-level domain, such as `https://*.com`, is dropped. Only the FINOS Workspace's origins may frame the page.
- **Workspace's connection.** Every tool call and resource read from the app goes through the FINOS Workspace's MCP proxy, which checks the call against your roles, adds the server's sign-in and refuses addresses that may not be reached, as it does for the Copilot.
- **Links.** The app may ask to open `http` and `https` links only, and they open in a new tab with no reference back.

## Run the sandbox origin

The web app's container serves the sandbox page on a second port, 8081, and nothing else there: every other path answers 404. Two settings of the container, which [Web app settings](../../reference/configuration/web-app.mdx) lists, connect the two:

| Variable | Example | What it does |
|---|---|---|
| `MCP_APPS_SANDBOX_URL` | `https://*.mcp-sandbox.example.net` | The address the app frames MCP Apps from. A `*` as the first label of the host gives each MCP server an origin of its own: the first 32 hex digits of the SHA-256 of the server's address. |
| `MCP_APPS_HOST_ORIGINS` | `https://workspace.example.com` | The origins that may frame the sandbox page, separated by spaces. |

In production, use a separate HTTPS sandbox domain reachable from each user's browser. A deployed Workspace refuses loopback, local-only hostnames and plain HTTP sandbox origins. If the app fails to initialize, the widget reports the timeout and points to the sandbox DNS, TLS and allowed Workspace origins.

In production:

1. Pick a domain for the sandbox that is **not under the same registrable domain** as the app or the API, for example `mcp-sandbox.example.net` for an app at `workspace.example.com`. Browsers treat subdomains of one registrable domain as the same site, so cookies would reach the sandbox. Workspace logs a warning in the browser console when the last two labels of the host names match. It does not consult the Public Suffix List, so check domains such as `example.co.uk` yourself.
2. Create a wildcard DNS record, `*.mcp-sandbox.example.net`, and a wildcard certificate for it.
3. Route that host to port 8081 of the web container, for example with a second rule in your Ingress and a second port, `sandbox` on 8081, in the web Service.
4. Set `MCP_APPS_SANDBOX_URL` to `https://*.mcp-sandbox.example.net` and `MCP_APPS_HOST_ORIGINS` to the app's origin.

Without a `*`, apps from every server share one origin and its storage.

For local development, Docker Compose maps port 8081 to 3001 and sets `MCP_APPS_SANDBOX_URL` to `http://*.sandbox.localhost:3001`. Chrome and Firefox send every subdomain of `localhost` to your own machine, so no DNS is needed. Safari does not, so use Chrome or Firefox.
