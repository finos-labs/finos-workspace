import { memo, useEffect, useMemo } from "react";
import { type McpServer, useShallowMcpToolsStore } from "~/lib/state/mcpTools";
import { type UseMcpOptionsT, useMcp } from "./hooks/mcp/useMcp";

type McpConnectionServer = Pick<
  McpServer,
  "enabled" | "url" | "clientName" | "autoReconnect" | "authType" | "id"
> & { serverName: string };

const McpConnection = memo(({ serverId }: { serverId: string }) => {
  const server = useShallowMcpToolsStore((s): McpConnectionServer | null => {
    const server = s.getServerById(serverId);
    if (!server) return null;

    return {
      serverName: server.name || "Unknown MCP Server",
      enabled: server.enabled,
      url: server.url,
      clientName: server.clientName,
      autoReconnect: server.autoReconnect,
      authType: server.authType,
      id: server.id,
    };
  });

  return server ? <McpServerConnection server={server} /> : null;
});

const McpServerConnection = memo(({ server }: { server: McpConnectionServer }) => {
  const { addToolsToServer, updateMCPConnectionRegistry, updateServer } =
    useShallowMcpToolsStore((s) => ({
      addToolsToServer: s.addToolsToServer,
      updateMCPConnectionRegistry: s.updateMCPConnectionRegistry,
      updateServer: s.updateServer,
    }));

  const mcpConfig = useMemo<UseMcpOptionsT>(() => {
    return {
      url: server.url,
      serverId: server.id,
      clientName: server.clientName || "FINOS Workspace",
      serverName: server.serverName,
      autoReconnect: server.autoReconnect ?? true,
      authType: server.authType,
      handleDisconnect: () => {
        updateServer(server.id, { enabled: false });
      },
    };
  }, [server]);

  const {
    state,
    error,
    tools,
    resources,
    callTool,
    readResource,
    retry,
    disconnect,
    clearStorage,
  } = useMcp(mcpConfig);

  useEffect(() => {
    updateMCPConnectionRegistry(server.id, {
      callTool,
      readResource,
      resources,
      state,
      tools,
      error,
      disconnect,
      clearStorage,
      retry,
    });
  }, [state, tools, resources, error]);

  useEffect(() => {
    if (state === "ready") {
      const mcpTools = (tools ?? []).map((tool) => ({
        id: tool.name,
        name: tool.name,
        title: tool.title,
        description: tool.description,
        enabled: true,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
        _meta: tool._meta,
      }));

      addToolsToServer(server.id, mcpTools);
    }
  }, [tools, state]);

  return null;
});

export const McpConnectionManager = memo(() => {
  const serverIds = useShallowMcpToolsStore((state) =>
    state.servers.filter((s) => s.enabled).map((s) => s.id),
  );
  return useMemo(() => {
    return (
      <>
        {serverIds.map((serverId) => (
          <McpConnection key={serverId} serverId={serverId} />
        ))}
      </>
    );
  }, [serverIds]);
});
