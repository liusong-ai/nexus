import type { QueryEvent } from "@nexus-v1/event-protocol";
import type { ReviewGroup } from "@nexus-v1/review-model";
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
  text: string;
  completed: boolean;
};

export type ReviewState = {
  active: ReviewGroup | null;
};

export type AppState = {
  focus: FocusTarget;
  session: SessionState;
  task: TaskStateSnapshot;
  messages: readonly MessageState[];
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
    review: {
      active: null
    },
    debugEnabled: false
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
        }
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
        }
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
        }
      };
    case "task.failed":
      return {
        ...state,
        task: {
          ...state.task,
          lifecycle: "failed",
          summary: event.payload.message
        }
      };
    case "message.started":
      if (event.payload.role !== "assistant") return state;
      return {
        ...state,
        messages: [
          ...state.messages,
          {
            id: event.payload.messageId,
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
        review: {
          active: event.payload
        }
      };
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
