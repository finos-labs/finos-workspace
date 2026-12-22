import { create } from "zustand";

type ServerChange = { serial: number; by?: string };

type ServerChanges = {
  changes: Record<string, ServerChange>;
  noteChange: (serverId: string, by?: string) => void;
};

export const useMcpServerChanges = create<ServerChanges>()((set) => ({
  changes: {},
  noteChange: (serverId, by) =>
    set((state) => ({
      changes: {
        ...state.changes,
        [serverId]: { serial: (state.changes[serverId]?.serial ?? 0) + 1, by },
      },
    })),
}));

export function noteToolRan(
  serverId: string | undefined,
  tool: { annotations?: { readOnlyHint?: boolean } } | undefined,
  result: unknown,
  by?: string,
): void {
  if (!serverId || tool?.annotations?.readOnlyHint === true) return;
  if (
    result &&
    typeof result === "object" &&
    "isError" in result &&
    result.isError === true
  ) {
    return;
  }
  useMcpServerChanges.getState().noteChange(serverId, by);
}
