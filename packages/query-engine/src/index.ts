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
  projectContext?: string | undefined;
  contextLengthTokens?: number | undefined;
  workspaceMap?: string | undefined;
  ragContext?: string | undefined;
  resolvePermission?: (
    request: PermissionRequest,
    initial: PermissionResolution,
  ) => Promise<PermissionResolution> | PermissionResolution;
};

export type ConversationTurn = {
  role: "user" | "assistant";
  content: string;
};

export type QueryRunInput = {
  text: string;
  mode: "chat" | "agent" | "plan";
  title?: string;
  history?: ConversationTurn[];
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

const HEREDOC_OPEN = "<<<NEXUS";
const HEREDOC_CLOSE = "NEXUS>>>";

// Detects responses where the model describes a next action but omits the /tool call.
// Used in agent mode to inject a continuation nudge instead of ending the task.
const PENDING_WORK_PATTERNS = [
  // Chinese planning phrases
  /现在我(?:将|要|需要|会)\s*(?:检查|查看|读取|创建|修改|安装|运行|执行|生成|写入|分析)/,
  /接下来(?:我|将|需要|要)/,
  /首先(?:我|需要|要)(?:将|检查|读取|查看)/,
  /然后(?:我|需要|要)(?:将|检查|读取|查看)/,
  /下一步(?:我|需要|是)/,
  /我将(?:按照|继续|开始|进行|执行)/,
  // English planning phrases
  /\b(?:now\s+i(?:'ll|\s+will)|i(?:'ll|\s+will)\s+now|next\s+i(?:'ll|\s+will)|let\s+me\s+now)\b/i,
  /\bi\s+need\s+to\s+(?:check|read|create|install|run|execute|write)\b/i,
];

function looksLikePendingWork(text: string): boolean {
  // Must not already contain a tool call (already handled upstream).
  if (text.includes("/tool ")) return false;
  return PENDING_WORK_PATTERNS.some((re) => re.test(text));
}

// Returns the names of additional /tool calls found after the first one.
// Used to warn the model that it sent multiple tool calls in one response.
function extraToolNames(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const toolLines = lines.filter((l) => l.trimStart().startsWith("/tool "));
  return toolLines.slice(1).map((l) => {
    const rest = l.trim().slice("/tool ".length).trim();
    const wsIdx = rest.search(/\s/);
    return wsIdx >= 0 ? rest.slice(0, wsIdx) : rest;
  }).filter(Boolean);
}

// Extracts ALL agent.delegate invocations from a response (for parallel execution).
// Only parses JSON-arg format since agent.delegate never uses heredoc.
function extractAllDelegates(text: string): ParsedToolInvocation[] {
  const lines = text.split(/\r?\n/);
  const result: ParsedToolInvocation[] = [];
  for (const line of lines) {
    const trimmed = line.trimStart();
    if (!trimmed.startsWith("/tool agent.delegate")) continue;
    const argStr = trimmed.slice("/tool agent.delegate".length).trim();
    if (!argStr.startsWith("{")) continue;
    try {
      const input = JSON.parse(argStr) as Record<string, unknown>;
      const task = typeof input.task === "string" ? input.task : "";
      result.push({ toolName: "agent.delegate", input, summary: `agent.delegate: ${task.slice(0, 60)}` });
    } catch { /* skip malformed */ }
  }
  return result;
}

function parseToolInvocation(text: string): ParsedToolInvocation | null {
  const trimmed = text.trim();
  const lines = trimmed.split(/\r?\n/).map((l) => l.trimEnd());

  const toolLineIdx = lines.findIndex((l) => l.trimStart().startsWith("/tool "));
  if (toolLineIdx < 0) return null;
  const commandLine = (lines[toolLineIdx] ?? "").trim();

  const rest = commandLine.slice("/tool ".length).trim();
  if (!rest) return null;

  const wsIdx = rest.search(/\s/);
  const toolName = wsIdx >= 0 ? rest.slice(0, wsIdx) : rest;
  const argStr = wsIdx >= 0 ? rest.slice(wsIdx).trim() : "";

  if (!toolName) return null;

  const afterTool = lines.slice(toolLineIdx + 1);

  // str_replace heredoc — supports multiple delimiter variants models commonly produce:
  //   Strict:       <<<FIND ... FIND>>>  <<<REPLACE ... REPLACE>>>
  //   Loose:        <<<FIND ... FIND     REPLACE ... REPLACE
  //   Git-conflict: <<<FIND ... =======  [replace] REPLACE>>>
  if (toolName === "file.str_replace") {
    const findOpen = afterTool.findIndex((l) => l.trim() === "<<<FIND");
    if (findOpen >= 0) {
      // Locate end of FIND block — accept any of these as the closing delimiter.
      const FIND_CLOSE = new Set(["FIND>>>", "FIND", "======="]);
      const findClose = afterTool.findIndex((l, i) => i > findOpen && FIND_CLOSE.has(l.trim()));

      if (findClose > findOpen) {
        const findContent = afterTool.slice(findOpen + 1, findClose).join("\n");
        const closingDelim = afterTool[findClose]?.trim() ?? "";

        let replContent = "";
        if (closingDelim === "=======") {
          // Git-conflict style: replace content follows ======= until REPLACE>>>/REPLACE/end.
          const REPL_CLOSE = new Set(["REPLACE>>>", "REPLACE", ">>>>>>>"]);
          const replClose = afterTool.findIndex((l, i) => i > findClose && REPL_CLOSE.has(l.trim()));
          const replEnd = replClose > findClose ? replClose : afterTool.length;
          replContent = afterTool.slice(findClose + 1, replEnd).join("\n");
        } else {
          // Standard style: look for <<<REPLACE or bare REPLACE as the open delimiter.
          const REPL_OPEN = new Set(["<<<REPLACE", "REPLACE"]);
          const replOpen = afterTool.findIndex((l, i) => i > findClose && REPL_OPEN.has(l.trim()));
          if (replOpen > findClose) {
            const replClose = afterTool.findIndex((l, i) => i > replOpen && l.trim() === "REPLACE>>>");
            const replEnd = replClose > replOpen ? replClose : afterTool.length;
            replContent = afterTool.slice(replOpen + 1, replEnd).join("\n");
          }
        }

        let base: Record<string, unknown> = {};
        if (argStr.startsWith("{")) {
          try { base = JSON.parse(argStr) as Record<string, unknown>; } catch { /* use empty */ }
        }
        base.find = findContent;
        base.replace = replContent;
        const filePath = typeof base.path === "string" ? base.path : "";
        return { toolName, input: base, summary: `${toolName}: ${filePath}` };
      }
    }
  }

  // Heredoc format — avoids JSON escaping for large file content:
  //   /tool file.write {"path": "out.html"}
  //   <<<NEXUS
  //   ...raw content, no escaping needed...
  //   NEXUS>>>
  const hdOpenIdx = afterTool.findIndex((l) => l.trim() === HEREDOC_OPEN);
  if (hdOpenIdx >= 0) {
    const hdCloseIdx = afterTool.findIndex((l, i) => i > hdOpenIdx && l.trim() === HEREDOC_CLOSE);
    if (hdCloseIdx >= 0) {
      const content = afterTool.slice(hdOpenIdx + 1, hdCloseIdx).join("\n");
      let base: Record<string, unknown> = {};
      if (argStr.startsWith("{")) {
        try { base = JSON.parse(argStr) as Record<string, unknown>; } catch { /* use empty */ }
      }
      base.text = content;
      const filePath = typeof base.path === "string" ? base.path : "";
      return { toolName, input: base, summary: `${toolName}: ${filePath}` };
    }
  }

  // JSON argument format: /tool toolname {"key": "value"}
  if (argStr.startsWith("{")) {
    try {
      const input = JSON.parse(argStr) as Record<string, unknown>;
      const firstVal = Object.values(input)[0];
      const summary = `${toolName}${firstVal !== undefined ? `: ${String(firstVal).slice(0, 60)}` : ""}`;
      return { toolName, input, summary };
    } catch {
      // fall through to legacy format
    }
  }

  // Legacy whitespace-split format
  const args = argStr.split(/\s+/).filter(Boolean);
  switch (toolName) {
    case "workspace.describe":
      return { toolName, input: {}, summary: "Describe the current workspace." };
    case "workspace.list":
      return { toolName, input: { path: args[0] ?? "." }, summary: `List '${args[0] ?? "."}'.` };
    case "workspace.write-note":
      return { toolName, input: { text: args.join(" ") }, summary: "Write a note." };
    case "file.read":
      return { toolName, input: { path: args[0] ?? "" }, summary: `Read '${args[0] ?? ""}' .` };
    case "file.grep":
      return { toolName, input: { pattern: args[0] ?? "", path: args[1] ?? "." }, summary: `Search '${args[0] ?? ""}' in '${args[1] ?? "."}'.` };
    case "file.str_replace":
      return { toolName, input: { path: args[0] ?? "", find: args[1] ?? "", replace: args.slice(2).join(" ") }, summary: `Replace in '${args[0] ?? ""}' .` };
    case "file.write":
      return { toolName, input: { path: args[0] ?? "", text: args.slice(1).join(" ") }, summary: `Write '${args[0] ?? ""}' .` };
    case "shell.run":
      return { toolName, input: { command: args.join(" ") }, summary: `Run: ${args.join(" ").slice(0, 60)}` };
    default:
      return { toolName, input: Object.fromEntries(args.map((a, i) => [String(i), a])), summary: `Execute '${toolName}'.` };
  }
}

function buildSystemPrompt(workspaceRoot: string, mode: string, tools: import("@nexus-v1/tool-runtime").ToolRegistry | undefined, roundsLeft?: number, projectContext?: string, workspaceMap?: string, ragContext?: string): string {
  const toolLines = tools
    ? tools.list().map((t) => `  /tool ${t.name}  — ${t.description}`).join("\n")
    : "  (no tools registered)";

  const modeHint =
    mode === "plan"
      ? "You are in PLAN mode. Think step-by-step. Use tools to gather information, then write a clear plan or answer."
      : mode === "agent"
      ? "You are in AGENT mode. Use tools autonomously to complete the task end-to-end — including running shell commands to install dependencies, build, and verify the project. Do NOT stop and tell the user to run commands manually; run them yourself with shell.run."
      : "You are in CHAT mode. Answer questions directly. Use tools only when the answer cannot be known without them.";

  const roundsHint = (roundsLeft !== undefined && roundsLeft <= 3)
    ? `\nWARNING: Only ${roundsLeft} round(s) remaining. Finish remaining tool calls immediately, then write your final answer.`
    : "";

  return `You are Nexus, a local AI coding agent. Workspace: ${workspaceRoot}
${modeHint}${roundsHint}

CRITICAL RULES — follow these exactly:
1. After EVERY [tool-result], decide: do you need one more tool to complete the task, or can you answer now? Act accordingly — never stop in the middle of a multi-step task.
2. NEVER call the same tool with the same arguments twice. If you already have the result, USE IT.
3. For file editing tasks: read the file first (file.read), then edit it (file.str_replace or file.write). Exception: when CREATING a brand-new file that doesn't exist yet, skip the read step and go straight to file.write.
   file.write fields: "path" (required), "text" = full file content. Use heredoc (<<<NEXUS) for multi-line content — never JSON-escape newlines.
   file.str_replace fields: "path" (required), "find" = exact text to replace, "replace" = new text. Use <<<FIND/REPLACE heredoc for multi-line. The find text must match EXACTLY (whitespace, indentation). If it appears multiple times, include more surrounding lines to make it unique.
4. One tool call per response — with ONE exception: you MAY send multiple agent.delegate blocks in a single reply to run sub-tasks in PARALLEL. All other tools (file.write, shell.run, etc.) must be called one per round.
5. Only write your final answer to the user when the task is fully complete (all edits done, all questions answered).

To call a tool (small args):
  /tool <toolname> {"param": "value"}

For file.write or file.str_replace with any multi-line content, ALWAYS use heredoc format (avoids JSON escaping errors):
  /tool file.write {"path": "out.html"}
  <<<NEXUS
  ...raw file content here, no escaping needed...
  NEXUS>>>

  /tool file.str_replace {"path": "src/index.ts"}
  <<<FIND
  const old = 1;
  FIND>>>
  <<<REPLACE
  const old = 2;
  REPLACE>>>

Examples:
  /tool workspace.list {"path": "."}
  /tool file.read {"path": "src/index.ts"}
  /tool file.grep {"pattern": "TODO", "path": "src"}
  /tool shell.run {"command": "ls -la"}
  /tool agent.delegate {"task": "Summarize the key API endpoints in this codebase"}
  /tool file.write {"path": "hello.txt"}
  <<<NEXUS
  hello world
  NEXUS>>>
  /tool file.str_replace {"path": "src/app.ts"}
  <<<FIND
  return null;
  FIND>>>
  <<<REPLACE
  return undefined;
  REPLACE>>>

Available tools:
${toolLines}${workspaceMap ? `\n\n---\n# Workspace File Map\n${workspaceMap}` : ""}${ragContext ? `\n\n---\n# Relevant Code (semantic search)\n${ragContext}` : ""}${projectContext ? `\n\n---\n# Project Context (nexus.md)\n${projectContext}` : ""}`;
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
      ): AsyncGenerator<QueryEvent, { ok: boolean; toolSummary?: string; errorMessage?: string }, void> {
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
              errorCode: "tool-not-found",
              message: `Tool "${toolInvocation.toolName}" is not registered.`,
              recoverable: true
            }
          );
          return {
            ok: false,
            errorMessage: `Tool "${toolInvocation.toolName}" is not registered. Available tools: ${availableTools}. Use one of these tools instead.`
          };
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
          return {
            ok: false,
            errorMessage: `The action "${toolInvocation.toolName}" was not permitted. Reason: ${execution.permission.reason}. Please suggest an alternative approach that does not require this action.`
          };
        }

        if (!execution.result) {
          return {
            ok: false,
            errorMessage: `Tool "${toolInvocation.toolName}" completed without a result. Please try a different approach.`
          };
        }

        if (execution.result.status === "failed") {
          // Auto-retry file operations once — the content is already in the tool arguments,
          // so a transient I/O error (timeout, lock) shouldn't force the LLM to regenerate.
          const FILE_OP_TOOLS = new Set(["file.write", "file.str_replace"]);
          let finalExecution = execution;
          if (FILE_OP_TOOLS.has(toolInvocation.toolName)) {
            // await new Promise((r) => setTimeout(r, 1_000));
            await new Promise<void>((resolve) => {
              const timers = globalThis as unknown as {
                setTimeout: (callback: () => void, ms: number) => unknown;
              };

              timers.setTimeout(resolve, 1000);
            });
                        const retry = await executeTool(
              { registry: context.tools, permissionEvaluator: () => finalPermission },
              {
                requestId: toolRequestId,
                toolName: toolInvocation.toolName,
                input: toolInvocation.input,
                summary: toolInvocation.summary,
                policyMode: context.policyMode ?? "interactive",
                workspaceRoot: kernel.request.cwd
              }
            );
            if (retry.result?.status === "success") {
              finalExecution = retry;
            }
          }

          if (finalExecution.result?.status !== "success") {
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
                message: finalExecution.result?.summary ?? execution.result.summary,
                recoverable: true
              }
            );
            return {
              ok: false,
              errorMessage: `Tool "${toolInvocation.toolName}" failed: ${finalExecution.result?.summary ?? execution.result.summary}. Please try a different approach.`
            };
          }

          // Retry succeeded — fall through to normal tool.result handling below
          // by replacing execution reference for the rest of the block.
          Object.assign(execution, finalExecution);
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

        if (input.mode !== "agent" && execution.result.reviewChanges && execution.result.reviewChanges.length > 0) {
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
          toolSummary: execution.result.output ?? execution.result.summary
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

      const maxRounds = input.mode === "agent" ? 40 : input.mode === "plan" ? 20 : 10;
      const systemPrompt = buildSystemPrompt(kernel.request.cwd, input.mode, context.tools, maxRounds, context.projectContext, context.workspaceMap, context.ragContext);
      const conversation: Array<{ role: "system" | "user" | "assistant" | "tool"; content: string }> = [
        { role: "system", content: systemPrompt },
        ...(input.history ?? []),
        { role: "user", content: input.text }
      ];

      // Loop detection: track tool fingerprints to catch repeated identical calls.
      const toolCallHistory = new Map<string, number>();
      let loopInjections = 0;
      const MAX_LOOP_INJECTIONS = 3;
      let continuationNudges = 0;
      const MAX_CONTINUATION_NUDGES = 3;
      // Hard cap on total tool executions per task to prevent runaway loops.
      let totalToolCalls = 0;
      const MAX_TOTAL_TOOL_CALLS = 80;
      // Cap how much of a tool result we inject into the conversation context.
      // output field (full content for model) is preferred over summary (brief UI label).
      const MAX_TOOL_OUTPUT_CHARS = 20_000;
      const toolFingerprint = (name: string, input: Record<string, unknown>): string => {
        const sorted = Object.fromEntries(Object.entries(input).sort(([a], [b]) => a.localeCompare(b)));
        return `${name}:${JSON.stringify(sorted)}`;
      };

      // Context window management: compress when conversation exceeds 80% of the
      // configured context window (default 8k tokens = 32k chars at ~4 chars/token).
      const CTX_WINDOW_CHARS = (context.contextLengthTokens ?? 8_000) * 4;
      const CTX_COMPRESS_AT = Math.floor(CTX_WINDOW_CHARS * 0.80);
      // Keep system prompt + this many recent messages after compression.
      const CTX_KEEP_RECENT = 4;

      const compressConversation = async function* (): AsyncGenerator<QueryEvent> {
        const systemMsg = conversation[0]!;
        const recentMsgs = conversation.slice(-CTX_KEEP_RECENT);
        const toSummarize = conversation.slice(1, conversation.length - CTX_KEEP_RECENT);
        if (toSummarize.length === 0) return;

        let summaryContent = `[Context auto-compressed: ${toSummarize.length} earlier messages removed to fit within context window.]`;

        try {
          const summaryResp = await gateway.complete({
            requestId: toRequestId(`req_compress_${Date.now().toString(36)}`),
            runtime: context.routing.runtime,
            modelId: context.routing.modelId,
            messages: [
              {
                role: "system",
                content: "You are a summarizer. Summarize the following conversation in 4–6 sentences. Preserve key decisions, file paths, code changes, and conclusions. Be concise."
              },
              {
                role: "user",
                content: toSummarize
                  .map((m) => `[${m.role}]: ${m.content.slice(0, 400)}`)
                  .join("\n\n")
              }
            ]
          });
          summaryContent = `[Context auto-compressed. Earlier conversation summary: ${summaryResp.text.trim()}]`;
        } catch {
          // Model call failed — use the static truncation note.
        }

        conversation.splice(0, conversation.length, systemMsg, { role: "user", content: summaryContent }, ...recentMsgs);
        yield createEvent(
          "system.notice",
          { timestamp: now(), traceId, sessionId, taskId, sequence: next(), source: "query-engine" },
          { message: `Context auto-compressed: kept last ${CTX_KEEP_RECENT} messages.`, code: "context.compressed" }
        );
      };

      for (let round = 0; round < maxRounds; round += 1) {
        // Before each round: update rounds-remaining hint in system prompt.
        const roundsLeft = maxRounds - round;
        conversation[0] = { role: "system", content: buildSystemPrompt(kernel.request.cwd, input.mode, context.tools, roundsLeft, context.projectContext, context.workspaceMap, context.ragContext) };

        // Check context size and compress if needed.
        const conversationChars = conversation.reduce((sum, m) => sum + m.content.length, 0);
        if (conversationChars > CTX_COMPRESS_AT && conversation.length > CTX_KEEP_RECENT + 2) {
          yield emitState(meta, now, next, lastState, "classifying", "Context window full — compressing…");
          yield* compressConversation();
          yield emitState(meta, now, next, "classifying", "acting", "Context compressed — continuing");
          lastState = "acting";
        }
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
          // In agent mode, detect "planning without action": the model describes what it
          // WILL do next but doesn't include a /tool call. Inject a nudge instead of ending.
          if (input.mode === "agent" && looksLikePendingWork(finalText) && continuationNudges < MAX_CONTINUATION_NUDGES) {
            continuationNudges += 1;
            conversation.push({
              role: "user",
              content: "[action-expected] You described your next step but did not call a tool. Stop explaining and call the tool NOW using /tool syntax."
            });
            continue;
          }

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

        // Loop detection: check if this exact call was made before in this task.
        const fp = toolFingerprint(generatedToolInvocation.toolName, generatedToolInvocation.input);
        const prevCount = toolCallHistory.get(fp) ?? 0;
        toolCallHistory.set(fp, prevCount + 1);

        if (prevCount >= 1) {
          loopInjections += 1;
          const filePath = typeof generatedToolInvocation.input.path === "string" ? generatedToolInvocation.input.path : "";
          const loopMsg = generatedToolInvocation.toolName === "file.read" && filePath
            ? `[loop-detected] You already read "${filePath}" — its full content is in the conversation above (search for [tool-result: file.read]). Do NOT read it again. Use the content you already have.`
            : `[loop-detected] You already called "${generatedToolInvocation.toolName}" with the same arguments and received the result. Do NOT call it again. Write your final answer to the user NOW.`;
          conversation.push({ role: "user", content: loopMsg });
          if (loopInjections < MAX_LOOP_INJECTIONS) round -= 1;
          continue;
        }

        totalToolCalls += 1;
        if (totalToolCalls > MAX_TOTAL_TOOL_CALLS) {
          yield createEvent(
            "task.failed",
            { timestamp: now(), traceId, sessionId, taskId, sequence: next(), source: "query-engine" },
            {
              errorCode: "tool-loop-limit",
              message: `Task aborted: exceeded ${MAX_TOTAL_TOOL_CALLS} total tool calls. The model may be looping.`,
              recoverable: true,
              suggestedAction: "retry"
            }
          );
          return;
        }

        // ── Parallel agent.delegate path ───────────────────────────────────────
        // When the model sends multiple /tool agent.delegate blocks in one reply,
        // run them all concurrently via Promise.all and merge results.
        if (generatedToolInvocation.toolName === "agent.delegate") {
          const allDelegates = extractAllDelegates(finalText);
          if (allDelegates.length > 1) {
            const extra = allDelegates.length - 1;
            totalToolCalls += extra;
            if (totalToolCalls > MAX_TOTAL_TOOL_CALLS) {
              yield createEvent(
                "task.failed",
                { timestamp: now(), traceId, sessionId, taskId, sequence: next(), source: "query-engine" },
                { errorCode: "tool-loop-limit", message: `Task aborted: exceeded ${MAX_TOTAL_TOOL_CALLS} total tool calls.`, recoverable: true, suggestedAction: "retry" }
              );
              return;
            }

            yield emitState(meta, now, next, lastState, "acting", `Running ${allDelegates.length} sub-agents in parallel`);
            lastState = "acting";

            // Pre-assign IDs before concurrent execution to avoid counter races.
            const delegateRequestIds = allDelegates.map(() =>
              toRequestId(`${toolRequestBase}_${(++toolCallCounter).toString(36)}`)
            );

            const delegateTool = context.tools?.get("agent.delegate");

            const execResults = await Promise.all(allDelegates.map(async (inv, i) => {
              const toolRequestId = delegateRequestIds[i]!;
              if (!delegateTool || !context.tools) {
                return { inv, output: "[error: agent.delegate not registered]" };
              }
              const permReq = createPermissionRequest(delegateTool, {
                requestId: toolRequestId,
                taskId,
                toolName: "agent.delegate",
                input: inv.input,
                summary: inv.summary,
                policyMode: context.policyMode ?? "interactive",
                workspaceRoot: kernel.request.cwd,
                timeoutMs: 120_000
              });
              let permission = defaultPermissionEvaluator(permReq);
              if (permission.decision === "ask" && context.resolvePermission) {
                permission = await context.resolvePermission(permReq, permission);
              }
              const execution = await executeTool(
                { registry: context.tools, permissionEvaluator: () => permission },
                {
                  requestId: toolRequestId,
                  toolName: "agent.delegate",
                  input: inv.input,
                  summary: inv.summary,
                  policyMode: context.policyMode ?? "interactive",
                  workspaceRoot: kernel.request.cwd
                }
              );
              return {
                inv,
                output: execution.result?.output ?? execution.result?.summary ?? "[sub-agent produced no output]"
              };
            }));

            const combined = execResults.map(({ inv, output }, i) => {
              const task = typeof inv.input.task === "string" ? inv.input.task.slice(0, 80) : `task-${i + 1}`;
              const truncated = output.length > MAX_TOOL_OUTPUT_CHARS
                ? output.slice(0, MAX_TOOL_OUTPUT_CHARS) + "\n[... truncated]"
                : output;
              return `[sub-agent ${i + 1}: ${task}]\n${truncated}`;
            }).join("\n\n---\n\n");

            conversation.push({
              role: "user",
              content: `[tool-result: agent.delegate (${allDelegates.length} parallel)]\n${combined}`
            });
            continue;
          }
        }

        // ── Single-tool path (default) ─────────────────────────────────────────
        // Detect multi-tool response before executing — warn model afterwards.
        const extraTools = extraToolNames(finalText);

        const toolRun = yield* runToolInvocation(generatedToolInvocation);
        if (!toolRun.ok) {
          const errorContext = toolRun.errorMessage ?? `Tool "${generatedToolInvocation.toolName}" could not be executed.`;
          conversation.push({ role: "user", content: `[tool-error] ${errorContext}` });
          continue;
        }

        const rawOutput = toolRun.toolSummary ?? "";
        const truncatedOutput = rawOutput.length > MAX_TOOL_OUTPUT_CHARS
          ? rawOutput.slice(0, MAX_TOOL_OUTPUT_CHARS) + `\n[... +${rawOutput.length - MAX_TOOL_OUTPUT_CHARS} chars truncated]`
          : rawOutput;
        conversation.push({
          role: "user",
          content: `[tool-result: ${generatedToolInvocation.toolName}]\n${truncatedOutput}`
        });

        // If the model bundled multiple non-delegate tool calls, inject a reminder.
        if (extraTools.length > 0) {
          conversation.push({
            role: "user",
            content: `[multi-tool] Your response contained ${extraTools.length + 1} tool calls. Only the first was executed (${generatedToolInvocation.toolName}). Call the remaining tools ONE AT A TIME in subsequent responses. Next pending: ${extraTools.join(", ")}.`
          });
        }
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
