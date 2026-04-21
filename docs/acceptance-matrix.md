# Nexus Acceptance Matrix

This document defines the baseline release acceptance checklist for Nexus across CLI, Web UI, VS Code extension, API, and MCP surfaces.

Use it before merging milestone-level work or cutting a release candidate.

---

## Usage

- Run the checklist against a real local workspace, not only the Nexus repo.
- Record pass / fail / notes for each item.
- If a failure is found, link the issue or commit before continuing.

Suggested result fields:

| Field | Meaning |
|---|---|
| `status` | pass / fail / blocked |
| `surface` | cli / web / vscode / api / mcp |
| `workspace` | test repository name |
| `model` | model used for the run |
| `notes` | short observation or failure detail |

---

## Test Workspaces

Prepare at least these workspaces:

1. A normal single-repo project with README and CHANGELOG
2. A repo with no index yet
3. A repo with stale index metadata
4. A multi-root VS Code workspace
5. A nested git repo case

---

## A. Project Binding and Routing

| ID | Surface | Check | Expected result |
|---|---|---|---|
| A-1 | VS Code | Open workspace A, ask for current project structure | Response is grounded in workspace A |
| A-2 | VS Code | Switch model, start a new session, ask the same question | Project identity does not drift |
| A-3 | Web UI | Select the same project and ask for structure / recent updates | Response matches the same workspace |
| A-4 | API | Call `/v1/nexus/agent` with `project + workspace_root` | File tools and code search use the same project |
| A-5 | CLI | Run `nexus` inside a workspace | Default project matches current directory name |
| A-6 | VS Code | Multi-root workspace with active editor in folder B | Assistant binds to folder B, not folder A |
| A-7 | VS Code / Web UI | Use invalid root during indexing | Backend rejects request; no empty project shell is created |

---

## B. Index Health

| ID | Surface | Check | Expected result |
|---|---|---|---|
| B-1 | Web UI | View project list for an unindexed project | Shows `not indexed` / equivalent warning |
| B-2 | VS Code | Open extension with empty index | Workspace badge shows empty or missing index state |
| B-3 | API | Call `/v1/projects/health` | Returns indexed / stale / empty flags with counts |
| B-4 | Web UI | Reindex a valid project | File count and vector count become non-zero |
| B-5 | VS Code | Modify source files after indexing | Stale state becomes visible or suggested |

---

## C. Agent and Plan Lifecycle

| ID | Surface | Check | Expected result |
|---|---|---|---|
| C-1 | VS Code | Run Agent on a repo-level prompt | Task state moves through preparing / working / completed |
| C-2 | Web UI | Run Plan mode on a multi-step task | Plan queue, active step, and completion states render correctly |
| C-3 | API | Stream agent SSE output | `task_state`, `tool_call`, `tool_result`, `done` events are well-formed |
| C-4 | VS Code | Long-running task + Stop | Backend task is actually cancelled |
| C-5 | VS Code | Cancel while waiting for approval | Task exits cleanly and UI does not remain stuck |

---

## D. Approval, Editing, and Rollback

| ID | Surface | Check | Expected result |
|---|---|---|---|
| D-1 | VS Code | Agent triggers `run_command` in default permissions | Approval card appears |
| D-2 | VS Code | Click `Deny` on approval card | Tool call is rejected and run stops safely |
| D-3 | VS Code | Click `Allow` on approval card | Task resumes from the paused tool step |
| D-4 | VS Code | Agent edits an existing file | `Review changes` shows file diff |
| D-5 | VS Code | Agent creates a new file, then `Reject all` | New file is removed |
| D-6 | VS Code | Existing file changed, then `Reject all` | File is restored to task-start Git snapshot |
| D-7 | Web UI | Assistant produces file changes | Review surface uses the same `Review changes` semantics |

---

## E. Editor-Native Flows

| ID | Surface | Check | Expected result |
|---|---|---|---|
| E-1 | VS Code | Right-click selection → `Ask with Nexus` | Sidebar opens and prompt is populated |
| E-2 | VS Code | Right-click selection → `Explain / Refactor / Fix` | Intent-specific composer text is inserted |
| E-3 | VS Code | Problems panel quick fix → `Fix with Nexus` | Diagnostic range and message are injected |
| E-4 | VS Code | Problems panel quick fix → `Explain with Nexus` | Explanation prompt targets the diagnostic correctly |

---

## F. Chat and Basic Reliability

| ID | Surface | Check | Expected result |
|---|---|---|---|
| F-1 | Web UI | Plain chat request | Response streams normally |
| F-2 | VS Code | Plain chat request | Response streams normally |
| F-3 | VS Code | Session restore after reopening panel | Previous history remains intact |
| F-4 | Web UI | New session | Current conversation is saved and a new one starts cleanly |

---

## G. Security and Guardrails

| ID | Surface | Check | Expected result |
|---|---|---|---|
| G-1 | API | Attempt file access outside workspace | Request is rejected by sandbox |
| G-2 | Agent | Attempt `fetch_url` against local/private address | Request is blocked |
| G-3 | Agent | Repo-level question with misleading open editor | Verified repo facts win over editor bias |
| G-4 | Agent | Tool output mixed with doc claims | Final answer does not invent unverified directory trees |

---

## H. Release Gate

A milestone is ready to merge or release when:

- All `A`, `C`, and `D` checks pass
- No `P0` item is still failing in regression
- At least one full run has been executed in:
  - VS Code extension
  - Web UI
  - direct API / SSE

If any of the following fail, the release is blocked:

- wrong-project routing
- empty / stale index hidden from the user
- cancel only stopping the client but not the backend task
- review / rollback corrupting files
