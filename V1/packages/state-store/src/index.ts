import type { QueryEvent } from "@nexus-v1/event-protocol";
import { summarizeReviewGroup, type ReviewGroup } from "@nexus-v1/review-model";
import type { TaskLifecycleState } from "@nexus-v1/task-state";
import type { MessageId, SessionId, TaskId } from "@nexus-v1/types";

export type FocusTarget = "composer" | "messages" | "review" | "history" | "palette" | "approval";

export type ActivityKind = "task" | "tool" | "error" | "info";

export type ActivityEntry = {
  timestamp: string;
  kind: ActivityKind;
  text: string;
};

export type SubtaskState = {
  id: string;
  parentTaskId: string;
  title: string;
  status: "pending" | "running" | "completed" | "failed";
  modelId?: string;
  result?: string;
};

export type ToolCallEntry = {
  callId: string;
  toolName: string;
  intent: string;
  riskLevel: string;
  status: "pending" | "ok" | "failed";
  summary?: string;
  startedAt: string;
  completedAt?: string;
};

export type SessionState = {
  id: SessionId | null;
  projectId: string | null;
  workspaceRoot: string | null;
  restored: boolean;
};

export type TaskStateSnapshot = {
  id: TaskId | null;
  lifecycle: TaskLifecycleState | null;
  title: string | null;
  summary: string | null;
  mode: "chat" | "agent" | "plan" | null;
};

export type MessageState = {
  id: MessageId;
  role: "assistant" | "user" | "system";
  text: string;
  completed: boolean;
};

export type HistoryEntry = {
  kind: "session" | "task";
  label: string;
  detail: string;
};

export type ApprovalState = {
  pending: import("@nexus-v1/event-protocol").PermissionRequestPayload | null;
  lastDecision: import("@nexus-v1/event-protocol").PermissionResolvedPayload | null;
};

export type ReviewState = {
  active: ReviewGroup | null;
  selectedItemId: string | null;
};

export type AppState = {
  focus: FocusTarget;
  session: SessionState;
  task: TaskStateSnapshot;
  messages: readonly MessageState[];
  toolCalls: readonly ToolCallEntry[];
  activityLog: readonly ActivityEntry[];
  subtasks: readonly SubtaskState[];
  history: readonly HistoryEntry[];
  approval: ApprovalState;
  review: ReviewState;
  debugEnabled: boolean;
};

export type StoreListener = (state: AppState) => void;

export type Store = {
  getState(): AppState;
  setState(next: AppState): void;
  subscribe(listener: StoreListener): () => void;
  dispatch(event: QueryEvent): void;
};

export function createInitialState(): AppState {
  return {
    focus: "composer",
    session: {
      id: null,
      projectId: null,
      workspaceRoot: null,
      restored: false
    },
    task: {
      id: null,
      lifecycle: null,
      title: null,
      summary: null,
      mode: null
    },
    messages: [],
    toolCalls: [],
    activityLog: [],
    subtasks: [],
    history: [],
    approval: {
      pending: null,
      lastDecision: null
    },
    review: {
      active: null,
      selectedItemId: null
    },
    debugEnabled: false
  };
}

const ACTIVITY_LOG_MAX = 30;

function appendActivity(state: AppState, entry: ActivityEntry): AppState {
  const next = [...state.activityLog, entry];
  return {
    ...state,
    activityLog: next.length > ACTIVITY_LOG_MAX ? next.slice(-ACTIVITY_LOG_MAX) : (next as readonly ActivityEntry[])
  };
}

function pruneReviewGroup(
  active: ReviewGroup | null,
  itemIds?: readonly string[],
): ReviewState {
  if (!active) {
    return {
      active: null,
      selectedItemId: null
    };
  }

  if (!itemIds || itemIds.length === 0) {
    return {
      active: null,
      selectedItemId: null
    };
  }

  const removed = new Set(itemIds);
  const remainingItems = active.items.filter((item) => !removed.has(item.id));

  if (remainingItems.length === 0) {
    return {
      active: null,
      selectedItemId: null
    };
  }

  const nextActive = summarizeReviewGroup(active.reviewId, active.taskId, remainingItems);
  return {
    active: nextActive,
    selectedItemId: remainingItems[0]?.id ?? null
  };
}

function reduce(state: AppState, event: QueryEvent): AppState {
  switch (event.type) {
    case "session.started":
      return {
        ...state,
        session: {
          id: event.payload.sessionId,
          projectId: event.payload.projectId,
          workspaceRoot: event.payload.workspaceRoot,
          restored: false
        },
        history: [
          ...state.history,
          {
            kind: "session",
            label: "Session started",
            detail: event.payload.projectId
          }
        ]
      };
    case "session.restored":
      return {
        ...state,
        session: {
          ...state.session,
          id: event.payload.sessionId,
          restored: true
        }
      };
    case "task.created":
      return {
        ...state,
        toolCalls: [],
        activityLog: [],
        subtasks: [],
        task: {
          id: event.payload.taskId,
          lifecycle: "pending",
          title: event.payload.title,
          summary: null,
          mode: event.payload.mode
        },
        history: [
          ...state.history,
          {
            kind: "task",
            label: "Task created",
            detail: event.payload.title
          }
        ]
      };
    case "task.state": {
      const withTask = {
        ...state,
        task: {
          ...state.task,
          lifecycle: event.payload.to,
          summary: event.payload.summary ?? state.task.summary
        }
      };
      return appendActivity(withTask, {
        timestamp: event.timestamp,
        kind: "task",
        text: event.payload.summary ? `${event.payload.to} · ${event.payload.summary}` : event.payload.to
      });
    }
    case "task.completed": {
      const withCompleted = {
        ...state,
        task: { ...state.task, lifecycle: "completed" as const },
        history: [
          ...state.history,
          { kind: "task" as const, label: "Task completed", detail: state.task.title ?? "Untitled task" }
        ]
      };
      return appendActivity(withCompleted, {
        timestamp: event.timestamp,
        kind: "info",
        text: `completed · ${state.task.title ?? "task"}`
      });
    }
    case "task.failed": {
      const withFailed = {
        ...state,
        task: { ...state.task, lifecycle: "failed" as const, summary: event.payload.message },
        history: [
          ...state.history,
          { kind: "task" as const, label: "Task failed", detail: event.payload.message }
        ]
      };
      return appendActivity(withFailed, {
        timestamp: event.timestamp,
        kind: "error",
        text: event.payload.message.slice(0, 120)
      });
    }
    case "permission.request":
      return {
        ...state,
        focus: "approval",
        approval: {
          ...state.approval,
          pending: event.payload
        }
      };
    case "permission.resolved":
      return {
        ...state,
        focus: state.review.active ? "review" : "composer",
        approval: {
          pending: null,
          lastDecision: event.payload
        }
      };
    case "permission.timeout":
      return {
        ...state,
        focus: "composer",
        approval: {
          ...state.approval,
          pending: null
        },
        messages: [
          ...state.messages,
          {
            id: `msg_system_permission_timeout_${event.payload.requestId}` as MessageId,
            role: "system",
            text: `Permission request ${event.payload.requestId} timed out.`,
            completed: true
          }
        ]
      };
    case "permission.cancelled":
      return {
        ...state,
        focus: "composer",
        approval: {
          ...state.approval,
          pending: null
        },
        messages: [
          ...state.messages,
          {
            id: `msg_system_permission_cancelled_${event.payload.requestId}` as MessageId,
            role: "system",
            text: `Permission request ${event.payload.requestId} was cancelled.`,
            completed: true
          }
        ]
      };
    case "tool.call": {
      const withCall = {
        ...state,
        toolCalls: [
          ...state.toolCalls,
          {
            callId: event.payload.callId,
            toolName: event.payload.toolName,
            intent: event.payload.intent,
            riskLevel: event.payload.riskLevel,
            status: "pending" as const,
            startedAt: event.timestamp
          }
        ]
      };
      return appendActivity(withCall, {
        timestamp: event.timestamp,
        kind: "tool",
        text: `▶ ${event.payload.toolName} · ${event.payload.intent.slice(0, 80)}`
      });
    }
    case "tool.result": {
      const withResult = {
        ...state,
        toolCalls: state.toolCalls.map((tc) =>
          tc.callId === event.payload.callId
            ? { ...tc, status: event.payload.status === "success" ? ("ok" as const) : ("failed" as const), summary: event.payload.summary, completedAt: event.timestamp }
            : tc
        )
      };
      return appendActivity(withResult, {
        timestamp: event.timestamp,
        kind: "tool",
        text: `✓ ${event.payload.toolName} · ${event.payload.summary.slice(0, 80)}`
      });
    }
    case "tool.failed": {
      const withToolFailed = {
        ...state,
        toolCalls: state.toolCalls.map((tc) =>
          tc.callId === event.payload.callId
            ? { ...tc, status: "failed" as const, summary: event.payload.message, completedAt: event.timestamp }
            : tc
        )
      };
      return appendActivity(withToolFailed, {
        timestamp: event.timestamp,
        kind: "error",
        text: `✗ ${event.payload.toolName} · ${event.payload.message.slice(0, 80)}`
      });
    }
    case "message.started":
      return {
        ...state,
        messages: [
          ...state.messages,
          {
            id: event.payload.messageId,
            role: event.payload.role,
            text: "",
            completed: false
          }
        ]
      };
    case "message.delta":
      return {
        ...state,
        messages: state.messages.map((message) =>
          message.id === event.payload.messageId
            ? {
                ...message,
                text: message.text + event.payload.text
              }
            : message
        )
      };
    case "message.completed":
      return {
        ...state,
        messages: state.messages.map((message) =>
          message.id === event.payload.messageId
            ? {
                ...message,
                completed: true
              }
            : message
        )
      };
    case "review.changes":
      return {
        ...state,
        focus: "review",
        review: {
          active: event.payload,
          selectedItemId: event.payload.items[0]?.id ?? null
        }
      };
    case "review.preview":
      if (!state.review.active || state.review.active.reviewId !== event.payload.reviewId) {
        return state;
      }
      return {
        ...state,
        review: {
          ...state.review,
          selectedItemId: event.payload.itemId ?? state.review.selectedItemId
        }
      };
    case "review.applied":
    case "review.reverted":
      {
        const changed = event.payload.changed ?? 0;
        const skipped = event.payload.skipped?.length ?? 0;
        const affected = event.payload.affectedPaths?.slice(0, 2).join(", ");
        const actionText =
          event.type === "review.applied"
            ? `Review ${event.payload.reviewId} applied (${changed} changed${skipped ? `, ${skipped} skipped` : ""}).`
            : `Review ${event.payload.reviewId} reverted (${changed} changed${skipped ? `, ${skipped} skipped` : ""}).`;
        const detailText = affected ? `${actionText} ${affected}` : actionText;
        const nextReview = pruneReviewGroup(state.review.active, event.payload.itemIds);
      if (!state.review.active || state.review.active.reviewId !== event.payload.reviewId) {
        return {
          ...state,
          messages: [
            ...state.messages,
            {
              id: `msg_system_${event.payload.reviewId}_${event.type}` as MessageId,
              role: "system",
              text: detailText,
              completed: true
            }
          ]
        };
      }
      return {
        ...state,
        focus: nextReview.active ? "review" : "composer",
        messages: [
          ...state.messages,
          {
            id: `msg_system_${event.payload.reviewId}_${event.type}` as MessageId,
            role: "system",
            text: detailText,
            completed: true
          }
        ],
        review: nextReview
      };
      }
    case "system.notice": {
      if (event.payload.code !== "context.compressed") return state;
      // Trim store messages when engine compresses its internal conversation.
      // Keep all system role messages + the last 8 user/assistant messages (4 turns).
      const CTX_KEEP_TURNS = 8;
      const systemMsgs = state.messages.filter((m) => m.role === "system");
      const convMsgs = state.messages.filter((m) => m.role !== "system").slice(-CTX_KEEP_TURNS);
      return {
        ...state,
        messages: [...systemMsgs, ...convMsgs]
      };
    }
    default:
      return state;
  }
}

export function createStore(initialState: AppState = createInitialState()): Store {
  let state = initialState;
  const listeners = new Set<StoreListener>();

  return {
    getState(): AppState {
      return state;
    },
    setState(next: AppState): void {
      state = next;
      for (const listener of listeners) listener(state);
    },
    subscribe(listener: StoreListener): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch(event: QueryEvent): void {
      state = reduce(state, event);
      for (const listener of listeners) listener(state);
    }
  };
}
