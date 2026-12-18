import type { ParamDef, StoredParamValue, WidgetT } from "~/components/types";
import { type CopilotAccess, isMcpToolAllowed } from "~/lib/state/copilotAccess";
import type { McpConnection, McpServer, McpTool } from "~/lib/state/mcpTools";
import { linkedMcpServer } from "~/lib/utils/mcpLink";
import { createParamDefs } from "~/lib/utils/widgetParams";
import {
  contextFromApp,
  contextFromToolResult,
  type McpAppConfig,
  toolTitle,
  toolUiResourceUri,
} from "./mcpAppHost";

export function mcpAppLaunchTool(
  server: McpServer | undefined,
  toolName: string,
  access: CopilotAccess | null,
) {
  if (
    !server ||
    server.iframeWidgetId ||
    !isMcpToolAllowed(access, server.url, toolName)
  )
    return undefined;
  const tool = server.tools.find((tool) => tool.id === toolName && tool.enabled);
  return tool && toolUiResourceUri(tool) ? tool : undefined;
}

function propertyType(property: unknown) {
  return property && typeof property === "object" && "type" in property
    ? property.type
    : undefined;
}

function inputParams(tool: McpTool): ParamDef[] {
  return Object.entries(tool.inputSchema?.properties ?? {}).flatMap(
    ([paramName, property]): ParamDef[] => {
      const type = propertyType(property);
      if (
        type !== "string" &&
        type !== "number" &&
        type !== "integer" &&
        type !== "boolean"
      )
        return [];
      const schema: Record<string, unknown> =
        property && typeof property === "object" ? { ...property } : {};
      const initial = schema.default;
      const allowed = (Array.isArray(schema.enum) ? schema.enum : []).filter(
        (value): value is string | number | boolean =>
          typeof value === "string" ||
          typeof value === "number" ||
          typeof value === "boolean",
      );
      return [
        {
          paramName,
          label: paramName,
          show: true,
          type: type === "string" ? "text" : type === "boolean" ? "boolean" : "number",
          ...(typeof schema.description === "string" && schema.description
            ? { description: schema.description }
            : {}),
          ...(allowed.length
            ? { options: allowed.map((value) => ({ label: String(value), value })) }
            : {}),
          ...(typeof initial === "string" ||
          typeof initial === "number" ||
          typeof initial === "boolean"
            ? { value: initial }
            : {}),
        } as ParamDef,
      ];
    },
  );
}

export function discoveredMcpAppWidgets(
  servers: McpServer[],
  access: CopilotAccess | null,
  declaredApps: WidgetT[],
): WidgetT[] {
  const declared = new Set(
    declaredApps.flatMap((widget) => {
      const server = linkedMcpServer(widget, servers);
      const link = widget.mcp_tool;
      return server && link ? [JSON.stringify([server.id, link.tool_id])] : [];
    }),
  );

  return servers
    .filter((server) => server.enabled)
    .flatMap((server) =>
      server.tools.flatMap((tool) => {
        const identity = JSON.stringify([server.id, tool.id]);
        if (declared.has(identity) || !mcpAppLaunchTool(server, tool.id, access))
          return [];
        const widgetId = `mcp_app-${encodeURIComponent(identity)}`;
        return [
          {
            id: widgetId,
            widgetId,
            type: "mcp_app",
            name: toolTitle(tool),
            description: `Interactive app from ${server.name}`,
            sourceName: "Workspace",
            category: "MCP Apps",
            params: inputParams(tool),
            storage: {
              mcpApp: { serverId: server.id, serverUrl: server.url, toolName: tool.id },
            },
          },
        ];
      }),
    );
}

function argumentValue(value: unknown, property: unknown) {
  if (typeof value !== "string") return value;
  const type = propertyType(property);
  if (type === "boolean" && (value === "true" || value === "false"))
    return value === "true";
  if ((type === "integer" || type === "number") && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && (type !== "integer" || Number.isInteger(parsed))) {
      return parsed;
    }
  }
  return value;
}

export function resolveMcpAppConfig(
  widget: WidgetT,
  servers: McpServer[],
  groupedParams: Record<string, StoredParamValue>,
): McpAppConfig | undefined {
  const link = widget.mcp_tool;
  const stored = widget.storage?.mcpApp as McpAppConfig | undefined;
  const server = link
    ? linkedMcpServer(widget, servers)
    : servers.find(
        (candidate) =>
          !candidate.iframeWidgetId &&
          (stored?.serverId
            ? candidate.id === stored.serverId
            : candidate.url === stored?.serverUrl),
      );
  const toolName = link?.tool_id ?? stored?.toolName;
  if (!server || !toolName) return link ? undefined : stored;

  const properties =
    server.tools.find((tool) => tool.id === toolName)?.inputSchema?.properties ?? {};
  const params = {
    ...Object.fromEntries(
      (createParamDefs(widget) ?? []).map((param) => [param.paramName, param.value]),
    ),
    ...(!link ? stored?.toolInput : undefined),
    ...widget.storage?.params,
    ...groupedParams,
  };
  const mapping =
    link?.args ??
    Object.fromEntries(Object.keys(properties).map((name) => [name, `$${name}`]));
  const mapped = Object.fromEntries(
    Object.entries(mapping).flatMap(([name, value]) => {
      if (typeof value !== "string" || !value.startsWith("$")) return [[name, value]];
      const param = value.slice(1);
      const resolved = Object.hasOwn(params, param) ? params[param] : undefined;
      return resolved === undefined
        ? []
        : [[name, argumentValue(resolved, properties[name])]];
    }),
  );
  return {
    serverId: server.id,
    serverUrl: server.url,
    toolName,
    toolInput:
      link || stored?.toolInput || Object.keys(mapped).length
        ? { ...(link ? {} : stored?.toolInput), ...mapped }
        : undefined,
  };
}

type ToolResult = {
  content?: { type: string; text?: string }[];
  structuredContent?: unknown;
  isError?: boolean;
};

function resultText(result: ToolResult) {
  return (result.content ?? [])
    .flatMap((block) => (block.type === "text" && block.text ? [block.text] : []))
    .join("\n");
}

export async function readMcpAppData(
  widget: WidgetT,
  inputArgs: Record<string, StoredParamValue>,
  servers: McpServer[],
  access: CopilotAccess | null,
  connections: Record<string, McpConnection | undefined>,
): Promise<unknown> {
  const config = resolveMcpAppConfig(widget, servers, inputArgs);
  const server = servers.find(
    (candidate) => candidate.enabled && candidate.id === config?.serverId,
  );
  const tool = config && mcpAppLaunchTool(server, config.toolName, access);
  if (!config || !server || !tool) {
    throw new Error(`The MCP App ${widget.name} is not available to you.`);
  }
  if (tool.annotations?.readOnlyHint !== true) {
    throw new Error(
      `${widget.name} has no data to read for these arguments. Its tool ${tool.name} can change data, and reading a widget never runs it.`,
    );
  }
  const connection = connections[server.id];
  if (connection?.state !== "ready" || !connection.callTool) {
    throw new Error(`${server.name} is not connected.`);
  }
  const result = (await connection.callTool(config.toolName, config.toolInput)) as
    | ToolResult
    | undefined;
  if (!result) throw new Error(`${tool.name} returned nothing.`);
  if (result.isError) throw new Error(resultText(result) || `${tool.name} failed.`);
  const context = contextFromToolResult(result);
  return (context && contextFromApp(context)?.data) ?? result.structuredContent ?? null;
}
