import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export const QWEN3_SHOW = {
  capabilities: ["completion", "tools", "thinking"],
  thinking: { values: [false, true], default: true },
  parameters:
    'repeat_penalty                 1\nstop                           "<|im_start|>"\nstop                           "<|im_end|>"\ntemperature                    0.6\ntop_k                          20\ntop_p                          0.95',
  details: { family: "qwen3", parameter_size: "751.63M" },
  model_info: { "general.architecture": "qwen3", "qwen3.context_length": 40960 },
};

export const GEMMA3_SHOW = {
  capabilities: ["completion"],
  parameters: 'stop                           "<end_of_turn>"\ntop_k                          64\ntop_p                          0.95',
  details: { family: "gemma3", parameter_size: "268.10M" },
  model_info: { "gemma3.context_length": 32768, "general.architecture": "gemma3" },
};

export const LEVELS_SHOW = {
  capabilities: ["completion", "tools", "thinking"],
  thinking: { values: ["low", "medium", "high"], default: "medium" },
  model_info: { "general.architecture": "gptoss", "gptoss.context_length": 131072 },
};

export const OLDER_OLLAMA_SHOW = {
  capabilities: ["completion", "thinking"],
  model_info: { "general.architecture": "deepseek2", "deepseek2.context_length": 16384 },
};

export interface FakeOllama {
  baseUrl: string;
  asked: string[];
  close: () => Promise<void>;
}

export async function startFakeOllama(models: Record<string, unknown>): Promise<FakeOllama> {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on("end", () => {
      const model = String((JSON.parse(body || "{}") as { model?: unknown }).model);
      asked.push(`${request.url} ${model}`);
      const show = request.url === "/api/show" ? models[model] : undefined;
      response.writeHead(show ? 200 : 404, { "content-type": "application/json" });
      response.end(JSON.stringify(show ?? { error: `model '${model}' not found` }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}/api`,
    asked,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
