import { useCallback } from "react";
import type { BackendPermissionsT } from "~/api/user_roles.api";
import { createSourceWidget } from "~/components/DataConnectors/common/helpers";
import type { WidgetT } from "~/components/types";
import {
  type Source,
  useShallowBackendConnectorStore,
  type ValidateBackend,
} from "~/lib/state/backendConnector";
import { useShallowPermissionsStore } from "~/lib/state/permissions";
import { getApiSourceWidgets } from "~/lib/utils/validateBackend";
import { someTruthy } from "~/lib/utils/values";
import { cleanURL } from "~/lib/utils/widgetParams";
import type { ProcessedTemplate, SharedPromptT } from "./useSharedTemplates";

export interface ProcessedBackendT<P extends string | SharedPromptT = SharedPromptT>
  extends Omit<BackendPermissionsT, "widgets" | "templates"> {
  status?: "error" | "success";
  id?: string;
  widgets: Record<string, WidgetT>;
  validatedUrl?: string;
  templates: ProcessedTemplate<P>[];
  isSharedSource?: boolean;
  declaredMcpServers?: { name: string; url: string }[];
}

export function useProcessBackendWidgets() {
  const permissions = useShallowPermissionsStore((state) => state.permissions);
  const hasAccess = useShallowPermissionsStore((state) => state.hasAccess);
  const getApiSourceById = useShallowBackendConnectorStore(
    (state) => state.getApiSourceById,
  );

  const processBackendWidgets = useCallback(
    async (backendPermissions: BackendPermissionsT): Promise<ProcessedBackendT> => {
      const backend = { ...backendPermissions, id: backendPermissions.uuid };
      try {
        if (!someTruthy(backend.templates, backend.widgets)) {
          return {
            ...backend,
            status: "error",
            widgets: {},
            templates: [],
            isSharedSource: true,
          };
        }

        const source: Source = {
          ...backend,
          isSharedSource: true,
        } as unknown as Source;

        const validatedUrl = cleanURL(backend.url);
        let validated: Partial<ValidateBackend> | undefined;

        const existing = getApiSourceById(backend.uuid);
        if (existing) {
          validated = {
            widgets: existing.widgets,
            templates: existing.templates,
            errorMessage: existing.status === "error" ? "Error" : null,
          };
        } else {
          validated = await getApiSourceWidgets(source, { agents: false });
        }

        const { widgets, templates, errorMessage } = validated;

        if (errorMessage) {
          console.error("No widgets found for backend:", backend.name);
          console.error("Backend not accessible at", validatedUrl);
          return {
            ...backend,
            status: "error",
            widgets: {},
            templates: [],
            isSharedSource: true,
          };
        }

        const newWidgets = {} as ProcessedBackendT["widgets"];

        for (const [key, widget] of Object.entries(widgets ?? {})) {
          widget.widgetId = widget.widgetId || key;
          newWidgets[key] = createSourceWidget(
            widget,
            source,
            hasAccess(backend.uuid, widget.widgetId),
          );
        }

        const filteredTemplates = templates
          ?.filter((template) => {
            return (
              backend.templates.find((t) => t.templateId === template.name)?.access ===
              "access"
            );
          })
          .map((template) => {
            const backendTemplate = backend.templates.find(
              (t) => t.templateId === template.name,
            );
            return {
              ...template,
              prompts: backendTemplate?.prompts || template.prompts,
            } as ProcessedTemplate<SharedPromptT>;
          });

        return {
          ...backend,
          id: backend.uuid,
          status: "success",
          widgets: newWidgets,
          validatedUrl,
          templates: filteredTemplates ?? [],
          isSharedSource: true,
          declaredMcpServers: (templates ?? []).flatMap((template) =>
            (template.mcpServers ?? []).map(({ name, url }) => ({ name, url })),
          ),
        };
      } catch (err) {
        console.error(`Error processing backend ${backend.name}:`, err);
        return {
          ...backend,
          status: "error",
          widgets: {},
          templates: [],
          isSharedSource: true,
        };
      }
    },
    [permissions, hasAccess],
  );

  return processBackendWidgets;
}
