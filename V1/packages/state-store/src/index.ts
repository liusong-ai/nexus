import type { QueryEvent } from "@nexus-v1/event-protocol";
import { summarizeReviewGroup, type ReviewGroup } from "@nexus-v1/review-model";
import type { TaskLifecycleState } from "@nexus-v1/task-state";
import type { MessageId, SessionId, TaskId } from "@nexus-v1/types";

export type FocusTarget = "composer" | "messages" | "review" | "history" | "palette" | "approval";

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
    case "task.state":
      return {
        ...state,
        task: {
          ...state.task,
          lifecycle: event.payload.to,
          summary: event.payload.summary ?? state.task.summary
        }
      };
    case "task.completed":
      return {
        ...state,
        task: {
          ...state.task,
          lifecycle: "completed"
        },
        history: [
          ...state.history,
          {
            kind: "task",
            label: "Task completed",
            detail: state.task.title ?? "Untitled task"
          }
        ]
      };
    case "task.failed":
      return {
        ...state,
        task: {
          ...state.task,
          lifecycle: "failed",
          summary: event.payload.message
        },
        history: [
          ...state.history,
          {
            kind: "task",
            label: "Task failed",
            detail: event.payload.message
          }
        ]
      };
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
