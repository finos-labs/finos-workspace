import type { AgentEnvVariable, SettingsData, WebConfigData } from "../../data/types";

type Setting = SettingsData["fields"][number];

export interface ComposeSources {
  settings: Setting[];
  agent: AgentEnvVariable[];
  web: WebConfigData;
}

interface Entry {
  name: string;
  group: string;
}

const required = (name: string) => `\${${name}:?Set ${name} in .env}`;

const WEB_URL = "${WEB_URL:-http://localhost:3000}";
const API_URL = "${API_URL:-http://localhost:8000}";
const AGENT_URL = "${AGENT_URL:-http://localhost:7777}";
const VERSION = "${WORKSPACE_VERSION:-latest}";
const PLUGINS = "${WORKSPACE_PLUGINS_DIR:-./widget-plugins}:/opt/widget-plugins";

const SIDECAR_GROUP = "WorkspaceMcpSidecar";
export const API_SIDECAR_SETTINGS = ["WORKSPACE_MCP_RESULT_OFFLOAD_THRESHOLD"];
export const AGENT_STARTS_WITHOUT = ["DEFAULT_MODEL"];

export const BACKEND_VALUES: Record<string, string> = {
  MODE: "${MODE:-local}",
  JWT_SECRET: required("JWT_SECRET"),
  WORKSPACE_AES_KEY: required("WORKSPACE_AES_KEY"),
  LOCAL_STORAGE_SECRET_KEY: required("LOCAL_STORAGE_SECRET_KEY"),
  APPURL: WEB_URL,
  FRONTENDURL: WEB_URL,
  SELFURL: API_URL,
  BACKEND_CORS_ORIGINS: WEB_URL,
  PORT: '"8000"',
  DATABASE_TYPE: "mysql",
  DB_HOST: "mysql",
  DB_PORT: '"3306"',
  DB_NAME: "workspace",
  WRITE_DB_USER: "workspace",
  WRITE_DB_PASSWORD: required("MYSQL_PASSWORD"),
  READ_DB_USER: "workspace",
  READ_DB_PASSWORD: required("MYSQL_PASSWORD"),
  REDIS_HOST: "valkey",
  REDIS_PORT: '"6379"',
  REDIS_PASS: '""',
  FOLDER_STORAGE_PATH: "/opt/code/local_storage",
  WIDGET_PLUGINS_DIR: "/opt/widget-plugins",
  DEFAULT_MCP_SERVERS: `'[{"id": "agent-tools", "name": "Agent Tools", "url": "http://agent-mcp:8787/mcp"}]'`,
};

export const AGENT_VALUES: Record<string, string> = {
  PORT: '"7777"',
  MCP_PORT: '"8787"',
  WORKSPACE_API_URL: "http://api:8000",
  WORKSPACE_ORIGIN: WEB_URL,
  WORKSPACE_PUBLIC_URL: API_URL,
  AGENT_CORS_ORIGINS: WEB_URL,
  AGENT_MCP_URL: "http://agent-mcp:8787/mcp",
  AGENT_METERING_TOKEN: required("AGENT_METERING_TOKEN"),
  AGENT_SCOPE_SECRET: required("AGENT_SCOPE_SECRET"),
  REDIS_URL: "redis://valkey:6379",
};

export const WEB_VALUES: Record<string, string> = {
  BACKEND_URL: API_URL,
  AI_API_URL: AGENT_URL,
  AI_COPILOT_ENABLED: "${AI_COPILOT_ENABLED:-true}",
  ALLOW_HTML_JS_EXECUTION: "${ALLOW_HTML_JS_EXECUTION:-true}",
  UI_SHOW_COMPANION_MCP_MODE: "${UI_SHOW_COMPANION_MCP_MODE:-true}",
};

export const COMPOSE_VARIABLES: Record<string, string> = {
  WORKSPACE_VERSION: "The tag of the four images: `latest`, the newest release with pre-releases included, or a release's tag with its leading `v`.",
  JWT_SECRET: "Signs the sign-in tokens and the agent's metering token. At least 32 bytes. A new value signs everyone out.",
  WORKSPACE_AES_KEY: "Encrypts the secrets that the API stores in the database. Without it they cannot be read, so keep a copy.",
  MODE: "`local` lets the API accept a plain `http` or private address for a data backend, an agent or an MCP server from any user. A deployment sets `production`.",
  WEB_URL: "The address at which the browser opens the web app. The API and the agent accept requests from it.",
  API_URL: "The address at which the browser reaches the API.",
  LOCAL_STORAGE_SECRET_KEY: "Signs the links to uploaded files.",
  MYSQL_PASSWORD: "The password of the MySQL user `workspace`. MySQL reads it on its first start only.",
  MYSQL_ROOT_PASSWORD: "The password of the MySQL user `root`. MySQL reads it on its first start only.",
  WORKSPACE_PLUGINS_DIR: "The folder on your computer that holds the installed widget plugins.",
  AGENT_URL: "The address at which the browser reaches the agent.",
  AI_COPILOT_ENABLED: "`true` shows the Agent in the web app.",
  ALLOW_HTML_JS_EXECUTION: "`true` lets the scripts in HTML widgets and Agent artifacts run.",
  UI_SHOW_COMPANION_MCP_MODE: "`true` shows the MCP Companion in the web app.",
  AGENT_MEM_LIMIT: "The memory limit of the agent's container and of its MCP server's container.",
  AGENT_METERING_TOKEN: "The token with which the agent reports usage to the API, signed with `JWT_SECRET`. It expires after a year.",
  AGENT_SCOPE_SECRET: "Signs the scope that the agent and its MCP server share for each chat.",
  ORGANIZATION_NAME: "The name of the first organization, which the init step creates on the first start.",
  ADMIN_EMAIL: "The email address of the first administrator, whom the init step creates on the first start.",
  ADMIN_FIRST_NAME: "The first name of the first administrator.",
  ADMIN_LAST_NAME: "The last name of the first administrator.",
};

export interface ComposeVariable {
  name: string;
  required: boolean;
  fallback: string | null;
  description: string;
}

export function composeVariables(text: string): ComposeVariable[] {
  const found = new Map<string, ComposeVariable>();
  for (const match of text.matchAll(/\$\{([A-Z0-9_]+):([-?])([^}]*)\}/g)) {
    const [, name, operator, rest] = match as unknown as [string, string, string, string];
    if (found.has(name)) continue;
    const description = COMPOSE_VARIABLES[name];
    if (description === undefined) throw new Error(`compose.yaml uses ${name}, which COMPOSE_VARIABLES does not describe`);
    found.set(name, { name, required: operator === "?", fallback: operator === "-" ? rest : null, description });
  }
  const unused = Object.keys(COMPOSE_VARIABLES).filter((name) => !found.has(name));
  if (unused.length > 0) throw new Error(`COMPOSE_VARIABLES describes ${unused.join(", ")}, which compose.yaml does not use`);
  return Array.from(found.values());
}

function check(sources: ComposeSources): void {
  const settings = new Set(sources.settings.map((setting) => setting.name));
  const agent = new Set(sources.agent.map((entry) => entry.name));
  const unread = [
    ...[...Object.keys(BACKEND_VALUES), ...API_SIDECAR_SETTINGS].filter((name) => !settings.has(name)),
    ...[...Object.keys(AGENT_VALUES), ...AGENT_STARTS_WITHOUT].filter((name) => !agent.has(name)),
    ...Object.keys(WEB_VALUES).filter((name) => !sources.web.containerVariables.includes(name)),
  ];
  if (unread.length > 0) throw new Error(`compose.yaml sets variables that no service reads: ${unread.join(", ")}`);
  const unset = [
    ...sources.settings.filter((setting) => setting.required && !(setting.name in BACKEND_VALUES)).map((setting) => setting.name),
    ...sources.agent
      .filter((entry) => entry.required === "always" && !(entry.name in AGENT_VALUES) && !AGENT_STARTS_WITHOUT.includes(entry.name))
      .map((entry) => entry.name),
  ];
  if (unset.length > 0) throw new Error(`compose.yaml gives no value to the required variables ${unset.join(", ")}`);
}

function byGroup<T extends Entry>(entries: T[]): T[] {
  const order = Array.from(new Set(entries.map((entry) => entry.group)));
  return [...entries].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
}

function environment(entries: Entry[], values: Record<string, string>, indent: string): string[] {
  const lines: string[] = [];
  entries.forEach((entry, index) => {
    if (index > 0 && entries[index - 1]?.group !== entry.group) lines.push("");
    const value = values[entry.name];
    lines.push(value === undefined ? `${indent}${entry.name}:` : `${indent}${entry.name}: ${value}`);
  });
  return lines;
}

export function backendEntries(settings: Setting[]): Entry[] {
  return byGroup(settings.filter((setting) => setting.group !== SIDECAR_GROUP || API_SIDECAR_SETTINGS.includes(setting.name)));
}

export function agentEntries(agent: AgentEnvVariable[], process: "agent" | "mcp-server"): Entry[] {
  return byGroup(agent.filter((entry) => entry.readBy.includes(process)));
}

export function webEntries(web: WebConfigData): Entry[] {
  const fields = web.groups.flatMap((group) => group.fields.map((field) => ({ name: field.containerVariable, group: group.name })));
  const named = new Set(fields.map((field) => field.name));
  return [...fields, ...web.containerVariables.filter((name) => !named.has(name)).map((name) => ({ name, group: "policy" }))];
}

const userCreate = (readOnly: boolean) => [
  "      - type: bind",
  "        source: ./user_create.json",
  "        target: /opt/code/user_create.json",
  ...(readOnly ? ["        read_only: true"] : []),
  "        bind:",
  "          create_host_path: false",
];

const hardened = ["    cap_drop:", "      - ALL", "    security_opt:", "      - no-new-privileges:true"];

const agentContainer = [
  "    restart: unless-stopped",
  "    init: true",
  "    read_only: true",
  "    tmpfs:",
  "      - /tmp",
  ...hardened,
  "    mem_limit: ${AGENT_MEM_LIMIT:-4g}",
  "    pids_limit: 1024",
];

export function composeFile(sources: ComposeSources): string {
  check(sources);
  return [
    "name: finos-workspace",
    "",
    "x-backend: &backend",
    `  image: finos/workspace-backend:${VERSION}`,
    "  platform: linux/amd64",
    "  restart: unless-stopped",
    "  environment:",
    ...environment(backendEntries(sources.settings), BACKEND_VALUES, "    "),
    "  extra_hosts:",
    '    - "host.docker.internal:host-gateway"',
    "  networks:",
    "    - workspace",
    "",
    "services:",
    "  mysql:",
    "    image: mysql:8.0",
    "    restart: unless-stopped",
    "    environment:",
    `      MYSQL_ROOT_PASSWORD: ${required("MYSQL_ROOT_PASSWORD")}`,
    "      MYSQL_DATABASE: workspace",
    "      MYSQL_USER: workspace",
    `      MYSQL_PASSWORD: ${required("MYSQL_PASSWORD")}`,
    '    command: ["mysqld", "--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci"]',
    "    healthcheck:",
    '      test: ["CMD-SHELL", "mysqladmin ping -h 127.0.0.1 -u root -p$$MYSQL_ROOT_PASSWORD --silent"]',
    "      interval: 5s",
    "      timeout: 5s",
    "      retries: 30",
    "      start_period: 15s",
    "    volumes:",
    "      - db:/var/lib/mysql",
    "    networks:",
    "      - workspace",
    "",
    "  valkey:",
    "    image: valkey/valkey:9.1.2-alpine",
    "    restart: unless-stopped",
    "    command: valkey-server --save 20 1 --loglevel warning",
    "    healthcheck:",
    '      test: ["CMD", "valkey-cli", "ping"]',
    "      interval: 5s",
    "      timeout: 3s",
    "      retries: 20",
    "    volumes:",
    "      - valkey:/data",
    "    networks:",
    "      - workspace",
    "",
    "  init:",
    "    <<: *backend",
    '    restart: "no"',
    "    user: root",
    "    command:",
    "      - python",
    "      - -c",
    "      - |",
    "        import pathlib, subprocess, sys",
    '        pathlib.Path("user_create.json").write_text("{}")',
    '        subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True)',
    '        subprocess.run([sys.executable, "-m", "scripts.init_users"], check=True)',
    "    configs:",
    "      - source: organization",
    "        target: /opt/code/scripts/cfgs/config.toml",
    "    volumes:",
    ...userCreate(false),
    `      - ${PLUGINS}`,
    "    depends_on:",
    "      mysql:",
    "        condition: service_healthy",
    "      valkey:",
    "        condition: service_healthy",
    "",
    "  api:",
    "    <<: *backend",
    ...hardened,
    "    ports:",
    '      - "127.0.0.1:8000:8000"',
    "    volumes:",
    ...userCreate(true),
    "      - storage:/opt/code/local_storage",
    `      - ${PLUGINS}`,
    "    healthcheck:",
    `      test: ["CMD", "python", "-c", "import urllib.request; urllib.request.urlopen('http://localhost:8000/health', timeout=4)"]`,
    "      interval: 15s",
    "      timeout: 5s",
    "      retries: 5",
    "      start_period: 30s",
    "    depends_on:",
    "      init:",
    "        condition: service_completed_successfully",
    "",
    "  worker:",
    "    <<: *backend",
    ...hardened,
    '    command: ["python", "base_workers.py"]',
    "    volumes:",
    ...userCreate(true),
    "      - storage:/opt/code/local_storage",
    `      - ${PLUGINS}`,
    "    depends_on:",
    "      init:",
    "        condition: service_completed_successfully",
    "",
    "  web:",
    `    image: finos/workspace-web:${VERSION}`,
    "    platform: linux/amd64",
    "    restart: unless-stopped",
    ...hardened,
    "    environment:",
    ...environment(webEntries(sources.web), WEB_VALUES, "      "),
    "    ports:",
    '      - "127.0.0.1:3000:8080"',
    "    depends_on:",
    "      - api",
    "      - agent",
    "    networks:",
    "      - workspace",
    "",
    "  agent:",
    `    image: finos/workspace-agent:${VERSION}`,
    "    platform: linux/amd64",
    "    stop_grace_period: 30s",
    ...agentContainer,
    "    environment:",
    ...environment(agentEntries(sources.agent, "agent"), AGENT_VALUES, "      "),
    "    ports:",
    '      - "127.0.0.1:7777:7777"',
    "    depends_on:",
    "      api:",
    "        condition: service_healthy",
    "      valkey:",
    "        condition: service_healthy",
    "      agent-mcp:",
    "        condition: service_started",
    "    networks:",
    "      - workspace",
    "",
    "  agent-mcp:",
    `    image: finos/workspace-agent-mcp:${VERSION}`,
    "    platform: linux/amd64",
    ...agentContainer,
    "    environment:",
    ...environment(agentEntries(sources.agent, "mcp-server"), AGENT_VALUES, "      "),
    "    depends_on:",
    "      valkey:",
    "        condition: service_healthy",
    "    networks:",
    "      - workspace",
    "",
    "configs:",
    "  organization:",
    "    content: |",
    "      [entity]",
    '      name = "${ORGANIZATION_NAME:-FINOS Workspace}"',
    "",
    "      [[admins]]",
    `      email = "${required("ADMIN_EMAIL")}"`,
    '      first_name = "${ADMIN_FIRST_NAME:-FINOS Workspace}"',
    '      last_name = "${ADMIN_LAST_NAME:-Administrator}"',
    "",
    "networks:",
    "  workspace:",
    "",
    "volumes:",
    "  db:",
    "  valkey:",
    "  storage:",
    "",
  ].join("\n");
}
