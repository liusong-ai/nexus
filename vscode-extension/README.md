# Nexus VS Code Extension

This extension lets you use Nexus directly inside VS Code with `Chat`, `Agent`, and `Plan` workflows.

## Current capabilities

- Sidebar chat view in the VS Code activity bar
- Mode switch for `Chat`, `Agent`, and `Plan`
- Configurable Nexus API base URL
- Model refresh from `/v1/models`
- Workspace indexing through `/v1/index`
- Streaming responses from `/v1/nexus/chat`, `/v1/nexus/agent`, and `/v1/nexus/plan`
- Active editor context injection
- Selection-aware prompting
- Current file diagnostics included in requests
- Command to send the current selection into the chat composer
- Context chips for file, selection, and diagnostics
- Workspace git change summary inside the sidebar
- One-click code block application back into the active editor
- Unified diff / patch application into workspace files
- Patch preview modal before applying workspace diffs
- Per-answer timing and workspace change snapshots
- Clickable changed-file rows that open files in the editor

## Run locally

1. Open `vscode-extension/` in VS Code.
2. Press `F5` to launch an Extension Development Host.
3. In the new window, open the `Nexus` activity bar item.
4. Start Nexus locally.

Recommended:

```bash
nexus ui
```

or:

```bash
nexus
```

Set the extension API URL to your running Nexus instance, usually:

```text
http://127.0.0.1:8000
```

## Install In VS Code

There are two recommended ways to install the extension during development.

### Option 1: Run it directly in Extension Development Host

This is the fastest way while we are still building the extension.

1. Open the folder [vscode-extension](</Users/aistation/AI/workspace/nexus/vscode-extension>) in VS Code.
2. Press `F5`.
3. VS Code will launch a new `Extension Development Host` window.
4. In the new window, click the `Nexus` icon in the activity bar.
5. Start local Nexus in a terminal:

```bash
nexus ui
```

or:

```bash
nexus
```

6. In the extension panel, set `API URL` to your local Nexus server, usually:

```text
http://127.0.0.1:8000
```

7. Choose `Chat`, `Agent`, or `Plan`, then start using it.

### Option 2: Package it as a `.vsix` and install it into normal VS Code

This is the closer-to-release workflow.

1. Open a terminal in [vscode-extension](</Users/aistation/AI/workspace/nexus/vscode-extension>).
2. Install the packaging tool once if you do not already have it:

```bash
npm install
```

3. Build the VSIX package:

```bash
npm run package
```

4. After packaging, you will get a `.vsix` file in `vscode-extension/`.
5. Open VS Code.
6. Open Extensions view.
7. Click the top-right `...` menu.
8. Choose `Install from VSIX...`.
9. Select the generated `.vsix` file.
10. Reload VS Code when prompted.

### After installation

1. Open your project in VS Code.
2. Open the `Nexus` sidebar.
3. Make sure local Nexus is running with `nexus` or `nexus ui`.
4. Set the extension `API URL` to the local server.
5. Refresh models and start chatting.

### Updating the extension

If you are using the development host:

1. Stop the old `F5` session.
2. Re-run `F5`.

If you are using the VSIX package:

1. Rebuild the package with `npm run package`.
2. Install the new `.vsix` again from `Install from VSIX...`.
3. Reload VS Code.

### Removing the extension

If installed from VSIX:

1. Open Extensions view in VS Code.
2. Find `Nexus`.
3. Click `Uninstall`.
4. Reload VS Code.

## Selection workflow

- Select code in the editor.
- Run `Nexus: Send Selection To Chat` from the Command Palette.
- The selected code is inserted into the composer and the extension also sends active editor context to Nexus.

## Applying code back to the editor

- When Nexus returns fenced code blocks, the extension shows inline actions under that answer.
- `Replace Selection` swaps the current editor selection with the returned code.
- `Insert At Cursor` inserts the returned code at the current cursor position.
- If Nexus returns a fenced `diff` or `patch` block, `Apply Patch` writes those changes into workspace files.
- `Preview Patch` opens a dry-run summary first so you can inspect which files and hunks will change.
- In patch preview, `Open Diff` opens a side-by-side VS Code diff for that file before you apply it.
- The preview modal now has direct `Apply Patch` and `Cancel` actions.

## Notes

- `Chat` mode uses RAG and memory toggles.
- `Agent` and `Plan` use the Nexus tool-execution endpoints, so RAG and memory toggles are disabled there.
- The extension currently sends editor context as a system message so Nexus can ground answers in the active file.
- Composer context chips can be clicked to remove file, selection, or diagnostics context for the next request.

## Packaging

- The extension includes a minimal `.vscodeignore`.
- Local packaging command:

```bash
npm run package
```
