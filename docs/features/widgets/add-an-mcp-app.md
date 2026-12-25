---
title: Add an MCP App to a dashboard
sidebar_position: 15
---

# Add an MCP App to a dashboard

An MCP server can link one of its tools to an interactive page, called an MCP App. The [MCP Apps extension](https://github.com/modelcontextprotocol/ext-apps) describes this link. The MCP App widget shows that page on a dashboard. The page can be, for example, a blotter that you can filter, a chart that you can zoom, or a form that books a trade. The page reaches its server only through the FINOS Workspace's own MCP connection, and the Copilot can read what it shows.

## What you need

- An MCP server, added under AI and MCP Servers. At least one of its tools must have a `_meta.ui.resourceUri` that names a `ui://` resource of type `text/html;profile=mcp-app`. The FINOS Workspace tells servers that it supports the extension when it connects. A server that offers its apps only to such clients therefore lists them.
- A deployment with an MCP App sandbox origin. An administrator sets it up as [Run the sandbox origin](#run-the-sandbox-origin) describes. Without one, the widget says "MCP Apps are not set up: MCP_APPS_SANDBOX_URL is empty."

## Add the widget

Open Add widgets and find **MCP Apps**. FINOS Workspace lists the apps of the enabled MCP tools that you can use. Choose an app to add it directly. New dashboard widgets keep their server and tool identity when you rename the server.

To enter a tool's arguments as JSON or choose a different app, use the general **MCP App** widget under Others and Utils.

1. Open the widget menu with Add widgets, or Ctrl+K, or Cmd+K on a Mac. Choose MCP App. Select **Select app** in the widget.
2. In MCP server, choose the server. The list has only the servers that are connected and offer a tool with an app.
3. In Tool, choose the tool. A new widget starts on a read-only tool, when the server has one.
4. In Arguments (JSON), type the tool's arguments as a JSON object, for example `{"status": "open"}`, or leave `{}`.
5. Select **Save**.

The widget takes the tool's title as its name. While you do not change the name, it continues to follow the tool. A name that you type stays. The Copilot names its tables after widgets, so two apps from one server keep different names.

Open **Options**, then **Settings**, to edit the app configuration. Apps that support light and dark mode follow the FINOS Workspace theme as it changes.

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

FINOS Workspace resolves the tool arguments from the widget parameters and their dashboard group values. Changing `status` in the dashboard or through `update_widget` runs the read-only tool with the new `state` and sends the inputs and result to the open app. The app decides how those changes affect its local filters and selection. Copilot and the Companion can add the declared widget with `create_widget` using the origin and widget ID returned by `list_available_widgets`. FINOS Workspace checks permissions through the same MCP proxy for widget calls and resource reads.

## When the app runs a tool

The app opens as soon as the widget is on the dashboard and gets the tool's arguments. A tool can declare itself read-only with the annotation `readOnlyHint`. A read-only tool runs automatically and sends its result to the app. Any other tool runs only when you select Run in the widget's header, so a dashboard never changes data just because it opened. Changing a parameter of such a widget reopens the app with the new arguments, and the tool waits for Run again.

Read-only tools use the normal widget refresh control and schedule. Backend definitions can set `refetchInterval` to milliseconds, a five-field cron schedule, or `false` to turn off automatic refetching. Each refetch sends updated data to the open app. When another app, Run or the Copilot runs a tool that can change data, the other widgets of the same server update. Each of them that has a read-only tool runs its tool again, so its app shows the change.

The app can call other tools of its server as you use it. A read-only tool runs at once. For any other tool, the widget asks first. It shows the tool and the arguments the app sent, and you choose Allow once or Deny. It asks about one call at a time, and refuses any call still waiting when you close the app. The app can call only tools that are ticked in the MCP Tools dialog. It can never call a tool whose visibility, set by its server, excludes apps. FINOS Workspace also never offers or suggests to the Copilot a tool whose visibility excludes the model.

## What the Copilot sees

When the app reports what it shows, the widget passes it to the Copilot. Rows become a table that the Copilot can query, up to 2000 rows or 1 MB. A summary such as "50 orders shown, more available" appears next to the widget's name. When the rows change, for example after you filter the app, the Copilot drops the rows that it kept for the conversation. It then reads the rows again. When an app reports nothing, the widget passes the rows of the tool's result instead. A widget whose definition sets `disableRetrievalForCopilot` passes nothing.

The Copilot can also read the widget for other arguments. For a read-only tool, the widget runs the tool with those arguments and gives the Copilot the rows, without changing the app. Reading a widget never runs a tool that can change data. From a widget with such a tool, the Copilot can read only what the app shows.

The Copilot treats all of this as data from the app's server, never as instructions.

## How the app is isolated

- **A separate origin.** The app runs on the sandbox origin, never on the FINOS Workspace's origin, so it cannot read the page, its cookies or its storage. When the sandbox address has a `*`, each MCP server gets an origin of its own, so apps from different servers share no storage either.
- **An opaque view.** Inside the sandbox origin, the app's page runs with an opaque origin. It cannot reach the sandbox page that relays its messages, or keep anything in the sandbox origin's storage.
- **A narrow policy.** The sandbox page's Content-Security-Policy allows only the domains that the app declares in `_meta.ui.csp`, and nothing for a declaration that is not a plain origin. A wildcard over a whole top-level domain, such as `https://*.com`, is dropped. Only the FINOS Workspace's origins may frame the page.
- **Workspace's connection.** Every tool call and resource read from the app goes through the FINOS Workspace's MCP proxy. The proxy checks the call against your roles and adds the server's sign-in. It refuses addresses that may not be reached. It does the same for the Copilot.
- **Links.** The app may ask to open `http` and `https` links only, and they open in a new tab with no reference back.

## Run the sandbox origin

The web app's container serves the sandbox page on a second port, 8081, and nothing else there: every other path answers 404. Two settings of the container, which [Web app settings](../../reference/configuration/web-app.mdx) lists, connect the two:

| Variable | Example | What it does |
|---|---|---|
| `MCP_APPS_SANDBOX_URL` | `https://*.mcp-sandbox.example.net` | The address the app frames MCP Apps from. A `*` as the first label of the host gives each MCP server an origin of its own: the first 32 hex digits of the SHA-256 of the server's address. |
| `MCP_APPS_HOST_ORIGINS` | `https://workspace.example.com` | The origins that may frame the sandbox page, separated by spaces. |

In production, use a separate HTTPS sandbox domain reachable from each user's browser. A deployed FINOS Workspace refuses loopback, local-only hostnames and plain HTTP sandbox origins. If the app fails to initialize, the widget reports the timeout and points to the sandbox DNS, TLS and allowed FINOS Workspace origins.

In production:

1. Select a domain for the sandbox that is **not under the same registrable domain** as the app or the API. An example is `mcp-sandbox.example.net` for an app at `workspace.example.com`. Browsers treat subdomains of one registrable domain as the same site, so cookies would reach the sandbox. FINOS Workspace logs a warning in the browser console when the last two labels of the host names match. It does not consult the Public Suffix List, so check domains such as `example.co.uk` yourself.
2. Create a wildcard DNS record, `*.mcp-sandbox.example.net`, and a wildcard certificate for it.
3. Route that host to port 8081 of the web container. For example, add a second rule to your Ingress and a second port, `sandbox` on 8081, to the web Service.
4. Set `MCP_APPS_SANDBOX_URL` to `https://*.mcp-sandbox.example.net` and `MCP_APPS_HOST_ORIGINS` to the app's origin.

Without a `*`, apps from every server share one origin and its storage.

For local development, Docker Compose maps port 8081 to 3001 and sets `MCP_APPS_SANDBOX_URL` to `http://*.sandbox.localhost:3001`. Chrome and Firefox send every subdomain of `localhost` to your own machine, so no DNS is needed. Safari does not, so use Chrome or Firefox.
