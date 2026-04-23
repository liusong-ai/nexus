import { createRuntimeKernel, ensureBootstrapReady, type RuntimeKernel } from "@nexus-v1/bootstrap-runtime";
import { createEvent, type QueryEvent } from "@nexus-v1/event-protocol";
import type { RoutingDecision } from "@nexus-v1/model-routing";
import {
  createPermissionResolution,
  defaultPermissionEvaluator,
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
  if (!trimmed.startsWith("/tool ")) return null;

  const rest = trimmed.slice("/tool ".length).trim();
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

  if (toolName === "workspace.write-note") {
    return {
      toolName,
      input: {
        text: args.join(" ").trim()
      },
      summary: "Write a note file into the current workspace."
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
        const callId = `call_${Date.now().toString(36)}` as import("@nexus-v1/types").CallId;
        yield emitState(meta, now, next, "classifying", "acting", `Preparing tool ${toolInvocation.toolName}`);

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

        const tool = context.tools.get(toolInvocation.toolName);
        if (!tool) {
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
              message: `Tool "${toolInvocation.toolName}" is not registered.`,
              recoverable: true,
              suggestedAction: "retry"
            }
          );
          return;
        }

        const initialPermissionRequest = createPermissionRequest(tool, {
          requestId,
          toolName: toolInvocation.toolName,
          input: toolInvocation.input,
          summary: toolInvocation.summary,
          policyMode: context.policyMode ?? "interactive",
          workspaceRoot: kernel.request.cwd
        });
        const initialPermission = defaultPermissionEvaluator(initialPermissionRequest);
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
              requestId,
              callId,
              toolName: toolInvocation.toolName,
              riskLevel: initialPermission.riskLevel,
              summary: initialPermission.reason,
              scope: {
                workspaceRoot: kernel.request.cwd
              }
            }
          );

          finalPermission = context.resolvePermission
            ? await context.resolvePermission(initialPermissionRequest, initialPermission)
            : createPermissionResolution("deny", initialPermissionRequest, {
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
              requestId,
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
            requestId,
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
          return;
        }

        if (execution.result) {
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
              messageId,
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
              messageId,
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
              messageId,
              finalTextLength: toolText.length
            }
          );
          yield emitState(meta, now, next, "acting", "completed", "Tool execution completed");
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
      }

      yield emitState(meta, now, next, "classifying", "acting", `Routing to ${context.routing.modelId}`);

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
          messageId,
          role: "assistant"
        }
      );

      let finalText = "";
      try {
        for await (const chunk of gateway.stream({
          requestId,
          runtime: context.routing.runtime,
          modelId: context.routing.modelId,
          messages: [{ role: "user", content: input.text }],
          metadata: {
            profile: context.routing.profile,
            reason: context.routing.reason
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
                messageId,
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
          messageId,
          finalTextLength: finalText.length
        }
      );

      yield emitState(meta, now, next, "acting", "completed", "Response stream completed");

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
    }
  };
}
