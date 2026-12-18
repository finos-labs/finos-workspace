import { describe, expect, it, vi } from "vitest";
import type { WidgetT } from "~/components/types";
import {
  discoveredMcpAppWidgets,
  readMcpAppData,
} from "~/components/Widgets/McpApp/mcpAppWidgets";
import type { McpConnection, McpServer } from "~/lib/state/mcpTools";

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

  it("names an app by the title the server gives its tool", () => {
    const titled = {
      ...server,
      tools: server.tools.map((tool) =>
        tool.id === "list" ? { ...tool, title: "Open orders" } : tool,
      ),
    };
    expect(discoveredMcpAppWidgets([titled], access, [])[0].name).toBe("Open orders");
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

describe("the params of a discovered MCP App", () => {
  it("carry each argument's description and allowed values", () => {
    const quotes: McpServer = {
      ...server,
      tools: [
        {
          id: "list",
          name: "list",
          enabled: true,
          _meta: { ui: { resourceUri: "ui://orders/list" } },
          inputSchema: {
            type: "object",
            properties: {
              side: {
                type: "string",
                description: "Buy or sell orders",
                enum: ["buy", "sell"],
              },
              limit: { type: "integer", enum: [10, 50] },
              symbol: { type: "string" },
            },
          },
        },
      ],
    };
    const [app] = discoveredMcpAppWidgets([quotes], access, []);
    expect(app.params).toEqual([
      expect.objectContaining({
        paramName: "side",
        type: "text",
        description: "Buy or sell orders",
        options: [
          { label: "buy", value: "buy" },
          { label: "sell", value: "sell" },
        ],
      }),
      expect.objectContaining({
        paramName: "limit",
        type: "number",
        options: [
          { label: "10", value: 10 },
          { label: "50", value: 50 },
        ],
      }),
      { paramName: "symbol", label: "symbol", show: true, type: "text" },
    ]);
  });
});

describe("reading an MCP App's data for the chat", () => {
  const readOnly: McpServer = {
    ...server,
    tools: [
      {
        id: "list",
        name: "list",
        enabled: true,
        annotations: { readOnlyHint: true },
        _meta: { ui: { resourceUri: "ui://orders/list" } },
        inputSchema: {
          type: "object",
          properties: { side: { type: "string" }, limit: { type: "integer" } },
        },
      },
    ],
  };
  const widget = {
    id: "widget-uuid",
    widgetId: "orders-app",
    type: "mcp_app",
    name: "Open orders",
    storage: {
      mcpApp: { serverId: "orders", serverUrl: server.url, toolName: "list" },
      params: { side: "buy", limit: "10" },
    },
  } as unknown as WidgetT;
  const connected = (callTool: McpConnection["callTool"]) =>
    ({ orders: { state: "ready", callTool } }) as unknown as Record<
      string,
      McpConnection
    >;

  it("runs a read-only tool with the arguments asked for", async () => {
    const callTool = vi.fn().mockResolvedValue({
      content: [{ type: "text", text: "2 orders" }],
      structuredContent: { orders: [{ id: 1 }, { id: 2 }] },
    });

    await expect(
      readMcpAppData(widget, { side: "sell" }, [readOnly], access, connected(callTool)),
    ).resolves.toEqual([{ id: 1 }, { id: 2 }]);
    expect(callTool).toHaveBeenCalledWith("list", { side: "sell", limit: 10 });
  });

  it("never runs a tool that can change data, since reading only reads", async () => {
    const callTool = vi.fn();
    const writes = {
      ...readOnly,
      tools: readOnly.tools.map((tool) => ({ ...tool, annotations: {} })),
    };

    await expect(
      readMcpAppData(widget, { side: "sell" }, [writes], access, connected(callTool)),
    ).rejects.toThrow(
      "Its tool list can change data, and reading a widget never runs it.",
    );
    expect(callTool).not.toHaveBeenCalled();
  });

  it("does not run a tool the user is not granted", async () => {
    const callTool = vi.fn();

    await expect(
      readMcpAppData(
        widget,
        {},
        [readOnly],
        { models: [], mcp: [] },
        connected(callTool),
      ),
    ).rejects.toThrow("The MCP App Open orders is not available to you.");
    expect(callTool).not.toHaveBeenCalled();
  });

  it("reports a tool error as an error", async () => {
    const callTool = vi.fn().mockResolvedValue({
      isError: true,
      content: [{ type: "text", text: "Unknown side" }],
    });

    await expect(
      readMcpAppData(widget, { side: "hold" }, [readOnly], access, connected(callTool)),
    ).rejects.toThrow("Unknown side");
  });
});
