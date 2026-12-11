import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AGENT_STARTS_WITHOUT,
  AGENT_VALUES,
  API_SIDECAR_SETTINGS,
  BACKEND_VALUES,
  type ComposeSources,
  composeFile,
  composeVariables,
  WEB_VALUES,
} from "../src/components/QuickStart/compose.ts";

function setting(name: string, group = "GeneralSettings", required = false) {
  return { name, group, type: "str", required, default: null, hasDefaultFactory: false, description: "d", choices: null };
}

function variable(name: string, readBy: string[], required: string | null = null) {
  return { name, group: "g", readBy, type: "string", default: null, required, choices: null, providers: null, description: "d" };
}

function sources(): ComposeSources {
  return {
    settings: [
      ...Object.keys(BACKEND_VALUES).map((name) => setting(name, "GeneralSettings", name === "JWT_SECRET")),
      ...API_SIDECAR_SETTINGS.map((name) => setting(name, "WorkspaceMcpSidecar")),
      setting("WORKSPACE_MCP_HOST", "WorkspaceMcpSidecar"),
      setting("S3_REGION", "AWSSettings"),
    ],
    agent: [
      ...Object.keys(AGENT_VALUES).map((name) => variable(name, ["agent", "mcp-server"])),
      ...AGENT_STARTS_WITHOUT.map((name) => variable(name, ["agent"], "always")),
      variable("SEARXNG_URL", ["mcp-server"]),
    ],
    web: {
      groups: [
        {
          name: "urls",
          fields: Object.keys(WEB_VALUES).map((name) => ({
            field: name,
            path: `urls.${name}`,
            containerVariable: name,
            buildVariable: `VITE_${name}`,
            type: "string",
            default: "",
            description: "d",
          })),
        },
      ],
      buildVariables: [],
      containerVariables: [...Object.keys(WEB_VALUES), "CSP_REPORT_ONLY"],
    },
  };
}

function section(text: string, start: string, end: string): string {
  const from = text.indexOf(start);
  return text.slice(from, text.indexOf(end, from + start.length));
}

test("lists an optional variable without a value, so the service keeps its default", () => {
  const text = composeFile(sources());
  assert.match(section(text, "x-backend:", "services:"), /^ {4}S3_REGION:$/m);
  assert.match(section(text, "  web:", "  agent:"), /^ {6}CSP_REPORT_ONLY:$/m);
  assert.match(section(text, "  agent:", "  agent-mcp:"), /^ {6}DEFAULT_MODEL:$/m);
});

test("marks a required secret so that Compose stops without it", () => {
  assert.match(composeFile(sources()), /^ {4}JWT_SECRET: \$\{JWT_SECRET:\?Set JWT_SECRET in \.env\}$/m);
});

test("gives each agent variable only to the process that reads it", () => {
  const text = composeFile(sources());
  assert.doesNotMatch(section(text, "  agent:", "  agent-mcp:"), /SEARXNG_URL/);
  assert.match(section(text, "  agent-mcp:", "configs:"), /^ {6}SEARXNG_URL:$/m);
});

test("leaves out the settings that only the MCP sidecar reads", () => {
  const text = composeFile(sources());
  assert.doesNotMatch(text, /WORKSPACE_MCP_HOST/);
  assert.match(text, /WORKSPACE_MCP_RESULT_OFFLOAD_THRESHOLD:/);
});

test("refuses a required backend setting that the file gives no value", () => {
  const input = sources();
  input.settings.push(setting("NEW_SECRET", "GeneralSettings", true));
  assert.throws(() => composeFile(input), /required variables NEW_SECRET/);
});

test("refuses a value for a variable that no service reads", () => {
  const input = sources();
  input.settings = input.settings.filter((item) => item.name !== "REDIS_PASS");
  assert.throws(() => composeFile(input), /no service reads: REDIS_PASS/);
});

test("describes every variable that the file reads from .env", () => {
  const variables = composeVariables(composeFile(sources()));
  const version = variables.find((item) => item.name === "WORKSPACE_VERSION");
  assert.deepEqual([version?.required, version?.fallback], [false, "latest"]);
  assert.equal(variables.find((item) => item.name === "ADMIN_EMAIL")?.required, true);
  assert.throws(() => composeVariables("x: ${UNKNOWN:-1}"), /UNKNOWN/);
});
