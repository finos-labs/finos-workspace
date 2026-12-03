import { useQuery } from "@tanstack/react-query";
import {
  getWorkspaceTools,
  type WorkspaceToolDefinition,
  type WorkspaceToolsResponse,
} from "~/api/workspaceTools.api";
import { useAuthStore } from "./auth";
import type { AgentToolConfig } from "./mcpTools";

export const WORKSPACE_SERVER_ID = "workspace";
const WORKSPACE_SERVER_NAME = "Workspace";

const NAME_PREFIX = `${WORKSPACE_SERVER_NAME}_`;

export function workspaceToolName(agentToolName: string): string {
  return agentToolName.startsWith(NAME_PREFIX)
    ? agentToolName.slice(NAME_PREFIX.length)
    : agentToolName;
}

let cached: { userUuid: string; response: Promise<WorkspaceToolsResponse> } | null =
  null;

function loadWorkspaceTools(userUuid: string): Promise<WorkspaceToolsResponse> {
  if (cached?.userUuid === userUuid) return cached.response;
  const response: Promise<WorkspaceToolsResponse> = getWorkspaceTools().catch(
    (error: unknown) => {
      if (cached?.response === response) cached = null;
      throw error;
    },
  );
  cached = { userUuid, response };
  return response;
}

export function getWorkspaceAgentTools(): Promise<AgentToolConfig[]> {
  const userUuid = useAuthStore.getState().user?.uuid;
  if (!userUuid) return Promise.resolve([]);

  return loadWorkspaceTools(userUuid)
    .then(({ url, tools }) =>
      tools.map<AgentToolConfig>((tool) => ({
        server_id: WORKSPACE_SERVER_ID,
        name: `${NAME_PREFIX}${tool.name}`,
        tool_name: tool.name,
        description: tool.description ?? undefined,
        url,
        input_schema: tool.inputSchema,
      })),
    )
    .catch((error: unknown) => {
      console.warn(
        "[FINOS Workspace tools] Could not load the FINOS Workspace's tools",
        error,
      );
      return [];
    });
}

export function resetWorkspaceAgentTools(): void {
  cached = null;
}

const NO_TOOLS: WorkspaceToolDefinition[] = [];

export interface WorkspaceToolsServer {
  url: string | null;
  tools: WorkspaceToolDefinition[];
  name: string | null;
  instructions: string | null;
  status: "pending" | "error" | "success";
}

export function useWorkspaceToolsServer(): WorkspaceToolsServer {
  const userUuid = useAuthStore((state) => state.user?.uuid);
  const { data, status } = useQuery({
    queryKey: ["workspace-tools", userUuid],
    queryFn: () => loadWorkspaceTools(userUuid ?? ""),
    enabled: !!userUuid,
    retry: false,
  });
  return {
    url: data?.url ?? null,
    tools: data?.tools ?? NO_TOOLS,
    name: data?.name ?? null,
    instructions: data?.instructions ?? null,
    status,
  };
}
