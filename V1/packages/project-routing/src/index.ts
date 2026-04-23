import type { Result } from "@nexus-v1/types";

export type ProjectSource =
  | "explicit-project"
  | "workspace-root"
  | "git-root"
  | "cwd-fallback"
  | "unknown";

export type ProjectIdentity = {
  projectId: string;
  workspaceRoot: string;
  gitRoot?: string;
  source: ProjectSource;
};

export type ResolveProjectInput = {
  explicitProjectId?: string;
  workspaceRoot?: string;
  gitRoot?: string;
  cwdName?: string;
};

export type ResolveProjectError =
  | "missing-project-identity"
  | "empty-explicit-project"
  | "empty-workspace-root";

const normalizePath = (value: string): string => value.trim().replace(/\/+$/, "");

const basename = (value: string): string => {
  const normalized = normalizePath(value);
  const segments = normalized.split("/").filter(Boolean);
  return segments.at(-1) ?? "";
};

const withOptionalGitRoot = (base: Omit<ProjectIdentity, "gitRoot">, gitRoot?: string): ProjectIdentity =>
  gitRoot
    ? {
        ...base,
        gitRoot
      }
    : base;

export function resolveProjectIdentity(input: ResolveProjectInput): Result<ProjectIdentity, ResolveProjectError> {
  const explicitProjectId = input.explicitProjectId?.trim();
  const workspaceRoot = input.workspaceRoot ? normalizePath(input.workspaceRoot) : "";
  const gitRoot = input.gitRoot ? normalizePath(input.gitRoot) : "";
  const cwdName = input.cwdName?.trim() ?? "";

  if (input.explicitProjectId !== undefined && !explicitProjectId) {
    return { ok: false, error: "empty-explicit-project" };
  }

  if (input.workspaceRoot !== undefined && !workspaceRoot) {
    return { ok: false, error: "empty-workspace-root" };
  }

  if (explicitProjectId) {
    return {
      ok: true,
      value: withOptionalGitRoot(
        {
          projectId: explicitProjectId,
          workspaceRoot: workspaceRoot || gitRoot || cwdName,
          source: "explicit-project"
        },
        gitRoot || undefined
      )
    };
  }

  if (workspaceRoot) {
    return {
      ok: true,
      value: withOptionalGitRoot(
        {
          projectId: basename(workspaceRoot),
          workspaceRoot,
          source: "workspace-root"
        },
        gitRoot || undefined
      )
    };
  }

  if (gitRoot) {
    return {
      ok: true,
      value: {
        projectId: basename(gitRoot),
        workspaceRoot: gitRoot,
        gitRoot,
        source: "git-root"
      }
    };
  }

  if (cwdName) {
    return {
      ok: true,
      value: {
        projectId: cwdName,
        workspaceRoot: cwdName,
        source: "cwd-fallback"
      }
    };
  }

  return { ok: false, error: "missing-project-identity" };
}

export function isProjectIdentity(value: unknown): value is ProjectIdentity {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ProjectIdentity>;
  return typeof candidate.projectId === "string" && typeof candidate.workspaceRoot === "string";
}
