const test = require("node:test");
const assert = require("node:assert/strict");

const {
  NexusViewProvider,
  parseUnifiedDiff,
  applyPatchToText,
  normalizePatchPath,
  __testInternals,
} = require("../extension.js");

test("normalizePatchPath strips a/ and b/ prefixes", () => {
  assert.equal(normalizePatchPath("a/src/app.py"), "src/app.py");
  assert.equal(normalizePatchPath("b/src/app.py"), "src/app.py");
  assert.equal(normalizePatchPath("/dev/null"), "");
});

test("parseUnifiedDiff parses modified files", () => {
  const patchText = [
    "diff --git a/src/app.py b/src/app.py",
    "--- a/src/app.py",
    "+++ b/src/app.py",
    "@@ -1,2 +1,2 @@",
    " print('hello')",
    "-print('old')",
    "+print('new')",
    "",
  ].join("\n");

  const files = parseUnifiedDiff(patchText);
  assert.equal(files.length, 1);
  assert.equal(files[0].path, "src/app.py");
  assert.equal(files[0].isNewFile, false);
  assert.equal(files[0].hunks.length, 1);
});

test("parseUnifiedDiff parses new files", () => {
  const patchText = [
    "diff --git a/dev/null b/docs/new.md",
    "--- /dev/null",
    "+++ b/docs/new.md",
    "@@ -0,0 +1,2 @@",
    "+# Title",
    "+body",
    "",
  ].join("\n");

  const files = parseUnifiedDiff(patchText);
  assert.equal(files.length, 1);
  assert.equal(files[0].path, "docs/new.md");
  assert.equal(files[0].isNewFile, true);
});

test("applyPatchToText applies line changes", () => {
  const patch = parseUnifiedDiff([
    "diff --git a/src/app.py b/src/app.py",
    "--- a/src/app.py",
    "+++ b/src/app.py",
    "@@ -1,3 +1,3 @@",
    " def main():",
    "-    return 'old'",
    "+    return 'new'",
    " ",
  ].join("\n"))[0];

  const original = ["def main():", "    return 'old'", ""].join("\n");
  const next = applyPatchToText(original, patch);
  assert.equal(next, ["def main():", "    return 'new'", ""].join("\n"));
});

test("applyPatchToText creates new file contents", () => {
  const patch = parseUnifiedDiff([
    "diff --git a/dev/null b/docs/new.md",
    "--- /dev/null",
    "+++ b/docs/new.md",
    "@@ -0,0 +1,2 @@",
    "+# Title",
    "+body",
    "",
  ].join("\n"))[0];

  const next = applyPatchToText("", patch);
  assert.equal(next, "# Title\nbody");
});

test("provider session keys are workspace-scoped", async () => {
  const state = new Map();
  const context = {
    globalState: {
      get: (key, fallback) => (state.has(key) ? state.get(key) : fallback),
      update: async (key, value) => {
        state.set(key, value);
      },
    },
    subscriptions: [],
    extensionUri: {},
  };
  const provider = new NexusViewProvider(context);

  await provider._saveSessions("/tmp/a", [{ id: "1", title: "A" }]);
  await provider._saveSessions("/tmp/b", [{ id: "2", title: "B" }]);

  assert.deepEqual(provider._loadSessions("/tmp/a"), [{ id: "1", title: "A" }]);
  assert.deepEqual(provider._loadSessions("/tmp/b"), [{ id: "2", title: "B" }]);
  assert.notEqual(provider._sessionKey("/tmp/a"), provider._sessionKey("/tmp/b"));
});

test("revertFiles deletes new files instead of using git checkout", async () => {
  const deleted = [];
  const infos = [];
  const originalDelete = __testInternals.vscode.workspace.fs.delete;
  const originalInfo = __testInternals.vscode.window.showInformationMessage;
  const context = {
    globalState: { get: (_k, f) => f, update: async () => {} },
    subscriptions: [],
    extensionUri: {},
  };
  const provider = new NexusViewProvider(context);
  provider.getCurrentWorkspace = () => ({ folder: { uri: { fsPath: "/tmp/workspace" } } });
  provider.postEditorContext = async () => {};
  provider.postWorktree = async () => {};

  __testInternals.vscode.workspace.fs.delete = async (uri) => {
    deleted.push(uri.fsPath);
  };
  __testInternals.vscode.window.showInformationMessage = (msg) => {
    infos.push(msg);
  };

  try {
    await provider.revertFiles([{ path: "docs/new.md", isNewFile: true }], null);
  } finally {
    __testInternals.vscode.workspace.fs.delete = originalDelete;
    __testInternals.vscode.window.showInformationMessage = originalInfo;
  }

  assert.equal(deleted.length, 1);
  assert.match(deleted[0], /docs\/new\.md$/);
  assert.match(infos[0], /Reverted docs\/new\.md to HEAD/);
});
