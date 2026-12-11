import { describe, expect, it } from "vitest";
import { discoveredMcpAppWidgets } from "~/components/Widgets/McpApp/mcpAppWidgets";
import type { McpServer } from "~/lib/state/mcpTools";

const server: McpServer = {
  id: "orders",
  name: "Orders",
  url: "https://mcp.example.com/mcp",
  enabled: true,
  tools: [
    {
      id: "list",
      name: "list",
      enabled: true,
      _meta: { ui: { resourceUri: "ui://orders/list" } },
    },
    {
      id: "edit",
      name: "edit",
      enabled: true,
      _meta: { ui: { resourceUri: "ui://orders/edit" } },
    },
    { id: "health", name: "health", enabled: true },
  ],
};

const access = { models: [], mcp: [{ server_url: server.url, tool_name: "list" }] };

describe("discovering MCP App widgets", () => {
  it("lists only granted apps and keeps their identities over renames", () => {
    const apps = discoveredMcpAppWidgets([server], access, []);
    expect(apps.map((app) => app.name)).toEqual(["list"]);
    expect(discoveredMcpAppWidgets([server], null, [])).toEqual([]);
    expect(
      discoveredMcpAppWidgets([{ ...server, enabled: false }], access, []),
    ).toEqual([]);
    const renamed = { ...server, name: "Trade desk" };
    expect(discoveredMcpAppWidgets([renamed], access, [])[0].widgetId).toBe(
      apps[0].widgetId,
    );
  });

  it("uses the backend's declared widget when it points at the same app", () => {
    const declaredServer = { ...server, sourceId: "trades", declaredName: "Orders" };
    expect(
      discoveredMcpAppWidgets([declaredServer], access, [
        {
          id: "orders",
          type: "mcp_app",
          name: "Open orders",
          sourceId: "trades",
          mcp_tool: { mcp_server: "Orders", tool_id: "list" },
        },
      ]),
    ).toEqual([]);
  });
});
