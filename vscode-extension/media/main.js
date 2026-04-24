const vscode = acquireVsCodeApi();

const state = {
  mode: "agent",
  modePreset: "default",
  permissions: "default",
  messages: [],
  assistantBuffer: "",
  thinkingBuffer: "",
  editorContext: null,
  worktree: null,
  activeRequestId: null,
  pendingWorktreeRequestId: null,
  patchPreview: null,
  streaming: false,
  attachedImages: [], // [{ name, dataUrl, mimeType }]
  workspacePath: "",
  sessions: [],
  currentSessionId: null,
  projectHealth: null,
  sessionFileChanges: [], // task-level accumulated file changes across all turns
  activeTaskId: null,    // AG-5: current server-side task_id for cancel
  taskGitSha: null,      // ED-5: git HEAD at task start for rollback
  pendingApproval: null, // SEC-5: {request_id, tool, summary, args}
  showDebugOverlay: false,
  isV1Bridge: false,    // true when server sends V1 QueryEvents
};

const els = {
  baseUrl: document.getElementById("baseUrl"),
  workspaceName: document.getElementById("workspaceName"),
  workspaceInfo: document.getElementById("workspaceInfo"),
  workspaceRoot: document.getElementById("workspaceRoot"),
  workspaceSource: document.getElementById("workspaceSource"),
  topbarDebug: document.getElementById("topbarDebug"),
  model: document.getElementById("model"),
  contextMeter: document.getElementById("contextMeter"),
  contextMeterInner: document.getElementById("contextMeterInner"),
  contextTooltip: document.getElementById("contextTooltip"),
  contextTooltipMeta: document.getElementById("contextTooltipMeta"),
  contextChips: document.getElementById("contextChips"),
  // Hidden native selects (state holders)
  modeSelect: document.getElementById("modeSelect"),
  modePreset: document.getElementById("modePreset"),
  modeHint: document.getElementById("modeHint"),
  // Pill dropdown triggers + labels
  modeTrigger: document.getElementById("modeTrigger"),
  modePillLabel: document.getElementById("modePillLabel"),
  modeMenu: document.getElementById("modeMenu"),
  modelTrigger: document.getElementById("modelTrigger"),
  modelPillLabel: document.getElementById("modelPillLabel"),
  modelMenu: document.getElementById("modelMenu"),
  presetTrigger: document.getElementById("presetTrigger"),
  presetPillLabel: document.getElementById("presetPillLabel"),
  presetMenu: document.getElementById("presetMenu"),
  permTrigger: document.getElementById("permTrigger"),
  permLabel: document.getElementById("permLabel"),
  permMenu: document.getElementById("permMenu"),
  settingsPreset: document.getElementById("settingsPreset"),
  settingsPermissions: document.getElementById("settingsPermissions"),
  settingsDebugOverlay: document.getElementById("settingsDebugOverlay"),
  addContextBtn: document.getElementById("addContextBtn"),
  addMenu: document.getElementById("addMenu"),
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
  activityStrip: document.getElementById("activity-strip"),
  changesetPanel: document.getElementById("changeset-panel"),
  rejectPatchPreview: document.getElementById("rejectPatchPreview"),
};

const MODE_HINTS = {
  chat: "Direct answers with optional RAG and memory.",
  agent: "Autonomous tool use for codebase and workspace tasks.",
  plan: "Break tasks into steps first, then execute progressively.",
};

function syncAdvancedControls() {
  if (els.settingsPreset) els.settingsPreset.value = state.modePreset || "default";
  if (els.settingsPermissions) els.settingsPermissions.value = state.permissions || "default";
  if (els.settingsDebugOverlay) els.settingsDebugOverlay.checked = Boolean(state.showDebugOverlay);
}

function syncDebugOverlay() {
  if (!els.topbarDebug) return;
  els.topbarDebug.classList.toggle("hidden", !state.showDebugOverlay);
}

function assistantHasMeaningfulState(message) {
  if (!message || message.role !== "assistant") return false;
  if ((message.content || "").trim()) return true;
  if ((message.thinking || "").trim()) return true;
  if ((message.events || []).length) return true;
  if ((message.fileChanges || []).length) return true;
  if (message.worktreeSnapshot) return true;
  return false;
}

function normalizeAssistantMessages() {
  if (state.streaming || !state.messages.length) return;
  const now = Date.now();
  let changed = false;
  const normalized = [];

  for (const message of state.messages) {
    if (message.role !== "assistant") {
      normalized.push(message);
      continue;
    }

    const meaningful = assistantHasMeaningfulState(message);
    if (!meaningful && !message.finishedAt) {
      changed = true;
      continue;
    }

    if (meaningful && !message.finishedAt) {
      normalized.push({
        ...message,
        finishedAt: now,
        canRetry: message.canRetry ?? true,
      });
      changed = true;
      continue;
    }

    normalized.push(message);
  }

  if (changed) {
    state.messages = normalized;
  }
}

function getLastAssistantMessage() {
  return [...state.messages].reverse().find((message) => message.role === "assistant") || null;
}

function updateModeHint() {
  if (!els.modeHint) return;
  const baseHint = MODE_HINTS[state.mode] || MODE_HINTS.chat;
  const assistant = getLastAssistantMessage();
  if (!state.streaming || !assistant) {
    els.modeHint.textContent = baseHint;
    return;
  }

  if (state.mode === "agent" || state.mode === "plan") {
    const descriptor = describeAssistantState(assistant.events || [], false);
    const subtitle = descriptor?.subtitle ? normalizeContentSpacing(descriptor.subtitle) : "";
    const title = descriptor?.title || "Working";
    els.modeHint.textContent = subtitle ? `${title} · ${subtitle}` : `${title}…`;
    return;
  }

  if (state.thinkingBuffer?.trim()) {
    els.modeHint.textContent = "Thinking…";
    return;
  }

  els.modeHint.textContent = "Working…";
}

// --- Pill dropdown logic ---

const MODE_ICONS = {
  chat: `<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" style="opacity:.8;flex-shrink:0"><path d="M2 2a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h1v2l3-2h7a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1H2Z"/></svg>`,
  agent: `<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" style="opacity:.8;flex-shrink:0"><path d="M2 2h5v5H2zm7 0h5v5h-5zm0 7h5v5h-5zm-7 0h5v5H2z"/></svg>`,
  plan: `<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" style="opacity:.8;flex-shrink:0"><path d="M2 3h12v1.5H2zm0 4h12v1.5H2zm0 4h8v1.5H2z"/></svg>`,
};

function closePillMenus(except) {
  [els.modeMenu, els.modelMenu, els.presetMenu, els.permMenu, els.addMenu].forEach((menu) => {
    if (menu && menu !== except) menu.classList.add("hidden");
  });
}

function togglePillMenu(menu) {
  const wasHidden = menu.classList.contains("hidden");
  closePillMenus();
  if (wasHidden) menu.classList.remove("hidden");
}

function updatePillActive(menu, activeValue, attr) {
  if (!menu) return;
  menu.querySelectorAll(".pill-menu-item").forEach((item) => {
    const match = item.dataset[attr] === activeValue;
    item.classList.toggle("active", match);
    // remove existing check, re-add if active
    item.querySelectorAll(".pill-check").forEach((el) => el.remove());
    if (match) {
      const chk = document.createElement("span");
      chk.className = "pill-check";
      chk.textContent = "✓";
      item.appendChild(chk);
    }
  });
}

function initPillDropdowns() {
  // Mode
  els.modeTrigger?.addEventListener("click", () => togglePillMenu(els.modeMenu));
  els.modeMenu?.addEventListener("click", (e) => {
    const item = e.target.closest("[data-mode]");
    if (!item) return;
    setMode(item.dataset.mode);
    els.modeMenu.classList.add("hidden");
  });

  // Model
  els.modelTrigger?.addEventListener("click", () => togglePillMenu(els.modelMenu));
  els.modelMenu?.addEventListener("click", (e) => {
    const item = e.target.closest("[data-model]");
    if (!item) return;
    const val = item.dataset.model;
    els.model.value = val;
    els.modelPillLabel.textContent = val || "Default";
    updatePillActive(els.modelMenu, val, "model");
    els.modelMenu.classList.add("hidden");
  });

  // Preset/reasoning
  els.presetTrigger?.addEventListener("click", () => togglePillMenu(els.presetMenu));
  els.presetMenu?.addEventListener("click", (e) => {
    const item = e.target.closest("[data-preset]");
    if (!item) return;
    const val = item.dataset.preset;
    state.modePreset = val;
    els.modePreset.value = val;
    const labels = { default: "Default", fast: "Fast", thinking: "Thinking" };
    els.presetPillLabel.textContent = labels[val] || val;
    updatePillActive(els.presetMenu, val, "preset");
    els.presetMenu.classList.add("hidden");
  });
  els.settingsPreset?.addEventListener("change", (e) => {
    const val = e.target.value;
    state.modePreset = val;
    els.modePreset.value = val;
    updatePillActive(els.presetMenu, val, "preset");
    syncAdvancedControls();
  });

  // Permissions
  els.permTrigger?.addEventListener("click", () => togglePillMenu(els.permMenu));
  els.permMenu?.addEventListener("click", (e) => {
    const item = e.target.closest("[data-perm]");
    if (!item) return;
    const val = item.dataset.perm;
    state.permissions = val;
    const labels = { default: "Default", full: "Full access", readonly: "Read only" };
    els.permLabel.textContent = labels[val] || val;
    updatePillActive(els.permMenu, val, "perm");
    els.permMenu.classList.add("hidden");
  });
  els.settingsPermissions?.addEventListener("change", (e) => {
    const val = e.target.value;
    state.permissions = val;
    updatePillActive(els.permMenu, val, "perm");
    syncAdvancedControls();
  });

  // Close on outside click
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".pill-drop")) closePillMenus();
  });

  // Add context / attach — dropdown menu
  els.addContextBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (els.addMenu) togglePillMenu(els.addMenu);
  });
  els.addMenu?.addEventListener("click", (e) => {
    const item = e.target.closest("[data-add]");
    if (!item) return;
    const action = item.dataset.add;
    els.addMenu.classList.add("hidden");
    if (action === "file") {
      vscode.postMessage({ type: "insertContext", part: "file" });
    } else if (action === "selection") {
      vscode.postMessage({ type: "insertContext", part: "selection" });
    } else if (action === "diagnostics") {
      vscode.postMessage({ type: "insertContext", part: "diagnostics" });
    } else if (action === "attachText") {
      vscode.postMessage({ type: "attachFile", imageOnly: false });
    } else if (action === "attachImage") {
      vscode.postMessage({ type: "attachFile", imageOnly: true });
    }
  });

  // Init active states
  updatePillActive(els.presetMenu, "default", "preset");
  updatePillActive(els.permMenu, "default", "perm");
  syncAdvancedControls();
}

// --- Incremental DOM helpers ---

function scrollIfNeeded() {
  const { scrollTop, scrollHeight, clientHeight } = els.messages;
  if (scrollHeight - scrollTop - clientHeight < 80) {
    els.messages.scrollTop = els.messages.scrollHeight;
  }
}

function patchLastAssistantAnswer(html) {
  const msgEls = els.messages.querySelectorAll(".msg.assistant");
  const lastEl = msgEls[msgEls.length - 1];
  if (!lastEl) return false;
  const dotsEl = lastEl.querySelector(".loading-dots");
  if (dotsEl) dotsEl.remove();
  let answerEl = lastEl.querySelector(".answer");
  if (!answerEl) {
    answerEl = document.createElement("div");
    answerEl.className = "answer";
    // Insert after timeline/thinking if they exist, else just append
    const timelineEl = lastEl.querySelector(".timeline");
    const thinkingEl = lastEl.querySelector(".thinking");
    const after = thinkingEl || timelineEl;
    if (after) after.insertAdjacentElement("afterend", answerEl);
    else lastEl.appendChild(answerEl);
  }
  answerEl.innerHTML = html;
  if (state.streaming) {
    const cur = document.createElement("span");
    cur.className = "streaming-cursor";
    answerEl.appendChild(cur);
  }
  return true;
}

function patchLastAssistantThinking(content) {
  const msgEls = els.messages.querySelectorAll(".msg.assistant");
  const lastEl = msgEls[msgEls.length - 1];
  if (!lastEl) return false;
  const bodyEl = lastEl.querySelector(".thinking-body");
  if (!bodyEl) return false;
  bodyEl.textContent = normalizeContentSpacing(content);
  updateModeHint();
  return true;
}

// --- Send / Stop button ---

function updateSendButton() {
  if (state.streaming) {
    els.send.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><rect x="3" y="3" width="10" height="10" rx="2"/></svg>`;
    els.send.title = "Stop";
    els.send.setAttribute("aria-label", "Stop");
    els.send.classList.add("stop-active");
  } else {
    els.send.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><path d="M14.7 1.3a.75.75 0 0 0-.8-.16l-11 4.5a.75.75 0 0 0 .06 1.41l4.22 1.27 1.27 4.22a.75.75 0 0 0 1.4.05l4.7-10.5a.75.75 0 0 0-.15-.79ZM8.5 11.05 7.63 8.2a.75.75 0 0 0-.5-.5L4.28 6.83l8.1-3.32-3.88 7.54Z"/></svg>`;
    els.send.title = "Send";
    els.send.setAttribute("aria-label", "Send");
    els.send.classList.remove("stop-active");
  }
}

// --- Context chips (visible chips above composer) ---

function renderContextChips() {
  if (!els.contextChips) return;
  const ctx = state.editorContext;
  const chips = [];

  if (ctx?.hasEditor) {
    const label = ctx.relativePath || ctx.fileName || "file";
    const name = label.split("/").pop() || label;
    const active = els.includeEditorContext.checked;
    chips.push(
      `<button class="ctx-chip${active ? "" : " ctx-chip-off"}" data-toggle="includeEditorContext" data-open-file="${escapeHtml(ctx.fileName || "")}" title="${escapeHtml(label)}">` +
        `<svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2h6l4 4v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm5 1v3.5h3.5L9 3Z"/></svg>` +
        `<span>${escapeHtml(name)}</span>` +
        `</button>`
    );
  }

  if (ctx?.selectionText) {
    const lines = (ctx.selectionText.match(/\n/g) || []).length + 1;
    const active = els.includeSelection.checked;
    chips.push(
      `<button class="ctx-chip${active ? "" : " ctx-chip-off"}" data-toggle="includeSelection" title="Selected ${lines} line${lines === 1 ? "" : "s"}">` +
        `<svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><path d="M2 4h12v2H2zm0 4h8v2H2zm0 4h6v2H2z"/></svg>` +
        `<span>Selection (${lines}L)</span>` +
        `</button>`
    );
  }

  if (ctx?.diagnostics?.length) {
    const count = ctx.diagnostics.length;
    const active = els.includeDiagnostics.checked;
    chips.push(
      `<button class="ctx-chip${active ? " ctx-chip-warn" : " ctx-chip-off"}" data-toggle="includeDiagnostics" title="${count} diagnostic${count === 1 ? "" : "s"}">` +
        `<svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><path d="M8.22 1.1a.75.75 0 0 0-1.44 0L.35 13.4A.75.75 0 0 0 1 14.5h14a.75.75 0 0 0 .65-1.1L8.22 1.1ZM8 5.5v4h-.5l-.5.5v.5h2v-.5l-.5-.5H8V5.5H8Zm0 6.5a.75.75 0 1 1 0 1.5A.75.75 0 0 1 8 12Z"/></svg>` +
        `<span>${count} issue${count === 1 ? "" : "s"}</span>` +
        `</button>`
    );
  }

  // Attached image chips (always active, × to remove)
  state.attachedImages.forEach((img, idx) => {
    chips.push(
      `<button class="ctx-chip" data-img-idx="${idx}" title="${escapeHtml(img.name)}">` +
        `<img src="${img.dataUrl}" style="width:14px;height:14px;object-fit:cover;border-radius:2px;flex-shrink:0">` +
        `<span>${escapeHtml(img.name)}</span>` +
        `<span class="ctx-chip-x">×</span>` +
        `</button>`
    );
  });

  // Always show chips if there's an editor context
  const hasAny = ctx?.hasEditor || ctx?.selectionText || ctx?.diagnostics?.length || state.attachedImages.length;
  els.contextChips.innerHTML = chips.join("");
  els.contextChips.style.display = hasAny ? "flex" : "none";
}

// --- Full rebuild (preserves <details> open state) ---

function renderMessages() {
  normalizeAssistantMessages();
  const { scrollTop, scrollHeight, clientHeight } = els.messages;
  const wasNearBottom = scrollHeight - scrollTop - clientHeight < 80;
  const prevScrollTop = scrollTop;
  const prevScrollHeight = scrollHeight;

  // Save which <details> are open by position
  const openIdx = new Set();
  els.messages.querySelectorAll("details").forEach((el, idx) => {
    if (el.open) openIdx.add(idx);
  });

  els.messages.innerHTML = state.messages
    .map((message, index) => {
      if (message.role === "system") {
        return `<div class="msg system">${renderMarkdown(message.content)}</div>`;
      }
      if (message.role === "user") {
        return `<div class="msg user">${renderMarkdown(message.content)}</div>`;
      }
      return `<div class="msg assistant" data-message-index="${index}">${renderAssistant(message, index)}</div>`;
    })
    .join("");

  // Restore open states
  if (openIdx.size) {
    els.messages.querySelectorAll("details").forEach((el, idx) => {
      if (openIdx.has(idx)) el.open = true;
    });
  }

  if (wasNearBottom) {
    els.messages.scrollTop = els.messages.scrollHeight;
  } else {
    els.messages.scrollTop = prevScrollTop + (els.messages.scrollHeight - prevScrollHeight);
  }
}

function renderAssistant(message, messageIndex) {
  const meta = renderAssistantMeta(message);
  const events = message.events || [];

  if (!message.finishedAt) {
    // ── Active layout ─────────────────────────────────────────────────────────
    // Completed steps stay at top (compact); answer streams in the middle;
    // the currently-running step bar stays pinned at the bottom so the user
    // always sees what's happening next to the latest content.
    const doneSteps = renderDoneSteps(events);
    const thinking = renderThinkingStatus(message, events, false);
    const answer = message.content
      ? `<div class="answer">${renderMarkdown(normalizeContentSpacing(message.content))}<span class="streaming-cursor"></span></div>`
      : "";
    const activeBar = renderActiveStatusBar(events);
    return `${meta}${doneSteps}${thinking}${answer}${activeBar}`;
  }

  // ── Completed layout ───────────────────────────────────────────────────────
  const timeline = renderTimeline(events);
  const thinking = renderThinkingStatus(message, events, true);
  const answer = message.content
    ? `<div class="answer">${renderMarkdown(normalizeContentSpacing(message.content))}</div>`
    : "";
  const reviewChanges = renderReviewChanges(message, messageIndex);
  const retryBtn =
    message.canRetry && !state.streaming
      ? `<div class="retry-row"><button class="inline-action retry-btn" data-action="retry">Retry</button></div>`
      : "";
  return `${meta}${timeline}${thinking}${answer}${reviewChanges}${retryBtn}`;
}

function updateApprovalCard() {
  if (!els.activityStrip) return;
  const ap = state.pendingApproval;
  if (!ap) {
    // Clear any approval card from the strip (updateActivityStrip will redraw)
    updateActivityStrip();
    return;
  }
  // Show approval card in place of activity strip
  els.activityStrip.classList.remove("hidden");
  const argsText = Object.entries(ap.args || {})
    .filter(([k]) => k !== "content") // skip file contents — too long
    .map(([k, v]) => `${k}: ${String(v).slice(0, 80)}`)
    .join("  ·  ");
  els.activityStrip.innerHTML = `
    <div class="approval-card">
      <div class="approval-left">
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" style="color:#d29922;flex-shrink:0"><path d="M8 1.5L1.5 13h13L8 1.5Z"/><path d="M8 6v4M8 11.5v.5"/></svg>
        <span class="approval-tool">${escapeHtml(ap.tool)}</span>
        <span class="approval-summary">${escapeHtml(ap.summary || argsText)}</span>
      </div>
      <div class="approval-actions">
        <button class="approval-deny" data-req="${escapeHtml(ap.request_id)}">Deny</button>
        <button class="approval-allow" data-req="${escapeHtml(ap.request_id)}">Allow</button>
      </div>
    </div>`;
}

function updateChangesetPanel() {
  if (!els.changesetPanel) return;
  const changes = state.sessionFileChanges;
  if (!changes.length) {
    els.changesetPanel.classList.add("hidden");
    els.changesetPanel.innerHTML = "";
    return;
  }
  const totalAdded = changes.reduce((n, fc) =>
    n + (fc.diff || "").split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).length, 0);
  const totalRemoved = changes.reduce((n, fc) =>
    n + (fc.diff || "").split("\n").filter((l) => l.startsWith("-") && !l.startsWith("---")).length, 0);

  const rows = changes.map((fc) => {
    const added = (fc.diff || "").split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).length;
    const removed = (fc.diff || "").split("\n").filter((l) => l.startsWith("-") && !l.startsWith("---")).length;
    const fname = (fc.path || "").split("/").pop() || fc.path;
    return `<div class="cs-row">
      <button class="cs-file-btn" data-open-path="${escapeHtml(fc.path || "")}" title="${escapeHtml(fc.path || "")}">
        <svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor" style="opacity:.6;flex-shrink:0"><path d="M4 2h6l4 4v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm5 1v3.5h3.5L9 3Z"/></svg>
        <span class="cs-fname">${escapeHtml(fname)}</span>
        <span class="cs-fpath">${escapeHtml(fc.path || "")}</span>
      </button>
      <div class="cs-stats">
        ${added ? `<span class="cs-add">+${added}</span>` : ""}
        ${removed ? `<span class="cs-rem">-${removed}</span>` : ""}
      </div>
      <button class="cs-diff-btn" data-diff-path="${escapeHtml(fc.path || "")}" title="View diff">diff</button>
      <button class="cs-reject-btn" data-reject-path="${escapeHtml(fc.path || "")}" title="Revert this file">↩</button>
    </div>`;
  }).join("");

  els.changesetPanel.classList.remove("hidden");
  els.changesetPanel.innerHTML = `
    <div class="cs-head">
      <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" style="opacity:.7;flex-shrink:0"><path d="M11.013 1.427a1.75 1.75 0 0 1 2.474 0l1.086 1.086a1.75 1.75 0 0 1 0 2.474l-8.61 8.61c-.21.21-.47.364-.756.445l-3.251.93a.75.75 0 0 1-.927-.928l.929-3.25c.081-.286.235-.547.445-.758l8.61-8.61Zm1.414 1.06a.25.25 0 0 0-.354 0L10.811 3.75l1.439 1.44 1.263-1.263a.25.25 0 0 0 0-.354l-1.086-1.086ZM11.189 6.25 9.75 4.81l-6.286 6.287a.25.25 0 0 0-.064.108l-.558 1.953 1.953-.558a.249.249 0 0 0 .108-.064l6.286-6.286Z"/></svg>
      <span class="cs-title">${changes.length} file${changes.length === 1 ? "" : "s"} changed</span>
      <span class="cs-summary">${totalAdded ? `<span class="cs-add">+${totalAdded}</span>` : ""}${totalRemoved ? `<span class="cs-rem"> -${totalRemoved}</span>` : ""}</span>
      <span class="fc-action-label">Review changes</span>
      <div class="cs-actions">
        <button class="cs-accept-all" title="Accept all changes (keep files as written)">Accept all</button>
        <button class="cs-reject-all" title="Revert all changes via git">Revert all</button>
      </div>
    </div>
    <div class="cs-list">${rows}</div>`;
}

function updateActivityStrip() {
  if (!els.activityStrip) return;
  if (!state.streaming) {
    els.activityStrip.classList.add("hidden");
    els.activityStrip.innerHTML = "";
    return;
  }
  const assistant = getLastAssistantMessage();
  const events = assistant?.events || [];
  const label = describeAssistantState(events, false);
  els.activityStrip.classList.remove("hidden");
  els.activityStrip.innerHTML = `
    <div class="activity-strip-inner">
      <div class="activity-strip-bars" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
      <span class="activity-strip-title">${escapeHtml(label.title)}</span>
      <span class="activity-strip-sep">·</span>
      <span class="activity-strip-sub">${escapeHtml(label.subtitle)}</span>
    </div>`;
}

function getLatestTaskState(events) {
  return [...(events || [])].reverse().find((event) => event?.type === "task_state") || null;
}

function renderThinkingStatus(message, events, complete) {
  const hasThinkingText = Boolean((message.thinking || "").trim());
  const latestTaskState = getLatestTaskState(events);
  const activityEntries = getAgentActivityEntries(events);
  const auditEntries = getAuditEntries(events);
  if (!complete) {
    // Activity shown in bottom strip — no inline block while streaming
    return "";
  }

  if (!hasThinkingText && !activityEntries.length && !auditEntries.length) return "";

  const metaParts = [latestTaskState?.title || "Completed"];
  if (activityEntries.length) {
    metaParts.push(`${activityEntries.length} action${activityEntries.length === 1 ? "" : "s"}`);
  }
  const thinkingBody = hasThinkingText
    ? `<div class="thinking-body">${escapeHtml(normalizeContentSpacing(message.thinking))}</div>`
    : "";
  const activityLog = activityEntries.length
    ? renderAgentActivityLog(activityEntries)
    : "";
  const auditLog = state.showDebugOverlay && auditEntries.length
    ? renderAuditLog(auditEntries)
    : "";

  return `<details class="thinking thinking-disclosure complete">
    <summary class="thinking-disclosure-toggle">
      <span class="thinking-status-icon done"></span>
      <span class="thinking-disclosure-title">Thought process</span>
      <span class="thinking-disclosure-meta">${escapeHtml(metaParts.join(" · "))}</span>
    </summary>
    ${thinkingBody}
    ${activityLog}
    ${auditLog}
  </details>`;
}

const TASK_STATE_LABELS = {
  pending: "Starting",
  classifying: "Analyzing",
  planning: "Planning",
  inspecting: "Inspecting",
  acting: "Working",
  editing: "Editing",
  waiting_approval: "Waiting for approval",
  reviewing: "Reviewing changes",
  completed: "Completed",
  cancelled: "Cancelled",
  failed: "Failed",
};

function describeAssistantState(events, complete) {
  const latestTaskState = getLatestTaskState(events);
  const lastToolCall = [...events].reverse().find((event) => event?.type === "tool_call");
  const runningStep = [...events].reverse().find((event) => event?.type === "step_start");
  if (complete) {
    const completedLabel = latestTaskState?.title || latestTaskState?.state || "Completed";
    return { title: "Thought process", subtitle: completedLabel };
  }
  if (latestTaskState) {
    // Support both old format (.title/.detail) and V1 format (.state/.summary)
    const title = latestTaskState.title || TASK_STATE_LABELS[latestTaskState.state] || "Working";
    const subtitle = latestTaskState.detail || latestTaskState.summary || "Preparing the next action";
    return { title, subtitle };
  }
  if (lastToolCall?.summary) {
    return {
      title: "Working",
      subtitle: lastToolCall.summary,
    };
  }
  if (runningStep?.description) {
    return {
      title: "Planning",
      subtitle: runningStep.description,
    };
  }
  return {
    title: "Thinking",
    subtitle: "Preparing the next action",
  };
}

// Renders only the completed/pending steps — the running step is excluded
// so it can be shown at the bottom of the message instead.
function renderDoneSteps(events) {
  const planEvent = events.find((e) => e?.type === "plan");

  if (!planEvent?.steps?.length) {
    return "";
  }

  const rows = planEvent.steps
    .map((step, index) => {
      const started = events.some((e) => e?.type === "step_start" && e.index === index);
      const doneEvent = events.find((e) => e?.type === "step_done" && e.index === index);
      if (started && !doneEvent) return ""; // running — shown at bottom

      const statusClass = doneEvent ? "dot-done" : "dot-pending";
      const rowClass = doneEvent ? "plan-step step-done-row" : "plan-step";
      const metaText = doneEvent
        ? doneEvent.duration_ms ? `Done in ${formatDuration(doneEvent.duration_ms)}` : "Done"
        : "";
      const logEntries = events
        .filter((e) => e?.step === index && (e.type === "tool_call" || e.type === "text"))
        .map((e) => (e.type === "tool_call" ? `• ${toolSummary(e)}` : normalizeContentSpacing(e.content || "")))
        .filter(Boolean);
      const doneLog =
        doneEvent && logEntries.length
          ? `<details class="step-drawer-group"><summary class="step-drawer-toggle">Step log · ${logEntries.length}</summary><div class="step-drawer">${escapeHtml(logEntries.join("\n"))}</div></details>`
          : "";

      return `<div class="${rowClass}"><div class="step-dot ${statusClass}"></div><div class="step-main"><div class="step-label">${escapeHtml(step)}</div>${metaText ? `<div class="step-meta">${escapeHtml(metaText)}</div>` : ""}${doneLog}</div></div>`;
    })
    .filter(Boolean)
    .join("");

  if (!rows) return "";
  return `<div class="timeline"><div class="plan-block">${rows}</div></div>`;
}

// The active-status bar — pinned to the bottom of the message while streaming.
// Shows the currently running step + its last 3 log lines.
function renderActiveStatusBar(events) {
  const planEvent = events.find((e) => e?.type === "plan");

  if (planEvent?.steps?.length) {
    let runningIdx = -1;
    for (let i = 0; i < planEvent.steps.length; i++) {
      const started = events.some((e) => e?.type === "step_start" && e.index === i);
      const done = events.some((e) => e?.type === "step_done" && e.index === i);
      if (started && !done) { runningIdx = i; break; }
    }
    if (runningIdx < 0) return "";

    const step = planEvent.steps[runningIdx];
    const stepNum = runningIdx + 1;
    const total = planEvent.steps.length;
    const logEntries = events
      .filter((e) => e?.step === runningIdx && (e.type === "tool_call" || e.type === "text"))
      .map((e) => (e.type === "tool_call" ? `• ${toolSummary(e)}` : normalizeContentSpacing(e.content || "")))
      .filter(Boolean);
    const tail = logEntries.slice(-3);
    const hidden = logEntries.length - tail.length;

    return `<div class="active-status-bar">
      <div class="active-status-head">
        <div class="step-dot dot-running"></div>
        <span class="active-status-label">${escapeHtml(step)}</span>
        <span class="active-status-badge">${stepNum}/${total}</span>
      </div>
      ${tail.length ? `<div class="active-status-log">${hidden > 0 ? `<div class="live-log-more">+${hidden} earlier</div>` : ""}${tail.map((l) => `<div class="live-log-line">${escapeHtml(l)}</div>`).join("")}</div>` : ""}
    </div>`;
  }

  return "";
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
  return "";
}

function getAgentActivityEntries(events) {
  const planEvent = events.find((event) => event?.type === "plan");
  if (planEvent?.steps?.length) return [];
  const resultsById = new Map(
    events
      .filter((event) => event?.type === "tool_result")
      .map((event) => [event.id, event])
  );
  return events
    .filter((event) => event?.type === "tool_call")
    .map((event) => {
      const result = resultsById.get(event.id);
      return {
        summary: toolSummary(event),
        duration: result?.duration_ms ? formatDuration(result.duration_ms) : "",
      };
    })
    .filter((entry) => entry.summary);
}

function getAuditEntries(events) {
  return (events || [])
    .filter((event) => event?.type === "audit_log")
    .map((event) => ({
      kind: event.kind || "tool",
      tool: event.tool || "",
      sourceType: event.source_type || "",
      duration: event.duration_ms ? formatDuration(event.duration_ms) : "",
      preview: normalizeContentSpacing(event.result_preview || ""),
    }));
}

function renderAgentActivityLog(entries) {
  const maxVisible = 8;
  const visible = entries.slice(-maxVisible);
  const hidden = entries.length - visible.length;
  return `<div class="thinking-activity">
    <div class="thinking-activity-label">Activity</div>
    <div class="think-steps activity-steps">
      ${hidden > 0 ? `<div class="thinking-activity-more">+${hidden} earlier actions</div>` : ""}
      ${visible.map((entry) => `<div class="think-step done compact"><span class="thinking-status-icon done mini"></span><span class="think-step-text">${escapeHtml(entry.summary)}</span>${entry.duration ? `<span class="think-step-duration">${escapeHtml(entry.duration)}</span>` : ""}</div>`).join("")}
    </div>
  </div>`;
}

function renderAuditLog(entries) {
  if (!entries.length) return "";
  return `<details class="thinking-activity audit-disclosure">
    <summary class="step-drawer-toggle">Debug trace · ${entries.length}</summary>
    <div class="think-steps activity-steps">
      ${entries
        .map(
          (entry) => `<div class="think-step done compact">
            <span class="thinking-status-icon done mini"></span>
            <span class="think-step-text">${escapeHtml(entry.tool || entry.kind)}</span>
            <span class="think-step-duration">${escapeHtml([entry.sourceType, entry.duration].filter(Boolean).join(" · "))}</span>
            ${entry.preview ? `<div class="think-step-meta">${escapeHtml(entry.preview)}</div>` : ""}
          </div>`
        )
        .join("")}
    </div>
  </details>`;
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
      const logEntries = events
        .filter((event) => event?.step === index && (event.type === "tool_call" || event.type === "text"))
        .map((event) => (event.type === "tool_call" ? `• ${toolSummary(event)}` : normalizeContentSpacing(event.content || "")))
        .filter(Boolean);
      const totalCount = logEntries.length;

      // While running: show only last 3 lines inline (no drawer, no growing list)
      const liveLog =
        started && !doneEvent && logEntries.length > 0
          ? (() => {
              const tail = logEntries.slice(-3);
              const hidden = totalCount - tail.length;
              const lines = tail.map((l) => `<div class="live-log-line">${escapeHtml(l)}</div>`).join("");
              const more = hidden > 0 ? `<div class="live-log-more">+${hidden} earlier</div>` : "";
              return `<div class="step-live-log">${more}${lines}</div>`;
            })()
          : "";

      // After done: collapsed drawer with full log
      const doneLog =
        doneEvent && logEntries.length > 0
          ? `<details class="step-drawer-group">
              <summary class="step-drawer-toggle">Step log · ${totalCount}</summary>
              <div class="step-drawer">${escapeHtml(logEntries.join("\n"))}</div>
            </details>`
          : "";

      return `
        <div class="${rowClass}">
          <div class="step-dot ${statusClass}"></div>
          <div class="step-main">
            <div class="step-label">${escapeHtml(step)}</div>
            ${meta ? `<div class="step-meta">${escapeHtml(meta)}</div>` : ""}
            ${liveLog}
            ${doneLog}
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
  const detailHtml = event.detail ? `<div class="event-detail">${renderMarkdown(event.detail)}</div>` : "";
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
    renderContextChips();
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
  renderContextChips();
}

function renderWorktree(worktree) {
  state.worktree = worktree || null;
}

function renderMessageWorktree(worktree) {
  if (!worktree || !worktree.files?.length) return "";
  const files = worktree.files.slice(0, 6);
  const changedCount = Number(worktree.files?.length || files.length || 0);
  const totalAdded = (worktree.files || []).reduce((sum, file) => sum + Math.max(0, Number(file.added) || 0), 0);
  const totalDeleted = (worktree.files || []).reduce((sum, file) => sum + Math.max(0, Number(file.deleted) || 0), 0);
  return `
    <details class="message-worktree">
      <summary class="message-worktree-head">
        <div class="message-worktree-title">${changedCount} file changed${changedCount === 1 ? "" : "d"} <span class="message-worktree-stats"><span class="added">${formatChangeValue(totalAdded, "+")}</span> <span class="deleted">${formatChangeValue(totalDeleted, "-")}</span></span></div>
        <div class="message-worktree-link">Review changes</div>
      </summary>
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
        ${changedCount > files.length ? `<div class="worktree-more">+${changedCount - files.length} more files</div>` : ""}
      </div>
    </details>
  `;
}

function diffStats(diff) {
  const lines = String(diff || "").split("\n");
  return {
    added: lines.filter((line) => line.startsWith("+") && !line.startsWith("+++")).length,
    removed: lines.filter((line) => line.startsWith("-") && !line.startsWith("---")).length,
  };
}

function renderReviewChanges(message, messageIndex) {
  const fileChanges = message.fileChanges || [];
  const worktree = message.worktreeSnapshot || null;
  const blocks = getActionableCodeBlocks(message.content || "");
  const hasEditor = Boolean(state.editorContext?.hasEditor);
  const patches = blocks.filter((block) => block.isPatch);
  const snippets = hasEditor ? blocks.filter((block) => !block.isPatch) : [];
  const hasWorktree = Boolean(worktree?.files?.length);
  if (!fileChanges.length && !patches.length && !snippets.length && !hasWorktree) return "";

  const fileRows = fileChanges
    .map((fc) => {
      const stats = diffStats(fc.diff);
      const fname = (fc.path || "").split("/").pop() || fc.path;
      return `
        <div class="file-change-row">
          <button class="file-change-open" data-open-path="${escapeHtml(fc.path || "")}" title="Open file">
            <span class="file-change-name">${escapeHtml(fname)}</span>
            <span class="file-change-path">${escapeHtml(fc.path || "")}</span>
          </button>
          <div class="file-change-stats">
            ${stats.added ? `<span class="fc-added">+${stats.added}</span>` : ""}
            ${stats.removed ? `<span class="fc-removed">-${stats.removed}</span>` : ""}
          </div>
          <button class="file-change-diff-btn" data-diff-path="${escapeHtml(fc.path || "")}" title="Show diff">diff</button>
        </div>`;
    })
    .join("");

  const patchRows = patches
    .map((block, patchIndex) => {
      const blockIndex = blocks.indexOf(block);
      return `
        <div class="review-change-row review-change-action">
          <div class="review-change-copy">
            <div class="review-change-title">Patch ${patches.length > 1 ? patchIndex + 1 : "ready"}</div>
            <div class="review-change-subtle">${block.language ? escapeHtml(block.language) : "Unified diff"}</div>
          </div>
          <div class="review-change-buttons">
            <button class="inline-action subtle" data-action="preview-unified-diff" data-message="${messageIndex}" data-block="${blockIndex}">Review</button>
            <button class="inline-action primary" data-action="apply-unified-diff" data-message="${messageIndex}" data-block="${blockIndex}">Apply</button>
          </div>
        </div>`;
    })
    .join("");

  const snippetRows = snippets
    .map((block, index) => `
      <div class="review-change-row review-change-action">
        <div class="review-change-copy">
          <div class="review-change-title">Snippet ${index + 1}</div>
          <div class="review-change-subtle">${block.language ? escapeHtml(block.language) : "Code edit"}</div>
        </div>
        <div class="review-change-buttons">
          <button class="inline-action subtle" data-action="replace-selection" data-message="${messageIndex}" data-block="${blocks.indexOf(block)}">Replace</button>
          <button class="inline-action subtle" data-action="insert-cursor" data-message="${messageIndex}" data-block="${blocks.indexOf(block)}">Insert</button>
        </div>
      </div>
    `)
    .join("");

  const worktreeRows = hasWorktree
    ? worktree.files.slice(0, 6).map((file) => `
        <button class="worktree-row clickable" data-open-path="${escapeHtml(file.path || "")}">
          <div class="worktree-path">${escapeHtml(file.path || "")}</div>
          <div class="worktree-badge">${escapeHtml(file.status || "")}</div>
          <div class="worktree-stat"><span class="added">${formatChangeValue(file.added, "+")}</span> / <span class="deleted">${formatChangeValue(file.deleted, "-")}</span></div>
        </button>
      `).join("")
    : "";

  const fileStatTotal = fileChanges.reduce((sum, fc) => sum + diffStats(fc.diff).added, 0);
  const fileRemovedTotal = fileChanges.reduce((sum, fc) => sum + diffStats(fc.diff).removed, 0);
  const worktreeAdded = (worktree?.files || []).reduce((sum, file) => sum + Math.max(0, Number(file.added) || 0), 0);
  const worktreeRemoved = (worktree?.files || []).reduce((sum, file) => sum + Math.max(0, Number(file.deleted) || 0), 0);
  const totalAdded = fileChanges.length ? fileStatTotal : worktreeAdded;
  const totalRemoved = fileChanges.length ? fileRemovedTotal : worktreeRemoved;
  const headlineParts = [];
  if (fileChanges.length) headlineParts.push(`${fileChanges.length} file${fileChanges.length === 1 ? "" : "s"} changed`);
  else if (hasWorktree) headlineParts.push(`${worktree.files.length} file${worktree.files.length === 1 ? "" : "s"} changed`);
  if (patches.length) headlineParts.push(`${patches.length} patch${patches.length === 1 ? "" : "es"} ready`);
  if (snippets.length) headlineParts.push(`${snippets.length} edit${snippets.length === 1 ? "" : "s"} ready`);

  return `
    <details class="review-changes-card"${fileChanges.length || patches.length ? " open" : ""}>
      <summary class="file-changes-head">
        <span class="fc-icon">✎</span>
        <span class="fc-title">${escapeHtml(headlineParts.join(" · ") || "Changes ready")}</span>
        <span class="review-changes-stats">${totalAdded || totalRemoved ? `<span class="fc-added">${formatChangeValue(totalAdded, "+")}</span> <span class="fc-removed">${formatChangeValue(totalRemoved, "-")}</span>` : ""}</span>
        <span class="fc-action-label">Review changes</span>
      </summary>
      ${fileRows ? `<div class="file-changes-list">${fileRows}</div>` : ""}
      ${patchRows ? `<div class="review-change-section">${patchRows}</div>` : ""}
      ${snippetRows ? `<div class="review-change-section">${snippetRows}</div>` : ""}
      ${worktreeRows ? `<div class="worktree-list compact">${worktreeRows}${worktree.files.length > 6 ? `<div class="worktree-more">+${worktree.files.length - 6} more files</div>` : ""}</div>` : ""}
    </details>
  `;
}

function renderCodeActions(content, messageIndex) {
  const blocks = getActionableCodeBlocks(content);
  if (!blocks.length) return "";
  const hasEditor = Boolean(state.editorContext?.hasEditor);
  const patches = blocks.filter((block) => block.isPatch);
  const snippets = blocks.filter((block) => !block.isPatch);
  if (patches.length) {
    const patchCount = patches.length;
    return `
      <details class="code-actions compact code-actions-disclosure">
        <summary class="code-actions-summary">Review changes</summary>
        <div class="answer-actions patch-actions compact">
          <span class="answer-actions-label">${patchCount === 1 ? "Patch ready" : `${patchCount} patches ready`}</span>
          <button class="inline-action subtle" data-action="preview-unified-diff" data-message="${messageIndex}" data-block="${blocks.indexOf(patches[0])}">Review patch</button>
          <button class="inline-action primary" data-action="apply-unified-diff" data-message="${messageIndex}" data-block="${blocks.indexOf(patches[0])}">Apply patch</button>
        </div>
      </details>
    `;
  }
  if (!hasEditor) return "";
  if (snippets.length === 1) {
    const block = snippets[0];
    const blockIndex = blocks.indexOf(block);
    return `
      <details class="code-actions compact code-actions-disclosure">
        <summary class="code-actions-summary">Review changes</summary>
        <div class="answer-actions snippet-actions">
          <span class="answer-actions-label">1 edit ready</span>
          <button class="inline-action subtle" data-action="replace-selection" data-message="${messageIndex}" data-block="${blockIndex}">Replace selection</button>
          <button class="inline-action subtle" data-action="insert-cursor" data-message="${messageIndex}" data-block="${blockIndex}">Insert at cursor</button>
        </div>
      </details>
    `;
  }
  const compact = snippets.length > 1;
  return `
    <div class="code-actions${compact ? " compact" : ""}">
      <details class="code-actions-disclosure">
        <summary class="code-actions-summary">Review changes</summary>
        <div class="code-actions-list">
      <div class="answer-actions compact"><span class="answer-actions-label">${snippets.length} edits ready</span></div>
      ${snippets
        .map(
          (block, index) => `
            <div class="code-action-card minimal">
              <div class="code-action-head">
                <div class="code-action-title">Snippet ${index + 1}${block.language ? ` • ${escapeHtml(block.language)}` : ""}</div>
              </div>
              <div class="code-action-buttons">
                <button class="inline-action subtle" data-action="replace-selection" data-message="${messageIndex}" data-block="${blocks.indexOf(block)}">Replace selection</button>
                <button class="inline-action subtle" data-action="insert-cursor" data-message="${messageIndex}" data-block="${blocks.indexOf(block)}">Insert at cursor</button>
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
  const limit = 32000;
  const pct = Math.max(0, Math.min(100, Math.round((approxTokens / limit) * 100)));
  const active = Boolean(els.includeEditorContext.checked && context?.hasEditor);
  const usedLabel = formatTokenCount(approxTokens);
  const limitLabel = formatTokenCount(limit);

  if (els.contextMeter && els.contextMeterInner) {
    els.contextMeter.style.setProperty("--meter-pct", `${active ? Math.max(pct, 3) : 0}%`);
    els.contextMeter.dataset.active = active ? "true" : "false";
    els.contextMeterInner.textContent = "";
    els.contextMeter.title = active
      ? `Context: ~${usedLabel} / ${limitLabel} tokens`
      : "Context window (inactive)";
  }

  if (els.contextTooltipMeta) {
    els.contextTooltipMeta.textContent = active
      ? `~${usedLabel} / ${limitLabel} tokens used`
      : `Context injection disabled`;
  }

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
  const disabled = mode !== "chat";
  els.useRag.disabled = disabled;
  els.useMemory.disabled = disabled;
  // Update pill
  const labels = { chat: "Chat", agent: "Agent", plan: "Plan" };
  if (els.modePillLabel) els.modePillLabel.textContent = labels[mode] || mode;
  if (els.modeMenu) updatePillActive(els.modeMenu, mode, "mode");
  const iconEl = document.getElementById("modeIcon");
  if (iconEl) iconEl.outerHTML = MODE_ICONS[mode] || MODE_ICONS.agent;
  renderContextBadge(state.editorContext);
  renderContextChips();
  updateModeHint();
}

function appendUserMessage(content) {
  state.messages.push({ role: "user", content });
  renderMessages();
  updateModeHint();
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
      canRetry: false,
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
  // Stop button: if streaming, cancel the server-side task
  if (state.streaming) {
    if (state.activeTaskId) {
      vscode.postMessage({ type: "cancelTask", taskId: state.activeTaskId });
    } else {
      vscode.postMessage({ type: "cancel" });
    }
    return;
  }

  const content = els.prompt.value.trim();
  if (!content) return;

  const requestId = createRequestId();
  const taskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  state.activeRequestId = requestId;
  state.activeTaskId = taskId;
  state.pendingWorktreeRequestId = requestId;
  state.streaming = true;
  appendUserMessage(content);
  ensureAssistantMessage(requestId);
  els.prompt.value = "";
  state.assistantBuffer = "";
  state.thinkingBuffer = "";
  renderMessages();
  updateSendButton();
  updateActivityStrip();

  // Build the last user message content — multimodal if images attached
  const buildLastUserContent = (textContent) => {
    if (!state.attachedImages.length) return textContent;
    const parts = [{ type: "text", text: textContent }];
    state.attachedImages.forEach((img) => {
      parts.push({
        type: "image_url",
        image_url: { url: img.dataUrl },
      });
    });
    return parts;
  };

  const messages = state.messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m, i, arr) => {
      // Inject images only into the last user message (the one we just appended)
      if (m.role === "user" && i === arr.length - 1 && state.attachedImages.length) {
        return { role: "user", content: buildLastUserContent(m.content) };
      }
      return { role: m.role, content: m.content };
    });

  // Clear attached images after building the payload
  state.attachedImages = [];
  renderContextChips();

  vscode.postMessage({
    requestId,
    type: "send",
    baseUrl: els.baseUrl.value.trim(),
    project: els.workspaceInfo?.dataset?.project || "",
    model: els.model.value,
    mode: state.mode,
    modePreset: state.modePreset,
    permissions: state.permissions,
    useRag: els.useRag.checked,
    useMemory: els.useMemory.checked,
    includeEditorContext: els.includeEditorContext.checked,
    includeSelection: els.includeSelection.checked,
    includeDiagnostics: els.includeDiagnostics.checked,
    editorContext: state.editorContext,
    workspacePath: state.workspacePath || "",
    taskId,
    messages,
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
      if (state.streaming) {
        state.streaming = false;
        const stale = [...state.messages].reverse().find(m => m.role === "assistant" && !m.finishedAt);
        if (stale) { stale.finishedAt = Date.now(); stale.canRetry = true; }
        updateSendButton();
      }
      els.baseUrl.value = message.baseUrl || "";
      // workspaceInfo = topbar badge (stores project id + shows health summary)
      if (els.workspaceInfo) {
        els.workspaceInfo.dataset.project = message.project || "";
        els.workspaceInfo.textContent = message.project || "No workspace";
      }
      // workspaceName = settings modal path display
      if (els.workspaceName) {
        els.workspaceName.textContent = message.workspacePath || message.project || "No workspace";
      }
      if (els.workspaceRoot) {
        els.workspaceRoot.textContent = message.workspacePath || "No workspace root";
        els.workspaceRoot.title = message.workspacePath || "";
      }
      if (els.workspaceSource) {
        const sourceLabel =
          message.workspaceSource === "active-editor"
            ? "Active editor"
            : message.workspaceSource === "first-workspace-folder"
              ? "Workspace folder"
              : "Workspace";
        els.workspaceSource.textContent = sourceLabel;
      }
      syncDebugOverlay();
      setMode(message.mode || "chat");
      syncAdvancedControls();
      if (message.workspacePath) {
        els.indexWorkspace.dataset.workspacePath = message.workspacePath;
        state.workspacePath = message.workspacePath;
      }
      normalizeAssistantMessages();
      renderMessages();
      updateModeHint();
      break;
    case "projectHealth":
      state.projectHealth = message.health || null;
      renderProjectHealth(state.projectHealth);
      break;
    case "models": {
      const models = message.models || [];
      els.model.innerHTML =
        `<option value="">Default</option>` +
        models.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join("");
      // Rebuild model pill menu
      if (els.modelMenu) {
        const current = els.model.value;
        els.modelMenu.innerHTML =
          `<div class="pill-menu-title">Model</div>` +
          `<button class="pill-menu-item${!current ? " active" : ""}" data-model="">Default${!current ? `<span class="pill-check">✓</span>` : ""}</button>` +
          models.map((m) => `<button class="pill-menu-item${m === current ? " active" : ""}" data-model="${escapeHtml(m)}">${escapeHtml(m)}${m === current ? `<span class="pill-check">✓</span>` : ""}</button>`).join("");
      }
      break;
    }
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
    case "attachedImage":
      state.attachedImages.push({ name: message.name, dataUrl: message.dataUrl, mimeType: message.mimeType });
      renderContextChips();
      break;
    case "thinking": {
      state.thinkingBuffer += message.content || "";
      const assistant = ensureAssistantMessage();
      assistant.thinking = state.thinkingBuffer;
      if (!patchLastAssistantThinking(state.thinkingBuffer)) {
        renderMessages();
      } else {
        scrollIfNeeded();
      }
      updateModeHint();
      updateActivityStrip();
      break;
    }
    case "chunk": {
      state.assistantBuffer += message.content || "";
      const assistant = ensureAssistantMessage();
      assistant.content = state.assistantBuffer;
      const rendered = renderMarkdown(state.assistantBuffer);
      if (!patchLastAssistantAnswer(rendered)) {
        renderMessages();
      } else {
        scrollIfNeeded();
      }
      updateModeHint();
      break;
    }
    case "agentEvent":
      handleAgentEvent(message.event);
      break;
    case "done": {
      state.thinkingBuffer = "";
      const requestId = state.activeRequestId;
      state.activeRequestId = null;
      state.activeTaskId = null;
      state.streaming = false;
      state.pendingApproval = null;
      if (message.git_sha) state.taskGitSha = message.git_sha;
      updateApprovalCard();
      if (requestId) {
        const assistant = getAssistantByRequestId(requestId);
        if (assistant) assistant.finishedAt = Date.now();
      }
      updateActivityStrip();
      updateSendButton();
      renderMessages();
      updateModeHint();
      // Auto-save session after each completed exchange
      if (state.messages.length >= 2) {
        if (!state.currentSessionId) state.currentSessionId = String(Date.now());
        vscode.postMessage({
          type: "saveSession",
          messages: state.messages,
          mode: state.mode,
          workspacePath: state.workspacePath,
          sessionId: state.currentSessionId,
        });
      }
      break;
    }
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
    case "error": {
      const requestId = state.activeRequestId;
      state.activeRequestId = null;
      state.streaming = false;
      updateSendButton();
      if (requestId) {
        const assistant = getAssistantByRequestId(requestId);
        if (assistant) {
          assistant.canRetry = true;
          assistant.finishedAt = Date.now();
        }
      }
      addEvent({
        kind: "error",
        title: "Request failed",
        detail: message.message,
      });
      updateModeHint();
      break;
    }
    case "toast":
      addEvent({
        kind: "note",
        title: message.message,
      });
      break;
    case "sessions":
      state.sessions = message.sessions || [];
      renderSessionsList();
      break;
    case "sessionLoaded": {
      const s = message.session;
      if (s) {
        state.messages = s.messages || [];
        state.currentSessionId = s.id;
        if (s.mode) setMode(s.mode);
        state.streaming = false;
        normalizeAssistantMessages();
        updateSendButton();
        renderMessages();
        renderSessionsList();
        updateModeHint();
      }
      closeSessions();
      break;
    }
    case "newSessionReady":
      state.sessions = message.sessions || [];
      state.messages = [];
      state.currentSessionId = null;
      state.streaming = false;
      state.sessionFileChanges = [];
      updateChangesetPanel();
      updateSendButton();
      renderMessages();
      renderSessionsList();
      closeSessions();
      updateModeHint();
      break;
    default:
      break;
  }
});

function handleV1QueryEvent(event) {
  state.isV1Bridge = true;
  const p = event.payload || {};

  // Text streaming
  if (event.type === "message.delta") {
    const assistant = ensureAssistantMessage();
    assistant.content = (assistant.content || "") + (p.text || "");
    renderMessages();
    updateModeHint();
    updateActivityStrip();
    return;
  }

  // Permission gate
  if (event.type === "permission.request") {
    state.pendingApproval = {
      request_id: p.requestId,
      tool: p.toolName,
      summary: p.summary || p.toolName,
      args: {}
    };
    updateApprovalCard();
    return;
  }
  if (event.type === "permission.resolved" || event.type === "permission.cancelled" || event.type === "permission.timeout") {
    state.pendingApproval = null;
    updateApprovalCard();
    return;
  }

  // Review changes → changeset panel
  if (event.type === "review.changes") {
    const items = Array.isArray(p.items) ? p.items : [];
    const assistant = ensureAssistantMessage();
    assistant.fileChanges = assistant.fileChanges || [];
    for (const item of items) {
      if (item.kind !== "file_change") continue;
      const fc = {
        path: item.path,
        diff: item.diff || "",
        insertions: item.insertions || 0,
        deletions: item.deletions || 0,
        isNewFile: Boolean(item.isNewFile),
      };
      const aIdx = assistant.fileChanges.findIndex((f) => f.path === fc.path);
      if (aIdx >= 0) assistant.fileChanges[aIdx] = fc;
      else assistant.fileChanges.push(fc);
      const sIdx = state.sessionFileChanges.findIndex((f) => f.path === fc.path);
      if (sIdx >= 0) state.sessionFileChanges[sIdx] = fc;
      else state.sessionFileChanges.push(fc);
    }
    updateChangesetPanel();
    renderMessages();
    return;
  }

  // Task lifecycle
  if (event.type === "task.created") {
    if (event.taskId) state.activeTaskId = event.taskId;
    return;
  }
  if (event.type === "task.completed") {
    const assistant = ensureAssistantMessage();
    assistant.events = assistant.events || [];
    assistant.events.push({ type: "task_state", state: "completed", summary: `Done in ${Math.round((p.durationMs || 0) / 1000)}s` });
    renderMessages();
    updateModeHint();
    updateActivityStrip();
    return;
  }
  if (event.type === "task.failed") {
    const assistant = ensureAssistantMessage();
    assistant.events = assistant.events || [];
    assistant.events.push({ type: "task_state", state: "failed", summary: p.message || "Unknown error" });
    assistant.events.push({ kind: "error", title: "Task failed", detail: p.message || "Unknown error" });
    renderMessages();
    updateActivityStrip();
    return;
  }
  if (event.type === "task.cancelled") {
    const assistant = ensureAssistantMessage();
    assistant.events = assistant.events || [];
    assistant.events.push({ type: "task_state", state: "cancelled", summary: `Cancelled by ${p.by || "user"}` });
    renderMessages();
    updateActivityStrip();
    return;
  }
  if (event.type === "task.state") {
    const assistant = ensureAssistantMessage();
    assistant.events = assistant.events || [];
    assistant.events.push({ type: "task_state", state: p.to, summary: p.summary || p.reason });
    updateActivityStrip();
    return;
  }
  if (event.type === "task.progress") {
    updateActivityStrip();
    return;
  }

  // Tool events → activity strip + per-message log
  if (event.type === "tool.call") {
    const assistant = ensureAssistantMessage();
    assistant.events = assistant.events || [];
    // id: callId allows tool.result to match; _ts enables duration computation
    assistant.events.push({
      type: "tool_call",
      id: p.callId,
      tool: p.toolName,
      name: p.toolName,
      summary: p.intent || p.toolName,
      args: p.arguments || {},
      _ts: event.timestamp ? new Date(event.timestamp).getTime() : Date.now(),
    });
    updateActivityStrip();
    renderMessages();
    return;
  }
  if (event.type === "tool.result") {
    const assistant = ensureAssistantMessage();
    assistant.events = assistant.events || [];
    // Find the matching call to compute duration from timestamps
    const callEvent = (assistant.events || []).find((e) => e.type === "tool_call" && e.id === p.callId);
    const callTs = callEvent?._ts;
    const resultTs = event.timestamp ? new Date(event.timestamp).getTime() : Date.now();
    const duration_ms = callTs ? resultTs - callTs : undefined;
    assistant.events.push({
      type: "tool_result",
      id: p.callId,
      tool: p.toolName,
      status: p.status,
      summary: p.summary,
      duration_ms
    });
    updateActivityStrip();
    renderMessages();
    return;
  }
  if (event.type === "tool.failed") {
    const assistant = ensureAssistantMessage();
    assistant.events = assistant.events || [];
    assistant.events.push({
      type: "tool_result",
      id: p.callId,
      tool: p.toolName,
      status: "failed",
      summary: p.message || "Tool failed",
    });
    updateActivityStrip();
    renderMessages();
    return;
  }

  // Audit log (debug overlay)
  if (event.type === "audit.entry") {
    const assistant = ensureAssistantMessage();
    assistant.events = assistant.events || [];
    assistant.events.push({
      type: "audit_log",
      kind: p.kind || "tool",
      tool: p.kind || "",
      source_type: p.sourceType || "",
      result_preview: p.message || "",
    });
    return;
  }

  // Errors, warnings, notices
  if (event.type === "system.error") {
    const assistant = ensureAssistantMessage();
    assistant.events = assistant.events || [];
    assistant.events.push({ kind: "error", title: "Error", detail: p.message || "Unknown error" });
    renderMessages();
    return;
  }
  if (event.type === "system.warning") {
    const assistant = ensureAssistantMessage();
    assistant.events = assistant.events || [];
    assistant.events.push({ kind: "warn", title: "Warning", detail: p.message || "" });
    renderMessages();
    return;
  }
  if (event.type === "system.notice") {
    addEvent({ kind: "note", title: p.message || "" });
    return;
  }
}

function handleAgentEvent(event) {
  // V1 QueryEvents carry version: "v1"
  if (event.version === "v1") {
    handleV1QueryEvent(event);
    return;
  }

  const assistant = ensureAssistantMessage();
  assistant.events = assistant.events || [];
  assistant.fileChanges = assistant.fileChanges || [];

  if (event.type === "thinking") {
    state.thinkingBuffer += event.content || "";
    assistant.thinking = state.thinkingBuffer;
  } else if (event.type === "text") {
    assistant.content = (assistant.content || "") + (event.content || "");
  } else if (event.type === "file_change") {
    // Per-message accumulation (for per-message card)
    const existing = assistant.fileChanges.findIndex((fc) => fc.path === event.path);
    if (existing >= 0) {
      assistant.fileChanges[existing] = event;
    } else {
      assistant.fileChanges.push(event);
    }
    // Session-level accumulation (for changeset panel)
    const sessionIdx = state.sessionFileChanges.findIndex((fc) => fc.path === event.path);
    if (sessionIdx >= 0) {
      state.sessionFileChanges[sessionIdx] = event;
    } else {
      state.sessionFileChanges.push(event);
    }
    updateChangesetPanel();
  } else if (event.type === "tool_approval_request") {
    // SEC-5: pause and show approval card
    state.pendingApproval = {
      request_id: event.request_id,
      tool: event.tool,
      summary: event.summary,
      args: event.args || {},
    };
    updateApprovalCard();
    return; // don't re-render messages; approval card handles UI
  } else if (event.type === "plan" || event.type === "tool_call" || event.type === "tool_result" || event.type === "step_start" || event.type === "step_done" || event.type === "task_state" || event.type === "audit_log") {
    assistant.events.push(event);
  } else if (event.type === "error") {
    assistant.events.push({
      kind: "error",
      title: "Agent error",
      detail: event.message,
    });
  }

  renderMessages();
  updateModeHint();
  updateActivityStrip();
}

function renderProjectHealth(health) {
  const projectName = els.workspaceInfo?.dataset?.project || "No workspace";
  if (els.workspaceInfo) {
    // Topbar badge: project name + compact health indicator
    if (!health) {
      els.workspaceInfo.textContent = projectName;
      els.workspaceInfo.className = "topbar-ws-badge";
    } else if (health.error) {
      els.workspaceInfo.textContent = projectName;
      els.workspaceInfo.className = "topbar-ws-badge ws-badge-warn";
    } else if (!health.indexed) {
      els.workspaceInfo.textContent = `${projectName} · not indexed`;
      els.workspaceInfo.className = "topbar-ws-badge ws-badge-warn";
    } else if (health.empty) {
      els.workspaceInfo.textContent = `${projectName} · empty`;
      els.workspaceInfo.className = "topbar-ws-badge ws-badge-warn";
    } else if (health.stale) {
      els.workspaceInfo.textContent = `${projectName} · stale`;
      els.workspaceInfo.className = "topbar-ws-badge ws-badge-warn";
    } else {
      els.workspaceInfo.textContent = `${projectName} · ${health.indexed_files || 0} files`;
      els.workspaceInfo.className = "topbar-ws-badge ws-badge-ok";
    }
  }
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

// --- Event listeners ---

initPillDropdowns();

[els.includeEditorContext, els.includeSelection, els.includeDiagnostics].forEach((input) => {
  input.addEventListener("change", () => {
    renderContextBadge(state.editorContext);
    renderContextChips();
  });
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
    project: els.workspaceInfo?.dataset?.project || "",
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

// Context chip click → toggle checkbox off or remove attached image
if (els.contextChips) {
  els.contextChips.addEventListener("click", (event) => {
    // Image chip × button
    const imgChip = event.target.closest("[data-img-idx]");
    if (imgChip && event.target.closest(".ctx-chip-x")) {
      const idx = parseInt(imgChip.dataset.imgIdx, 10);
      if (!isNaN(idx)) { state.attachedImages.splice(idx, 1); renderContextChips(); }
      return;
    }
    // Toggle context on/off
    const chip = event.target.closest("[data-toggle]");
    if (chip) {
      const key = chip.dataset.toggle;
      const checkbox = els[key];
      if (checkbox) {
        checkbox.checked = !checkbox.checked;
        renderContextBadge(state.editorContext);
        renderContextChips();
      }
      return;
    }
  });
}

// Message area click handler (code actions + open file + retry + copy)
els.messages.addEventListener("click", (event) => {
  // Code block copy button
  const copyBtn = event.target.closest(".code-copy-btn");
  if (copyBtn) {
    const id = parseInt(copyBtn.dataset.cid, 10);
    const code = _codeReg.get(id);
    if (code) {
      navigator.clipboard.writeText(code).then(() => {
        copyBtn.textContent = "Copied!";
        setTimeout(() => { copyBtn.textContent = "Copy"; }, 1500);
      }).catch(() => {});
    }
    return;
  }

  // Retry button
  const retryBtn = event.target.closest("[data-action='retry']");
  if (retryBtn && !state.streaming) {
    const lastUser = [...state.messages].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    const userIdx = state.messages.lastIndexOf(lastUser);
    state.messages.splice(userIdx); // trim back to before last user message
    els.prompt.value = lastUser.content;
    sendPrompt();
    return;
  }

  // Code action buttons
  const button = event.target.closest(".inline-action:not(.retry-btn)");
  if (!button) return;
  const assistant = state.messages[Number(button.dataset.message ?? -1)];
  if (!assistant) return;
  const blocks = extractCodeBlocks(assistant.content || "");
  const block = blocks[Number(button.dataset.block ?? -1)];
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
  // Open file button (worktree rows and file-change rows)
  const openTarget = event.target.closest("[data-open-path]");
  if (openTarget) {
    vscode.postMessage({ type: "openWorkspaceFile", path: openTarget.dataset.openPath });
    return;
  }
  // Show diff button on file-change card
  const diffTarget = event.target.closest("[data-diff-path]");
  if (diffTarget) {
    // Find the file_change data in the message
    const path = diffTarget.dataset.diffPath;
    const msgEl = diffTarget.closest("[data-message-index]");
    const msgIdx = msgEl ? parseInt(msgEl.dataset.messageIndex, 10) : -1;
    const msg = msgIdx >= 0 ? state.messages[msgIdx] : null;
    const fc = msg?.fileChanges?.find((c) => c.path === path);
    if (fc?.diff) {
      vscode.postMessage({ type: "showDiff", path: fc.path, diff: fc.diff });
    }
  }
});

// Changeset panel click handling
els.changesetPanel?.addEventListener("click", (event) => {
  // Open file
  const openBtn = event.target.closest(".cs-file-btn");
  if (openBtn) {
    vscode.postMessage({ type: "openWorkspaceFile", path: openBtn.dataset.openPath });
    return;
  }
  // View diff for single file
  const diffBtn = event.target.closest(".cs-diff-btn");
  if (diffBtn) {
    const path = diffBtn.dataset.diffPath;
    const fc = state.sessionFileChanges.find((c) => c.path === path);
    if (fc?.diff) vscode.postMessage({ type: "showDiff", path: fc.path, diff: fc.diff });
    return;
  }
  // Revert single file
  const rejectBtn = event.target.closest(".cs-reject-btn");
  if (rejectBtn) {
    const path = rejectBtn.dataset.rejectPath;
    const fc = state.sessionFileChanges.find((c) => c.path === path);
    vscode.postMessage({
      type: "revertFile",
      path,
      isNewFile: Boolean(fc?.is_new_file || fc?.isNewFile),
    });
    state.sessionFileChanges = state.sessionFileChanges.filter((fc) => fc.path !== path);
    updateChangesetPanel();
    return;
  }
  // Accept all
  if (event.target.closest(".cs-accept-all")) {
    state.sessionFileChanges = [];
    updateChangesetPanel();
    return;
  }
  // Revert all — pass git snapshot SHA so extension can restore to task-start state
  if (event.target.closest(".cs-reject-all")) {
    const files = state.sessionFileChanges.map((fc) => ({
      path: fc.path,
      isNewFile: Boolean(fc.is_new_file || fc.isNewFile),
    }));
    vscode.postMessage({ type: "revertFiles", files, gitSha: state.taskGitSha || null });
    state.sessionFileChanges = [];
    state.taskGitSha = null;
    updateChangesetPanel();
    return;
  }
});

// Approval card click handling (Allow / Deny)
els.activityStrip?.addEventListener("click", (event) => {
  const allowBtn = event.target.closest(".approval-allow");
  const denyBtn = event.target.closest(".approval-deny");
  const btn = allowBtn || denyBtn;
  if (!btn) return;
  const requestId = btn.dataset.req;
  const approved = Boolean(allowBtn);
  state.pendingApproval = null;
  vscode.postMessage({
    type: "approveToolCall",
    requestId,
    approved,
    baseUrl: els.baseUrl.value.trim(),
  });
  updateApprovalCard();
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
  syncAdvancedControls();
  els.settingsModal.classList.remove("hidden");
});

els.settingsDebugOverlay?.addEventListener("change", (event) => {
  state.showDebugOverlay = Boolean(event.target.checked);
  syncDebugOverlay();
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

const meterWrap = els.contextMeter?.closest(".meter-wrap");
meterWrap?.addEventListener("mouseenter", () => {
  els.contextTooltip.classList.remove("hidden");
});
meterWrap?.addEventListener("mouseleave", () => {
  els.contextTooltip.classList.add("hidden");
});
syncDebugOverlay();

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

// ── Syntax highlighting ───────────────────────────────────────────────────

const LANG_KW = (() => {
  const js = "break case catch class const continue debugger default delete do else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield async await".split(" ");
  const ts = js.concat("interface type namespace enum declare abstract readonly as keyof infer never any unknown string number boolean object void".split(" "));
  const py = "False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split(" ");
  const go = "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var".split(" ");
  const rs = "as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type union unsafe use where while".split(" ");
  const sh = "if then else elif fi for do done while case esac function return in select until".split(" ");
  return { js, ts, jsx: js, tsx: ts, javascript: js, typescript: ts, py, python: py, go, golang: go, rs, rust: rs, sh, bash: sh, shell: sh, zsh: sh };
})();

function syntaxHighlight(code, lang) {
  const kws = LANG_KW[(lang || "").toLowerCase()];
  if (!kws) return escapeHtml(code);
  const kwSet = new Set(kws);
  const isPy = ["py", "python"].includes((lang || "").toLowerCase());
  const isSh = ["sh", "bash", "shell", "zsh"].includes((lang || "").toLowerCase());
  const tokens = [];
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    if (ch === "/" && code[i + 1] === "/") {
      const e = code.indexOf("\n", i + 2); const s = e < 0 ? code.slice(i) : code.slice(i, e);
      tokens.push(["c", s]); i += s.length; continue;
    }
    if (ch === "/" && code[i + 1] === "*") {
      const e = code.indexOf("*/", i + 2); const s = e < 0 ? code.slice(i) : code.slice(i, e + 2);
      tokens.push(["c", s]); i += s.length; continue;
    }
    if ((isPy || isSh) && ch === "#") {
      const e = code.indexOf("\n", i + 1); const s = e < 0 ? code.slice(i) : code.slice(i, e);
      tokens.push(["c", s]); i += s.length; continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      while (j < code.length) { if (code[j] === "\\") { j += 2; continue; } if (code[j] === ch) { j++; break; } j++; }
      tokens.push(["s", code.slice(i, j)]); i = j; continue;
    }
    if (/[0-9]/.test(ch) && (i === 0 || /\W/.test(code[i - 1]))) {
      let j = i; while (j < code.length && /[0-9a-fA-FxXoObB_.]/.test(code[j])) j++;
      tokens.push(["n", code.slice(i, j)]); i = j; continue;
    }
    if (/[a-zA-Z_$]/.test(ch)) {
      let j = i; while (j < code.length && /[\w$]/.test(code[j])) j++;
      const w = code.slice(i, j); tokens.push([kwSet.has(w) ? "k" : "w", w]); i = j; continue;
    }
    tokens.push(["p", ch]); i++;
  }
  return tokens.map(([t, v]) => {
    const e = escapeHtml(v);
    if (t === "c") return `<span class="sh-c">${e}</span>`;
    if (t === "s") return `<span class="sh-s">${e}</span>`;
    if (t === "n") return `<span class="sh-n">${e}</span>`;
    if (t === "k") return `<span class="sh-k">${e}</span>`;
    return e;
  }).join("");
}

const _codeReg = new Map();
let _codeId = 0;

function renderCodeBlock(lang, code) {
  const id = ++_codeId;
  _codeReg.set(id, code);
  const hl = syntaxHighlight(code, lang);
  const label = escapeHtml(lang || "text");
  return `<div class="code-block"><div class="code-hdr"><span class="code-lang-label">${label}</span><button class="code-copy-btn" data-cid="${id}">Copy</button></div><pre class="code-pre"><code>${hl}</code></pre></div>`;
}

function inlineMd(text) {
  return text
    .replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, '<code class="icode">$1</code>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<span class="md-link" data-href="$2">$1</span>');
}

function renderMarkdownBody(text) {
  if (!text.trim()) return "";
  const lines = text.split("\n");
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) { i++; continue; }
    const hm = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (hm) {
      const lvl = hm[1].length;
      blocks.push(`<h${lvl} class="md-h">${inlineMd(escapeHtml(hm[2]))}</h${lvl}>`);
      i++; continue;
    }
    if (/^---+$|^\*\*\*+$/.test(trimmed)) { blocks.push('<hr class="md-hr">'); i++; continue; }
    if (trimmed.startsWith("> ")) {
      const ql = [];
      while (i < lines.length && lines[i].trim().startsWith("> ")) { ql.push(lines[i].trim().slice(2)); i++; }
      blocks.push(`<blockquote class="md-quote">${ql.map((l) => inlineMd(escapeHtml(l))).join("<br>")}</blockquote>`);
      continue;
    }
    if (/^[-*+]\s/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*+]\s/.test(lines[i].trim())) { items.push(`<li>${inlineMd(escapeHtml(lines[i].trim().slice(2)))}</li>`); i++; }
      blocks.push(`<ul class="md-ul">${items.join("")}</ul>`);
      continue;
    }
    if (/^\d+[.)]\s/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+[.)]\s/.test(lines[i].trim())) { items.push(`<li>${inlineMd(escapeHtml(lines[i].trim().replace(/^\d+[.)]\s/, "")))}</li>`); i++; }
      blocks.push(`<ol class="md-ol">${items.join("")}</ol>`);
      continue;
    }
    const plines = [];
    while (i < lines.length) {
      const l = lines[i].trim();
      if (!l) break;
      if (/^#{1,3}\s|^---+$|^\*\*\*+$|^[-*+]\s|^\d+[.)]\s|^> /.test(l)) break;
      plines.push(lines[i].trim()); i++;
    }
    if (plines.length) blocks.push(`<p>${plines.map((l) => inlineMd(escapeHtml(l))).join("<br>")}</p>`);
  }
  return blocks.join("");
}

function renderMarkdown(raw) {
  const value = normalizeContentSpacing(raw);
  const cbs = [];
  const withPH = value.replace(/```([a-zA-Z0-9_+\-.]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const idx = cbs.length;
    cbs.push({ lang: lang.trim(), code: code.replace(/\n$/, "") });
    return `\x00CB${idx}\x00`;
  });
  return withPH.split(/(\x00CB\d+\x00)/).map((part) => {
    const m = part.match(/\x00CB(\d+)\x00/);
    if (m) { const { lang, code } = cbs[parseInt(m[1])]; return renderCodeBlock(lang, code); }
    return renderMarkdownBody(part);
  }).join("");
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

function toolIcon(name) {
  const n = (name || "").toLowerCase();
  if (n.includes("read") || n.includes("view") || n.includes("open"))
    return `<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2h6l4 4v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm5 1v3.5h3.5L9 3ZM5 8h6v1H5zm0 2.5h6v1H5z"/></svg>`;
  if (n.includes("write") || n.includes("edit") || n.includes("creat") || n.includes("patch"))
    return `<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M11.5 1a1.5 1.5 0 0 1 1.06 2.56L5.5 10.62 3 11.5l.88-2.5 7.06-7.06A1.5 1.5 0 0 1 11.5 1ZM3 13h10v1H3z"/></svg>`;
  if (n.includes("search") || n.includes("find") || n.includes("grep"))
    return `<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M11.47 10.06a5.5 5.5 0 1 0-1.41 1.41l3.22 3.22 1.41-1.41-3.22-3.22ZM10.5 6.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z"/></svg>`;
  if (n.includes("dir") || n.includes("list") || n.includes("ls") || n.includes("folder"))
    return `<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M1 3.5A1.5 1.5 0 0 1 2.5 2H7l1.5 1.5h5A1.5 1.5 0 0 1 15 5v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 1 12V3.5Z"/></svg>`;
  if (n.includes("exec") || n.includes("run") || n.includes("bash") || n.includes("cmd") || n.includes("terminal") || n.includes("shell"))
    return `<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M2 2.5A1.5 1.5 0 0 1 3.5 1h9A1.5 1.5 0 0 1 14 2.5v11a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 13.5v-11Zm2 2 1.5 1.5L4 7.5l1 1 2.5-2.5L5 3.5 4 4.5Zm4 3.5h4v1H8v-1Z"/></svg>`;
  if (n.includes("delete") || n.includes("remov") || n.includes("trash"))
    return `<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M5 2h6v1H5V2ZM2 4h12v1H2V4Zm2 2h8l-.75 7.5H4.75L4 6Zm2.5 2v4h1V8h-1Zm3 0v4h1V8h-1Z"/></svg>`;
  if (n.includes("web") || n.includes("http") || n.includes("fetch") || n.includes("url"))
    return `<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm0 1.5c.36 0 .9.4 1.35 1.5H6.65C7.1 3 7.64 2.5 8 2.5ZM6.25 6h3.5c.1.64.15 1.3.15 2s-.05 1.36-.15 2h-3.5C6.1 9.36 6.05 8.7 6.05 8s.05-1.36.2-2Zm-1.5 0H2.92A5.5 5.5 0 0 0 2.5 8c0 .7.15 1.37.42 2H4.7C4.6 9.36 4.55 8.7 4.55 8s.05-1.36.2-2Zm6.5 0h1.83c.27.63.42 1.3.42 2s-.15 1.37-.42 2H11.3c.1-.64.2-1.3.2-2s-.1-1.36-.25-2Z"/></svg>`;
  return `<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M7.5 1a.5.5 0 0 1 .5.5v1.07A5.5 5.5 0 0 1 13.43 7H14.5a.5.5 0 0 1 0 1h-1.07A5.5 5.5 0 0 1 8 13.43V14.5a.5.5 0 0 1-1 0v-1.07A5.5 5.5 0 0 1 2.57 8H1.5a.5.5 0 0 1 0-1h1.07A5.5 5.5 0 0 1 7 2.57V1.5a.5.5 0 0 1 .5-.5ZM8 4a4 4 0 1 0 0 8A4 4 0 0 0 8 4Zm0 2.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z"/></svg>`;
}

function renderToolCard(call, result) {
  const name = call?.name || "";
  const summary = call?.summary || name;
  const icon = toolIcon(name);
  const isRunning = !result;
  const dotClass = isRunning ? "dot-running" : "dot-done";
  const dur = result?.duration_ms ? formatDuration(result.duration_ms) : "";
  const snippet = result?.result ? result.result.slice(0, 600) : null;
  const truncated = result?.result && result.result.length > 600 ? `\n… +${result.result.length - 600} chars` : "";
  const resultHtml = snippet != null
    ? `<details class="tool-result-wrap"><summary class="tool-result-toggle">Output</summary><pre class="tool-result-pre">${escapeHtml(snippet + truncated)}</pre></details>`
    : "";
  return `<div class="tool-card${isRunning ? " tool-running" : ""}"><div class="tool-card-head"><div class="step-dot ${dotClass}" style="flex-shrink:0;margin-top:0"></div><span class="tool-card-icon">${icon}</span><span class="tool-card-name">${escapeHtml(summary)}</span>${dur ? `<span class="tool-card-dur">${escapeHtml(dur)}</span>` : ""}</div>${resultHtml}</div>`;
}

// ── Sessions panel ────────────────────────────────────────────────────────────

function _relTime(ts) {
  if (!ts) return "";
  const d = Date.now() - ts;
  if (d < 60000) return "just now";
  if (d < 3600000) return `${Math.floor(d / 60000)}m ago`;
  if (d < 86400000) return `${Math.floor(d / 3600000)}h ago`;
  if (d < 7 * 86400000) return `${Math.floor(d / 86400000)}d ago`;
  return new Date(ts).toLocaleDateString();
}

function renderSessionsList() {
  const list = document.getElementById("sessionsList");
  if (!list) return;
  if (!state.sessions.length) {
    list.innerHTML = '<div class="sessions-empty">No history yet</div>';
    return;
  }
  list.innerHTML = state.sessions
    .map((s) => {
      const active = s.id === state.currentSessionId ? " session-active" : "";
      return `<div class="session-item${active}" data-id="${escapeHtml(s.id)}">
        <div class="session-item-body">
          <div class="session-item-title">${escapeHtml(s.title || "New conversation")}</div>
          <div class="session-item-meta">${escapeHtml(_relTime(s.updatedAt))} · ${escapeHtml(s.mode || "chat")}</div>
        </div>
        <button class="session-item-del" data-del="${escapeHtml(s.id)}" title="Delete">
          <svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor"><path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734L9.06 8l3.22 3.22a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215L8 9.06l-3.22 3.22a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"/></svg>
        </button>
      </div>`;
    })
    .join("");
}

function openSessions() {
  const panel = document.getElementById("sessionsPanel");
  if (panel) panel.classList.remove("hidden");
}

function closeSessions() {
  const panel = document.getElementById("sessionsPanel");
  if (panel) panel.classList.add("hidden");
}

document.getElementById("historyBtn")?.addEventListener("click", openSessions);
document.getElementById("newChatBtn")?.addEventListener("click", () => {
  vscode.postMessage({ type: "newSession", workspacePath: state.workspacePath });
});
document.getElementById("closeSessions")?.addEventListener("click", closeSessions);
document.getElementById("newChatPanelBtn")?.addEventListener("click", () => {
  vscode.postMessage({ type: "newSession", workspacePath: state.workspacePath });
});

document.getElementById("sessionsList")?.addEventListener("click", (e) => {
  const delBtn = e.target.closest("[data-del]");
  if (delBtn) {
    e.stopPropagation();
    vscode.postMessage({ type: "deleteSession", id: delBtn.dataset.del, workspacePath: state.workspacePath });
    return;
  }
  const item = e.target.closest("[data-id]");
  if (item) {
    vscode.postMessage({ type: "loadSession", id: item.dataset.id, workspacePath: state.workspacePath });
  }
});

vscode.postMessage({ type: "ready" });

window.setInterval(() => {
  if (state.streaming && state.messages.some((message) => message.role === "assistant" && message.startedAt && !message.finishedAt)) {
    renderMessages();
  }
}, 1000);
