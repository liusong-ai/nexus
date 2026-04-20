const vscode = require("vscode");

function activate(context) {
  const provider = new NexusViewProvider(context);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(NexusViewProvider.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("nexus.focusChat", async () => {
      await vscode.commands.executeCommand("workbench.view.extension.nexus");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("nexus.sendSelectionToChat", async () => {
      await vscode.commands.executeCommand("workbench.view.extension.nexus");
      provider.pushSelectionToComposer();
    })
  );

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(() => provider.postState())
  );

  context.subscriptions.push(
    vscode.window.onDidChangeTextEditorSelection(() => provider.postEditorContext())
  );
}

class NexusViewProvider {
  static viewType = "nexus.chatView";

  constructor(context) {
    this.context = context;
    this.view = undefined;
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, "media")],
    };
    view.webview.html = this.getHtml(view.webview);
    view.webview.onDidReceiveMessage(async (message) => {
      try {
        switch (message.type) {
          case "ready":
            await this.postState();
            break;
          case "send":
            await this.handleSend(message);
            break;
          case "refreshModels":
            await this.handleRefreshModels(message.baseUrl);
            break;
          case "indexWorkspace":
            await this.handleIndexWorkspace(message);
            break;
          case "requestEditorContext":
            await this.postEditorContext();
            break;
          case "requestWorktree":
            await this.postWorktree(message.baseUrl, message.requestId);
            break;
          case "applyToEditor":
            await this.applyToEditor(message);
            break;
          case "previewPatch":
            await this.previewPatch(message);
            break;
          case "openPatchDiff":
            await this.openPatchDiff(message);
            break;
          case "openWorkspaceFile":
            await this.openWorkspaceFile(message);
            break;
          case "insertContext":
            await this.insertContextIntoComposer(message.part);
            break;
          default:
            break;
        }
      } catch (error) {
        this.postMessage({
          type: "error",
          message: error instanceof Error ? error.message : String(error),
        });
      }
    });
  }

  async postState() {
    if (!this.view) return;
    const config = vscode.workspace.getConfiguration("nexus");
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    const project = workspaceFolder ? workspaceFolder.name : "default";
    const workspacePath = workspaceFolder ? workspaceFolder.uri.fsPath : "";
    this.postMessage({
      type: "state",
      baseUrl: config.get("apiBaseUrl", "http://127.0.0.1:8000"),
      mode: config.get("defaultMode", "chat"),
      project,
      workspacePath,
    });
    await this.postEditorContext();
    await this.postWorktree(config.get("apiBaseUrl", "http://127.0.0.1:8000"));
    await this.handleRefreshModels(config.get("apiBaseUrl", "http://127.0.0.1:8000"));
  }

  async postEditorContext() {
    if (!this.view) return;
    this.postMessage({
      type: "editorContext",
      context: this.getEditorContext(),
    });
  }

  async postWorktree(baseUrl, requestId) {
    if (!this.view) return;
    try {
      const response = await fetch(`${stripTrailingSlash(baseUrl)}/ui/api/worktree`);
      if (!response.ok) {
        throw new Error(`Worktree request failed: ${response.status}`);
      }
      const data = await response.json();
      this.postMessage({ type: "worktree", data, requestId });
    } catch (error) {
      this.postMessage({
        type: "worktree",
        data: { summary: "", files: [], error: error instanceof Error ? error.message : String(error) },
        requestId,
      });
    }
  }

  async pushSelectionToComposer() {
    await this.postEditorContext();
    const context = this.getEditorContext();
    if (context.selectionText) {
      this.postMessage({
        type: "composerInsert",
        content: `Please help with this selection from ${context.relativePath || context.fileName}:\n\n${context.selectionText}`,
      });
    } else {
      vscode.window.showInformationMessage("Nexus: no selected text in the active editor.");
    }
  }

  async insertContextIntoComposer(part) {
    const context = this.getEditorContext();
    let content = "";
    if (part === "file" && context.hasEditor) {
      content = `Current file: ${context.relativePath || context.fileName}`;
    } else if (part === "selection" && context.selectionText) {
      content = `Selection from ${context.relativePath || context.fileName} (${context.selectionRange || "selected text"}):\n\n${context.selectionText}`;
    } else if (part === "diagnostics" && context.diagnostics?.length) {
      content =
        `Diagnostics for ${context.relativePath || context.fileName}:\n` +
        context.diagnostics.map((item) => `- [${item.severity}] ${item.range} ${item.message}`).join("\n");
    }
    if (content) {
      this.postMessage({ type: "composerInsert", content });
    }
  }

  getEditorContext() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      return {
        hasEditor: false,
        fileName: "",
        relativePath: "",
        languageId: "",
        selectionText: "",
        selectionRange: "",
        fileSnippet: "",
        diagnostics: [],
      };
    }

    const document = editor.document;
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
    const fileName = document.uri.fsPath;
    const relativePath = workspaceFolder ? vscode.workspace.asRelativePath(document.uri) : fileName;
    const selection = editor.selection;
    const hasSelection = !selection.isEmpty;
    const selectionText = hasSelection ? document.getText(selection) : "";
    const selectionRange = hasSelection
      ? `${selection.start.line + 1}:${selection.start.character + 1}-${selection.end.line + 1}:${selection.end.character + 1}`
      : "";

    const focusLine = selection.active.line;
    const start = Math.max(0, focusLine - 12);
    const end = Math.min(document.lineCount, focusLine + 13);
    const fileSnippet = document.getText(new vscode.Range(start, 0, end, 0)).trim();

    const diagnostics = vscode.languages
      .getDiagnostics(document.uri)
      .slice(0, 8)
      .map((item) => ({
        severity: severityLabel(item.severity),
        message: item.message,
        range: `${item.range.start.line + 1}:${item.range.start.character + 1}`,
      }));

    return {
      hasEditor: true,
      fileName,
      relativePath,
      languageId: document.languageId,
      selectionText,
      selectionRange,
      fileSnippet,
      diagnostics,
    };
  }

  async handleRefreshModels(baseUrl) {
    const response = await fetch(`${stripTrailingSlash(baseUrl)}/v1/models`);
    if (!response.ok) {
      throw new Error(`Model request failed: ${response.status}`);
    }
    const data = await response.json();
    const models = (data.data || [])
      .map((item) => item.id)
      .filter((id) => id && !id.toLowerCase().includes("embed"));
    this.postMessage({ type: "models", models });
  }

  async handleIndexWorkspace(message) {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    const root = message.workspacePath || workspaceFolder?.uri.fsPath;
    if (!root) {
      throw new Error("No workspace folder is open.");
    }
    const project = message.project || workspaceFolder?.name || "default";
    this.postMessage({ type: "indexing", project, root });
    const response = await fetch(`${stripTrailingSlash(message.baseUrl)}/v1/index`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ root, project, rebuild: Boolean(message.rebuild) }),
    });
    if (!response.ok) {
      throw new Error(`Index request failed: ${response.status}`);
    }
    const data = await response.json();
    this.postMessage({ type: "indexed", data });
  }

  async handleSend(message) {
    const baseUrl = stripTrailingSlash(message.baseUrl);
    const mode = message.mode || "chat";
    const endpoint =
      mode === "plan"
        ? `${baseUrl}/v1/nexus/plan`
        : mode === "agent"
          ? `${baseUrl}/v1/nexus/agent`
          : `${baseUrl}/v1/nexus/chat`;

    const messages = this.buildMessagesWithContext(message.messages || [], message.editorContext, {
      includeEditorContext: message.includeEditorContext !== false,
      includeDiagnostics: message.includeDiagnostics !== false,
      includeSelection: message.includeSelection !== false,
      includeFileSnippet: message.includeFileSnippet !== false,
    });

    const payload =
      mode === "chat"
        ? {
            messages,
            model: message.model || undefined,
            project: message.project || "default",
            use_rag: message.useRag !== false,
            use_memory: message.useMemory !== false,
            stream: true,
          }
        : {
            messages,
            model: message.model || undefined,
          };

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!response.ok || !response.body) {
      throw new Error(`Chat request failed: ${response.status}`);
    }

    if (mode === "chat") {
      await this.streamChatCompletion(response);
    } else {
      await this.streamAgentEvents(response);
    }
    await this.postWorktree(baseUrl, message.requestId);
  }

  async applyToEditor(message) {
    const text = String(message.content || "");
    if (!text) {
      throw new Error("No content provided for editor apply.");
    }

    if (message.mode === "apply-unified-diff") {
      const changedFiles = await this.applyUnifiedDiff(text);
      this.postMessage({
        type: "toast",
        message: changedFiles.length
          ? `Applied patch to ${changedFiles.length} file${changedFiles.length === 1 ? "" : "s"}.`
          : "Patch did not change any files.",
      });
      await this.postEditorContext();
      await this.postWorktree(vscode.workspace.getConfiguration("nexus").get("apiBaseUrl", "http://127.0.0.1:8000"));
      return;
    }

    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      throw new Error("No active editor to apply content.");
    }

    if (message.mode === "replace-selection" && editor.selection.isEmpty) {
      throw new Error("Select a range before replacing it.");
    }

    await editor.edit((editBuilder) => {
      if (message.mode === "replace-selection") {
        editBuilder.replace(editor.selection, text);
        return;
      }

      if (message.mode === "replace-document") {
        const start = new vscode.Position(0, 0);
        const end = editor.document.lineAt(editor.document.lineCount - 1).range.end;
        editBuilder.replace(new vscode.Range(start, end), text);
        return;
      }

      editBuilder.insert(editor.selection.active, text);
    });

    this.postMessage({
      type: "toast",
      message:
        message.mode === "replace-selection"
          ? "Selection replaced in editor."
          : message.mode === "replace-document"
            ? "Document replaced in editor."
            : "Inserted into editor.",
    });
    await this.postEditorContext();
    await this.postWorktree(vscode.workspace.getConfiguration("nexus").get("apiBaseUrl", "http://127.0.0.1:8000"));
  }

  async previewPatch(message) {
    const patchText = String(message.content || "");
    if (!patchText) {
      throw new Error("No patch content provided for preview.");
    }

    const filePatches = parseUnifiedDiff(patchText);
    const files = filePatches.map((patch) => {
      let added = 0;
      let deleted = 0;
      for (const hunk of patch.hunks) {
        for (const line of hunk.lines) {
          if (line.startsWith("+")) added += 1;
          if (line.startsWith("-")) deleted += 1;
        }
      }
      return {
        path: patch.path,
        added,
        deleted,
        hunks: patch.hunks.length,
        isNewFile: patch.isNewFile,
      };
    });

    this.postMessage({
      type: "patchPreview",
      requestId: message.requestId,
      preview: {
        summary: files.length ? `Patch will update ${files.length} file${files.length === 1 ? "" : "s"}.` : "No file changes detected.",
        files,
        sourcePatch: patchText,
      },
    });
  }

  async openPatchDiff(message) {
    const patchText = String(message.content || "");
    const targetPath = String(message.path || "");
    if (!patchText || !targetPath) {
      throw new Error("Patch diff preview requires both patch content and target path.");
    }

    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
      throw new Error("Open a workspace folder before previewing a patch diff.");
    }

    const patch = parseUnifiedDiff(patchText).find((item) => item.path === targetPath);
    if (!patch) {
      throw new Error(`No patch entry found for ${targetPath}.`);
    }

    const targetUri = vscode.Uri.joinPath(workspaceFolder.uri, targetPath);
    let originalText = "";
    try {
      originalText = Buffer.from(await vscode.workspace.fs.readFile(targetUri)).toString("utf8");
    } catch (error) {
      if (!patch.isNewFile) {
        throw error;
      }
    }

    const nextText = applyPatchToText(originalText, patch);
    const leftDoc = await vscode.workspace.openTextDocument({
      content: originalText,
      language: guessLanguageFromPath(targetPath),
    });
    const rightDoc = await vscode.workspace.openTextDocument({
      content: nextText,
      language: guessLanguageFromPath(targetPath),
    });

    await vscode.commands.executeCommand(
      "vscode.diff",
      leftDoc.uri,
      rightDoc.uri,
      `Patch Preview: ${targetPath}`
    );
  }

  async openWorkspaceFile(message) {
    const targetPath = String(message.path || "");
    if (!targetPath) {
      throw new Error("No file path provided.");
    }
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
      throw new Error("Open a workspace folder before opening files.");
    }
    const targetUri = vscode.Uri.joinPath(workspaceFolder.uri, targetPath);
    const document = await vscode.workspace.openTextDocument(targetUri);
    await vscode.window.showTextDocument(document, { preview: false });
  }

  async applyUnifiedDiff(patchText) {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
      throw new Error("Open a workspace folder before applying a patch.");
    }

    const filePatches = parseUnifiedDiff(patchText);
    if (!filePatches.length) {
      throw new Error("No unified diff file patches were found.");
    }

    const changedFiles = [];
    for (const patch of filePatches) {
      if (!patch.path) continue;
      const targetUri = vscode.Uri.joinPath(workspaceFolder.uri, patch.path);
      let originalText = "";
      try {
        originalText = Buffer.from(await vscode.workspace.fs.readFile(targetUri)).toString("utf8");
      } catch (error) {
        if (!patch.isNewFile) {
          throw error;
        }
      }

      const nextText = applyPatchToText(originalText, patch);
      if (nextText === originalText) continue;
      await vscode.workspace.fs.writeFile(targetUri, Buffer.from(nextText, "utf8"));
      changedFiles.push(patch.path);
    }
    return changedFiles;
  }

  buildMessagesWithContext(messages, editorContext, options) {
    if (!options.includeEditorContext || !editorContext?.hasEditor) {
      return messages;
    }

    const contextParts = [
      `## Active editor`,
      `File: ${editorContext.relativePath || editorContext.fileName}`,
      `Language: ${editorContext.languageId || "unknown"}`,
    ];

    if (options.includeSelection && editorContext.selectionText) {
      contextParts.push(`Selection: ${editorContext.selectionRange || "selected text"}`);
      contextParts.push("```");
      contextParts.push(editorContext.selectionText.slice(0, 4000));
      contextParts.push("```");
    } else if (options.includeFileSnippet && editorContext.fileSnippet) {
      contextParts.push("Visible file context:");
      contextParts.push("```");
      contextParts.push(editorContext.fileSnippet.slice(0, 4000));
      contextParts.push("```");
    }

    if (options.includeDiagnostics && editorContext.diagnostics?.length) {
      contextParts.push("Diagnostics:");
      for (const item of editorContext.diagnostics) {
        contextParts.push(`- [${item.severity}] ${item.range} ${item.message}`);
      }
    }

    const systemMessage = {
      role: "system",
      content:
        "You are running inside VS Code. Prefer answers that are grounded in the active editor context when relevant.\n\n" +
        contextParts.join("\n"),
    };

    return [systemMessage, ...messages];
  }

  async streamChatCompletion(response) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const raw = line.slice(6).trim();
        if (!raw || raw === "[DONE]") continue;
        try {
          const parsed = JSON.parse(raw);
          const delta = parsed.choices?.[0]?.delta || {};
          if (delta.reasoning_content) {
            this.postMessage({ type: "thinking", content: delta.reasoning_content });
          }
          if (delta.content) {
            this.postMessage({ type: "chunk", content: delta.content });
          }
        } catch (_) {
          // ignore malformed SSE lines
        }
      }
    }
    this.postMessage({ type: "done" });
  }

  async streamAgentEvents(response) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const raw = line.slice(6).trim();
        if (!raw) continue;
        try {
          this.postMessage({ type: "agentEvent", event: JSON.parse(raw) });
        } catch (_) {
          // ignore malformed SSE lines
        }
      }
    }
    this.postMessage({ type: "done" });
  }

  postMessage(message) {
    if (this.view) {
      this.view.webview.postMessage(message);
    }
  }

  getHtml(webview) {
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "media", "main.js"));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "media", "styles.css"));
    const nonce = String(Date.now());
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; img-src ${webview.cspSource} https: data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';"
  />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${styleUri}" />
  <title>Nexus</title>
</head>
<body>
  <div class="app">
    <div class="topbar">
      <div class="topbar-head">
        <div class="topbar-title">Nexus</div>
        <div class="topbar-meta">
          <div id="workspaceName" class="topbar-subtitle">Current workspace</div>
        <button id="openSettings" class="icon-btn" aria-label="Open settings" title="Settings">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4">
            <path d="M6.5 1.5h3M2 4.5h7M11 4.5h3M1.5 8h5M9.5 8h5M4.5 11.5h10M1.5 11.5h1"/>
            <circle cx="9.5" cy="1.5" r="1.5"/>
            <circle cx="9" cy="4.5" r="1.5"/>
            <circle cx="6.5" cy="8" r="1.5"/>
            <circle cx="3" cy="11.5" r="1.5"/>
          </svg>
        </button>
        </div>
      </div>
    </div>

    <div id="messages" class="messages"></div>

    <div class="composer">
      <textarea id="prompt" rows="4" placeholder="Ask Nexus about this workspace..."></textarea>
      <div class="composer-toolbar">
        <select id="modeSelect" class="toolbar-select mode-select" title="Mode">
          <option value="chat">Chat</option>
          <option value="agent">Agent</option>
          <option value="plan">Plan</option>
        </select>
        <div class="model-cluster">
          <div class="meter-wrap">
            <button id="contextMeter" class="context-meter" type="button" aria-label="Context usage">
              <div id="contextMeterInner" class="context-meter-inner"></div>
            </button>
            <div id="contextTooltip" class="context-tooltip hidden">
              <div class="context-tooltip-title">Context window</div>
              <div id="contextTooltipMeta" class="context-tooltip-meta">0 / 258k tokens used</div>
              <div class="context-tooltip-note">Nexus automatically compacts this context.</div>
            </div>
          </div>
          <select id="model" class="model-select"><option value="">Default</option></select>
        </div>
        <select id="modePreset" class="toolbar-select preset-select" title="Mode detail">
          <option value="default">Default</option>
          <option value="fast">Fast</option>
          <option value="thinking">Thinking</option>
        </select>
        <button id="send" class="send-btn icon-send" type="button" aria-label="Send" title="Send">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor">
            <path d="M14.7 1.3a.75.75 0 0 0-.8-.16l-11 4.5a.75.75 0 0 0 .06 1.41l4.22 1.27 1.27 4.22a.75.75 0 0 0 1.4.05l4.7-10.5a.75.75 0 0 0-.15-.79ZM8.5 11.05 7.63 8.2a.75.75 0 0 0-.5-.5L4.28 6.83l8.1-3.32-3.88 7.54Z"/>
          </svg>
        </button>
      </div>
      <div id="modeHint" class="mode-hint">Direct answers with optional RAG and memory.</div>
    </div>
  </div>
  <div id="patchPreviewModal" class="modal-shell hidden">
    <div class="modal-card">
      <div class="modal-head">
        <div class="modal-title">Patch Preview</div>
        <button id="closePatchPreview" class="ghost">Close</button>
      </div>
      <div id="patchPreviewSummary" class="modal-summary"></div>
      <div id="patchPreviewFiles" class="modal-files"></div>
      <div class="modal-actions">
        <button id="rejectPatchPreview" class="ghost">Cancel</button>
        <button id="applyPatchPreview" class="mode active">Apply Patch</button>
      </div>
    </div>
  </div>
  <div id="settingsModal" class="modal-shell hidden">
    <div class="modal-card settings-card">
      <div class="modal-head">
        <div class="modal-title">Settings</div>
        <button id="closeSettings" class="ghost">Close</button>
      </div>
      <div class="controls">
        <label>API URL</label>
        <input id="baseUrl" type="text" placeholder="http://127.0.0.1:8000" />
        <div class="row">
          <div class="grow">
            <label>Workspace</label>
            <div id="workspaceInfo" class="readonly-field">Current workspace</div>
          </div>
        </div>
        <div class="row toggles">
          <label><input id="useRag" type="checkbox" checked /> RAG</label>
          <label><input id="useMemory" type="checkbox" checked /> Memory</label>
        </div>
        <div class="row toggles">
          <label><input id="includeEditorContext" type="checkbox" checked /> Editor context</label>
          <label><input id="includeSelection" type="checkbox" checked /> Selection</label>
          <label><input id="includeDiagnostics" type="checkbox" checked /> Diagnostics</label>
        </div>
        <div class="context-inline">
          <div id="editorContextSummary" class="context-summary">No active editor.</div>
          <div id="editorContextMeta" class="context-meta"></div>
          <div class="context-actions">
            <button id="refreshContext" class="ghost">Refresh</button>
            <button id="insertFile" class="pill-action">Use File</button>
            <button id="insertSelection" class="pill-action">Use Selection</button>
            <button id="insertDiagnostics" class="pill-action">Use Diagnostics</button>
          </div>
        </div>
        <div class="row actions">
          <button id="refreshModels">Refresh Models</button>
          <button id="indexWorkspace">Index Workspace</button>
          <button id="refreshWorktree">Refresh Git</button>
        </div>
      </div>
    </div>
  </div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

function severityLabel(severity) {
  switch (severity) {
    case vscode.DiagnosticSeverity.Error:
      return "error";
    case vscode.DiagnosticSeverity.Warning:
      return "warning";
    case vscode.DiagnosticSeverity.Information:
      return "info";
    case vscode.DiagnosticSeverity.Hint:
      return "hint";
    default:
      return "info";
  }
}

function stripTrailingSlash(value) {
  return String(value || "").replace(/\/$/, "");
}

function deactivate() {}

function guessLanguageFromPath(filePath) {
  const name = String(filePath || "").toLowerCase();
  if (name.endsWith(".py")) return "python";
  if (name.endsWith(".js") || name.endsWith(".cjs") || name.endsWith(".mjs")) return "javascript";
  if (name.endsWith(".ts")) return "typescript";
  if (name.endsWith(".tsx")) return "typescriptreact";
  if (name.endsWith(".jsx")) return "javascriptreact";
  if (name.endsWith(".json")) return "json";
  if (name.endsWith(".md")) return "markdown";
  if (name.endsWith(".css")) return "css";
  if (name.endsWith(".html")) return "html";
  if (name.endsWith(".yaml") || name.endsWith(".yml")) return "yaml";
  return "plaintext";
}

function parseUnifiedDiff(patchText) {
  const lines = String(patchText || "").replace(/\r/g, "").split("\n");
  const files = [];
  let current = null;
  let currentHunk = null;

  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      current = null;
      currentHunk = null;
      continue;
    }
    if (line.startsWith("--- ")) {
      const oldPath = normalizePatchPath(line.slice(4).trim());
      current = {
        oldPath,
        path: oldPath,
        isNewFile: oldPath === "",
        hunks: [],
      };
      currentHunk = null;
      continue;
    }
    if (line.startsWith("+++ ")) {
      if (!current) continue;
      const newPath = normalizePatchPath(line.slice(4).trim());
      current.path = newPath || current.path;
      current.isNewFile = current.oldPath === "";
      files.push(current);
      continue;
    }
    if (line.startsWith("@@ ")) {
      if (!current) continue;
      const match = /@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (!match) continue;
      currentHunk = {
        oldStart: Number(match[1]),
        newStart: Number(match[3]),
        lines: [],
      };
      current.hunks.push(currentHunk);
      continue;
    }
    if (!currentHunk) continue;
    if (line.startsWith("\\ No newline at end of file")) continue;
    if (/^[ +\-]/.test(line)) {
      currentHunk.lines.push(line);
    }
  }

  return files.filter((file) => file.path && file.hunks.length);
}

function normalizePatchPath(value) {
  const path = String(value || "").trim();
  if (!path || path === "/dev/null") return "";
  return path.replace(/^[ab]\//, "");
}

function applyPatchToText(text, patch) {
  const lines = text === "" ? [] : text.replace(/\r/g, "").split("\n");
  let offset = 0;

  for (const hunk of patch.hunks) {
    const expected = hunk.lines
      .filter((line) => line.startsWith(" ") || line.startsWith("-"))
      .map((line) => line.slice(1));
    const preferredStart = Math.max(0, hunk.oldStart - 1 + offset);
    const start = findHunkStart(lines, expected, preferredStart);
    if (start < 0) {
      throw new Error(`Could not find patch context for ${patch.path}`);
    }

    let cursor = start;
    let consumed = 0;
    const replacement = [];

    for (const line of hunk.lines) {
      const marker = line[0];
      const content = line.slice(1);
      if (marker === " ") {
        if (lines[cursor] !== content) {
          throw new Error(`Patch context mismatch in ${patch.path}`);
        }
        replacement.push(lines[cursor]);
        cursor += 1;
        consumed += 1;
      } else if (marker === "-") {
        if (lines[cursor] !== content) {
          throw new Error(`Patch deletion mismatch in ${patch.path}`);
        }
        cursor += 1;
        consumed += 1;
      } else if (marker === "+") {
        replacement.push(content);
      }
    }

    lines.splice(start, consumed, ...replacement);
    offset += replacement.length - consumed;
  }

  return lines.join("\n");
}

function findHunkStart(lines, expected, preferredStart) {
  const exact = matchAt(lines, expected, preferredStart) ? preferredStart : -1;
  if (exact >= 0) return exact;
  const maxDistance = Math.max(lines.length, 200);
  for (let distance = 1; distance <= maxDistance; distance += 1) {
    const before = preferredStart - distance;
    if (before >= 0 && matchAt(lines, expected, before)) return before;
    const after = preferredStart + distance;
    if (after <= lines.length && matchAt(lines, expected, after)) return after;
  }
  return -1;
}

function matchAt(lines, expected, start) {
  if (!expected.length) return start >= 0 && start <= lines.length;
  if (start < 0 || start + expected.length > lines.length) return false;
  for (let index = 0; index < expected.length; index += 1) {
    if (lines[start + index] !== expected[index]) return false;
  }
  return true;
}

module.exports = {
  activate,
  deactivate,
};
