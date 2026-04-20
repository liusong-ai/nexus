const vscode = acquireVsCodeApi();

const state = {
  mode: "chat",
  modePreset: "default",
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
  workspaceName: document.getElementById("workspaceName"),
  workspaceInfo: document.getElementById("workspaceInfo"),
  model: document.getElementById("model"),
  contextMeter: document.getElementById("contextMeter"),
  contextMeterInner: document.getElementById("contextMeterInner"),
  contextTooltip: document.getElementById("contextTooltip"),
  contextTooltipMeta: document.getElementById("contextTooltipMeta"),
  modeSelect: document.getElementById("modeSelect"),
  modePreset: document.getElementById("modePreset"),
  modeHint: document.getElementById("modeHint"),
  useRag: document.getElementById("useRag"),
  useMemory: document.getElementById("useMemory"),
  includeEditorContext: document.getElementById("includeEditorContext"),
  includeSelection: document.getElementById("includeSelection"),
  includeDiagnostics: document.getElementById("includeDiagnostics"),
  messages: document.getElementById("messages"),
  prompt: document.getElementById("prompt"),
  send: document.getElementById("send"),
  openSettings: document.getElementById("openSettings"),
  closeSettings: document.getElementById("closeSettings"),
  settingsModal: document.getElementById("settingsModal"),
  refreshModels: document.getElementById("refreshModels"),
  indexWorkspace: document.getElementById("indexWorkspace"),
  refreshContext: document.getElementById("refreshContext"),
  refreshWorktree: document.getElementById("refreshWorktree"),
  editorContextSummary: document.getElementById("editorContextSummary"),
  editorContextMeta: document.getElementById("editorContextMeta"),
  insertFile: document.getElementById("insertFile"),
  insertSelection: document.getElementById("insertSelection"),
  insertDiagnostics: document.getElementById("insertDiagnostics"),
  patchPreviewModal: document.getElementById("patchPreviewModal"),
  patchPreviewSummary: document.getElementById("patchPreviewSummary"),
  patchPreviewFiles: document.getElementById("patchPreviewFiles"),
  closePatchPreview: document.getElementById("closePatchPreview"),
  applyPatchPreview: document.getElementById("applyPatchPreview"),
  rejectPatchPreview: document.getElementById("rejectPatchPreview"),
};

const MODE_HINTS = {
  chat: "Direct answers with optional RAG and memory.",
  agent: "Autonomous tool use for codebase and workspace tasks.",
  plan: "Break tasks into steps first, then execute progressively.",
};

function renderMessages() {
  // Snapshot scroll state BEFORE rebuilding DOM
  const { scrollTop, scrollHeight, clientHeight } = els.messages;
  const wasNearBottom = scrollHeight - scrollTop - clientHeight < 80;
  const prevScrollTop = scrollTop;
  const prevScrollHeight = scrollHeight;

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

  if (wasNearBottom) {
    // User was at (or near) bottom — keep following the stream
    els.messages.scrollTop = els.messages.scrollHeight;
  } else {
    // User scrolled up to read — restore their position
    els.messages.scrollTop = prevScrollTop + (els.messages.scrollHeight - prevScrollHeight);
  }
}

function renderAssistant(message, messageIndex) {
  const meta = renderAssistantMeta(message);
  const timeline = renderTimeline(message.events || []);
  const thinking = message.thinking
    ? `<div class="thinking${message.finishedAt ? " complete" : " active"}"><div class="thinking-head"><div class="thinking-title">Thought process</div><div class="thinking-subtitle">${
        message.finishedAt ? "Completed" : "Streaming trace"
      }</div></div><div class="thinking-body">${escapeHtml(
        normalizeContentSpacing(message.thinking)
      )}</div></div>`
    : "";
  const answer = message.content ? `<div class="answer">${renderMarkdownLite(normalizeContentSpacing(message.content))}</div>` : "";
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
  if (events.some((event) => typeof event === "object" && event.type)) {
    return renderTaskTimeline(events);
  }
  return `<div class="timeline">${events.map(renderEvent).join("")}</div>`;
}

function renderTaskTimeline(events) {
  const planEvent = events.find((event) => event?.type === "plan");
  if (planEvent?.steps?.length) {
    return renderPlanQueue(planEvent.steps, events);
  }
  const steps = events
    .filter((event) => event?.type === "tool_call" || event?.type === "tool_result" || event?.type === "step_start" || event?.type === "step_done")
    .map((event) => renderThinkingStep(event))
    .filter(Boolean)
    .join("");
  if (!steps) return "";
  return `<div class="timeline"><div class="think-steps">${steps}</div></div>`;
}

function renderPlanQueue(steps, events) {
  const rows = steps
    .map((step, index) => {
      const started = events.some((event) => event?.type === "step_start" && event.index === index);
      const doneEvent = events.find((event) => event?.type === "step_done" && event.index === index);
      const statusClass = doneEvent ? "dot-done" : started ? "dot-running" : "dot-pending";
      const rowClass = doneEvent ? "plan-step step-done-row" : "plan-step";
      const meta = doneEvent
        ? doneEvent.duration_ms
          ? `Done in ${formatDuration(doneEvent.duration_ms)}`
          : "Done"
        : started
          ? "Running..."
          : "";
      const drawerLines = events
        .filter((event) => event?.step === index && (event.type === "tool_call" || event.type === "text"))
        .map((event) => {
          if (event.type === "tool_call") return `• ${toolSummary(event)}`;
          return normalizeContentSpacing(event.content || "");
        })
        .filter(Boolean)
        .join("\n");
      const drawerCount = drawerLines ? drawerLines.split("\n").filter(Boolean).length : 0;
      return `
        <div class="${rowClass}">
          <div class="step-dot ${statusClass}"></div>
          <div class="step-main">
            <div class="step-label">${escapeHtml(step)}</div>
            ${meta ? `<div class="step-meta">${escapeHtml(meta)}</div>` : ""}
            ${
              drawerLines
                ? `<details class="step-drawer-group" ${started && !doneEvent ? "open" : ""}>
                    <summary class="step-drawer-toggle">Step log${drawerCount ? ` · ${drawerCount}` : ""}</summary>
                    <div class="step-drawer">${escapeHtml(drawerLines)}</div>
                  </details>`
                : ""
            }
          </div>
        </div>
      `;
    })
    .join("");
  return `<div class="timeline"><div class="plan-block">${rows}</div></div>`;
}

function renderThinkingStep(event) {
  if (!event || typeof event !== "object") return "";
  const isDone = event.type === "tool_result" || event.type === "step_done";
  const summary =
    event.type === "step_start"
      ? `Step ${Number(event.index || 0) + 1}`
      : event.type === "step_done"
        ? `Step ${Number(event.index || 0) + 1} finished`
        : toolSummary(event);
  if (!summary) return "";
  const meta =
    event.duration_ms && isDone
      ? `<div class="think-step-meta">${escapeHtml(formatDuration(event.duration_ms))}</div>`
      : "";
  return `
    <div class="think-step${isDone ? " done" : ""}">
      <div class="step-dot ${isDone ? "dot-done" : "dot-running"}"></div>
      <div class="think-step-main">
        <div>${escapeHtml(summary)}</div>
        ${meta}
      </div>
    </div>
  `;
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
    renderContextBadge(null);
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
  renderContextBadge(context);
}

function renderWorktree(worktree) {
  state.worktree = worktree || null;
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
            <div class="worktree-stat"><span class="added">${formatChangeValue(file.added, "+")}</span> / <span class="deleted">${formatChangeValue(file.deleted, "-")}</span></div>
          </button>
        `
          )
          .join("")}
      </div>
    </div>
  `;
}

function renderCodeActions(content, messageIndex) {
  const blocks = getActionableCodeBlocks(content);
  if (!blocks.length) return "";
  const compact = blocks.length > 1;
  // Always start collapsed — user opens on demand
  return `
    <div class="code-actions${compact ? " compact" : ""}">
      <details class="code-actions-disclosure">
        <summary class="code-actions-summary">${blocks.length === 1 ? "Code actions" : `${blocks.length} code actions`}</summary>
        <div class="code-actions-list">
      ${blocks
        .map(
          (block, index) => `
            <div class="code-action-card">
              <div class="code-action-head">
                <div class="code-action-title">${block.isPatch ? "Patch" : "Snippet"} ${index + 1}${block.language ? ` • ${escapeHtml(block.language)}` : ""}</div>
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
      </details>
    </div>
  `;
}

function renderContextBadge(context) {
  const contextChars = context ? (context.fileSnippet || "").length + (context.selectionText || "").length : 0;
  const approxTokens = Math.round(contextChars / 4);
  // Use a realistic local-model context window instead of Claude's 258k
  const limit = 32000;
  const pct = Math.max(0, Math.min(100, Math.round((approxTokens / limit) * 100)));
  const active = Boolean(els.includeEditorContext.checked && context?.hasEditor);
  const usedLabel = formatTokenCount(approxTokens);
  const limitLabel = formatTokenCount(limit);

  if (els.contextMeter && els.contextMeterInner) {
    els.contextMeter.style.setProperty("--meter-pct", `${active ? Math.max(pct, 3) : 0}%`);
    els.contextMeter.dataset.active = active ? "true" : "false";
    // Show pct text inside the ring when there is meaningful context
    els.contextMeterInner.textContent = "";
    // Native title tooltip as fallback when custom tooltip is offscreen
    els.contextMeter.title = active
      ? `Context: ~${usedLabel} / ${limitLabel} tokens`
      : "Context window (inactive)";
  }

  if (els.contextTooltipMeta) {
    els.contextTooltipMeta.textContent = active
      ? `~${usedLabel} / ${limitLabel} tokens used`
      : `Context injection disabled`;
  }

  // Show a compact token label next to the meter
  let tokenLabel = document.getElementById("contextTokenLabel");
  if (!tokenLabel) {
    tokenLabel = document.createElement("span");
    tokenLabel.id = "contextTokenLabel";
    tokenLabel.style.cssText = "font-size:10px;opacity:.72;white-space:nowrap;color:var(--vscode-descriptionForeground)";
    els.contextMeter.insertAdjacentElement("afterend", tokenLabel);
  }
  tokenLabel.textContent = active && approxTokens > 0 ? `~${usedLabel}` : "";

  return context;
}

function formatTokenCount(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "0";
  if (number >= 1000000) return `${(number / 1000000).toFixed(1).replace(/\.0$/, "")}m`;
  if (number >= 1000) return `${Math.round(number / 1000)}k`;
  return String(number);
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
  els.modeSelect.value = mode;
  els.modeHint.textContent = MODE_HINTS[mode] || MODE_HINTS.chat;
  const disabled = mode !== "chat";
  els.useRag.disabled = disabled;
  els.useMemory.disabled = disabled;
  renderContextBadge(state.editorContext);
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
    project: els.workspaceName.textContent.trim(),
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
      els.workspaceName.textContent = message.project || "default";
      if (els.workspaceInfo) els.workspaceInfo.textContent = message.project || "default";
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
      renderWorktree(message.data || null);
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
  } else if (event.type === "plan" || event.type === "tool_call" || event.type === "tool_result" || event.type === "step_start" || event.type === "step_done") {
    assistant.events.push(event);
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

function formatChangeValue(value, sign) {
  const number = Number(value);
  if (!Number.isFinite(number)) return `${sign}0`;
  return `${sign}${number}`;
}

els.modeSelect.addEventListener("change", () => setMode(els.modeSelect.value));
els.modePreset.addEventListener("change", () => {
  state.modePreset = els.modePreset.value;
});

[els.includeEditorContext, els.includeSelection, els.includeDiagnostics].forEach((input) => {
  input.addEventListener("change", () => renderContextBadge(state.editorContext));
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
    project: els.workspaceName.textContent.trim(),
    workspacePath: els.indexWorkspace.dataset.workspacePath || "",
  });
});

els.refreshContext.addEventListener("click", () => {
  vscode.postMessage({ type: "requestEditorContext" });
});

els.refreshWorktree.addEventListener("click", () => {
  vscode.postMessage({ type: "requestWorktree", baseUrl: els.baseUrl.value.trim() });
});

els.insertFile.addEventListener("click", () => vscode.postMessage({ type: "insertContext", part: "file" }));
els.insertSelection.addEventListener("click", () => vscode.postMessage({ type: "insertContext", part: "selection" }));
els.insertDiagnostics.addEventListener("click", () => vscode.postMessage({ type: "insertContext", part: "diagnostics" }));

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

els.patchPreviewFiles.addEventListener("click", (event) => {
  const button = event.target.closest("[data-preview-path]");
  if (!button || !state.patchPreview?.sourcePatch) return;
  vscode.postMessage({
    type: "openPatchDiff",
    path: button.dataset.previewPath,
    content: state.patchPreview.sourcePatch,
  });
});

els.messages.addEventListener("click", (event) => {
  const target = event.target.closest("[data-open-path]");
  if (!target) return;
  vscode.postMessage({
    type: "openWorkspaceFile",
    path: target.dataset.openPath,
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

els.openSettings.addEventListener("click", () => {
  els.settingsModal.classList.remove("hidden");
});

els.closeSettings.addEventListener("click", () => {
  els.settingsModal.classList.add("hidden");
});

els.settingsModal.addEventListener("click", (event) => {
  if (event.target === els.settingsModal) {
    els.settingsModal.classList.add("hidden");
  }
});

els.patchPreviewModal.addEventListener("click", (event) => {
  if (event.target === els.patchPreviewModal) {
    state.patchPreview = null;
    renderPatchPreview(null);
  }
});

els.contextMeter.addEventListener("mouseenter", () => {
  els.contextTooltip.classList.remove("hidden");
});

els.contextMeter.addEventListener("mouseleave", () => {
  els.contextTooltip.classList.add("hidden");
});

function extractCodeBlocks(value) {
  const blocks = [];
  const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let match;
  while ((match = regex.exec(String(value || "")))) {
    const code = match[2] || "";
    blocks.push({
      language: match[1] || "",
      code,
      lineCount: code.split("\n").filter((line) => line.trim()).length,
      isPatch: /^(diff|patch)$/i.test(match[1] || "") || /^diff --git /m.test(code) || /^--- .*?\n\+\+\+ /m.test(code),
    });
  }
  return blocks;
}

function getActionableCodeBlocks(value) {
  const blocks = extractCodeBlocks(value);
  const codeLanguages = new Set(["js", "jsx", "ts", "tsx", "python", "py", "json", "yaml", "yml", "toml", "sh", "bash", "sql", "html", "css"]);
  return blocks.filter((block) => {
    if (block.isPatch) return true;
    // Raise thresholds so brief examples don't produce action cards
    if (!block.code || block.code.trim().length < 120) return false;
    if (block.lineCount < 6) return false;
    if (!block.language) return block.lineCount >= 12;
    return codeLanguages.has(block.language.toLowerCase());
  });
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMarkdownLite(value) {
  const source = normalizeContentSpacing(value);
  const codeBlocks = [];
  let html = escapeHtml(source).replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const token = `__CODE_BLOCK_${codeBlocks.length}__`;
    codeBlocks.push(`<pre><code${lang ? ` data-lang="${lang}"` : ""}>${code}</code></pre>`);
    return token;
  });

  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html
    .split(/\n{2,}/)
    .map((block) => {
      const trimmed = block.trim();
      if (!trimmed) return "";
      if (/^(- |\* |\d+\. )/m.test(trimmed)) {
        return `<div class="md-block">${trimmed.replace(/\n/g, "<br>")}</div>`;
      }
      return `<p>${trimmed.replace(/\n/g, "<br>")}</p>`;
    })
    .filter(Boolean)
    .join("");

  codeBlocks.forEach((block, index) => {
    html = html.replace(`__CODE_BLOCK_${index}__`, block);
  });
  return html;
}

function normalizeContentSpacing(value) {
  return String(value || "")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function toolSummary(event) {
  return event?.summary || event?.name || "处理中";
}

vscode.postMessage({ type: "ready" });

window.setInterval(() => {
  if (state.messages.some((message) => message.role === "assistant" && message.startedAt && !message.finishedAt)) {
    renderMessages();
  }
}, 1000);
