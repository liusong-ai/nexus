"""Agentic loop — Agent mode and Plan mode for Nexus chat.

SSE event types streamed to the client:
  text         — plain text token from the LLM
  tool_call    — LLM invoked a tool  {name, args}
  tool_result  — tool execution result {name, result, error}
  plan         — plan steps generated in Plan mode [{step, description}]
  step_start   — a plan step began executing {index, description}
  step_done    — a plan step finished {index}
  done         — final event, signals end of stream
  error        — fatal error {message}
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import subprocess
import time
from pathlib import Path
from typing import Any, AsyncIterator

import httpx

from nexus.core.config import NexusConfig
from nexus.runtime import get_runtime

log = logging.getLogger(__name__)

MAX_ITERATIONS = 12       # max tool-call rounds per agent run
MAX_TOOL_OUTPUT = 3000    # chars — truncate verbose tool output
MAX_CONTEXT_CHARS = 80_000  # compact working_messages when accumulated content exceeds this


# ── Tool definitions (OpenAI function-calling format) ─────────────────────────

TOOL_DEFS: list[dict] = [
    {
        "type": "function",
        "function": {
            "name": "inspect_repository",
            "description": "Inspect the workspace root and return a verified repository summary with top-level tree and key docs.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Repository root (optional, defaults to current workspace root)"},
                    "max_depth": {"type": "integer", "description": "Directory depth to inspect (1-3)", "default": 2},
                },
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_code",
            "description": "Search the indexed codebase by natural language or keywords. Returns relevant code snippets.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Search query"},
                    "project": {"type": "string", "description": "Project name (defaults to the current workspace project)"},
                    "top_k": {"type": "integer", "description": "Number of results (1-10)", "default": 5},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_file",
            "description": "Read the contents of a file from the local filesystem.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Absolute or relative file path"},
                    "start_line": {"type": "integer", "description": "First line to read (1-based, optional)"},
                    "end_line": {"type": "integer", "description": "Last line to read (optional)"},
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_directory",
            "description": "List files and directories at a given path.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Directory path", "default": "."},
                    "show_hidden": {"type": "boolean", "description": "Include hidden files", "default": False},
                },
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "run_command",
            "description": "Execute a shell command and return stdout/stderr. Restricted to safe commands by default.",
            "parameters": {
                "type": "object",
                "properties": {
                    "command": {"type": "string", "description": "Shell command to run"},
                    "cwd": {"type": "string", "description": "Working directory (optional)"},
                    "timeout": {"type": "integer", "description": "Timeout in seconds (max 60)", "default": 30},
                },
                "required": ["command"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "git_status",
            "description": "Show git working tree status (staged, unstaged, untracked files).",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Repository path (optional)"},
                },
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "git_log",
            "description": "Show recent git commit history.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Repository path (optional)"},
                    "n": {"type": "integer", "description": "Number of commits", "default": 20},
                    "branch": {"type": "string", "description": "Branch name (optional)"},
                },
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "git_diff",
            "description": "Show git diff of uncommitted changes or between two refs.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Repository path (optional)"},
                    "ref": {"type": "string", "description": "Ref to diff against (e.g. HEAD~1, main)"},
                    "file_path": {"type": "string", "description": "Limit diff to this file (optional)"},
                },
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "web_search",
            "description": "Search the web using DuckDuckGo. Returns titles, URLs, and snippets.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Search query"},
                    "max_results": {"type": "integer", "description": "Max results", "default": 6},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "fetch_url",
            "description": "Fetch and return the text content of a URL.",
            "parameters": {
                "type": "object",
                "properties": {
                    "url": {"type": "string", "description": "URL to fetch"},
                },
                "required": ["url"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "remember",
            "description": "Store a memory for future recall.",
            "parameters": {
                "type": "object",
                "properties": {
                    "content": {"type": "string", "description": "Memory content"},
                    "type": {"type": "string", "description": "Memory type: fact|decision|note", "default": "fact"},
                },
                "required": ["content"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "recall",
            "description": "Retrieve relevant memories by semantic similarity.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "What to search for"},
                    "limit": {"type": "integer", "description": "Max memories to return", "default": 5},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "sql_query",
            "description": "Execute a SQL query against a database.",
            "parameters": {
                "type": "object",
                "properties": {
                    "connection": {"type": "string", "description": "Connection string: sqlite:///path.db | postgresql://..."},
                    "query": {"type": "string", "description": "SQL query"},
                    "max_rows": {"type": "integer", "description": "Max rows to return", "default": 50},
                },
                "required": ["connection", "query"],
            },
        },
    },
]


# ── Tool executor ─────────────────────────────────────────────────────────────

def _visible_entries(path: Path) -> list[Path]:
    try:
        entries = sorted(path.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))
    except OSError:
        return []
    return [entry for entry in entries if not entry.name.startswith(".") or entry.name in {".git", ".gitignore"}]


def _build_verified_tree(path: Path, max_depth: int, max_entries: int = 18) -> list[dict[str, Any]]:
    if max_depth < 0 or not path.exists() or not path.is_dir():
        return []
    nodes: list[dict[str, Any]] = []
    entries = _visible_entries(path)
    for entry in entries[:max_entries]:
        node: dict[str, Any] = {
            "path": entry.name,
            "type": "dir" if entry.is_dir() else "file",
        }
        if entry.is_dir() and max_depth > 0:
            node["children"] = _build_verified_tree(entry, max_depth - 1, max_entries=max_entries)
        nodes.append(node)
    if len(entries) > max_entries:
        nodes.append({"path": f"... ({len(entries) - max_entries} more entries)", "type": "truncated"})
    return nodes


def _render_verified_tree(root_name: str, tree: list[dict[str, Any]]) -> list[str]:
    lines = [f"{root_name}/"]

    def walk(nodes: list[dict[str, Any]], prefix: str = "") -> None:
        for index, node in enumerate(nodes):
            last = index == len(nodes) - 1
            connector = "└── " if last else "├── "
            suffix = "/" if node.get("type") == "dir" else ""
            lines.append(f"{prefix}{connector}{node.get('path', '')}{suffix}")
            children = node.get("children") or []
            if children:
                child_prefix = prefix + ("    " if last else "│   ")
                walk(children, child_prefix)

    walk(tree)
    return lines


def _extract_doc_summary(path: Path) -> dict[str, str]:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return {}
    summary: dict[str, str] = {}
    if path.name.lower().startswith("readme"):
        for line in text.splitlines():
            stripped = line.strip()
            if stripped.startswith("#"):
                summary["title"] = stripped.lstrip("#").strip()
                break
    if path.name.lower() == "changelog.md":
        match = re.search(r"^##\s*\[?([^\]\n]+)\]?", text, re.MULTILINE)
        if match:
            summary["latest_version"] = match.group(1).strip()
    return summary


def _git_repo_info(root: Path) -> dict[str, Any]:
    info: dict[str, Any] = {"is_repo": False, "branch": "", "has_uncommitted_changes": False}
    try:
        branch = subprocess.run(
            ["git", "rev-parse", "--abbrev-ref", "HEAD"],
            cwd=root,
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if branch.returncode == 0:
            info["is_repo"] = True
            info["branch"] = branch.stdout.strip()
            status = subprocess.run(
                ["git", "status", "--short"],
                cwd=root,
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if status.returncode == 0:
                info["has_uncommitted_changes"] = bool(status.stdout.strip())
    except Exception:
        return info
    return info


def _repository_snapshot(root: Path, max_depth: int = 2) -> dict[str, Any]:
    top_entries = _visible_entries(root)
    readme_entry = next((entry for entry in top_entries if entry.name.lower() in {"readme.md", "readme"}), None)
    changelog_entry = next((entry for entry in top_entries if entry.name.lower() == "changelog.md"), None)
    readme_summary = _extract_doc_summary(readme_entry) if readme_entry else {}
    changelog_summary = _extract_doc_summary(changelog_entry) if changelog_entry else {}
    return {
        "workspace_root": str(root),
        "project_name": root.name,
        "readme_exists": bool(readme_entry),
        "changelog_exists": bool(changelog_entry),
        "top_level_entries": [entry.name for entry in top_entries],
        "verified_tree": _build_verified_tree(root, max(0, max_depth - 1)),
        "git": _git_repo_info(root),
        "doc_summary": {
            "readme_title": readme_summary.get("title", ""),
            "changelog_latest_version": changelog_summary.get("latest_version", ""),
        },
    }


def _repository_guardrails(snapshot: dict[str, Any]) -> str:
    tree_lines = _render_verified_tree(snapshot.get("project_name", "workspace"), snapshot.get("verified_tree", []))
    return (
        "Verified repository facts (source of truth):\n"
        f"- workspace_root: {snapshot.get('workspace_root', '')}\n"
        f"- project_name: {snapshot.get('project_name', '')}\n"
        f"- readme_title: {snapshot.get('doc_summary', {}).get('readme_title', '')}\n"
        f"- changelog_latest_version: {snapshot.get('doc_summary', {}).get('changelog_latest_version', '')}\n"
        "\nVerified directory tree:\n"
        + "\n".join(tree_lines)
        + "\n\nRules:\n"
        + "- Only describe filesystem structure that appears in the verified tree or later verified tool output.\n"
        + "- Treat README/CHANGELOG as documentation, not proof that a file or directory exists.\n"
        + "- If the workspace folder name and documented product name differ, report both explicitly.\n"
        + "- Any statement beyond the verified tree must be labeled as inference or verified with another tool first."
    )


def _repository_system_context(raw_result: str) -> str:
    try:
        snapshot = json.loads(raw_result)
    except json.JSONDecodeError:
        snapshot = None
    if isinstance(snapshot, dict):
        return _repository_guardrails(snapshot)
    return (
        "Verified repository inspection result:\n"
        f"{raw_result}\n\n"
        "Use this as the source of truth for repository structure unless you run more tools to verify additional paths."
    )

async def execute_tool(
    name: str,
    args: dict,
    cfg: NexusConfig,
    workspace_root: str = "",
    project: str = "",
) -> str:
    def resolve_path(raw: str) -> Path:
        p = Path(raw).expanduser()
        if not p.is_absolute() and workspace_root:
            p = Path(workspace_root) / p
        return p.resolve()

    try:
        rt = get_runtime(cfg)

        if name == "inspect_repository":
            root = resolve_path(args.get("path") or workspace_root or ".")
            if not root.exists() or not root.is_dir():
                return f"Repository root not found: {root}"
            max_depth = max(1, min(int(args.get("max_depth", 2)), 3))
            snapshot = _repository_snapshot(root, max_depth=max_depth)
            return json.dumps(snapshot, ensure_ascii=False, indent=2)

        elif name == "search_code":
            resolved_project = (args.get("project") or project or (Path(workspace_root).name if workspace_root else "")).strip()
            if not resolved_project:
                return "No active project is bound to this conversation. Index the current workspace first, then retry."
            ctx = rt.project(resolved_project)
            results = await ctx.search(args["query"], top_k=min(args.get("top_k", 5), 10))
            if not results:
                return f"No results found in project '{resolved_project}'."
            parts = []
            for r in results:
                loc = f"{r.get('file_path', '')}:{r.get('start_line', '?')}"
                parts.append(f"### {r.get('kind', 'chunk')}: {r.get('name', loc)}\n`{loc}`\n```\n{r['text'][:600]}\n```")
            return "\n\n".join(parts)

        elif name == "read_file":
            p = resolve_path(args["path"])
            if not p.exists():
                return f"File not found: {args['path']}"
            text = p.read_text(encoding="utf-8", errors="replace")
            lines = text.splitlines()
            start = max(0, (args.get("start_line") or 1) - 1)
            end = args.get("end_line") or len(lines)
            selected = lines[start:end]
            result = "\n".join(f"{start+i+1:4}: {l}" for i, l in enumerate(selected))
            return result[:MAX_TOOL_OUTPUT] + ("\n... (truncated)" if len(result) > MAX_TOOL_OUTPUT else "")

        elif name == "list_directory":
            path = args.get("path", workspace_root or ".")
            show_hidden = args.get("show_hidden", False)
            p = resolve_path(path)
            if not p.is_dir():
                return f"Not a directory: {path}"
            entries = sorted(p.iterdir(), key=lambda x: (not x.is_dir(), x.name))
            lines = []
            for e in entries:
                if not show_hidden and e.name.startswith("."):
                    continue
                kind = "/" if e.is_dir() else ""
                try:
                    size = "" if e.is_dir() else f"  {e.stat().st_size:,}b"
                except OSError:
                    size = ""
                lines.append(f"{'d' if e.is_dir() else '-'}  {e.name}{kind}{size}")
            return "\n".join(lines) or "(empty)"

        elif name == "run_command":
            from nexus.mcp.tools.terminal import _is_safe
            import subprocess
            command = args["command"]
            if not cfg.tools.terminal_allow_all and not _is_safe(command):
                return f"Command not permitted in safe mode. Enable tools.terminal_allow_all in config."
            timeout = min(args.get("timeout", 30), 60)
            cwd = args.get("cwd") or workspace_root or None
            r = subprocess.run(command, shell=True, capture_output=True, text=True,
                               timeout=timeout, cwd=cwd)
            out = (r.stdout + ("\n--- stderr ---\n" + r.stderr if r.stderr else "")).strip()
            if not out:
                out = f"(exited {r.returncode})"
            if r.returncode != 0:
                out = f"[exit {r.returncode}]\n{out}"
            return out[:MAX_TOOL_OUTPUT]

        elif name == "git_status":
            from nexus.mcp.tools.git import _run
            return _run(["git", "status", "--short", "--branch"], cwd=args.get("path") or workspace_root or None)

        elif name == "git_log":
            from nexus.mcp.tools.git import _run
            n = args.get("n", 20)
            cmd = ["git", "log", f"-{n}", "--oneline", "--decorate"]
            if args.get("branch"):
                cmd.append(args["branch"])
            return _run(cmd, cwd=args.get("path") or workspace_root or None)

        elif name == "git_diff":
            from nexus.mcp.tools.git import _run
            cmd = ["git", "diff"]
            if args.get("ref"):
                cmd.append(args["ref"])
            if args.get("file_path"):
                cmd += ["--", args["file_path"]]
            result = _run(cmd, cwd=args.get("path") or workspace_root or None)
            return result[:MAX_TOOL_OUTPUT] + ("\n... (truncated)" if len(result) > MAX_TOOL_OUTPUT else "")

        elif name == "web_search":
            from nexus.mcp.tools.web import register as _  # ensure importable
            from duckduckgo_search import DDGS
            results = []
            with DDGS() as ddgs:
                for r in ddgs.text(args["query"], max_results=args.get("max_results", 6)):
                    results.append(f"**{r.get('title','')}**\n{r.get('href','')}\n{r.get('body','')}")
            return "\n\n---\n\n".join(results) if results else "No results found."

        elif name == "fetch_url":
            from nexus.mcp.tools.web import _strip_html
            async with httpx.AsyncClient(timeout=20, follow_redirects=True) as client:
                resp = await client.get(args["url"], headers={"User-Agent": "Mozilla/5.0"})
                resp.raise_for_status()
                text = _strip_html(resp.text) if "html" in resp.headers.get("content-type", "") else resp.text
            return text[:MAX_TOOL_OUTPUT] + ("\n... (truncated)" if len(text) > MAX_TOOL_OUTPUT else "")

        elif name == "remember":
            from nexus.memory.manager import get_memory_manager
            mgr = get_memory_manager(cfg)
            entry = await mgr.add(args["content"], type=args.get("type", "fact"))
            return f"Remembered: {entry.id[:8]}"

        elif name == "recall":
            from nexus.memory.manager import get_memory_manager
            mgr = get_memory_manager(cfg)
            entries = await mgr.recall(args["query"], limit=args.get("limit", 5))
            if not entries:
                return "No relevant memories found."
            return "\n\n".join(f"[{e.type}] {e.content}" for e in entries)

        elif name == "sql_query":
            from nexus.mcp.tools.sql import _execute_query
            return _execute_query(args["connection"], args["query"], args.get("max_rows", 50))

        else:
            return f"Unknown tool: {name}"

    except Exception as e:
        log.warning("Tool %s failed: %s", name, e)
        return f"Tool error: {e}"


# ── Context compaction ────────────────────────────────────────────────────────

def _estimated_chars(messages: list[dict]) -> int:
    total = 0
    for m in messages:
        c = m.get("content") or ""
        total += len(c) if isinstance(c, str) else sum(len(p.get("text", "")) for p in c if isinstance(p, dict))
    return total


def _compact_working_messages(messages: list[dict]) -> list[dict]:
    """Compress middle tool-exchange messages into a single summary when context grows too large.

    Keeps: system messages (all), first user message, last 6 messages.
    Middle messages are summarised as a compact assistant note.
    """
    if _estimated_chars(messages) <= MAX_CONTEXT_CHARS:
        return messages

    system_msgs = [m for m in messages if m.get("role") == "system"]
    non_system = [m for m in messages if m.get("role") != "system"]

    # Always preserve first user message + tail of last 6 exchanges
    keep_head = non_system[:1]
    keep_tail = non_system[-6:]
    middle = non_system[1:-6]

    if not middle:
        return messages  # nothing compressible

    # Summarise middle as a compact system note listing what was done
    tool_actions: list[str] = []
    for m in middle:
        if m.get("role") == "tool":
            content = m.get("content", "")
            preview = content[:120].replace("\n", " ") if isinstance(content, str) else ""
            tool_actions.append(f"- tool result: {preview}…" if len(content) > 120 else f"- tool result: {preview}")
        elif m.get("role") == "assistant" and m.get("tool_calls"):
            for tc in m["tool_calls"]:
                fn = tc.get("function", {})
                tool_actions.append(f"- called {fn.get('name', '?')}")
    summary_text = (
        "[Context compacted — earlier tool exchanges summarised]\n"
        + ("\n".join(tool_actions) if tool_actions else "Several tool calls were made.")
    )
    compacted = {"role": "system", "content": summary_text}
    return system_msgs + keep_head + [compacted] + keep_tail


# ── SSE helpers ───────────────────────────────────────────────────────────────

def _sse(type_: str, data: Any) -> str:
    return f"data: {json.dumps({'type': type_, **data})}\n\n"


def _tool_summary(name: str, args: dict[str, Any]) -> str:
    if name == "inspect_repository":
        return "检查仓库结构"
    if name == "search_code":
        return f"搜索代码：{args.get('query', '')}"
    if name == "read_file":
        return f"读取文件：{args.get('path', '')}"
    if name == "list_directory":
        return f"查看目录：{args.get('path', '.')}"
    if name == "run_command":
        return f"运行命令：{args.get('command', '')}"
    if name == "git_status":
        return "检查 Git 状态"
    if name == "git_log":
        return "查看最近提交"
    if name == "git_diff":
        file_path = args.get("file_path")
        return f"查看改动：{file_path}" if file_path else "查看 Git 差异"
    if name == "web_search":
        return f"搜索网页：{args.get('query', '')}"
    if name == "fetch_url":
        return f"抓取页面：{args.get('url', '')}"
    if name == "remember":
        return "写入记忆"
    if name == "recall":
        return f"检索记忆：{args.get('query', '')}"
    if name == "sql_query":
        return "执行 SQL 查询"
    return name


def _latest_user_text(messages: list[dict[str, Any]]) -> str:
    for message in reversed(messages):
        if message.get("role") != "user":
            continue
        content = message.get("content", "")
        if isinstance(content, str):
            return content
        if isinstance(content, list):
            parts = []
            for item in content:
                if item.get("type") == "text" and item.get("text"):
                    parts.append(item["text"])
            return "\n".join(parts)
    return ""


def _is_repo_level_query(text: str) -> bool:
    q = (text or "").lower()
    if not q:
        return False
    patterns = [
        "current project",
        "project structure",
        "repo structure",
        "repository structure",
        "architecture",
        "recent updates",
        "changelog",
        "workspace",
        "当前项目",
        "项目结构",
        "技术架构",
        "仓库结构",
        "代码结构",
        "最近更新",
        "更新日志",
        "目录结构",
        "项目概况",
    ]
    return any(pattern in q for pattern in patterns)


# ── Agent loop ────────────────────────────────────────────────────────────────

async def agent_stream(
    messages: list[dict],
    model: str,
    cfg: NexusConfig,
    system_extra: str = "",
    workspace_root: str = "",
    project: str = "",
) -> AsyncIterator[str]:
    oai_url = cfg.backend.base_url.rstrip("/") + "/chat/completions"
    headers = {"Authorization": f"Bearer {cfg.backend.api_key}"}

    system_msg = (
        "You are a powerful AI assistant with access to tools. "
        "Use tools to gather information before answering. "
        "Think step by step. When you have enough information, give a final answer."
    )
    if workspace_root:
        workspace_name = Path(workspace_root).name or project or "workspace"
        system_msg += (
            f"\n\nThe current workspace root is: {workspace_root}"
            f"\nThe authoritative workspace folder name is: {workspace_name}."
            "\nUse this as the base for relative file paths."
            "\nDo not rename the current project unless repository files clearly identify a different project name."
        )
    if project:
        system_msg += f"\nThe current project namespace for indexed search is: {project}."
    repo_level_query = _is_repo_level_query(_latest_user_text(messages))
    if repo_level_query:
        system_msg += (
            "\n\nThis request is about the repository as a whole."
            "\nBefore answering, inspect the workspace root and verify repository identity from files."
            "\nAt minimum, check the top-level directory layout and relevant repository docs such as README.md and CHANGELOG.md if they exist."
            "\nIf the workspace folder name and a product name mentioned in docs differ, report both explicitly instead of overwriting one with the other."
            "\nDo not rely on the currently open editor or previous assumptions alone for repository-level answers."
            "\nDo not output a repository tree unless it is derived from verified tool output."
        )
    if system_extra:
        system_msg += "\n\n" + system_extra

    working_messages = [{"role": "system", "content": system_msg}] + list(messages)

    if repo_level_query and workspace_root:
        preflight_args = {"path": workspace_root, "max_depth": 2}
        started_at = time.time()
        summary = _tool_summary("inspect_repository", preflight_args)
        yield _sse(
            "tool_call",
            {
                "id": "preflight-inspect-repository",
                "name": "inspect_repository",
                "summary": summary,
                "args": preflight_args,
                "started_at": started_at,
            },
        )
        preflight_result = await execute_tool(
            "inspect_repository",
            preflight_args,
            cfg,
            workspace_root=workspace_root,
            project=project,
        )
        duration_ms = int((time.time() - started_at) * 1000)
        yield _sse(
            "tool_result",
            {
                "id": "preflight-inspect-repository",
                "name": "inspect_repository",
                "summary": summary,
                "result": preflight_result[:1000],
                "duration_ms": duration_ms,
            },
        )
        working_messages.append({
            "role": "system",
            "content": _repository_system_context(preflight_result),
        })

    for iteration in range(MAX_ITERATIONS):
        # Compact context before each LLM call if it has grown too large
        working_messages = _compact_working_messages(working_messages)

        payload = {
            "model": model,
            "messages": working_messages,
            "tools": TOOL_DEFS,
            "tool_choice": "auto",
            "stream": False,
        }

        try:
            async with httpx.AsyncClient(timeout=cfg.backend.request_timeout) as client:
                resp = await client.post(oai_url, json=payload, headers=headers)
                resp.raise_for_status()
                data = resp.json()
        except Exception as e:
            yield _sse("error", {"message": str(e)})
            return

        choice = (data.get("choices") or [{}])[0]
        message = choice.get("message", {})
        finish = choice.get("finish_reason", "stop")

        # Append assistant message to working history
        working_messages.append(message)

        # Surface reasoning/thinking content if the model produced it
        if message.get("reasoning_content"):
            yield _sse("thinking", {"content": message["reasoning_content"]})

        # Stream any text content
        if message.get("content"):
            yield _sse("text", {"content": message["content"]})

        # Handle tool calls
        tool_calls = message.get("tool_calls") or []
        if not tool_calls or finish == "stop":
            break

        # Parse all tool calls first, emit tool_call events, then execute in parallel
        parsed: list[tuple[str, str, str, dict, float]] = []  # (id, name, summary, args, started_at)
        for tc in tool_calls:
            fn = tc.get("function", {})
            tool_name = fn.get("name", "")
            try:
                tool_args = json.loads(fn.get("arguments", "{}"))
            except json.JSONDecodeError:
                tool_args = {}
            started_at = time.time()
            summary = _tool_summary(tool_name, tool_args)
            parsed.append((tc.get("id", ""), tool_name, summary, tool_args, started_at))
            yield _sse(
                "tool_call",
                {
                    "id": tc.get("id", ""),
                    "name": tool_name,
                    "summary": summary,
                    "args": tool_args,
                    "started_at": started_at,
                },
            )

        # Execute all tools in this round concurrently
        async def _run_tool(tc_id: str, tool_name: str, tool_args: dict) -> tuple[str, str]:
            result = await execute_tool(tool_name, tool_args, cfg, workspace_root=workspace_root, project=project)
            return tc_id, result

        results = await asyncio.gather(*[
            _run_tool(tc_id, name, args)
            for tc_id, name, _summary, args, _started in parsed
        ])
        result_map = dict(results)  # tc_id → result

        for tc_id, tool_name, summary, tool_args, started_at in parsed:
            result = result_map[tc_id]
            duration_ms = int((time.time() - started_at) * 1000)
            yield _sse(
                "tool_result",
                {
                    "id": tc_id,
                    "name": tool_name,
                    "summary": summary,
                    "result": result[:1000],
                    "duration_ms": duration_ms,
                },
            )
            working_messages.append({
                "role": "tool",
                "tool_call_id": tc_id,
                "content": result,
            })

    yield _sse("done", {})


# ── Plan mode ─────────────────────────────────────────────────────────────────

async def plan_stream(
    messages: list[dict],
    model: str,
    cfg: NexusConfig,
    workspace_root: str = "",
    project: str = "",
) -> AsyncIterator[str]:
    oai_url = cfg.backend.base_url.rstrip("/") + "/chat/completions"
    headers = {"Authorization": f"Bearer {cfg.backend.api_key}"}

    user_query = next((m["content"] for m in reversed(messages) if m.get("role") == "user"), "")

    # ── Step 1: generate plan ─────────────────────────────────────────────────
    plan_messages = [
        {
            "role": "system",
            "content": (
                "You are a planning assistant. "
                "Break the user's request into clear, concrete steps. "
                "Output ONLY a numbered list (1. ... 2. ... etc). "
                "Each step should be one concise sentence. "
                "Maximum 8 steps. No introduction, no conclusion."
            ),
        },
        {"role": "user", "content": user_query},
    ]

    try:
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(oai_url, json={"model": model, "messages": plan_messages, "stream": False}, headers=headers)
            resp.raise_for_status()
            plan_text = (resp.json().get("choices") or [{}])[0].get("message", {}).get("content", "")
    except Exception as e:
        yield _sse("error", {"message": f"Plan generation failed: {e}"})
        return

    # Parse numbered steps
    import re
    raw_steps = re.findall(r"^\s*\d+[\.\)]\s*(.+)$", plan_text, re.MULTILINE)
    steps = [s.strip() for s in raw_steps if s.strip()]
    if not steps:
        steps = [line.strip() for line in plan_text.splitlines() if line.strip()]

    yield _sse("plan", {"steps": steps, "raw": plan_text})

    # ── Step 2: execute each step with agent loop ─────────────────────────────
    accumulated_context: list[str] = []

    for idx, step in enumerate(steps):
        step_started_at = time.time()
        yield _sse("step_start", {"index": idx, "description": step, "started_at": step_started_at})

        # Pass full accumulated context, trimmed to avoid runaway token growth
        step_context_parts = accumulated_context
        step_context = "\n\n".join(step_context_parts)
        if len(step_context) > 6000:
            # Keep first entry (earliest facts) + last 2 entries (most recent)
            step_context = "\n\n".join(accumulated_context[:1] + ["…"] + accumulated_context[-2:])
        system_extra = (
            f"You are executing step {idx+1} of a plan: '{step}'\n"
            f"Overall goal: {user_query}\n"
            + (f"Context from previous steps:\n{step_context}" if step_context else "")
            + "\nComplete this specific step concisely."
        )

        step_messages = list(messages)
        step_result_parts: list[str] = []

        async for event in agent_stream(
            step_messages,
            model,
            cfg,
            system_extra=system_extra,
            workspace_root=workspace_root,
            project=project,
        ):
            # Re-emit all events with step index
            try:
                evt = json.loads(event[len("data: "):].strip())
            except Exception:
                continue
            evt["step"] = idx
            yield f"data: {json.dumps(evt)}\n\n"
            if evt.get("type") == "text" and evt.get("content"):
                step_result_parts.append(evt["content"])

        accumulated_context.append(f"Step {idx+1} ({step}): {''.join(step_result_parts)}")
        yield _sse(
            "step_done",
            {
                "index": idx,
                "duration_ms": int((time.time() - step_started_at) * 1000),
            },
        )

    # Final summary: synthesize all step results into one clean answer
    context_text = "\n\n".join(accumulated_context)
    summary_system = (
        "You have just completed a multi-step task. "
        "Based on the results below, write a concise and clear final answer for the user. "
        "Be direct. No need to repeat the steps — just give the conclusion."
    )
    if _is_repo_level_query(user_query):
        summary_system += (
            " For repository-level answers, only describe filesystem structure that was verified during the task. "
            "Treat README and CHANGELOG as documentation, not proof that deeper files exist. "
            "If the workspace folder name differs from a documented product name, report both explicitly."
        )

    summary_messages = [
        {
            "role": "system",
            "content": summary_system,
        },
        {"role": "user", "content": user_query},
        {
            "role": "assistant",
            "content": f"I have completed all steps. Here are the results:\n\n{context_text}",
        },
        {"role": "user", "content": "Please give me a concise final answer."},
    ]
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(
                oai_url,
                json={"model": model, "messages": summary_messages, "stream": False},
                headers=headers,
            )
            resp.raise_for_status()
            summary = (resp.json().get("choices") or [{}])[0].get("message", {}).get("content", "")
        if summary:
            yield _sse("text", {"content": summary})  # no step field → goes to main result div
    except Exception as e:
        log.warning("Plan summary failed: %s", e)

    yield _sse("done", {})
