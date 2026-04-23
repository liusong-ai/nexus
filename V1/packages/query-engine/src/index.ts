import { createRuntimeKernel, ensureBootstrapReady, type RuntimeKernel } from "@nexus-v1/bootstrap-runtime";
import { createEvent, type QueryEvent } from "@nexus-v1/event-protocol";
import type { RoutingDecision } from "@nexus-v1/model-routing";
import {
  createPermissionResolution,
  createPermissionOverrideKey,
  defaultPermissionEvaluator,
  type PermissionOverride,
  type PermissionRequest,
  type PermissionResolution,
  type PolicyMode
} from "@nexus-v1/permission-pipeline";
import { findGatewayByRuntime } from "@nexus-v1/services";
import type { TaskLifecycleState } from "@nexus-v1/task-state";
import { asTimestampIso } from "@nexus-v1/types";
import { createPermissionRequest, executeTool, type ToolRegistry } from "@nexus-v1/tool-runtime";

export type QueryEngine = {
  run(input: QueryRunInput): AsyncGenerator<QueryEvent>;
};

export type QueryExecutionContext = {
  kernel: RuntimeKernel;
  routing: RoutingDecision;
  tools?: ToolRegistry;
  policyMode?: PolicyMode;
  permissionOverrides?: readonly PermissionOverride[];
  resolvePermission?: (
    request: PermissionRequest,
    initial: PermissionResolution,
  ) => Promise<PermissionResolution> | PermissionResolution;
};

export type QueryRunInput = {
  text: string;
  mode: "chat" | "agent" | "plan";
  title?: string;
};

export type QueryEngineDependencies = {
  now?: () => ReturnType<typeof asTimestampIso>;
};

type ParsedToolInvocation = {
  toolName: string;
  input: Record<string, unknown>;
  summary: string;
};

const toTraceId = (value: string) => value as import("@nexus-v1/types").TraceId;
const toSessionId = (value: string) => value as import("@nexus-v1/types").SessionId;
const toTaskId = (value: string) => value as import("@nexus-v1/types").TaskId;
const toMessageId = (value: string) => value as import("@nexus-v1/types").MessageId;
const toRequestId = (value: string) => value as import("@nexus-v1/types").RequestId;

type EventMeta = {
  traceId: import("@nexus-v1/types").TraceId;
  sessionId: import("@nexus-v1/types").SessionId;
  taskId: import("@nexus-v1/types").TaskId;
};

function withOptionalTargets(request: PermissionRequest, targets?: readonly string[]): PermissionRequest {
  const { targets: _ignored, ...rest } = request;
  return {
    ...rest,
    ...(rest.workspaceRoot !== undefined ? { workspaceRoot: rest.workspaceRoot } : {}),
    ...(rest.taskId !== undefined ? { taskId: rest.taskId } : {}),
    ...(rest.timeoutMs !== undefined ? { timeoutMs: rest.timeoutMs } : {}),
    ...(targets && targets.length > 0 ? { targets } : {})
  };
}

const emitState = (
  meta: EventMeta,
  now: () => ReturnType<typeof asTimestampIso>,
  sequence: () => number,
  from: TaskLifecycleState | undefined,
  to: TaskLifecycleState,
  summary?: string,
): QueryEvent =>
  createEvent(
    "task.state",
    {
      timestamp: now(),
      traceId: meta.traceId,
      sessionId: meta.sessionId,
      taskId: meta.taskId,
      sequence: sequence(),
      source: "query-engine"
    },
    {
      from,
      to,
      summary
    }
  );

function parseToolInvocation(text: string): ParsedToolInvocation | null {
  const trimmed = text.trim();
  const commandLine =
    trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.startsWith("/tool ")) ?? (trimmed.startsWith("/tool ") ? trimmed : "");
  if (!commandLine) return null;

  const rest = commandLine.slice("/tool ".length).trim();
  if (!rest) return null;
  const [toolName, ...args] = rest.split(/\s+/);
  if (!toolName) return null;

  if (toolName === "workspace.describe") {
    return {
      toolName,
      input: {},
      summary: "Describe the current workspace root."
    };
  }

  if (toolName === "workspace.list") {
    return {
      toolName,
      input: {
        path: args[0] ?? "."
      },
      summary: `List entries under '${args[0] ?? "."}' in the current workspace.`
    };
  }

  if (toolName === "workspace.write-note") {
    return {
      toolName,
      input: {
        text: args.join(" ").trim()
      },
      summary: "Write a note file into the current workspace."
    };
  }

  if (toolName === "file.read") {
    return {
      toolName,
      input: {
        path: args[0] ?? ""
      },
      summary: `Read file '${args[0] ?? ""}' from the current workspace.`
    };
  }

  if (toolName === "file.grep") {
    return {
      toolName,
      input: {
        pattern: args[0] ?? "",
        path: args[1] ?? "."
      },
      summary: `Search for '${args[0] ?? ""}' under '${args[1] ?? "."}' in the current workspace.`
    };
  }

  if (toolName === "file.str_replace") {
    return {
      toolName,
      input: {
        path: args[0] ?? "",
        find: args[1] ?? "",
        replace: args.slice(2).join(" ").trim()
      },
      summary: `Replace text in '${args[0] ?? ""}' inside the current workspace.`
    };
  }

  if (toolName === "file.write") {
    return {
      toolName,
      input: {
        path: args[0] ?? "",
        text: args.slice(1).join(" ").trim()
      },
      summary: `Write file '${args[0] ?? ""}' into the current workspace.`
    };
  }

  if (toolName === "shell.run") {
    return {
      toolName,
      input: {
        command: args.join(" ").trim()
      },
      summary: `Run shell command '${args.join(" ").trim()}' in the current workspace.`
    };
  }

  return {
    toolName,
    input: {
      args
    },
    summary: `Execute tool '${toolName}'.`
  };
}

export function createQueryEngine(
  context: QueryExecutionContext,
  deps?: QueryEngineDependencies,
): QueryEngine {
  const now = deps?.now ?? (() => asTimestampIso(new Date().toISOString()));

  return {
    async *run(input: QueryRunInput): AsyncGenerator<QueryEvent> {
      const requestId = toRequestId(`req_${Date.now().toString(36)}`);
      const traceId = toTraceId(`trace_${Date.now().toString(36)}`);
      const sessionId = toSessionId(`session_${Date.now().toString(36)}`);
      const taskId = toTaskId(`task_${Date.now().toString(36)}`);
      const messageId = toMessageId(`msg_${Date.now().toString(36)}`);

      let seq = 0;
      const next = () => ++seq;
      const meta: EventMeta = { traceId, sessionId, taskId };
      const kernel = createRuntimeKernel(context.kernel.container, context.kernel.request);
      const ready = ensureBootstrapReady(kernel);
      let messageCounter = 0;
      const nextMessageId = () => toMessageId(`msg_${Date.now().toString(36)}_${(++messageCounter).toString(36)}`);
      const initialMessageId = nextMessageId();
      const toolRequestBase = `req_${Date.now().toString(36)}`;
      let toolCallCounter = 0;
      let lastState: TaskLifecycleState | undefined = "classifying";

      const runToolInvocation = async function* (
        toolInvocation: ParsedToolInvocation,
      ): AsyncGenerator<QueryEvent, { ok: boolean; toolSummary?: string }, void> {
        const callId = `call_${Date.now().toString(36)}_${(++toolCallCounter).toString(36)}` as import("@nexus-v1/types").CallId;
        const toolRequestId = toRequestId(`${toolRequestBase}_${toolCallCounter.toString(36)}`);
        yield emitState(meta, now, next, lastState, "acting", `Preparing tool ${toolInvocation.toolName}`);
        lastState = "acting";

        yield createEvent(
          "tool.call",
          {
            timestamp: now(),
            traceId,
            sessionId,
            taskId,
            sequence: next(),
            source: "query-engine"
          },
          {
            callId,
            toolName: toolInvocation.toolName,
            intent: toolInvocation.summary,
            riskLevel: "low",
            arguments: toolInvocation.input
          }
        );

        const tool = context.tools?.get(toolInvocation.toolName);
        if (!tool || !context.tools) {
          const availableTools = context.tools?.list().map((item) => item.name).join(", ") ?? "none";
          yield createEvent(
            "task.failed",
            {
              timestamp: now(),
              traceId,
              sessionId,
              taskId,
              sequence: next(),
              source: "query-engine"
            },
            {
              errorCode: "tool-not-found",
              message: `Tool "${toolInvocation.toolName}" is not registered. Available tools: ${availableTools}.`,
              recoverable: true,
              suggestedAction: "retry"
            }
          );
          return { ok: false };
        }

        const initialPermissionRequest = createPermissionRequest(tool, {
          requestId: toolRequestId,
          taskId,
          toolName: toolInvocation.toolName,
          input: toolInvocation.input,
          summary: toolInvocation.summary,
          policyMode: context.policyMode ?? "interactive",
          workspaceRoot: kernel.request.cwd,
          timeoutMs: 30_000
        });
        const scopedInitialPermissionRequest =
          context.permissionOverrides && "path" in toolInvocation.input && typeof toolInvocation.input.path === "string"
            ? withOptionalTargets(initialPermissionRequest, [toolInvocation.input.path])
            : initialPermissionRequest;
        const overrideMatch = context.permissionOverrides?.find(
          (item) =>
            item.key === createPermissionOverrideKey(scopedInitialPermissionRequest, item.scope) ||
            item.key === createPermissionOverrideKey(withOptionalTargets(scopedInitialPermissionRequest), item.scope),
        );
        const initialPermission = overrideMatch
          ? createPermissionResolution(overrideMatch.decision, scopedInitialPermissionRequest, {
              reason: overrideMatch.reason,
              resolvedBy: "policy",
              scope: overrideMatch.scope,
              override: true
            })
          : defaultPermissionEvaluator(scopedInitialPermissionRequest);
        let finalPermission = initialPermission;

        if (initialPermission.decision === "ask") {
          yield createEvent(
            "permission.request",
            {
              timestamp: now(),
              traceId,
              sessionId,
              taskId,
              sequence: next(),
              source: "permission-pipeline"
            },
            {
              requestId: toolRequestId,
              callId,
              toolName: toolInvocation.toolName,
              riskLevel: initialPermission.riskLevel,
              summary: initialPermission.reason,
              scope: {
                workspaceRoot: kernel.request.cwd,
                ...(scopedInitialPermissionRequest.targets ? { targets: [...scopedInitialPermissionRequest.targets] } : {})
              }
            }
          );

          finalPermission = context.resolvePermission
            ? await context.resolvePermission(scopedInitialPermissionRequest, initialPermission)
            : createPermissionResolution("deny", scopedInitialPermissionRequest, {
                resolvedBy: "system",
                reason: "No interactive permission resolver is attached to this surface."
              });

          yield createEvent(
            "permission.resolved",
            {
              timestamp: now(),
              traceId,
              sessionId,
              taskId,
              sequence: next(),
              source: "permission-pipeline"
            },
            {
              requestId: toolRequestId,
              decision: finalPermission.decision,
              resolvedBy: finalPermission.resolvedBy,
              policyMode: finalPermission.policyMode
            }
          );
        }

        const execution = await executeTool(
          {
            registry: context.tools,
            permissionEvaluator: () => finalPermission
          },
          {
            requestId: toolRequestId,
            toolName: toolInvocation.toolName,
            input: toolInvocation.input,
            summary: toolInvocation.summary,
            policyMode: context.policyMode ?? "interactive",
            workspaceRoot: kernel.request.cwd
          }
        );

        if (execution.permission.decision !== "allow") {
          yield createEvent(
            "task.failed",
            {
              timestamp: now(),
              traceId,
              sessionId,
              taskId,
              sequence: next(),
              source: "query-engine"
            },
            {
              errorCode: "tool-permission-blocked",
              message: execution.permission.reason,
              recoverable: true,
              suggestedAction: "retry"
            }
          );
          return { ok: false };
        }

        if (!execution.result) {
          yield createEvent(
            "task.failed",
            {
              timestamp: now(),
              traceId,
              sessionId,
              taskId,
              sequence: next(),
              source: "query-engine"
            },
            {
              errorCode: "tool-result-missing",
              message: `Tool "${toolInvocation.toolName}" completed without a result payload.`,
              recoverable: true,
              suggestedAction: "retry"
            }
          );
          return { ok: false };
        }

        if (execution.result.status === "failed") {
          yield createEvent(
            "tool.failed",
            {
              timestamp: now(),
              traceId,
              sessionId,
              taskId,
              sequence: next(),
              source: "tool-runtime"
            },
            {
              callId,
              toolName: toolInvocation.toolName,
              errorCode: "tool-result-failed",
              message: execution.result.summary,
              recoverable: true
            }
          );

          yield createEvent(
            "task.failed",
            {
              timestamp: now(),
              traceId,
              sessionId,
              taskId,
              sequence: next(),
              source: "query-engine"
            },
            {
              errorCode: "tool-result-failed",
              message: execution.result.summary,
              recoverable: true,
              suggestedAction: "retry"
            }
          );
          return { ok: false };
        }

        yield createEvent(
          "tool.result",
          {
            timestamp: now(),
            traceId,
            sessionId,
            taskId,
            sequence: next(),
            source: "tool-runtime"
          },
          {
            callId,
            toolName: toolInvocation.toolName,
            status: execution.result.status,
            sourceType: "verified",
            summary: execution.result.summary
          }
        );

        if (execution.result.reviewChanges && execution.result.reviewChanges.length > 0) {
          yield createEvent(
            "review.changes",
            {
              timestamp: now(),
              traceId,
              sessionId,
              taskId,
              sequence: next(),
              source: "tool-runtime"
            },
            {
              reviewId: `review_${Date.now().toString(36)}`,
              taskId,
              items: execution.result.reviewChanges,
              summary: {
                filesChanged: execution.result.reviewChanges.length,
                insertions: execution.result.reviewChanges.reduce((sum, item) => sum + item.insertions, 0),
                deletions: execution.result.reviewChanges.reduce((sum, item) => sum + item.deletions, 0)
              }
            }
          );
        }

        const toolMessageId = nextMessageId();
        yield createEvent(
          "message.started",
          {
            timestamp: now(),
            traceId,
            sessionId,
            taskId,
            sequence: next(),
            source: "query-engine"
          },
          {
            messageId: toolMessageId,
            role: "assistant"
          }
        );

        const toolText = execution.result.summary;
        yield createEvent(
          "message.delta",
          {
            timestamp: now(),
            traceId,
            sessionId,
            taskId,
            sequence: next(),
            source: "query-engine"
          },
          {
            messageId: toolMessageId,
            text: toolText
          }
        );
        yield createEvent(
          "message.completed",
          {
            timestamp: now(),
            traceId,
            sessionId,
            taskId,
            sequence: next(),
            source: "query-engine"
          },
          {
            messageId: toolMessageId,
            finalTextLength: toolText.length
          }
        );

        return {
          ok: true,
          toolSummary: execution.result.summary
        };
      };

      yield createEvent(
        "session.started",
        {
          timestamp: now(),
          traceId,
          sessionId,
          sequence: next(),
          source: "query-engine"
        },
        {
          sessionId,
          projectId: kernel.container.project?.projectId ?? "unbound-project",
          workspaceRoot: kernel.container.project?.workspaceRoot ?? kernel.request.cwd,
          surface: kernel.request.surface
        }
      );

      yield createEvent(
        "task.created",
        {
          timestamp: now(),
          traceId,
          sessionId,
          taskId,
          sequence: next(),
          source: "query-engine"
        },
        {
          taskId,
          mode: input.mode,
          title: input.title ?? input.text.slice(0, 80),
          projectId: kernel.container.project?.projectId ?? "unbound-project"
        }
      );

      yield emitState(meta, now, next, undefined, "classifying", "Preparing request context");

      if (!ready.ok) {
        yield createEvent(
          "task.failed",
          {
            timestamp: now(),
            traceId,
            sessionId,
            taskId,
            sequence: next(),
            source: "query-engine"
          },
          {
            errorCode: ready.error.code,
            message: ready.error.message,
            recoverable: true,
            suggestedAction: "retry"
          }
        );
        return;
      }

      const gateway = findGatewayByRuntime(kernel.container.services, context.routing.runtime);
      if (!gateway) {
        yield createEvent(
          "task.failed",
          {
            timestamp: now(),
            traceId,
            sessionId,
            taskId,
            sequence: next(),
            source: "query-engine"
          },
          {
            errorCode: "missing-gateway",
            message: `No model gateway is available for runtime '${context.routing.runtime}'.`,
            recoverable: true,
            suggestedAction: "retry"
          }
        );
        return;
      }

      const toolInvocation = parseToolInvocation(input.text);
      if (toolInvocation && context.tools) {
        const explicitToolRun = yield* runToolInvocation(toolInvocation);
        if (explicitToolRun.ok) {
          yield emitState(meta, now, next, lastState, "completed", "Tool execution completed");
          lastState = "completed";
          yield createEvent(
            "task.completed",
            {
              timestamp: now(),
              traceId,
              sessionId,
              taskId,
              sequence: next(),
              source: "query-engine"
            },
            {
              outcome: "success",
              durationMs: 0
            }
          );
          return;
        }
        return;
      }

      const conversation: Array<{ role: "system" | "user" | "assistant" | "tool"; content: string }> = [
        { role: "user", content: input.text }
      ];
      const maxRounds = 3;

      for (let round = 0; round < maxRounds; round += 1) {
        const roundMessageId = round === 0 ? initialMessageId : nextMessageId();
        const roundSummary =
          round === 0
            ? `Routing to ${context.routing.modelId}`
            : `Continuing with ${context.routing.modelId} after tool execution`;
        yield emitState(meta, now, next, lastState, "acting", roundSummary);
        lastState = "acting";

        yield createEvent(
          "message.started",
          {
            timestamp: now(),
            traceId,
            sessionId,
            taskId,
            sequence: next(),
            source: "query-engine"
          },
          {
            messageId: roundMessageId,
            role: "assistant"
          }
        );

        let finalText = "";
        try {
          for await (const chunk of gateway.stream({
            requestId,
            runtime: context.routing.runtime,
            modelId: context.routing.modelId,
            messages: conversation,
            metadata: {
              profile: context.routing.profile,
              reason: context.routing.reason,
              round: String(round)
            }
          })) {
            if (chunk.type === "text-delta") {
              finalText += chunk.text;
              yield createEvent(
                "message.delta",
                {
                  timestamp: chunk.receivedAt,
                  traceId,
                  sessionId,
                  taskId,
                  sequence: next(),
                  source: "query-engine"
                },
                {
                  messageId: roundMessageId,
                  text: chunk.text
                }
              );
            }
          }
        } catch (error) {
          yield createEvent(
            "task.failed",
            {
              timestamp: now(),
              traceId,
              sessionId,
              taskId,
              sequence: next(),
              source: "query-engine"
            },
            {
              errorCode: "model-stream-failed",
              message: error instanceof Error ? error.message : "Model stream failed.",
              recoverable: true,
              suggestedAction: "retry"
            }
          );
          return;
        }

        yield createEvent(
          "message.completed",
          {
            timestamp: now(),
            traceId,
            sessionId,
            taskId,
            sequence: next(),
            source: "query-engine"
          },
          {
            messageId: roundMessageId,
            finalTextLength: finalText.length
          }
        );

        conversation.push({
          role: "assistant",
          content: finalText
        });

        const generatedToolInvocation = context.tools ? parseToolInvocation(finalText) : null;
        if (!generatedToolInvocation) {
          yield emitState(meta, now, next, lastState, "completed", "Response stream completed");
          lastState = "completed";
          yield createEvent(
            "task.completed",
            {
              timestamp: now(),
              traceId,
              sessionId,
              taskId,
              sequence: next(),
              source: "query-engine"
            },
            {
              outcome: "success",
              durationMs: 0
            }
          );
          return;
        }

        const toolRun = yield* runToolInvocation(generatedToolInvocation);
        if (!toolRun.ok) {
          return;
        }

        conversation.push({
          role: "tool",
          content: toolRun.toolSummary ?? ""
        });
      }

      yield createEvent(
        "task.failed",
        {
          timestamp: now(),
          traceId,
          sessionId,
          taskId,
          sequence: next(),
          source: "query-engine"
        },
        {
          errorCode: "tool-loop-limit",
          message: "Tool loop limit reached before producing a final assistant answer.",
          recoverable: true,
          suggestedAction: "retry"
        }
      );
    }
  };
}
