import { createElement } from "react";
import { render } from "ink";
import { createBootstrapRequest, createDoctorReport, createRuntimeKernel, type RuntimeContainer } from "@nexus-v1/bootstrap-runtime";
import { createQueryEngine } from "@nexus-v1/query-engine";
import {
  RuntimeRegistry,
  createGatewayMap,
  createMockModelGateway,
  createOpenAICompatibleAdapter,
  createRuntimeDescriptors,
  createServiceContainer,
  listRuntimeModels,
  probeRuntimeModel,
  type ProviderAdapter,
  type RuntimeConfigDocument
} from "@nexus-v1/services";
import { createInitialState, createStore } from "@nexus-v1/state-store";
import { V1_RUNTIME_NAME, asTimestampIso } from "@nexus-v1/types";
import fs from "node:fs/promises";
import path from "node:path";
import { App } from "./App.js";

const request = createBootstrapRequest({
  surface: "cli",
  cwd: process.cwd(),
  startedAt: asTimestampIso(new Date().toISOString())
});

const defaultConfig: RuntimeConfigDocument = {
  profile: "local-default",
  defaultRuntimeId: "local-mock-lmstudio",
  runtimes: [
    {
      id: "local-mock-lmstudio",
      kind: "lmstudio",
      baseUrl: "http://localhost:1234/v1",
      role: "primary",
      apiKey: "1234",
      defaultModelId: "mock/local"
    }
  ]
};

function parseLegacyNexusYaml(raw: string): RuntimeConfigDocument | null {
  const lines = raw.split(/\r?\n/);
  let inBackend = false;
  const backend: Record<string, string> = {};

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (!line.startsWith(" ") && !line.startsWith("\t")) {
      inBackend = trimmed.startsWith("backend:");
      continue;
    }

    if (!inBackend) continue;
    const match = trimmed.match(/^([a-zA-Z0-9_]+):\s*(.+)?$/);
    if (!match) continue;
    const key = match[1];
    const value = match[2];
    if (!key || !value) continue;
    backend[key] = value.replace(/^["']|["']$/g, "");
  }

  if (!backend.type || !backend.base_url) return null;

  const kind =
    backend.type === "openai_compat"
      ? "openai-compatible"
      : (backend.type as RuntimeConfigDocument["runtimes"][number]["kind"]);

  const legacyRuntime: RuntimeConfigDocument["runtimes"][number] = {
    id: "legacy-backend",
    kind,
    baseUrl: backend.base_url,
    role: "primary"
  };
  if (backend.api_key) legacyRuntime.apiKey = backend.api_key;
  if (backend.llm_model) legacyRuntime.defaultModelId = backend.llm_model;

  return {
    profile: "legacy-nexus-import",
    defaultRuntimeId: "legacy-backend",
    runtimes: [legacyRuntime]
  };
}

async function loadRuntimeConfig(): Promise<{ source: string; document: RuntimeConfigDocument }> {
  const envPath = process.env.NEXUS_V1_RUNTIME_CONFIG;
  const candidates = [
    envPath,
    path.resolve(process.cwd(), "V1/config/runtime.json"),
    path.resolve(process.cwd(), "config/runtime.json")
  ].filter((value): value is string => Boolean(value));

  for (const candidate of candidates) {
    try {
      const raw = await fs.readFile(candidate, "utf8");
      return {
        source: candidate,
        document: JSON.parse(raw) as RuntimeConfigDocument
      };
    } catch {
      continue;
    }
  }

  const legacyCandidates = [
    path.resolve(process.cwd(), "config/nexus.yaml"),
    path.resolve(process.cwd(), "../config/nexus.yaml")
  ];

  for (const candidate of legacyCandidates) {
    try {
      const raw = await fs.readFile(candidate, "utf8");
      const parsed = parseLegacyNexusYaml(raw);
      if (parsed) {
        return {
          source: `${candidate}#backend`,
          document: parsed
        };
      }
    } catch {
      continue;
    }
  }

  return {
    source: "in-memory-default",
    document: defaultConfig
  };
}

const registry = new RuntimeRegistry();
const mockLmStudioAdapter: ProviderAdapter = {
  kind: "lmstudio",
  createGateway(runtime) {
    return createMockModelGateway(runtime, {
      text: "Nexus V1 mock gateway is alive."
    });
  }
};

function printHelp(): void {
  console.log(`${V1_RUNTIME_NAME} CLI skeleton ready.`);
  console.log("Commands:");
  console.log("  tui      Start the first terminal UI shell");
  console.log("  doctor   Show runtime bootstrap health");
  console.log("  models   List configured model runtimes");
  console.log("  ping     Check the local bootstrap surface");
}

function resolveDefaultRouting(container: RuntimeContainer) {
  const runtime = container.config.runtimes.find((item) => item.id === container.config.defaultRuntimeId) ?? container.config.runtimes[0];
  if (!runtime) return null;

  return {
    taskId: "task_bootstrap" as import("@nexus-v1/types").TaskId,
    profile: "fallback-general" as const,
    modelId: runtime.defaultModelId ?? "mock/local",
    runtime: runtime.kind,
    reason: "default-runtime-selection",
    decidedAt: asTimestampIso(new Date().toISOString())
  };
}

async function main(): Promise<void> {
  registry.register(mockLmStudioAdapter);
  registry.register(createOpenAICompatibleAdapter("lmstudio"));
  registry.register(createOpenAICompatibleAdapter("openai-compatible"));

  const loaded = await loadRuntimeConfig();
  const runtimes = createRuntimeDescriptors(loaded.document);
  const useMockFallback = loaded.source === "in-memory-default";

  const services = createServiceContainer({
    runtimes,
    gateways: useMockFallback
      ? new Map([
          [
            "local-mock-lmstudio",
            createMockModelGateway(
              {
                id: "local-mock-lmstudio",
                kind: "lmstudio",
                baseUrl: "http://localhost:1234/v1",
                role: "primary",
                defaultModelId: "mock/local"
              },
              { text: "Nexus V1 mock gateway is alive." }
            )
          ]
        ])
      : createGatewayMap(runtimes, registry)
  });

  const container = {
    project: null,
    services,
    config: {
      profile: loaded.document.profile ?? "local-default",
      defaultRuntimeId: loaded.document.defaultRuntimeId,
      defaultModelId: runtimes.find((runtime) => runtime.id === loaded.document.defaultRuntimeId)?.defaultModelId,
      runtimeConfigPath: loaded.source,
      runtimes
    },
    environment: {
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
      interactive: Boolean(process.stdout.isTTY)
    }
  } as const;

  const kernel = createRuntimeKernel(container, request);
  const command = process.argv[2] ?? "tui";

  if (command === "tui") {
    const store = createStore(createInitialState());
    const routing = resolveDefaultRouting(kernel.container);
    const onSubmit = async (text: string): Promise<void> => {
      if (!routing) return;
      const engine = createQueryEngine({
        kernel,
        routing
      });

      for await (const event of engine.run({
        text,
        mode: "chat",
        title: text.slice(0, 80)
      })) {
        store.dispatch(event);
      }
    };

    render(createElement(App, { store, onSubmit }));
    return;
  }

  if (command === "doctor") {
    const report = createDoctorReport(kernel);
    console.log(`${V1_RUNTIME_NAME} doctor`);
    console.log(`Config: ${loaded.source}`);
    for (const check of report.checks) {
      console.log(`- [${check.status}] ${check.key}: ${check.message}`);
    }
    for (const runtime of kernel.container.config.runtimes) {
      const gateway = kernel.container.services.gateways.get(runtime.id);
      if (!gateway || !runtime.defaultModelId) continue;
      const probe = await probeRuntimeModel(gateway, runtime.defaultModelId);
      if (probe.error) {
        console.log(`- [warn] probe:${runtime.id}: ${probe.error.code} - ${probe.error.message}`);
      } else {
        console.log(`- [ok] probe:${runtime.id}: model '${probe.modelId}' reachable`);
      }
    }
  } else if (command === "models") {
    console.log(`${V1_RUNTIME_NAME} models`);
    console.log(`Config: ${loaded.source}`);
    if (kernel.container.config.runtimes.length === 0) {
      console.log("No model runtimes configured yet.");
    } else {
      for (const runtime of kernel.container.config.runtimes) {
        const gatewayReady = kernel.container.services.gateways.has(runtime.id) ? "gateway-ready" : "no-gateway";
        console.log(`- ${runtime.id} (${runtime.kind}) -> ${runtime.baseUrl} [${gatewayReady}]`);
        try {
          const models = await listRuntimeModels(runtime);
          if (models.length === 0) {
            console.log("    models: none returned");
          } else {
            console.log(`    models: ${models.map((item) => item.id).join(", ")}`);
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : "Unable to list models.";
          console.log(`    models: unavailable (${message})`);
        }
      }
    }
  } else if (command === "ping") {
    console.log(`${V1_RUNTIME_NAME} ping`);
    console.log(`Config: ${loaded.source}`);
    console.log(`Bootstrap prepared for ${request.surface} at ${request.cwd}.`);
    console.log(`Ready: ${kernel.ready ? "yes" : "no"}`);
    const runtimeId = kernel.container.config.defaultRuntimeId ?? kernel.container.config.runtimes[0]?.id;
    const runtime = runtimeId ? kernel.container.config.runtimes.find((item) => item.id === runtimeId) : undefined;
    const gateway = runtimeId ? kernel.container.services.gateways.get(runtimeId) : undefined;
    if (gateway && runtime) {
      const modelId = runtime.defaultModelId ?? "mock/local";
      const probe = await probeRuntimeModel(gateway, modelId);
      if (probe.error) {
        console.log(`Probe: ${probe.error.code} - ${probe.error.message}`);
      } else if (probe.capabilities) {
        console.log(
          `Probe: streaming=${probe.capabilities.streaming}, textToolFallback=${probe.capabilities.textToolFallback}, codeEditing=${probe.capabilities.codeEditing}`
        );
      }

      try {
        const response = await gateway.complete({
          requestId: "req_ping" as import("@nexus-v1/types").RequestId,
          runtime: runtime.kind,
          modelId,
          messages: [{ role: "user", content: "ping" }]
        });
        console.log(`Model response: ${response.text}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Model request failed.";
        console.log(`Model response failed: ${message}`);
      }
    } else {
      console.log("No default runtime/gateway available.");
    }
  } else {
    printHelp();
  }
}

await main();
