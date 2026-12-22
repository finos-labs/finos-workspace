// Copyright FINOS contributors. Licensed under the Apache License, Version 2.0.
//
// MCP Apps widget. Shows the interactive UI that an MCP
// server links to one of its tools (`_meta.ui.resourceUri`) inside a dashboard
// card. The UI runs on a separate sandbox origin; see public/mcp-app-sandbox.html.
// Every request the UI makes goes through Workspace's own MCP connection, so
// the backend's per-role tool checks, OAuth and SSRF guards still apply.

import { type CallToolResult, ProtocolError } from "@modelcontextprotocol/client";
import {
  AppBridge,
  buildAllowAttribute,
  type McpUiHostContext,
  type McpUiStyles,
  PostMessageTransport,
} from "@modelcontextprotocol/ext-apps/app-bridge";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import DraggableCard from "~/components/DraggableCard";
import { LoadingElement } from "~/components/DraggableCard/SetLoadingOnResize";
import { Button } from "~/components/ds/atoms/Button";
import { Select } from "~/components/ds/atoms/Select";
import { Textarea } from "~/components/ds/atoms/TextArea";
import { ConfirmDialog } from "~/components/ds/dialogs/ConfirmDialog";
import { DialogFooter } from "~/components/ds/dialogs/Dialog";
import SearchResultsNotFound from "~/components/General/SearchResultsNotFound";
import { SettingsDialog } from "~/components/SettingsDialogDraggableCard";
import { useWidgetContext } from "~/components/Widget.context";
import { useWidgetParamsPositions } from "~/components/WidgetParams/QueryParams";
import { useParamGroupBindings } from "~/components/Widgets/Helpers/useParamGroupBindings";
import { getConfig } from "~/lib/runtimeConfig";
import {
  getCopilotAccess,
  isMcpToolAllowed,
  useCopilotAccessStore,
} from "~/lib/state/copilotAccess";
import { useCopilotDataStore } from "~/lib/state/copilotData";
import {
  type McpServer,
  type McpTool,
  useMcpToolsStore,
  useShallowMcpToolsStore,
} from "~/lib/state/mcpTools";
import { useShallowThemeStore } from "~/lib/state/theme";
import { useEventListener } from "~/lib/utils";
import { resolveCronRefetchInterval } from "~/lib/utils/cronSchedule";
import { jitteredRefreshInterval } from "~/lib/utils/refreshInterval";
import {
  type AppModelContext,
  appCallNeedsConsent,
  appMayCallTool,
  checkSandboxOrigin,
  contextFromApp,
  contextFromToolResult,
  defaultTool,
  HOST_REFUSAL_CODE,
  INNER_SANDBOX,
  type McpAppConfig,
  OUTER_SANDBOX,
  parseUiResource,
  safeLink,
  sandboxBaseFor,
  sandboxFrameUrl,
  sandboxIdFor,
  toolTitle,
  toolUiResourceUri,
  type UiResource,
  widgetNameForTool,
} from "./mcpAppHost";
import { mcpAppLaunchTool, resolveMcpAppConfig } from "./mcpAppWidgets";
import { noteToolRan, useMcpServerChanges } from "./serverChanges";
import { useCallConsent } from "./useCallConsent";

const HOST_INFO = { name: "FINOS Workspace", version: "0.1.0" };
const TEARDOWN_TIMEOUT_MS = 2000;
const SANDBOX_TIMEOUT_MS = 12000;
const RECONNECT_DELAYS_MS = [2000, 5000, 15000];

const refuse = (message: string) => new ProtocolError(HOST_REFUSAL_CODE, message);

function readHostStyles(): McpUiHostContext["styles"] {
  const style = getComputedStyle(document.body);
  const token = (name: string) => style.getPropertyValue(name).trim() || undefined;
  return {
    variables: {
      "--color-background-primary": token("--general-bg-primary"),
      "--color-background-secondary": token("--general-bg-secondary"),
      "--color-background-tertiary": token("--general-bg-secondary-hover"),
      "--color-text-primary": token("--general-label-hover"),
      "--color-text-secondary": token("--text-body"),
      "--color-text-tertiary": token("--text-caption"),
      "--color-border-primary": token("--general-border-primary"),
      "--color-border-secondary": token("--general-border-secondary"),
      "--font-sans": style.fontFamily || undefined,
      "--border-radius-md": token("--radius"),
    } as McpUiStyles,
  };
}

function ConfigForm({
  initial,
  fixedTarget,
  onSave,
  onCancel,
}: {
  initial: McpAppConfig | undefined;
  fixedTarget: boolean;
  onSave: (config: McpAppConfig, title: string) => void;
  onCancel: () => void;
}) {
  const access = useCopilotAccessStore((state) => state.access);
  const servers = useShallowMcpToolsStore((s) =>
    s.servers
      .filter(
        (server) => server.enabled && (!fixedTarget || server.id === initial?.serverId),
      )
      .map((server) => ({
        id: server.id,
        url: server.url,
        name: server.name,
        tools: server.tools.filter(
          (tool) =>
            (!fixedTarget || tool.id === initial?.toolName) &&
            mcpAppLaunchTool(server, tool.id, access),
        ),
      }))
      .filter((server) => server.tools.length > 0),
  );
  const [pickedServerId, setServerId] = useState(initial?.serverId);
  const server =
    servers.find((candidate) =>
      pickedServerId
        ? candidate.id === pickedServerId
        : candidate.url === initial?.serverUrl,
    ) ?? servers[0];
  const serverUrl = server?.url ?? "";
  const tools = server?.tools ?? [];
  const [pickedTool, setToolName] = useState(initial?.toolName ?? "");
  const toolName = tools.some((t) => t.name === pickedTool)
    ? pickedTool
    : (defaultTool(tools)?.name ?? "");
  const [rawInput, setRawInput] = useState(
    JSON.stringify(initial?.toolInput ?? {}, null, 2),
  );
  const [inputError, setInputError] = useState<string | null>(null);

  const save = () => {
    let toolInput: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawInput || "{}");
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Arguments must be a JSON object");
      }
      toolInput = parsed;
    } catch (e) {
      setInputError(e instanceof Error ? e.message : "Invalid JSON");
      return;
    }
    setInputError(null);
    const picked = tools.find((t) => t.name === toolName);
    onSave(
      { serverId: server?.id, serverUrl, toolName, toolInput },
      picked ? toolTitle(picked) : toolName,
    );
  };

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (server && toolName) save();
      }}
    >
      {server ? (
        <>
          <Select
            label="MCP server"
            options={servers.map(({ id, name }) => ({ value: id, label: name }))}
            value={server.id}
            disabled={fixedTarget}
            onChange={(id) => {
              setServerId(id);
              setToolName("");
            }}
          />
          <Select
            label="Tool"
            options={tools.map(({ name }) => name)}
            value={toolName}
            disabled={fixedTarget}
            onChange={setToolName}
          />
          <Textarea
            label="Arguments (JSON)"
            value={rawInput}
            onChange={setRawInput}
            error={Boolean(inputError)}
            message={inputError}
          />
        </>
      ) : (
        <p className="body-sm-regular text-ds-text-body">
          No connected MCP server offers an app. Connect a server in MCP Servers.
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outlined" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!server || !toolName}>
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}

function AppView({
  config,
  server,
  tool,
  onModelContext,
  onDataUpdated,
}: {
  config: McpAppConfig;
  server?: McpServer;
  tool?: McpTool;
  onModelContext: (context: AppModelContext) => void;
  onDataUpdated: (timestamp: number) => void;
}) {
  const theme = useShallowThemeStore((s) => s.theme);
  const { widget } = useWidgetContext();
  const missingArgs = (tool?.inputSchema?.required ?? []).filter(
    (name) => !Object.hasOwn(config.toolInput ?? {}, name),
  );
  const connectionState = useMcpToolsStore((s) =>
    server ? s.mcpConnectionRegistry[server.id]?.state : undefined,
  );
  const connectionError = useMcpToolsStore((s) =>
    server ? s.mcpConnectionRegistry[server.id]?.error : undefined,
  );
  const switchedOff = server?.enabled === false;
  const failed = connectionState === "failed";
  const disconnected = failed || switchedOff;
  const resourceUri = tool ? toolUiResourceUri(tool) : undefined;
  const autoRun = tool?.annotations?.readOnlyHint === true;
  const { pending, ask, answer, declineAll } = useCallConsent();
  const available = Boolean(tool && server?.enabled);
  useEffect(() => {
    if (!available) {
      useCopilotDataStore.getState().removeDataFromDashboardWidget(widget.id);
    }
  }, [available, widget.id]);

  // What this app told the chat ends with the app.
  useEffect(() => {
    const widgetId = widget.id;
    return () => useCopilotDataStore.getState().removeDataFromDashboardWidget(widgetId);
  }, [widget.id]);

  // Only a failed connection is retried on its own. A server the user switched
  // off stays off, for the Copilot too, until someone turns it on.
  const reconnectAttempts = useRef(0);
  useEffect(() => {
    if (connectionState === "ready") {
      reconnectAttempts.current = 0;
      return;
    }
    const delay = RECONNECT_DELAYS_MS[reconnectAttempts.current];
    if (!failed || switchedOff || delay === undefined) return;
    const timer = setTimeout(() => {
      reconnectAttempts.current += 1;
      connectionRef.current()?.retry?.();
    }, delay);
    return () => clearTimeout(timer);
  }, [connectionState, failed, switchedOff, server?.id]);

  const sandboxUrl = getConfig().mcpApps.sandboxUrl;
  const sandboxCheck = useMemo(
    () =>
      sandboxUrl
        ? checkSandboxOrigin(sandboxUrl, window.location.origin)
        : ({
            ok: false,
            reason: "MCP Apps are not set up: MCP_APPS_SANDBOX_URL is empty.",
          } as const),
    [sandboxUrl],
  );
  useEffect(() => {
    if (sandboxCheck.ok && sandboxCheck.warning) console.warn(sandboxCheck.warning);
  }, [sandboxCheck]);

  // Each server's apps run on an origin of their own when the sandbox address has a *.
  const serverUrl = server?.url;
  const [sandboxBase, setSandboxBase] = useState<string | null>(null);
  useEffect(() => {
    setSandboxBase(null);
    if (!sandboxCheck.ok || !serverUrl) return;
    let stale = false;
    sandboxIdFor(serverUrl)
      .then((id) => !stale && setSandboxBase(sandboxBaseFor(sandboxUrl, id)))
      .catch((e) => !stale && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      stale = true;
    };
  }, [sandboxUrl, sandboxCheck.ok, serverUrl]);

  const [resource, setResource] = useState<UiResource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  // A callback ref: the box exists only once the app is shown, after the first render.
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const bridgeRef = useRef<AppBridge | null>(null);
  // The whole context, because AppBridge.setHostContext replaces what it holds
  // and a view that initializes again is given that.
  const hostContextRef = useRef<McpUiHostContext>({
    theme,
    displayMode: "inline",
    availableDisplayModes: ["inline"],
    platform: "web",
    locale: navigator.language,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    containerDimensions: { width: 0, height: 0 },
  });
  const updateHostContext = (change: McpUiHostContext) => {
    hostContextRef.current = { ...hostContextRef.current, ...change };
    bridgeRef.current?.setHostContext(hostContextRef.current);
  };
  const onModelContextRef = useRef(onModelContext);
  onModelContextRef.current = onModelContext;

  // Connection handlers must see the latest connection, not the one at mount.
  const connection = () =>
    server ? useMcpToolsStore.getState().mcpConnectionRegistry[server.id] : undefined;
  const connectionRef = useRef(connection);
  connectionRef.current = connection;
  const toolsRef = useRef(server?.tools ?? []);
  toolsRef.current = server?.tools ?? [];

  // 1. Fetch the UI resource. A connection that drops and comes back keeps the view
  // it has, because reloading would restart the app, lose its filter and run its tool.
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    const loadKey = available ? resourceUri : undefined;
    if (loadedFor.current === loadKey) return;
    loadedFor.current = null;
    setResource(null);
    setError(null);
    if (!loadKey || connectionState !== "ready" || !sandboxCheck.ok) return;
    let stale = false;
    const read = connectionRef.current()?.readResource;
    if (!read) {
      setError("This connection cannot read resources.");
      return;
    }
    read(loadKey)
      .then((result) => parseUiResource(result, loadKey))
      .then((parsed) => {
        if (stale) return;
        loadedFor.current = loadKey;
        setResource(parsed);
      })
      .catch((e) => !stale && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      stale = true;
    };
  }, [resourceUri, connectionState, sandboxCheck.ok, available]);

  const frameSrc = useMemo(
    () =>
      resource && sandboxBase ? sandboxFrameUrl(sandboxBase, resource.csp) : undefined,
    [resource, sandboxBase],
  );
  const mayRun = available && missingArgs.length === 0;
  const inputKey = JSON.stringify(config.toolInput ?? {});
  const toolInputRef = useRef({ key: inputKey, args: config.toolInput });
  toolInputRef.current = { key: inputKey, args: config.toolInput };
  const [runReadOnlyTool, setRunReadOnlyTool] = useState<
    ((signal: AbortSignal) => Promise<null>) | null
  >(null);
  const runLaunchTool = useRef<(() => void) | null>(null);
  useEventListener(`runParams-${widget.id}`, () => runLaunchTool.current?.());
  const queryId = useId();
  const canRefetch =
    runReadOnlyTool !== null && mayRun && autoRun && connectionState === "ready";
  const { refetch } = useQuery({
    queryKey: ["mcp-app", queryId, inputKey],
    queryFn: runReadOnlyTool ? ({ signal }) => runReadOnlyTool(signal) : skipToken,
    enabled: canRefetch,
    refetchInterval: resolveCronRefetchInterval(
      widget.refetchInterval,
      widget.runButton ? false : jitteredRefreshInterval,
    ),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: 0,
    retry: false,
    gcTime: 0,
  });
  const lastRefresh = useRef(widget.refreshQuery);
  useEffect(() => {
    if (lastRefresh.current === widget.refreshQuery) return;
    lastRefresh.current = widget.refreshQuery;
    if (canRefetch) void refetch({ cancelRefetch: false });
  }, [widget.refreshQuery, canRefetch, refetch]);

  const serverChange = useMcpServerChanges((s) =>
    server ? s.changes[server.id] : undefined,
  );
  const seenChange = useRef(serverChange);
  useEffect(() => {
    if (seenChange.current === serverChange) return;
    seenChange.current = serverChange;
    if (serverChange?.by !== widget.id && canRefetch) {
      void refetch({ cancelRefetch: false });
    }
  }, [serverChange, canRefetch, refetch, widget.id]);

  useEffect(() => {
    updateHostContext({ theme, styles: readHostStyles() });
  }, [theme]);

  // 2. Bridge between the sandboxed view and the MCP connection.
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!resource || !frameSrc || !mayRun || !iframe?.contentWindow) return;

    const bridge = new AppBridge(
      null,
      HOST_INFO,
      {
        openLinks: {},
        serverTools: {},
        serverResources: {},
        logging: {},
        updateModelContext: { text: {}, structuredContent: {} },
        sandbox: { csp: resource.csp, permissions: resource.permissions },
      },
      { hostContext: hostContextRef.current },
    );
    bridgeRef.current = bridge;

    // Teardown can take a while; the bridge must not serve requests meanwhile,
    // or a re-run against the same iframe would answer every call twice.
    let disposed = false;
    // The view can send initialized more than once; the first tool runs once.
    let started = false;
    let appSentContext = false;
    let sentInputKey: string | undefined;
    const timer = setTimeout(() => {
      if (!disposed)
        setError(
          "The MCP App did not initialize. Check sandbox DNS, TLS and allowed Workspace origins, then refresh.",
        );
    }, SANDBOX_TIMEOUT_MS);
    const live = () => {
      if (disposed) throw refuse("This app is closing");
      const current = server && useMcpToolsStore.getState().getServerById(server.id);
      const launchTool = mcpAppLaunchTool(current, config.toolName, getCopilotAccess());
      if (!current?.enabled || !launchTool) {
        throw refuse("This MCP App is no longer available to you");
      }
      return launchTool;
    };

    // Requests from the view. Nothing here talks to a server except through
    // Workspace's own connection.
    bridge.oncalltool = async (params) => {
      live();
      const target = toolsRef.current.find((t) => t.name === params.name);
      if (
        !appMayCallTool(target) ||
        !target?.enabled ||
        !isMcpToolAllowed(getCopilotAccess(), config.serverUrl, params.name)
      ) {
        throw refuse(`The tool ${params.name} may not be called by an app`);
      }
      if (appCallNeedsConsent(target)) {
        const allowed = await ask({
          toolName: target.name,
          title: toolTitle(target),
          args: params.arguments,
        });
        live();
        if (!allowed) throw refuse(`The user did not allow ${params.name} to run`);
        const current = toolsRef.current.find((tool) => tool.id === params.name);
        if (
          !current?.enabled ||
          !appMayCallTool(current) ||
          !isMcpToolAllowed(getCopilotAccess(), config.serverUrl, params.name)
        ) {
          throw refuse(`The tool ${params.name} is no longer available`);
        }
      }
      const call = connectionRef.current()?.callTool;
      if (!call) throw refuse("The MCP connection is not ready");
      const result = await call(params.name, params.arguments);
      if (!result) throw refuse("The tool returned nothing");
      noteToolRan(server?.id, target, result, widget.id);
      return result as CallToolResult;
    };
    bridge.onreadresource = async (params) => {
      live();
      const read = connectionRef.current()?.readResource;
      if (!read) throw refuse("The MCP connection is not ready");
      return read(params.uri);
    };
    bridge.onlistresources = async () => {
      live();
      return { resources: connectionRef.current()?.resources ?? [] };
    };
    bridge.onopenlink = async ({ url }) => {
      live();
      const safe = safeLink(url);
      if (!safe) throw refuse("Only http and https links can be opened");
      window.open(safe, "_blank", "noopener,noreferrer");
      return {};
    };
    bridge.onmessage = async () => {
      throw refuse("This dashboard has no chat to send messages to");
    };
    bridge.onupdatemodelcontext = async (params) => {
      live();
      appSentContext = true;
      onModelContextRef.current(params);
      return {};
    };
    bridge.onrequestdisplaymode = async () => ({ mode: "inline" });
    bridge.onloggingmessage = (params) => console.debug("[mcp-app]", params);

    bridge.onsandboxready = () => {
      if (disposed) return;
      void bridge
        .sendSandboxResourceReady({
          html: resource.html,
          sandbox: INNER_SANDBOX,
          csp: resource.csp,
          permissions: resource.permissions,
        })
        .catch(() => {
          if (!disposed)
            setError("Workspace could not deliver the MCP App to its sandbox.");
        });
    };
    const runTool = async (readOnly: boolean, signal?: AbortSignal) => {
      const { key, args } = toolInputRef.current;
      const isCurrent = () =>
        !disposed && !signal?.aborted && toolInputRef.current.key === key;
      if (!isCurrent()) return null;
      setError(null);
      try {
        const launchTool = live();
        if (readOnly && launchTool.annotations?.readOnlyHint !== true) return null;
        if (sentInputKey !== key) {
          sentInputKey = key;
          await bridge.sendToolInput({ arguments: args ?? {} });
          if (!isCurrent()) return null;
          live();
        }
        const call = connectionRef.current()?.callTool;
        if (!call) throw new Error("The MCP connection is not ready");
        const result = (await call(config.toolName, args)) as
          | CallToolResult
          | undefined;
        if (!isCurrent()) return null;
        if (!result) throw new Error("The tool returned nothing");
        noteToolRan(server?.id, launchTool, result, widget.id);
        // Until the app says what it shows, if it ever does.
        const seed = appSentContext ? null : contextFromToolResult(result);
        if (seed) onModelContextRef.current(seed);
        await bridge.sendToolResult(result);
        if (isCurrent() && !result.isError) onDataUpdated(Date.now());
      } catch (e) {
        if (!isCurrent()) return null;
        const reason = e instanceof Error ? e.message : String(e);
        setError(reason);
        await bridge.sendToolCancelled({ reason }).catch(() => {});
      }
      return null;
    };
    bridge.oninitialized = async () => {
      if (disposed || started) return;
      started = true;
      clearTimeout(timer);
      if (autoRun) {
        setRunReadOnlyTool(() => (signal: AbortSignal) => runTool(true, signal));
        return;
      }
      runLaunchTool.current = () => void runTool(false);
      const { key, args } = toolInputRef.current;
      sentInputKey = key;
      await bridge.sendToolInput({ arguments: args ?? {} }).catch(() => {});
    };

    void bridge
      .connect(new PostMessageTransport(iframe.contentWindow, iframe.contentWindow))
      .catch(() => {
        if (!disposed) setError("Workspace could not connect to the MCP App sandbox.");
      });

    return () => {
      disposed = true;
      clearTimeout(timer);
      setRunReadOnlyTool(null);
      runLaunchTool.current = null;
      declineAll();
      bridgeRef.current = null;
      void (async () => {
        try {
          await bridge.teardownResource({}, { timeout: TEARDOWN_TIMEOUT_MS });
        } catch {
          // the view did not answer in time; close anyway
        }
        await bridge.close().catch(() => {});
      })();
    };
  }, [resource, frameSrc, mayRun, config.toolName, config.serverUrl, autoRun]);

  // 3. Keep the view's context current.
  useEffect(() => {
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      updateHostContext({
        containerDimensions: { width: Math.round(width), height: Math.round(height) },
      });
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [box]);

  if (!sandboxCheck.ok) {
    return (
      <SearchResultsNotFound
        icon
        firstMessage={sandboxCheck.reason}
        secondMessage={null}
      />
    );
  }
  if (!server || !tool) {
    return (
      <SearchResultsNotFound
        icon
        firstMessage="The server or tool for this app is no longer available."
        secondMessage={null}
      />
    );
  }
  if (missingArgs.length > 0) {
    return (
      <SearchResultsNotFound
        firstMessage="Required arguments are missing"
        secondMessage={missingArgs.join(", ")}
      />
    );
  }
  const reconnectButton = switchedOff ? (
    <Button
      size="xs"
      variant="secondary"
      className="mt-2"
      onClick={() =>
        useMcpToolsStore.getState().updateServer(server.id, { enabled: true })
      }
    >
      Turn on
    </Button>
  ) : (
    <Button
      size="xs"
      variant="secondary"
      className="mt-2"
      onClick={() => {
        reconnectAttempts.current = 0;
        connectionRef.current()?.retry?.();
      }}
    >
      Retry
    </Button>
  );
  const disconnectedReason = switchedOff
    ? `${server.name} is switched off in the MCP settings`
    : `${server.name} is not connected${connectionError ? `: ${connectionError}` : ""}`;
  if (!resource || !frameSrc) {
    if (disconnected) {
      return (
        <SearchResultsNotFound
          icon
          firstMessage={disconnectedReason}
          secondMessage={null}
        >
          {reconnectButton}
        </SearchResultsNotFound>
      );
    }
    if (error) {
      return <SearchResultsNotFound icon firstMessage={error} secondMessage={null} />;
    }
    return <LoadingElement loading className="h-full" />;
  }
  return (
    <div className="flex h-full w-full flex-col">
      <div ref={setBox} className="relative min-h-0 flex-1">
        <iframe
          ref={iframeRef}
          title={`${config.toolName} app`}
          src={frameSrc}
          sandbox={OUTER_SANDBOX}
          allow={buildAllowAttribute(resource.permissions)}
          className="block h-full w-full border-0 bg-transparent"
          style={{ colorScheme: theme, visibility: error ? "hidden" : undefined }}
        />
        {error && (
          <SearchResultsNotFound
            icon
            firstMessage={error}
            secondMessage={null}
            extraClassName="absolute inset-0"
          />
        )}
      </div>
      {disconnected && (
        <div
          role="status"
          className="flex items-center gap-2 border-t border-general-border-secondary py-1 text-ds-text-caption"
        >
          <span>{disconnectedReason}, so this view may be out of date.</span>
          {reconnectButton}
        </div>
      )}
      <ConfirmDialog
        open={pending !== null}
        onClose={() => answer(pending, false)}
        title={`Allow this app to run ${pending?.title ?? ""}?`}
        description="This tool does not say that it only reads, so it may change data. The app asked to run it with:"
        content={
          <pre className="max-h-64 overflow-auto rounded border p-2 font-mono text-xs dark:border-dark-600">
            {JSON.stringify(pending?.args ?? {}, null, 2)}
          </pre>
        }
        cancelText="Deny"
        confirmText="Allow once"
        onConfirm={() => answer(pending, true)}
      />
    </div>
  );
}

export default function McpAppWidget() {
  const { widget, updateWidget, isShared, isPreview } = useWidgetContext();
  const servers = useMcpToolsStore((state) => state.servers);
  const { bindings } = useParamGroupBindings();
  const { renderRow0Params, renderBelowNavbarRows } = useWidgetParamsPositions();
  const stored = widget.storage?.mcpApp as McpAppConfig | undefined;
  const linked = Boolean(widget.mcp_tool);
  const config = resolveMcpAppConfig(
    widget,
    servers,
    Object.fromEntries(bindings.map(([name, group]) => [name, group.value])),
  );
  const [editing, setEditing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(0);
  const canConfigure = !linked && !isShared && !isPreview;
  const access = useCopilotAccessStore((state) => state.access);
  const server =
    config &&
    servers.find(
      (server) =>
        !server.iframeWidgetId &&
        (config.serverId
          ? server.id === config.serverId
          : server.url === config.serverUrl),
    );
  const launchTool = config && mcpAppLaunchTool(server, config.toolName, access);
  const readOnly = launchTool?.annotations?.readOnlyHint === true;
  const { id: dashboardId = "" } = useParams();

  // Written straight to the store: a state update would commit too late for a
  // chat question asked right after the view changed.
  const publishContext = (params: AppModelContext) => {
    if (widget.disableRetrievalForCopilot) return;
    const context = contextFromApp(params);
    if (!context) return;
    const store = useCopilotDataStore.getState();
    const previous = store.dashboardWidgetsData[widget.id];
    // Tells the agent that the rows it kept for this chat are no longer what is
    // on screen. Unchanged rows keep their version, so its tables survive.
    const sameRows =
      previous && JSON.stringify(previous.data) === JSON.stringify(context.data);
    store.addDataOnDashboardWidget(widget.id, {
      data: context.data,
      title: widget.name,
      description: widget.description ?? "",
      innerTab: widget.innerTab,
      dashboardId,
      metadata: {
        data_version: sameRows ? previous.metadata?.data_version : Date.now(),
        lastUpdated: Date.now(),
        ...(context.summary ? { view_summary: context.summary } : {}),
      },
    });
  };

  const saveSettings = (next: McpAppConfig, title: string) => {
    const changed =
      JSON.stringify(
        config && [config.serverUrl, config.toolName, config.toolInput ?? {}],
      ) !== JSON.stringify([next.serverUrl, next.toolName, next.toolInput ?? {}]);
    updateWidget((prev) => {
      const last = (prev.storage?.mcpApp as McpAppConfig | undefined)?.autoName;
      const name = widgetNameForTool(prev.name ?? "", last, title);
      return {
        ...prev,
        name,
        storage: {
          ...prev.storage,
          mcpApp: { ...next, autoName: name === title ? title : last },
        },
      };
    });
    if (changed) {
      useCopilotDataStore.getState().removeDataFromDashboardWidget(widget.id);
      setLastUpdated(0);
    }
    setEditing(false);
  };

  return (
    <>
      <DraggableCard
        title={widget.name}
        aiEnabled={Boolean(config)}
        aiData={false}
        lastUpdated={launchTool ? lastUpdated : undefined}
        refreshButtonType={launchTool && !readOnly ? "run" : undefined}
        elementRightNextToTitle={renderRow0Params}
        elementBelowNavbar={renderBelowNavbarRows}
        extraSettings={
          canConfigure
            ? [
                {
                  id: "mcp-app-settings",
                  label: "Settings",
                  icon: "cog-icon",
                  onClick: () => setEditing(true),
                },
              ]
            : undefined
        }
      >
        {config ? (
          <AppView
            key={JSON.stringify([
              config.serverId,
              config.serverUrl,
              config.toolName,
              readOnly ? null : config.toolInput,
            ])}
            config={config}
            server={server}
            tool={launchTool}
            onModelContext={publishContext}
            onDataUpdated={setLastUpdated}
          />
        ) : (
          <SearchResultsNotFound
            icon={linked}
            firstMessage={
              linked
                ? `This widget's MCP server, ${widget.mcp_tool?.mcp_server}, is not available to you.`
                : "No MCP App selected"
            }
            secondMessage={
              linked
                ? "An administrator can share it with you through one of your roles."
                : null
            }
          >
            {canConfigure && (
              <Button
                size="xs"
                variant="secondary"
                className="mt-2"
                onClick={() => setEditing(true)}
              >
                Select app
              </Button>
            )}
          </SearchResultsNotFound>
        )}
      </DraggableCard>
      {canConfigure && editing && (
        <SettingsDialog
          open={editing}
          setOpen={setEditing}
          title={widget.name}
          showActionsSettings={false}
        >
          <ConfigForm
            initial={stored}
            fixedTarget={widget.widgetId?.startsWith("mcp_app-") ?? false}
            onSave={saveSettings}
            onCancel={() => setEditing(false)}
          />
        </SettingsDialog>
      )}
    </>
  );
}
