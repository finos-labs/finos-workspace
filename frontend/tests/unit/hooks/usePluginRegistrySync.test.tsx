import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getUserSkills: vi.fn() }));

vi.mock("~/api/auth.api", () => ({ getUserSkills: api.getUserSkills }));
vi.mock("~/api/plugins.api", () => ({
  getAvailablePlugins: () => new Promise(() => {}),
  getWidgetsSchema: () => new Promise(() => {}),
}));

import { usePluginRegistrySync } from "~/hooks/usePlugins";
import { useAuthStore } from "~/lib/state/auth";
import { type Skill, useSkillsLibraryStore } from "~/lib/state/skillsLibrary";

const skill = (slug: string, pluginName?: string): Skill => ({
  id: `id-${slug}`,
  slug,
  description: `${slug} description`,
  content: `# ${slug}`,
  createdDate: "2026-12-01T00:00:00Z",
  updatedDate: "2026-12-01T00:00:00Z",
  pluginName,
});

const slugs = () => useSkillsLibraryStore.getState().skills.map((s) => s.slug);

describe("usePluginRegistrySync skills", () => {
  let queryClient: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    api.getUserSkills.mockReset();
    useAuthStore.setState({ user: { uuid: "user-1" } } as never);
    useSkillsLibraryStore.setState({
      skills: [skill("mine"), skill("old-chart", "Old charts")],
    });
  });

  it("replaces the plugin skills with the ones the API gives now and keeps the user's own", async () => {
    api.getUserSkills.mockResolvedValue([
      skill("mine"),
      skill("flow-diagrams", "React Flow"),
    ]);

    renderHook(() => usePluginRegistrySync(), { wrapper });

    await waitFor(() => expect(slugs()).toEqual(["mine", "flow-diagrams"]));
  });

  it("loads the skills again when a plugin change refreshes the plugin queries", async () => {
    api.getUserSkills.mockResolvedValue([
      skill("mine"),
      skill("flow-diagrams", "React Flow"),
    ]);
    renderHook(() => usePluginRegistrySync(), { wrapper });
    await waitFor(() => expect(slugs()).toEqual(["mine", "flow-diagrams"]));

    api.getUserSkills.mockResolvedValue([skill("mine"), skill("maps", "Map")]);
    void queryClient.invalidateQueries({ queryKey: ["widget-plugins"] });

    await waitFor(() => expect(slugs()).toEqual(["mine", "maps"]));
    expect(api.getUserSkills).toHaveBeenCalledTimes(2);
  });

  it("never overwrites a skill the user saved after the request started", async () => {
    let answer: (skills: Skill[]) => void = () => {};
    api.getUserSkills.mockReturnValue(
      new Promise<Skill[]>((resolve) => (answer = resolve)),
    );
    renderHook(() => usePluginRegistrySync(), { wrapper });

    useSkillsLibraryStore.setState({
      skills: [skill("mine"), skill("just-saved"), skill("old-chart", "Old charts")],
    });
    answer([skill("mine"), skill("flow-diagrams", "React Flow")]);

    await waitFor(() =>
      expect(slugs()).toEqual(["mine", "just-saved", "flow-diagrams"]),
    );
  });
});
