const vscode = acquireVsCodeApi();

const state = {
  mode: "chat",
  messages: [],
  assistantBuffer: "",
  thinkingBuffer: "",
  editorContext: null,
  worktree: null,
  activeRequestId: null,
  pendingWorktreeRequestId: null,
  patchPreview: null,
};

const els = {
  baseUrl: document.getElementById("baseUrl"),
  project: document.getElementById("project"),
  model: document.getElementById("model"),
  useRag: document.getElementById("useRag"),
  useMemory: document.getElementById("useMemory"),
  includeEditorContext: document.getElementById("includeEditorContext"),
  includeSelection: document.getElementById("includeSelection"),
  includeDiagnostics: document.getElementById("includeDiagnostics"),
  messages: document.getElementById("messages"),
  prompt: document.getElementById("prompt"),
  send: document.getElementById("send"),
  refreshModels: document.getElementById("refreshModels"),
  indexWorkspace: document.getElementById("indexWorkspace"),
  saveSettings: document.getElementById("saveSettings"),
  refreshContext: document.getElementById("refreshContext"),
  refreshWorktree: document.getElementById("refreshWorktree"),
  editorContextSummary: document.getElementById("editorContextSummary"),
  editorContextMeta: document.getElementById("editorContextMeta"),
  editorContextPreview: document.getElementById("editorContextPreview"),
  contextActions: document.getElementById("contextActions"),
  worktreeSummary: document.getElementById("worktreeSummary"),
  worktreeList: document.getElementById("worktreeList"),
  composerContext: document.getElementById("composerContext"),
  patchPreviewModal: document.getElementById("patchPreviewModal"),
  patchPreviewSummary: document.getElementById("patchPreviewSummary"),
  patchPreviewFiles: document.getElementById("patchPreviewFiles"),
  closePatchPreview: document.getElementById("closePatchPreview"),
  applyPatchPreview: document.getElementById("applyPatchPreview"),
  rejectPatchPreview: document.getElementById("rejectPatchPreview"),
  modeButtons: [...document.querySelectorAll(".mode")],
};

function renderMessages() {
  els.messages.innerHTML = state.messages
    .map((message, index) => {
      if (message.role === "system") {
        return `<div class="msg system">${renderMarkdownLite(message.content)}</div>`;
      }
      if (message.role === "user") {
        return `<div class="msg user">${renderMarkdownLite(message.content)}</div>`;
      }
      return `<div class="msg assistant">${renderAssistant(message, index)}</div>`;
    })
    .join("");
  els.messages.scrollTop = els.messages.scrollHeight;
}

function renderAssistant(message, messageIndex) {
  const meta = renderAssistantMeta(message);
  const timeline = renderTimeline(message.events || []);
  const thinking = message.thinking
    ? `<div class="thinking"><div class="thinking-title">Thinking</div><div class="thinking-body">${escapeHtml(
        message.thinking
      )}</div></div>`
    : "";
  const answer = message.content ? `<div class="answer">${renderMarkdownLite(message.content)}</div>` : "";
  const codeActions = renderCodeActions(message.content || "", messageIndex);
  const worktreeCard = renderMessageWorktree(message.worktreeSnapshot);
  return `${meta}${timeline}${thinking}${answer}${codeActions}${worktreeCard}`;
}

function renderAssistantMeta(message) {
  if (!message.startedAt) return "";
  const end = message.finishedAt || Date.now();
  const seconds = Math.max(1, Math.round((end - message.startedAt) / 1000));
  const label = message.finishedAt ? `Finished in ${seconds}s` : `Working for ${seconds}s`;
  return `<div class="assistant-meta">${escapeHtml(label)}</div>`;
}

function renderTimeline(events) {
  if (!events.length) return "";
  return `<div class="timeline">${events.map(renderEvent).join("")}</div>`;
}

function renderEvent(event) {
  if (typeof event === "string") {
    return `<div class="event">${escapeHtml(event)}</div>`;
  }

  const kind = event.kind || "note";
  const meta = [];
  if (event.duration) meta.push(event.duration);
  if (event.meta) meta.push(event.meta);
  const metaHtml = meta.length ? `<div class="event-meta">${escapeHtml(meta.join(" • "))}</div>` : "";
  const detailHtml = event.detail ? `<div class="event-detail">${renderMarkdownLite(event.detail)}</div>` : "";
  return `
    <div class="event ${escapeHtml(kind)}">
      <div class="event-title">${escapeHtml(event.title || "")}</div>
      ${metaHtml}
      ${detailHtml}
    </div>
  `;
}

function renderEditorContext(context) {
  if (!context || !context.hasEditor) {
    els.editorContextSummary.textContent = "No active editor.";
    els.editorContextMeta.innerHTML = "";
    els.editorContextPreview.textContent = "";
    return;
  }

  const summaryParts = [context.relativePath || context.fileName];
  if (context.selectionText) {
    summaryParts.push(`Selection ${context.selectionRange || ""}`.trim());
  } else {
    summaryParts.push("Using visible file context");
  }
  els.editorContextSummary.textContent = summaryParts.join(" • ");

  const metaParts = [];
  if (context.languageId) {
    metaParts.push(`<span class="pill">${escapeHtml(context.languageId)}</span>`);
  }
  if (context.diagnostics?.length) {
    metaParts.push(`<span class="pill warning">${context.diagnostics.length} diagnostics</span>`);
  }
  els.editorContextMeta.innerHTML = metaParts.join("");

  const preview = context.selectionText || context.fileSnippet || "";
  els.editorContextPreview.textContent = preview;
  renderComposerContext();
}

function renderWorktree(worktree) {
  if (!worktree || worktree.error) {
    els.worktreeSummary.textContent = worktree?.error || "No git worktree data available.";
    els.worktreeList.innerHTML = "";
    return;
  }

  const files = (worktree.files || []).slice(0, 8);
  els.worktreeSummary.textContent = worktree.summary || (files.length ? `${files.length} changed files` : "Working tree is clean.");
  els.worktreeList.innerHTML = files
    .map(
      (file) => `
      <button class="worktree-row clickable" data-open-path="${escapeHtml(file.path || "")}">
        <div class="worktree-path">${escapeHtml(file.path || "")}</div>
        <div class="worktree-badge">${escapeHtml(file.status || "")}</div>
        <div class="worktree-stat"><span class="added">+${Number(file.added || 0)}</span> / <span class="deleted">-${Number(
          file.deleted || 0
        )}</span></div>
      </button>
    `
    )
    .join("");
}

function renderMessageWorktree(worktree) {
  if (!worktree || !worktree.files?.length) return "";
  const files = worktree.files.slice(0, 6);
  return `
    <div class="message-worktree">
      <div class="message-worktree-head">
        <div class="message-worktree-title">${escapeHtml(worktree.summary || "Workspace changes")}</div>
      </div>
      <div class="worktree-list compact">
        ${files
          .map(
            (file) => `
          <button class="worktree-row clickable" data-open-path="${escapeHtml(file.path || "")}">
            <div class="worktree-path">${escapeHtml(file.path || "")}</div>
            <div class="worktree-badge">${escapeHtml(file.status || "")}</div>
            <div class="worktree-stat"><span class="added">+${Number(file.added || 0)}</span> / <span class="deleted">-${Number(
              file.deleted || 0
            )}</span></div>
          </button>
        `
          )
          .join("")}
      </div>
    </div>
  `;
}

function renderCodeActions(content, messageIndex) {
  const blocks = extractCodeBlocks(content);
  if (!blocks.length) return "";
  return `
    <div class="code-actions">
      ${blocks
        .map(
          (block, index) => `
            <div class="code-action-card">
              <div class="code-action-head">
                <div class="code-action-title">Code block ${index + 1}${block.language ? ` • ${escapeHtml(block.language)}` : ""}</div>
              </div>
              <div class="code-action-buttons">
                ${
                  block.isPatch
                    ? `<button class="inline-action" data-action="preview-unified-diff" data-message="${messageIndex}" data-block="${index}">Preview Patch</button>
                <button class="inline-action primary" data-action="apply-unified-diff" data-message="${messageIndex}" data-block="${index}">Apply Patch</button>`
                    : `<button class="inline-action" data-action="replace-selection" data-message="${messageIndex}" data-block="${index}">Replace Selection</button>
                <button class="inline-action" data-action="insert-cursor" data-message="${messageIndex}" data-block="${index}">Insert At Cursor</button>`
                }
              </div>
            </div>
          `
        )
        .join("")}
    </div>
  `;
}

function renderComposerContext() {
  const chips = [];
  const context = state.editorContext;
  if (els.includeEditorContext.checked && context?.hasEditor) {
    chips.push({ label: context.relativePath || context.fileName, tone: "info", key: "editor" });
    if (els.includeSelection.checked && context.selectionText) {
      chips.push({ label: `Selection ${context.selectionRange || ""}`.trim(), tone: "accent", key: "selection" });
    }
    if (els.includeDiagnostics.checked && context.diagnostics?.length) {
      chips.push({ label: `${context.diagnostics.length} diagnostics`, tone: "warning", key: "diagnostics" });
    }
  }
  els.composerContext.innerHTML = chips
    .map(
      (chip) => `<button class="composer-chip ${chip.tone}" data-chip="${chip.key}" title="Remove this context">
        <span>${escapeHtml(chip.label)}</span><span class="chip-close">×</span>
      </button>`
    )
    .join("");
}

function renderPatchPreview(preview) {
  if (!preview) {
    els.patchPreviewModal.classList.add("hidden");
    return;
  }
  els.patchPreviewSummary.textContent = preview.summary || "Patch preview";
  els.applyPatchPreview.disabled = !preview.sourcePatch;
  els.patchPreviewFiles.innerHTML = (preview.files || [])
    .map(
      (file) => `
        <div class="preview-file-row">
          <div class="preview-file-path">${escapeHtml(file.path || "")}</div>
          <div class="preview-file-meta">
            <span class="composer-chip info">${Number(file.hunks || 0)} hunks</span>
            ${file.isNewFile ? `<span class="composer-chip accent">new file</span>` : ""}
            <span class="composer-chip success">+${Number(file.added || 0)}</span>
            <span class="composer-chip danger">-${Number(file.deleted || 0)}</span>
            <button class="inline-action subtle" data-preview-path="${escapeHtml(file.path || "")}">Open Diff</button>
          </div>
        </div>
      `
    )
    .join("");
  els.patchPreviewModal.classList.remove("hidden");
}

function setMode(mode) {
  state.mode = mode;
  els.modeButtons.forEach((button) => button.classList.toggle("active", button.dataset.mode === mode));
  const disabled = mode !== "chat";
  els.useRag.disabled = disabled;
  els.useMemory.disabled = disabled;
  renderComposerContext();
}

function appendUserMessage(content) {
  state.messages.push({ role: "user", content });
  renderMessages();
}

function ensureAssistantMessage(requestId = state.activeRequestId) {
  let last = state.messages[state.messages.length - 1];
  if (!last || last.role !== "assistant") {
    last = {
      role: "assistant",
      content: "",
      thinking: "",
      events: [],
      requestId,
      startedAt: Date.now(),
      finishedAt: null,
      worktreeSnapshot: null,
    };
    state.messages.push(last);
  } else if (requestId && !last.requestId) {
    last.requestId = requestId;
  }
  return last;
}

function getAssistantByRequestId(requestId) {
  return state.messages.find((message) => message.role === "assistant" && message.requestId === requestId);
}

function createRequestId() {
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function sendPrompt() {
  const content = els.prompt.value.trim();
  if (!content) return;

  const requestId = createRequestId();
  state.activeRequestId = requestId;
  state.pendingWorktreeRequestId = requestId;
  appendUserMessage(content);
  ensureAssistantMessage(requestId);
  els.prompt.value = "";
  state.assistantBuffer = "";
  state.thinkingBuffer = "";
  renderMessages();

  vscode.postMessage({
    requestId,
    type: "send",
    baseUrl: els.baseUrl.value.trim(),
    project: els.project.value.trim(),
    model: els.model.value,
    mode: state.mode,
    useRag: els.useRag.checked,
    useMemory: els.useMemory.checked,
    includeEditorContext: els.includeEditorContext.checked,
    includeSelection: els.includeSelection.checked,
    includeDiagnostics: els.includeDiagnostics.checked,
    editorContext: state.editorContext,
    messages: state.messages
      .filter((message) => message.role === "user" || message.role === "assistant")
      .map((message) => ({ role: message.role, content: message.content })),
  });
}

function addEvent(event) {
  const assistant = ensureAssistantMessage();
  assistant.events = assistant.events || [];
  assistant.events.push(event);
  renderMessages();
}

window.addEventListener("message", (event) => {
  const message = event.data;
  switch (message.type) {
    case "state":
      els.baseUrl.value = message.baseUrl || "";
      els.project.value = message.project || "default";
      setMode(message.mode || "chat");
      if (message.workspacePath) {
        els.indexWorkspace.dataset.workspacePath = message.workspacePath;
      }
      break;
    case "models":
      els.model.innerHTML =
        `<option value="">Default</option>` +
        (message.models || []).map((model) => `<option value="${escapeHtml(model)}">${escapeHtml(model)}</option>`).join("");
      break;
    case "editorContext":
      state.editorContext = message.context || null;
      renderEditorContext(state.editorContext);
      break;
    case "worktree":
      state.worktree = message.data || null;
      renderWorktree(state.worktree);
      if (message.requestId) {
        const assistant = getAssistantByRequestId(message.requestId);
        if (assistant) {
          assistant.worktreeSnapshot = message.data || null;
          renderMessages();
        }
      }
      break;
    case "patchPreview":
      state.patchPreview = message.preview || null;
      renderPatchPreview(state.patchPreview);
      break;
    case "composerInsert":
      els.prompt.value = [els.prompt.value.trim(), message.content || ""].filter(Boolean).join("\n\n");
      els.prompt.focus();
      break;
    case "thinking": {
      state.thinkingBuffer += message.content || "";
      const assistant = ensureAssistantMessage();
      assistant.thinking = state.thinkingBuffer;
      renderMessages();
      break;
    }
    case "chunk": {
      state.assistantBuffer += message.content || "";
      const assistant = ensureAssistantMessage();
      assistant.content = state.assistantBuffer;
      renderMessages();
      break;
    }
    case "agentEvent":
      handleAgentEvent(message.event);
      break;
    case "done":
      state.thinkingBuffer = "";
      if (state.activeRequestId) {
        const assistant = getAssistantByRequestId(state.activeRequestId);
        if (assistant) assistant.finishedAt = Date.now();
      }
      state.activeRequestId = null;
      break;
    case "indexing":
      addEvent({
        kind: "progress",
        title: `Indexing ${message.project}`,
        detail: message.root,
      });
      break;
    case "indexed":
      addEvent({
        kind: "success",
        title: `Indexed ${message.data.files_indexed || 0} files`,
        detail: message.data.project ? `Project: ${message.data.project}` : "",
      });
      break;
    case "error":
      addEvent({
        kind: "error",
        title: "Request failed",
        detail: message.message,
      });
      break;
    case "toast":
      addEvent({
        kind: "note",
        title: message.message,
      });
      break;
    default:
      break;
  }
});

function handleAgentEvent(event) {
  const assistant = ensureAssistantMessage();
  assistant.events = assistant.events || [];

  if (event.type === "text") {
    assistant.content = (assistant.content || "") + (event.content || "");
  } else if (event.type === "plan") {
    assistant.events.push({
      kind: "plan",
      title: "Execution plan",
      detail: (event.steps || []).map((step, index) => `${index + 1}. ${step}`).join("\n"),
    });
  } else if (event.type === "tool_call") {
    assistant.events.push({
      kind: "progress",
      title: event.summary || event.name || "Running tool",
      meta: "tool",
    });
  } else if (event.type === "tool_result") {
    assistant.events.push({
      kind: "success",
      title: event.summary || event.name || "Tool finished",
      duration: formatDuration(event.duration_ms),
    });
  } else if (event.type === "step_start") {
    assistant.events.push({
      kind: "step",
      title: `Step ${event.index + 1}`,
      detail: event.description || "",
    });
  } else if (event.type === "step_done") {
    assistant.events.push({
      kind: "success",
      title: `Step ${event.index + 1} finished`,
      duration: formatDuration(event.duration_ms),
    });
  } else if (event.type === "error") {
    assistant.events.push({
      kind: "error",
      title: "Agent error",
      detail: event.message,
    });
  }

  renderMessages();
}

function formatDuration(value) {
  const ms = Number(value);
  if (!Number.isFinite(ms) || ms <= 0) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(ms >= 10000 ? 0 : 1)}s`;
}

els.modeButtons.forEach((button) => {
  button.addEventListener("click", () => setMode(button.dataset.mode));
});

[els.includeEditorContext, els.includeSelection, els.includeDiagnostics].forEach((input) => {
  input.addEventListener("change", renderComposerContext);
});

els.send.addEventListener("click", sendPrompt);
els.prompt.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendPrompt();
  }
});

els.refreshModels.addEventListener("click", () => {
  vscode.postMessage({ type: "refreshModels", baseUrl: els.baseUrl.value.trim() });
});

els.indexWorkspace.addEventListener("click", () => {
  vscode.postMessage({
    type: "indexWorkspace",
    baseUrl: els.baseUrl.value.trim(),
    project: els.project.value.trim(),
    workspacePath: els.indexWorkspace.dataset.workspacePath || "",
  });
});

els.saveSettings.addEventListener("click", () => {
  vscode.postMessage({
    type: "saveSettings",
    baseUrl: els.baseUrl.value.trim(),
    mode: state.mode,
  });
});

els.refreshContext.addEventListener("click", () => {
  vscode.postMessage({ type: "requestEditorContext" });
});

els.refreshWorktree.addEventListener("click", () => {
  vscode.postMessage({ type: "requestWorktree", baseUrl: els.baseUrl.value.trim() });
});

els.contextActions.addEventListener("click", (event) => {
  const button = event.target.closest("[data-part]");
  if (!button) return;
  vscode.postMessage({ type: "insertContext", part: button.dataset.part });
});

els.messages.addEventListener("click", (event) => {
  const button = event.target.closest(".inline-action");
  if (!button) return;
  const assistant = state.messages[Number(button.dataset.message || -1)];
  if (!assistant) return;
  const blocks = extractCodeBlocks(assistant.content || "");
  const block = blocks[Number(button.dataset.block || -1)];
  if (!block) return;
  if (button.dataset.action === "preview-unified-diff") {
    vscode.postMessage({
      type: "previewPatch",
      requestId: assistant.requestId,
      content: block.code,
    });
    return;
  }
  vscode.postMessage({
    type: "applyToEditor",
    mode: button.dataset.action,
    content: block.code,
  });
});

els.composerContext.addEventListener("click", (event) => {
  const chip = event.target.closest("[data-chip]");
  if (!chip) return;
  const key = chip.dataset.chip;
  if (key === "editor") {
    els.includeEditorContext.checked = false;
  } else if (key === "selection") {
    els.includeSelection.checked = false;
  } else if (key === "diagnostics") {
    els.includeDiagnostics.checked = false;
  }
  renderComposerContext();
});

els.patchPreviewFiles.addEventListener("click", (event) => {
  const button = event.target.closest("[data-preview-path]");
  if (!button || !state.patchPreview?.sourcePatch) return;
  vscode.postMessage({
    type: "openPatchDiff",
    path: button.dataset.previewPath,
    content: state.patchPreview.sourcePatch,
  });
});

[els.worktreeList, els.messages].forEach((root) => {
  root.addEventListener("click", (event) => {
    const target = event.target.closest("[data-open-path]");
    if (!target) return;
    vscode.postMessage({
      type: "openWorkspaceFile",
      path: target.dataset.openPath,
    });
  });
});

els.closePatchPreview.addEventListener("click", () => {
  state.patchPreview = null;
  renderPatchPreview(null);
});

els.rejectPatchPreview.addEventListener("click", () => {
  state.patchPreview = null;
  renderPatchPreview(null);
});

els.applyPatchPreview.addEventListener("click", () => {
  if (!state.patchPreview?.sourcePatch) return;
  vscode.postMessage({
    type: "applyToEditor",
    mode: "apply-unified-diff",
    content: state.patchPreview.sourcePatch,
  });
  state.patchPreview = null;
  renderPatchPreview(null);
});

els.patchPreviewModal.addEventListener("click", (event) => {
  if (event.target === els.patchPreviewModal) {
    state.patchPreview = null;
    renderPatchPreview(null);
  }
});

function extractCodeBlocks(value) {
  const blocks = [];
  const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let match;
  while ((match = regex.exec(String(value || "")))) {
    blocks.push({
      language: match[1] || "",
      code: match[2] || "",
      isPatch: /^(diff|patch)$/i.test(match[1] || "") || /^diff --git /m.test(match[2] || "") || /^--- .*?\n\+\+\+ /m.test(match[2] || ""),
    });
  }
  return blocks;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMarkdownLite(value) {
  return escapeHtml(value)
    .replace(/```([\s\S]*?)```/g, "<pre>$1</pre>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\n/g, "<br>");
}

vscode.postMessage({ type: "ready" });

window.setInterval(() => {
  if (state.messages.some((message) => message.role === "assistant" && message.startedAt && !message.finishedAt)) {
    renderMessages();
  }
}, 1000);
