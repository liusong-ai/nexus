import type { ProjectIdentity } from "@nexus-v1/project-routing";
import type { RuntimeDescriptor, ServiceContainer } from "@nexus-v1/services";
import type { Result, Surface, TimestampIso } from "@nexus-v1/types";

export type BootstrapRequest = {
  surface: Surface;
  cwd: string;
  startedAt: TimestampIso;
  env?: Record<string, string>;
  configPath?: string;
};

export type ResolvedConfig = {
  profile: string;
  runtimeConfigPath?: string | undefined;
  defaultRuntimeId?: string | undefined;
  defaultModelId?: string | undefined;
  runtimes: readonly RuntimeDescriptor[];
  contextLengthTokens?: number | undefined;
};

export type RuntimeEnvironment = {
  platform: NodeJS.Platform | string;
  arch: string;
  nodeVersion?: string;
  interactive: boolean;
};

export type RuntimeContainer = {
  project: ProjectIdentity | null;
  services: ServiceContainer;
  config: ResolvedConfig;
  environment: RuntimeEnvironment;
};

export type RuntimeKernel = {
  request: BootstrapRequest;
  container: RuntimeContainer;
  ready: boolean;
};

export type DoctorCheckStatus = "ok" | "warn" | "fail";

export type DoctorCheck = {
  key: string;
  status: DoctorCheckStatus;
  message: string;
};

export type DoctorReport = {
  ready: boolean;
  checks: readonly DoctorCheck[];
};

export type BootstrapError = {
  code: "missing-config" | "invalid-config" | "runtime-unavailable";
  message: string;
};

export function createBootstrapRequest(input: BootstrapRequest): BootstrapRequest {
  return input;
}

export function createRuntimeKernel(container: RuntimeContainer, request: BootstrapRequest): RuntimeKernel {
  return {
    request,
    container,
    ready: container.services.ready
  };
}

export function ensureBootstrapReady(kernel: RuntimeKernel): Result<RuntimeKernel, BootstrapError> {
  if (!kernel.ready) {
    return {
      ok: false,
      error: {
        code: "runtime-unavailable",
        message: "Runtime services are not ready."
      }
    };
  }

  return {
    ok: true,
    value: kernel
  };
}

export function createDoctorReport(kernel: RuntimeKernel): DoctorReport {
  const checks: DoctorCheck[] = [
    {
      key: "services",
      status: kernel.container.services.ready ? "ok" : "fail",
      message: kernel.container.services.ready ? "Service container is ready." : "Service container is not ready."
    },
    {
      key: "runtimes",
      status: kernel.container.config.runtimes.length > 0 ? "ok" : "warn",
      message:
        kernel.container.config.runtimes.length > 0
          ? `${kernel.container.config.runtimes.length} runtime(s) configured.`
          : "No runtimes configured yet."
    },
    {
      key: "project",
      status: kernel.container.project ? "ok" : "warn",
      message: kernel.container.project
        ? `Bound to project '${kernel.container.project.projectId}'.`
        : "Project identity is not bound yet."
    }
  ];

  return {
    ready: kernel.ready,
    checks
  };
}
