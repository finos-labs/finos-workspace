---
title: Make a widget readable by the Agent
sidebar_position: 7
---

# Make a widget readable by the Agent

The Agent can answer a question about a widget only after it has found the widget and read its data. By default, a widget that draws a chart or a page, such as an `html` widget, gives the Agent markup and no numbers. This guide shows how to do these tasks:

- Help the Agent find a widget.
- Give the Agent the rows behind a view.
- Link a widget to a query tool of your backend.
- Keep a widget away from the Agent.

[widgets.json](../../reference/schemas/widgets-json.mdx) describes the keys. [Widget data for the agent](../../reference/protocols/agent-widget-data.mdx) follows a read from the tool call to the reply.

## How the Agent reads a widget

The Agent searches the widgets of the dashboard by their names and descriptions. Then it asks the browser to fetch the data of the widgets that it needs. The browser builds the same request that the widget makes, with the same parameters and the user's own connection. The Agent therefore reads what the widget shows. How the Agent uses the answer depends on the format of the answer:

- A JSON list of objects becomes a table that the Agent can query with SQL and chart.
- Text, Markdown, HTML and a JSON object are read as text. The Agent does not strip HTML, so the markup counts against what it can read.
- A PDF or a Word file is searched in passages, and an image is shown to the model as an image.

A user sees the reads as steps of the answer. For a question about one widget, the Agent searches for a widget, finds some matches, loads the widget and loads its data. Then it answers and cites the widget.

## Write a description that the Agent can use

Two texts help the Agent choose the right widget. The first is the `description` of the widget. It should say what the widget shows, for which entities and over which period, in the words of the users who ask. "Open and closed support tickets for one team over a period" tells the Agent more than "Tickets". The second is the key `description` of a parameter. FINOS Workspace shows it as help on hover, and the Agent also reads it. Therefore, say what values the parameter takes and what each value does:

```json
{ "paramName": "period", "type": "text", "label": "Period", "description": "week or month", "value": "month" }
```

Parameters are important for another reason. When a question asks for a different period, the Agent may pass new values for the widget's parameters. FINOS Workspace refuses a name that the widget does not declare, and it tells the Agent which parameters the widget has.

## Give the Agent the rows behind a view

An `html` widget and a plugin widget answer with a view. Set `raw` to `true` on the definition, and the same endpoint can also answer with the data. The widget below is an HTML page of bars, and its endpoint answers `raw=true` with the rows:

```json
{
  "ticket_volume": {
    "name": "Ticket volume",
    "description": "Tickets opened per day as a bar chart",
    "type": "html",
    "endpoint": "/volume",
    "raw": true,
    "data": { "rawDataKey": "results.records" },
    "params": [{ "paramName": "days", "type": "number", "label": "Days", "value": 5 }]
  }
}
```

When the Agent needs the data, FINOS Workspace sends the widget's request again with `raw=true` added to the query. The endpoint answers with JSON such as this:

```json
{ "results": { "records": [ { "day": "day-1", "opened": 3 }, { "day": "day-2", "opened": 5 } ] } }
```

The key `data.rawDataKey` names the path of the rows in that answer. Without it, FINOS Workspace reads the field `results`, or else the whole answer. A list of objects becomes a table, so the Agent answers from numbers. For example, a user asks how many tickets were opened on the third day. The Agent loads the widget, receives the rows and answers with the value of the row for that day. Its request carries `raw=true`, but it does not carry the `theme` parameter that the widget's own requests carry.

Three more points apply to `raw`:

- The name `raw` is reserved for `html` and plugin types, so a widget of those types cannot have a parameter of that name. A backend has to answer the plain request with the view and the `raw=true` request with the rows.
- The card of the widget gets a button with a database icon. The button switches between the view and its rows, so users can read the rows as well as the Agent. With `data.rawType` you name a plugin type that shows the rows. Without it an `html` widget shows them as a table.
- `data.rawDataKey` and `data.rawType` are valid only together with `"raw": true`.

[Widget rows](../../reference/protocols/raw-rows.md) describes the key in full.

## Link a widget to a query tool

Some widgets show data that the Agent can fetch better with a tool than with a plain request. An example is data in a database that a query tool of your own MCP server reads. The key `mcp_tool` links the widget to such a tool. The Agent then knows which tool answers questions about the data that the widget shows.

1. Declare the MCP server in the `mcpServers` list of an app in the backend's [`apps.json`](../../reference/schemas/apps-json.mdx), with a `name`, a `description`, a `url` and an `authType`.
2. Add `mcp_tool` to the widget. The key `mcp_server` is the name that you declared, and `tool_id` is the name of the tool on that server. The key `args` says how the widget's parameters fill the tool's arguments:

   ```json
   "mcp_tool": { "mcp_server": "Team data", "tool_id": "get_team_report", "args": { "team_id": "$team", "period": "$period" } }
   ```

3. Connect the backend. FINOS Workspace registers each declared server once for the user.

The link takes effect for a user only when all these conditions are true:

- The server is connected and enabled for the user.
- The tool is turned on, and the user's roles grant it.
- MCP tools are turned on for the Agent.

Otherwise the widget behaves as if it had no link. When the Agent calls the tool, FINOS Workspace cites the widget whose arguments match the call. [The MCP tool link](../../reference/protocols/mcp-tool-link.md) lists the rules, and [Connect an MCP server](../../features/agent/give-the-agent-tools-from-an-mcp-server.mdx) shows the user's side.

## Keep a widget away from the Agent

Set `disableRetrievalForCopilot` to `true` on a widget whose data the Agent must not read, for example because it holds personal data. The widget stays on the dashboard, but it does not appear in the list of widgets that the Agent searches. A user cannot add it as context or mention it with `@`. The FINOS Workspace MCP server leaves it out of the widgets that it lists as available. A widget with this key cannot have an `mcp_tool`.

## Check it

1. Connect the backend with Validate widgets set to Yes, as [Review and debug a backend](review-and-debug-a-backend.md) describes. Then add the widget to a dashboard.
2. Open the Agent and ask a question that only the widget's data can answer.
3. Open Step-by-step reasoning. The Agent should find the widget and show the line that the data was loaded.
4. Examine the requests that your backend received. For a widget with `raw`, the backend should receive one request with `raw=true` for the question.
5. When the answer is wrong or empty, ask the Agent to name the widget that it used. The usual cause is a widget whose description does not say what it shows. The second cause is a backend that answers `raw=true` with the view.

## What the host does with the rows

When the host needs the rows, it sends the widget's own request again, with the widget's current parameters and with `raw=true` in the query. [Widget requests](../../reference/protocols/widget-requests.mdx) describes this request. The widget's endpoint can therefore decide whether to answer with a view or with rows.

The host reads the rows from the path in `data.rawDataKey`, which works like `dataKey`. Without `rawDataKey`, it reads the `results` field of the response. If the response has no such field, it uses the whole response. One endpoint can answer both requests with a single document, such as `{"results": {"chart": {...}, "records": [...]}}`.

When `raw` is set, the Agent and MCP clients receive the rows and never the HTML or the chart. This applies to the widget's data in the Agent and to the tools `get_widget_data` and `read_widget`. The Agent loads a list of objects as a table that it can query.

The card gets a database button that switches between the widget's view and its rows, and the widget remembers the choice. If the user may use the plugin that `data.rawType` names, that plugin shows the rows. Otherwise an `html` widget shows the rows as a table, and the plugin of a plugin type shows them itself, as [Plugin module contract](../../reference/plugins/module-contract.mdx) describes.

The keys `data.rawDataKey` and `data.rawType` are valid only together with `"raw": true`. The value of `rawType` is a type name that matches `^[a-z][a-z0-9_-]{1,31}$`. The name `raw` is a reserved query parameter name for these types, so a widget cannot use it for a parameter of its own.

The function `rowsOf` in `frontend/src/lib/utils/rawRows.ts` reads the rows for every caller. The hook `useRawRows` and the components `RowsToggle` and `RowsTable` serve the html and plugin widgets, and `useRowsPlugin` finds the plugin that `rawType` names. The function `getCustomWidgetsData` asks a widget that has `raw` for its rows.
