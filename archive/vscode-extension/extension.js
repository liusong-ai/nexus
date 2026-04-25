let vscode;
try {
  vscode = require("vscode");
} catch (_) {
  const noop = () => {};
  vscode = {
    window: {
      createOutputChannel: () => ({ appendLine: noop, error: noop }),
      registerWebviewViewProvider: noop,
      onDidChangeActiveTextEditor: noop,
      onDidChangeTextEditorSelection: noop,
      showWarningMessage: noop,
      showInformationMessage: noop,
      showTextDocument: noop,
      activeTextEditor: null,
    },
    commands: { executeCommand: async () => {} },
    workspace: {
      onDidChangeWorkspaceFolders: noop,
      getWorkspaceFolder: () => null,
      getConfiguration: () => ({ get: (_k, fallback) => fallback }),
      workspaceFolders: [],
      fs: {
        readFile: async () => Buffer.from(""),
        writeFile: async () => {},
        delete: async () => {},
        readDirectory: async () => [],
      },
      openTextDocument: async () => ({ uri: { fsPath: "" } }),
      asRelativePath: (v) => v,
    },
    languages: { registerCodeActionsProvider: noop },
    Uri: {
      joinPath: (...parts) => ({ fsPath: parts.map((p) => p?.fsPath || p).join("/") }),
    },
    Position: class Position { constructor(line, character) { this.line = line; this.character = character; } },
    Range: class Range { constructor(start, end) { this.start = start; this.end = end; } },
    ViewColumn: { Beside: 2 },
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    CodeAction: class CodeAction { constructor(title, kind) { this.title = title; this.kind = kind; } },
    CodeActionKind: { QuickFix: "quickfix" },
    FileType: { Directory: 2 },
  };
}
const log = vscode.window.createOutputChannel("Nexus");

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
      await provider.sendSelectionPrompt("Please help with this selection from");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("nexus.askSelection", async () => {
      await provider.sendSelectionPrompt("Please help with this selection from");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("nexus.explainSelection", async () => {
      await provider.sendSelectionPrompt("Explain this code selection from");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("nexus.refactorSelection", async () => {
      await provider.sendSelectionPrompt("Refactor this selection from");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("nexus.fixSelection", async () => {
      await provider.sendSelectionPrompt("Fix issues in this selection from");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("nexus.fixDiagnostic", async (payload) => {
      await provider.sendDiagnosticPrompt("Fix this diagnostic in", payload);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("nexus.explainDiagnostic", async (payload) => {
      await provider.sendDiagnosticPrompt("Explain this diagnostic in", payload);
    })
  );

  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(
      [{ scheme: "file" }, { scheme: "untitled" }],
      {
        provideCodeActions(document, _range, actionContext) {
          const diagnostics = (actionContext.diagnostics || []).filter(Boolean);
          if (!diagnostics.length) return [];
          return diagnostics.flatMap((diagnostic) => {
            const payload = {
              uri: document.uri.toString(),
              start: {
                line: diagnostic.range.start.line,
                character: diagnostic.range.start.character,
              },
              end: {
                line: diagnostic.range.end.line,
                character: diagnostic.range.end.character,
              },
              message: diagnostic.message,
              severity: severityLabel(diagnostic.severity),
            };

            const fixAction = new vscode.CodeAction("Fix with Nexus", vscode.CodeActionKind.QuickFix);
            fixAction.command = {
              command: "nexus.fixDiagnostic",
              title: "Fix with Nexus",
              arguments: [payload],
            };
            fixAction.diagnostics = [diagnostic];

            const explainAction = new vscode.CodeAction("Explain with Nexus", vscode.CodeActionKind.QuickFix);
            explainAction.command = {
              command: "nexus.explainDiagnostic",
              title: "Explain with Nexus",
              arguments: [payload],
            };
            explainAction.diagnostics = [diagnostic];

            return [fixAction, explainAction];
          });
        },
      },
      {
        providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
      }
    )
  );

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(() => provider.postState())
  );

  context.subscriptions.push(
    vscode.window.onDidChangeTextEditorSelection(() => provider.postEditorContext())
  );

  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => provider.postState())
  );
}

class NexusViewProvider {
  static viewType = "nexus.chatView";

  constructor(context) {
    this.context = context;
    this.view = undefined;
    this.currentAbort = null;
  }

  getCurrentWorkspace() {
    const activeUri = vscode.window.activeTextEditor?.document?.uri;
    const activeFolder = activeUri ? vscode.workspace.getWorkspaceFolder(activeUri) : null;
    const fallbackFolder = vscode.workspace.workspaceFolders?.[0];
    const folder = activeFolder || fallbackFolder || null;
    return {
      folder,
      project: folder?.name || "",
      workspacePath: folder?.uri?.fsPath || "",
      source: activeFolder ? "active-editor" : fallbackFolder ? "first-workspace-folder" : "none",
    };
  }

  async probeApiBaseUrl(baseUrl) {
    const candidate = stripTrailingSlash(baseUrl || "");
    if (!candidate) return false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    try {
      const response = await fetch(`${candidate}/v1/health`, {
        method: "GET",
        signal: controller.signal,
      });
      return response.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async resolveApiBaseUrl(configuredBaseUrl) {
    const candidates = [];
    const add = (value) => {
      const normalized = stripTrailingSlash(value || "");
      if (!normalized) return;
      if (!candidates.includes(normalized)) candidates.push(normalized);
    };

    add(configuredBaseUrl);
    add("http://127.0.0.1:7860");
    add("http://127.0.0.1:8000");

    for (const candidate of candidates) {
      if (await this.probeApiBaseUrl(candidate)) {
        if (candidate !== stripTrailingSlash(configuredBaseUrl || "")) {
          log.appendLine(`[startup] auto-detected Nexus API at ${candidate}`);
        }
        return candidate;
      }
    }

    return stripTrailingSlash(configuredBaseUrl || "http://127.0.0.1:7860");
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
          case "showDiff":
            await this.showFileDiff(message.path, message.diff);
            break;
          case "revertFile":
            await this.revertFiles([{ path: message.path, isNewFile: Boolean(message.isNewFile) }], null);
            break;
          case "revertFiles":
            await this.revertFiles(message.files || message.paths || [], message.gitSha || null);
            break;
          case "cancelTask":
            await this.cancelTask(message.taskId, message.baseUrl || "");
            break;
          case "approveToolCall":
            await this.approveToolCall(message.requestId, message.approved, message.baseUrl || "");
            break;
          case "insertContext":
            await this.insertContextIntoComposer(message.part);
            break;
          case "attachFile":
            await this.handleAttachFile(message.imageOnly === true);
            break;
          case "cancel":
            if (this.currentAbort) {
              this.currentAbort.abort();
              this.currentAbort = null;
            }
            break;
          case "saveSession":
            await this.handleSaveSession(message);
            break;
          case "newSession":
            await this.handleNewSession(message);
            break;
          case "loadSession":
            await this.handleLoadSession(message);
            break;
          case "deleteSession":
            await this.handleDeleteSession(message);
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
    const { project, workspacePath, source } = this.getCurrentWorkspace();
    const configuredBaseUrl = config.get("apiBaseUrl", "http://127.0.0.1:7860");
    const baseUrl = await this.resolveApiBaseUrl(configuredBaseUrl);
    this.postMessage({
      type: "state",
      baseUrl,
      mode: config.get("defaultMode", "agent"),
      project,
      workspacePath,
      workspaceSource: source,
    });
    this.postMessage({ type: "sessions", sessions: this._loadSessions(workspacePath) });
    await this.postEditorContext();
    await this.postWorktree(undefined);
    try {
      await this.handleRefreshModels(baseUrl);
    } catch (error) {
      log.appendLine(
        `[startup] model refresh failed for ${baseUrl}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    await this.handleProjectHealth(baseUrl, project, workspacePath);
  }

  async postEditorContext() {
    if (!this.view) return;
    this.postMessage({
      type: "editorContext",
      context: this.getEditorContext(),
    });
  }

  async postWorktree(_baseUrl, requestId) {
    if (!this.view) return;
    try {
      const data = await this.getWorkspaceWorktree();
      this.postMessage({ type: "worktree", data, requestId });
    } catch (error) {
      this.postMessage({
        type: "worktree",
        data: { summary: "", files: [], error: error instanceof Error ? error.message : String(error) },
        requestId,
      });
    }
  }

  // Returns the set of changed file paths from the worktree API (for before/after diff)
  async getWorktreePaths(_baseUrl) {
    try {
      const data = await this.getWorkspaceWorktree();
      return new Set((data.files || []).map((f) => f.path || "").filter(Boolean));
    } catch {
      return new Set();
    }
  }

  // Only posts a worktree card if files were added or modified during the request
  async postWorktreeIfChanged(_baseUrl, requestId, pathsBefore) {
    if (!this.view) return;
    try {
      const data = await this.getWorkspaceWorktree();
      const files = data.files || [];
      // Keep only files that are new or weren't in the before snapshot
      const newFiles = files.filter((f) => f.path && !pathsBefore.has(f.path));
      if (!newFiles.length) return; // nothing changed during this session
      this.postMessage({
        type: "worktree",
        data: { ...data, files: newFiles, summary: `${newFiles.length} file${newFiles.length === 1 ? "" : "s"} changed` },
        requestId,
      });
    } catch {
      // silently ignore — worktree card is optional
    }
  }

  async getWorkspaceWorktree() {
    const { workspacePath } = this.getCurrentWorkspace();
    if (!workspacePath) {
      return { summary: "", files: [] };
    }

    const path = require("path");
    const cp = require("child_process");

    const runGit = (args, cwd) => {
      try {
        return cp.execFileSync("git", args, {
          cwd,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trimEnd();
      } catch {
        return "";
      }
    };

    const repoRoot = runGit(["rev-parse", "--show-toplevel"], workspacePath);
    if (!repoRoot) {
      return { summary: "", files: [] };
    }

    const workspaceRoot = path.resolve(workspacePath);
    const repoPath = path.resolve(repoRoot);
    const workspacePrefix = workspaceRoot.startsWith(repoPath)
      ? path.relative(repoPath, workspaceRoot).replace(/\\/g, "/")
      : "";

    const isInScope = (gitPath) => {
      if (!gitPath) return false;
      const normalized = gitPath.replace(/\\/g, "/");
      if (!workspacePrefix) return true;
      return normalized === workspacePrefix || normalized.startsWith(`${workspacePrefix}/`);
    };

    const toWorkspacePath = (gitPath) => {
      const normalized = gitPath.replace(/\\/g, "/");
      if (!workspacePrefix) return normalized;
      if (normalized === workspacePrefix) return path.basename(workspaceRoot);
      return normalized.startsWith(`${workspacePrefix}/`)
        ? normalized.slice(workspacePrefix.length + 1)
        : normalized;
    };

    const statusOut = runGit(["status", "--short"], repoRoot);
    const numstatOut = runGit(["diff", "--numstat"], repoRoot);

    const statusMap = new Map();
    for (const line of statusOut.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const code = line.slice(0, 2).trim() || "??";
      const rawPath = line.slice(3).trim().split(" -> ").pop();
      if (!isInScope(rawPath)) continue;
      statusMap.set(toWorkspacePath(rawPath), code);
    }

    const files = [];
    let addedTotal = 0;
    let deletedTotal = 0;
    for (const line of numstatOut.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const parts = line.split("\t");
      if (parts.length !== 3) continue;
      const [addedRaw, deletedRaw, rawPath] = parts;
      if (!isInScope(rawPath)) continue;
      const added = /^\d+$/.test(addedRaw) ? Number(addedRaw) : 0;
      const deleted = /^\d+$/.test(deletedRaw) ? Number(deletedRaw) : 0;
      const relPath = toWorkspacePath(rawPath);
      addedTotal += added;
      deletedTotal += deleted;
      files.push({
        path: relPath,
        status: statusMap.get(relPath) || "M",
        added,
        deleted,
      });
    }

    for (const [relPath, code] of statusMap.entries()) {
      if (files.some((file) => file.path === relPath)) continue;
      files.push({
        path: relPath,
        status: code,
        added: 0,
        deleted: 0,
      });
    }

    return {
      repo: workspaceRoot,
      summary: files.length ? `${files.length} file${files.length === 1 ? "" : "s"} changed` : "",
      files,
    };
  }

  async pushSelectionToComposer() {
    return this.sendSelectionPrompt("Please help with this selection from");
  }

  async sendSelectionPrompt(prefix) {
    await vscode.commands.executeCommand("workbench.view.extension.nexus");
    await this.postEditorContext();
    const context = this.getEditorContext();
    if (context.selectionText) {
      this.postMessage({
        type: "composerInsert",
        content: `${prefix} ${context.relativePath || context.fileName}:\n\n${context.selectionText}`,
      });
    } else {
      vscode.window.showInformationMessage("Nexus: no selected text in the active editor.");
    }
  }

  async sendDiagnosticPrompt(prefix, payload) {
    const uri = payload?.uri ? vscode.Uri.parse(payload.uri) : vscode.window.activeTextEditor?.document?.uri;
    if (!uri) {
      vscode.window.showInformationMessage("Nexus: no active diagnostic context.");
      return;
    }

    const document = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(document, { preview: false, preserveFocus: false });
    const start = payload?.start
      ? new vscode.Position(Number(payload.start.line || 0), Number(payload.start.character || 0))
      : new vscode.Position(0, 0);
    const end = payload?.end
      ? new vscode.Position(Number(payload.end.line || 0), Number(payload.end.character || 0))
      : start;
    const range = new vscode.Range(start, end);
    editor.selection = new vscode.Selection(start, end);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);

    await vscode.commands.executeCommand("workbench.view.extension.nexus");
    await this.postEditorContext();

    const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
    const relativePath = workspaceFolder ? require("path").relative(workspaceFolder.uri.fsPath, document.uri.fsPath) : document.uri.fsPath;
    const snippet = document.getText(range).slice(0, 3000);
    const message = `${prefix} ${relativePath} (${payload?.severity || "issue"} ${start.line + 1}:${start.character + 1}): ${payload?.message || "Diagnostic"}\n\n${snippet ? `Code:\n\n${snippet}` : ""}`;
    this.postMessage({
      type: "composerInsert",
      content: message.trim(),
    });
  }

  async handleAttachFile(imageOnly) {
    const fs = require("fs");
    const path = require("path");
    const filters = imageOnly
      ? { Images: ["png", "jpg", "jpeg", "gif", "webp", "bmp"] }
      : { "Text files": ["txt", "md", "json", "yaml", "yml", "toml", "csv", "xml", "html", "css", "js", "ts", "py", "go", "rs", "java", "c", "cpp", "h"], Images: ["png", "jpg", "jpeg", "gif", "webp", "bmp"] };
    const uris = await vscode.window.showOpenDialog({
      canSelectMany: false,
      openLabel: imageOnly ? "Attach Image" : "Attach File",
      filters,
    });
    if (!uris || !uris.length) return;
    const filePath = uris[0].fsPath;
    const name = path.basename(filePath);
    const ext = path.extname(name).toLowerCase().slice(1);
    const imageExts = ["png", "jpg", "jpeg", "gif", "webp", "bmp"];
    if (imageExts.includes(ext)) {
      const buf = fs.readFileSync(filePath);
      const mimeType = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`;
      const dataUrl = `data:${mimeType};base64,${buf.toString("base64")}`;
      this.postMessage({ type: "attachedImage", name, dataUrl, mimeType });
    } else {
      // Text file — insert content as fenced code block in composer
      const text = fs.readFileSync(filePath, "utf8");
      const lang = ext || "text";
      this.postMessage({
        type: "composerInsert",
        content: `\`\`\`${lang}\n// ${name}\n${text}\n\`\`\``,
      });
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

  async handleProjectHealth(baseUrl, project, workspacePath = "") {
    const resolvedProject = (project || "").trim();
    if (!resolvedProject) {
      this.postMessage({ type: "projectHealth", health: null });
      return;
    }
    try {
      const response = await fetch(
        `${stripTrailingSlash(baseUrl)}/v1/projects/health?project=${encodeURIComponent(resolvedProject)}`
      );
      if (!response.ok) {
        throw new Error(`Project health request failed: ${response.status}`);
      }
      const health = await response.json();
      this.postMessage({
        type: "projectHealth",
        health: {
          ...health,
          workspacePath: workspacePath || health.workspace_root || "",
        },
      });
    } catch (error) {
      this.postMessage({
        type: "projectHealth",
        health: {
          project: resolvedProject,
          workspacePath,
          indexed: false,
          empty: true,
          stale: false,
          indexed_files: 0,
          vector_nodes: 0,
          error: error instanceof Error ? error.message : String(error),
        },
      });
    }
  }

  async handleIndexWorkspace(message) {
    const { project: currentProject, workspacePath: currentWorkspacePath } = this.getCurrentWorkspace();
    const root = currentWorkspacePath || message.workspacePath;
    if (!root) {
      throw new Error("No workspace folder is open.");
    }
    const project = currentProject || message.project || require("path").basename(root);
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
    await this.handleProjectHealth(message.baseUrl, project, root);
  }

  // ── Session management ──────────────────────────────────────────────────────

  _sessionKey(workspacePath) {
    return `nexus.sessions.${workspacePath || "global"}`;
  }

  _loadSessions(workspacePath) {
    return this.context.globalState.get(this._sessionKey(workspacePath), []);
  }

  async _saveSessions(workspacePath, sessions) {
    await this.context.globalState.update(this._sessionKey(workspacePath), sessions);
  }

  _makeSessionTitle(messages) {
    const first = messages.find((m) => m.role === "user");
    if (!first) return "New conversation";
    const raw = typeof first.content === "string"
      ? first.content
      : (first.content?.find?.((c) => c.type === "text")?.text || "New conversation");
    return raw.slice(0, 48).trim() + (raw.length > 48 ? "…" : "");
  }

  async handleSaveSession(message) {
    const { messages, mode, workspacePath, sessionId } = message;
    if (!messages || messages.length < 2) return;
    const sessions = this._loadSessions(workspacePath);
    const title = this._makeSessionTitle(messages);
    const now = Date.now();
    const idx = sessions.findIndex((s) => s.id === sessionId);
    if (idx >= 0) {
      sessions[idx] = { ...sessions[idx], title, messages, updatedAt: now, mode };
    } else {
      sessions.unshift({ id: sessionId || String(now), title, messages, createdAt: now, updatedAt: now, mode, workspacePath });
    }
    if (sessions.length > 50) sessions.splice(50);
    await this._saveSessions(workspacePath, sessions);
    this.postMessage({ type: "sessions", sessions });
  }

  async handleNewSession(message) {
    const { workspacePath } = message;
    const sessions = this._loadSessions(workspacePath);
    this.postMessage({ type: "newSessionReady", sessions });
  }

  async handleLoadSession(message) {
    const { id, workspacePath } = message;
    const sessions = this._loadSessions(workspacePath);
    const session = sessions.find((s) => s.id === id);
    if (session) {
      this.postMessage({ type: "sessionLoaded", session });
    }
  }

  async handleDeleteSession(message) {
    const { id, workspacePath } = message;
    const sessions = this._loadSessions(workspacePath);
    const idx = sessions.findIndex((s) => s.id === id);
    if (idx >= 0) sessions.splice(idx, 1);
    await this._saveSessions(workspacePath, sessions);
    this.postMessage({ type: "sessions", sessions });
  }

  // ────────────────────────────────────────────────────────────────────────────

  async handleSend(message) {
    const baseUrl = stripTrailingSlash(message.baseUrl);
    const mode = message.mode || "chat";
    const { project: currentProject, workspacePath: currentWorkspacePath } = this.getCurrentWorkspace();
    const workspacePath = currentWorkspacePath || message.workspacePath || "";
    const project = currentProject || message.project || "";
    const workspaceSnapshot = await this.getWorkspaceSnapshot();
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
      includeFileSnippet: message.includeFileSnippet !== false && mode === "chat",
      workspacePath,
      project,
      workspaceSnapshot,
      mode,
    });

    const modePreset = message.modePreset || "default";
    const permissions = message.permissions || "default";
    const presetOverrides =
      modePreset === "fast"
        ? { max_tokens: 1024, temperature: 0.3 }
        : modePreset === "thinking"
          ? { temperature: 0.6, max_tokens: 16384 }
          : {};
    const permOverrides =
      permissions === "full"
        ? { terminal_allow_all: true }
        : permissions === "readonly"
          ? { tools_readonly: true }
          : {};

    const payload =
      mode === "chat"
        ? {
            messages,
            model: message.model || undefined,
            project,
            use_rag: message.useRag !== false,
            use_memory: message.useMemory !== false,
            stream: true,
            ...presetOverrides,
            ...permOverrides,
          }
        : {
            messages,
            model: message.model || undefined,
            project: project || undefined,
            workspace_root: workspacePath || undefined,
            task_id: message.taskId || undefined,
            require_approval: permissions === "default",
            ...presetOverrides,
            ...permOverrides,
          };

    const abort = new AbortController();
    this.currentAbort = abort;

    let response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: abort.signal,
      });
    } catch (error) {
      this.currentAbort = null;
      if (error instanceof Error && error.name === "AbortError") {
        this.postMessage({ type: "done" });
        return;
      }
      throw error;
    }

    if (!response.ok || !response.body) {
      this.currentAbort = null;
      throw new Error(`Chat request failed: ${response.status}`);
    }

    // Snapshot git paths before the request so we can diff afterwards
    const pathsBefore = mode !== "chat" ? await this.getWorktreePaths(baseUrl) : null;

    if (mode === "chat") {
      await this.streamChatCompletion(response, abort.signal);
    } else {
      await this.streamAgentEvents(response, abort.signal);
    }
    this.currentAbort = null;

    // Only attach a worktree card when the agent actually changed files
    if (pathsBefore !== null) {
      await this.postWorktreeIfChanged(baseUrl, message.requestId, pathsBefore);
    }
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
      await this.postWorktree(vscode.workspace.getConfiguration("nexus").get("apiBaseUrl", "http://127.0.0.1:7860"));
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
    await this.postWorktree(vscode.workspace.getConfiguration("nexus").get("apiBaseUrl", "http://127.0.0.1:7860"));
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

    const { folder: workspaceFolder } = this.getCurrentWorkspace();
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
    const { folder: workspaceFolder } = this.getCurrentWorkspace();
    if (!workspaceFolder) {
      throw new Error("Open a workspace folder before opening files.");
    }
    const targetUri = vscode.Uri.joinPath(workspaceFolder.uri, targetPath);
    const document = await vscode.workspace.openTextDocument(targetUri);
    await vscode.window.showTextDocument(document, { preview: false });
  }

  async revertFiles(filesOrPaths, gitSha) {
    if (!filesOrPaths || !filesOrPaths.length) return;
    const { folder: workspaceFolder } = this.getCurrentWorkspace();
    if (!workspaceFolder) return;
    const cp = require("child_process");
    const cwd = workspaceFolder.uri.fsPath;
    const files = filesOrPaths.map((entry) =>
      typeof entry === "string" ? { path: entry, isNewFile: false } : entry
    );
    const ref = gitSha || "HEAD";
    for (const file of files) {
      const p = String(file.path || "");
      if (!p) continue;
      if (file.isNewFile) {
        try {
          const targetUri = vscode.Uri.joinPath(workspaceFolder.uri, p);
          await vscode.workspace.fs.delete(targetUri, { recursive: true, useTrash: false });
        } catch (error) {
          vscode.window.showWarningMessage(`Could not remove ${p}: ${error.message || error}`);
        }
        continue;
      }
      await new Promise((resolve) => {
        cp.exec(`git checkout ${ref} -- ${JSON.stringify(p)}`, { cwd }, (err) => {
          if (err) vscode.window.showWarningMessage(`Could not revert ${p}: ${err.message}`);
          resolve();
        });
      });
    }
    const label = gitSha ? `task start (${gitSha.slice(0, 7)})` : "HEAD";
    if (files.length === 1) {
      vscode.window.showInformationMessage(`Reverted ${files[0].path} to ${label}`);
    } else {
      vscode.window.showInformationMessage(`Reverted ${files.length} files to ${label}`);
    }
    await this.postEditorContext();
    await this.postWorktree(vscode.workspace.getConfiguration("nexus").get("apiBaseUrl", "http://127.0.0.1:7860"));
  }

  async cancelTask(taskId, baseUrl) {
    if (!taskId) return;
    const url = (baseUrl || "http://127.0.0.1:7860").replace(/\/$/, "");
    try {
      await fetch(`${url}/v1/nexus/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task_id: taskId }),
      });
    } catch (e) {
      log.error("cancelTask failed:", e);
    }
    if (this.currentAbort) {
      this.currentAbort.abort();
      this.currentAbort = null;
    }
    this.postMessage({ type: "done" });
  }

  async approveToolCall(requestId, approved, baseUrl) {
    if (!requestId) return;
    const url = (baseUrl || "http://127.0.0.1:7860").replace(/\/$/, "");
    try {
      await fetch(`${url}/v1/nexus/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request_id: requestId, approved }),
      });
    } catch (e) {
      log.error("approveToolCall failed:", e);
    }
  }

  async showFileDiff(filePath, diffText) {
    if (!filePath || !diffText) return;
    // Write the diff to a temp virtual document and open it side-by-side
    const { TextEncoder } = require("util");
    const bytes = new TextEncoder().encode(diffText);
    // Use an untitled document so no file is created on disk
    const doc = await vscode.workspace.openTextDocument({
      language: "diff",
      content: diffText,
    });
    await vscode.window.showTextDocument(doc, { preview: true, viewColumn: vscode.ViewColumn.Beside });
  }

  async applyUnifiedDiff(patchText) {
    const { folder: workspaceFolder } = this.getCurrentWorkspace();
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

  async getWorkspaceSnapshot() {
    const { folder, project, workspacePath } = this.getCurrentWorkspace();
    if (!folder || !workspacePath) {
      return { project, workspacePath, entries: [] };
    }
    try {
      const entries = await vscode.workspace.fs.readDirectory(folder.uri);
      const formatted = entries
        .sort((a, b) => {
          const aDir = a[1] === vscode.FileType.Directory ? 0 : 1;
          const bDir = b[1] === vscode.FileType.Directory ? 0 : 1;
          if (aDir !== bDir) return aDir - bDir;
          return a[0].localeCompare(b[0]);
        })
        .slice(0, 24)
        .map(([name, type]) => `${name}${type === vscode.FileType.Directory ? "/" : ""}`);
      return { project, workspacePath, entries: formatted };
    } catch {
      return { project, workspacePath, entries: [] };
    }
  }

  buildMessagesWithContext(messages, editorContext, options) {
    const workspacePath = options.workspacePath || "";
    const project = options.project || "";
    const workspaceSnapshot = options.workspaceSnapshot || {};
    const mode = options.mode || "chat";
    const contextParts = [];

    if (workspacePath) {
      contextParts.push(`## Workspace`);
      contextParts.push(`Project: ${project}`);
      contextParts.push(`Root: ${workspacePath}`);
      contextParts.push(`The assistant UI is named Nexus, but the current project name is ${project}. Do not rename the project unless the files clearly indicate otherwise.`);
      contextParts.push(`When using file tools, use paths relative to this root or absolute paths under this root.`);
      if (mode === "agent" || mode === "plan") {
        contextParts.push(
          "For repository-level questions (project structure, architecture, recent updates, file layout, changelog, current project), do not rely on the open editor alone. Inspect the workspace root and relevant files before answering."
        );
      }
      if (workspaceSnapshot.entries?.length) {
        contextParts.push("Top-level entries:");
        for (const entry of workspaceSnapshot.entries) {
          contextParts.push(`- ${entry}`);
        }
      }
    }

    if (options.includeEditorContext && editorContext?.hasEditor) {
      const filePath = editorContext.fileName || "";
      // Only inject file context if the file belongs to the current workspace
      const fileInWorkspace = !workspacePath || filePath.startsWith(workspacePath);

      if (fileInWorkspace) {
        contextParts.push(`\n## Active editor hint`);
        contextParts.push(`File: ${editorContext.relativePath || filePath}`);
        contextParts.push(`Language: ${editorContext.languageId || "unknown"}`);
        contextParts.push("This open file is only a local hint. It may not represent the whole repository.");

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
      }
    }

    if (!contextParts.length) {
      return messages;
    }

    const systemMessage = {
      role: "system",
      content:
        "You are running inside VS Code. Operate on the workspace root when using file and git tools.\n\n" +
        contextParts.join("\n"),
    };

    return [systemMessage, ...messages];
  }

  async streamChatCompletion(response, signal) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (signal?.aborted) break;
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
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) throw error;
    } finally {
      reader.cancel().catch(() => {});
    }
    this.postMessage({ type: "done" });
  }

  async streamAgentEvents(response, signal) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (signal?.aborted) break;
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
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) throw error;
    } finally {
      reader.cancel().catch(() => {});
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
        <div class="topbar-left">
          <div class="topbar-title">Nexus</div>
          <div id="workspaceInfo" class="topbar-ws-badge">No workspace</div>
        </div>
        <div class="topbar-meta">
        <button id="newChatBtn" class="icon-btn" aria-label="New conversation" title="New conversation">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><path d="M11.013 1.427a1.75 1.75 0 0 1 2.474 0l1.086 1.086a1.75 1.75 0 0 1 0 2.474l-8.61 8.61c-.21.21-.47.364-.756.445l-3.251.93a.75.75 0 0 1-.927-.928l.929-3.25c.081-.286.235-.547.445-.758l8.61-8.61Zm1.414 1.06a.25.25 0 0 0-.354 0L10.811 3.75l1.439 1.44 1.263-1.263a.25.25 0 0 0 0-.354l-1.086-1.086ZM11.189 6.25 9.75 4.81l-6.286 6.287a.25.25 0 0 0-.064.108l-.558 1.953 1.953-.558a.249.249 0 0 0 .108-.064l6.286-6.286Z"/></svg>
        </button>
        <button id="historyBtn" class="icon-btn" aria-label="Conversation history" title="History">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><path d="M1.643 3.143 1.587 3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-12a1 1 0 0 1-1-1V5.829c-.12-.065-.228-.156-.317-.278L1.643 3.143ZM2 4v8h12V4H2Zm6 3.25a.75.75 0 0 1 .75.75v1.19l.72.72a.75.75 0 1 1-1.06 1.06l-.97-.97a.749.749 0 0 1-.22-.53V8a.75.75 0 0 1 .75-.75Zm1-3.25H8V2h1v2Z"/></svg>
        </button>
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

    <!-- Sessions history panel (overlay) -->
    <div id="sessionsPanel" class="sessions-panel hidden">
      <div class="sessions-panel-head">
        <span class="sessions-panel-title">History</span>
        <button id="closeSessions" class="icon-btn" title="Close">
          <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734L9.06 8l3.22 3.22a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215L8 9.06l-3.22 3.22a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"/></svg>
        </button>
      </div>
      <button id="newChatPanelBtn" class="sessions-new-btn">
        <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z"/></svg>
        New conversation
      </button>
      <div id="sessionsList" class="sessions-list"></div>
    </div>

    <div id="messages" class="messages"></div>

    <div id="changeset-panel" class="changeset-panel hidden"></div>

    <div id="activity-strip" class="activity-strip hidden" aria-live="polite" aria-label="Agent activity"></div>

    <div class="composer">
      <textarea id="prompt" rows="2" placeholder="Ask Nexus about this workspace..."></textarea>

      <!-- Hidden native selects — state holders only, not visible -->
      <select id="modeSelect" style="display:none">
        <option value="chat">Chat</option>
        <option value="agent" selected>Agent</option>
        <option value="plan">Plan</option>
      </select>
      <select id="model" style="display:none"><option value="">Default</option></select>
      <select id="modePreset" style="display:none">
        <option value="default" selected>Default</option>
        <option value="fast">Fast</option>
        <option value="thinking">Thinking</option>
      </select>

      <div class="composer-toolbar">
        <!-- Left: context add -->
        <div class="tbar-side tbar-left">
          <div class="pill-drop" id="addDrop">
            <button id="addContextBtn" class="tbar-icon-btn" type="button" title="Add context">
              <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor">
                <path d="M8 1.5a.75.75 0 0 1 .75.75v5h5a.75.75 0 0 1 0 1.5h-5v5a.75.75 0 0 1-1.5 0v-5h-5a.75.75 0 0 1 0-1.5h5v-5A.75.75 0 0 1 8 1.5Z"/>
              </svg>
            </button>
            <div class="pill-menu hidden" id="addMenu">
              <div class="pill-menu-title">Add context</div>
              <button class="pill-menu-item" data-add="file">
                <svg class="pill-menu-item-icon" viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M4 2h6l4 4v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm5 1v3.5h3.5L9 3Z"/></svg>
                Current file
              </button>
              <button class="pill-menu-item" data-add="selection">
                <svg class="pill-menu-item-icon" viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M2 4h12v1.5H2zm0 4h8v1.5H2zm0 4h6v1.5H2z"/></svg>
                Selection
              </button>
              <button class="pill-menu-item" data-add="diagnostics">
                <svg class="pill-menu-item-icon" viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M8.22 1.1a.75.75 0 0 0-1.44 0L.35 13.4A.75.75 0 0 0 1 14.5h14a.75.75 0 0 0 .65-1.1L8.22 1.1ZM8 12a.75.75 0 1 1 0 1.5A.75.75 0 0 1 8 12Zm0-6v4H7V6h1Z"/></svg>
                Diagnostics
              </button>
              <div class="pill-menu-divider"></div>
              <button class="pill-menu-item" data-add="attachText">
                <svg class="pill-menu-item-icon" viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M3 2a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V6.5L9.5 2H3Zm6 .5 3.5 3.5H9V2.5ZM4 7h8v1H4zm0 3h8v1H4z"/></svg>
                Attach text file…
              </button>
              <button class="pill-menu-item" data-add="attachImage">
                <svg class="pill-menu-item-icon" viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M1 3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V3Zm2 .5v6.8l3-3 2.5 2.5 1.5-1.5 3 3V3.5H3ZM11 6a1 1 0 1 0-2 0 1 1 0 0 0 2 0Z"/></svg>
                Attach image…
                <span style="font-size:9px;opacity:.5;margin-left:4px">vision</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Right: meter + model + send -->
        <div class="tbar-side tbar-right">
          <div class="meter-wrap">
            <button id="contextMeter" class="context-meter" type="button" aria-label="Context usage">
              <div id="contextMeterInner" class="context-meter-inner"></div>
            </button>
            <div id="contextTooltip" class="context-tooltip hidden">
              <div class="context-tooltip-title">Context window</div>
              <div id="contextTooltipMeta" class="context-tooltip-meta">0 / 32k tokens used</div>
              <div class="context-tooltip-note">Nexus automatically compacts context.</div>
            </div>
          </div>
          <div class="pill-drop" id="modelDrop">
            <button class="tbar-pill" id="modelTrigger" type="button">
              <span id="modelPillLabel">Default</span>
              <svg viewBox="0 0 10 6" width="8" height="5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:.5;flex-shrink:0"><path d="M1 1l4 4 4-4"/></svg>
            </button>
            <div class="pill-menu pill-menu-right hidden" id="modelMenu">
              <div class="pill-menu-title">Model</div>
            </div>
          </div>
          <button id="send" class="send-btn" type="button" aria-label="Send" title="Send">
            <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor">
              <path d="M14.7 1.3a.75.75 0 0 0-.8-.16l-11 4.5a.75.75 0 0 0 .06 1.41l4.22 1.27 1.27 4.22a.75.75 0 0 0 1.4.05l4.7-10.5a.75.75 0 0 0-.15-.79ZM8.5 11.05 7.63 8.2a.75.75 0 0 0-.5-.5L4.28 6.83l8.1-3.32-3.88 7.54Z"/>
            </svg>
          </button>
        </div>
      </div>

      <!-- Mode row (below toolbar) -->
      <div class="mode-row">
        <div class="pill-drop" id="modeDrop">
          <button class="tbar-pill mode-pill" id="modeTrigger" type="button">
            <svg id="modeIcon" viewBox="0 0 16 16" width="12" height="12" fill="currentColor" style="opacity:.8;flex-shrink:0">
              <path d="M2 2h5v5H2zm7 0h5v5h-5zm0 7h5v5h-5zm-7 0h5v5H2z"/>
            </svg>
            <span id="modePillLabel">Agent</span>
            <svg viewBox="0 0 10 6" width="8" height="5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:.5;flex-shrink:0"><path d="M1 1l4 4 4-4"/></svg>
          </button>
          <div class="pill-menu hidden" id="modeMenu">
            <button class="pill-menu-item" data-mode="chat">Chat</button>
            <button class="pill-menu-item active" data-mode="agent">Agent</button>
            <button class="pill-menu-item" data-mode="plan">Plan</button>
          </div>
        </div>
        <div id="contextChips" class="context-chips" style="display:none"></div>
        <div id="modeHint" class="mode-hint"></div>
      </div>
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
        <input id="baseUrl" type="text" placeholder="http://127.0.0.1:7860" />
        <div class="row">
          <div class="grow">
            <label>Workspace root</label>
            <div id="workspaceName" class="readonly-field" style="font-size:11px">No workspace</div>
          </div>
        </div>
        <div class="row toggles" style="margin-top:2px">
          <label><input id="useRag" type="checkbox" checked /> RAG</label>
          <label><input id="useMemory" type="checkbox" checked /> Memory</label>
          <label><input id="includeEditorContext" type="checkbox" checked /> Editor context</label>
          <label><input id="includeSelection" type="checkbox" checked /> Selection</label>
          <label><input id="includeDiagnostics" type="checkbox" checked /> Diagnostics</label>
        </div>
        <div class="row">
          <div class="grow">
            <label>Tool permissions</label>
            <select id="settingsPermissions">
              <option value="readonly">Read only</option>
              <option value="default" selected>Default</option>
              <option value="full">Full access</option>
            </select>
          </div>
          <div class="grow">
            <label>Reasoning</label>
            <select id="settingsPreset">
              <option value="fast">Fast</option>
              <option value="default" selected>Default</option>
              <option value="thinking">Thinking</option>
            </select>
          </div>
        </div>
        <div class="row toggles" style="margin-top:6px">
          <label><input id="settingsDebugOverlay" type="checkbox" /> Show debug overlay</label>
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
  NexusViewProvider,
  parseUnifiedDiff,
  normalizePatchPath,
  applyPatchToText,
  __testInternals: { vscode },
};
