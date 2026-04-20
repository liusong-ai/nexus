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

import json
import logging
from typing import Any, AsyncIterator

import httpx

from nexus.core.config import NexusConfig
from nexus.runtime import get_runtime

log = logging.getLogger(__name__)

MAX_ITERATIONS = 12   # max tool-call rounds per agent run
MAX_TOOL_OUTPUT = 3000  # chars — truncate verbose tool output


# ── Tool definitions (OpenAI function-calling format) ─────────────────────────

TOOL_DEFS: list[dict] = [
    {
        "type": "function",
        "function": {
            "name": "search_code",
            "description": "Search the indexed codebase by natural language or keywords. Returns relevant code snippets.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Search query"},
                    "project": {"type": "string", "description": "Project name", "default": "default"},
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

async def execute_tool(name: str, args: dict, cfg: NexusConfig) -> str:
    try:
        rt = get_runtime(cfg)

        if name == "search_code":
            project = args.get("project", "default")
            ctx = rt.project(project)
            results = await ctx.search(args["query"], top_k=min(args.get("top_k", 5), 10))
            if not results:
                return "No results found."
            parts = []
            for r in results:
                loc = f"{r.get('file_path', '')}:{r.get('start_line', '?')}"
                parts.append(f"### {r.get('kind', 'chunk')}: {r.get('name', loc)}\n`{loc}`\n```\n{r['text'][:600]}\n```")
            return "\n\n".join(parts)

        elif name == "read_file":
            from pathlib import Path
            p = Path(args["path"]).expanduser()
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
            from nexus.mcp.tools.terminal import _get_sqlite  # noqa: avoid re-impl
            from pathlib import Path
            path = args.get("path", ".")
            show_hidden = args.get("show_hidden", False)
            p = Path(path).expanduser().resolve()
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
            r = subprocess.run(command, shell=True, capture_output=True, text=True,
                               timeout=timeout, cwd=args.get("cwd") or None)
            out = (r.stdout + ("\n--- stderr ---\n" + r.stderr if r.stderr else "")).strip()
            if not out:
                out = f"(exited {r.returncode})"
            if r.returncode != 0:
                out = f"[exit {r.returncode}]\n{out}"
            return out[:MAX_TOOL_OUTPUT]

        elif name == "git_status":
            from nexus.mcp.tools.git import _run
            return _run(["git", "status", "--short", "--branch"], cwd=args.get("path") or None)

        elif name == "git_log":
            from nexus.mcp.tools.git import _run
            n = args.get("n", 20)
            cmd = ["git", "log", f"-{n}", "--oneline", "--decorate"]
            if args.get("branch"):
                cmd.append(args["branch"])
            return _run(cmd, cwd=args.get("path") or None)

        elif name == "git_diff":
            from nexus.mcp.tools.git import _run
            cmd = ["git", "diff"]
            if args.get("ref"):
                cmd.append(args["ref"])
            if args.get("file_path"):
                cmd += ["--", args["file_path"]]
            result = _run(cmd, cwd=args.get("path") or None)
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


# ── SSE helpers ───────────────────────────────────────────────────────────────

def _sse(type_: str, data: Any) -> str:
    return f"data: {json.dumps({'type': type_, **data})}\n\n"


# ── Agent loop ────────────────────────────────────────────────────────────────

async def agent_stream(
    messages: list[dict],
    model: str,
    cfg: NexusConfig,
    system_extra: str = "",
) -> AsyncIterator[str]:
    oai_url = cfg.backend.base_url.rstrip("/") + "/chat/completions"
    headers = {"Authorization": f"Bearer {cfg.backend.api_key}"}

    system_msg = (
        "You are a powerful AI assistant with access to tools. "
        "Use tools to gather information before answering. "
        "Think step by step. When you have enough information, give a final answer."
    )
    if system_extra:
        system_msg += "\n\n" + system_extra

    working_messages = [{"role": "system", "content": system_msg}] + list(messages)

    for iteration in range(MAX_ITERATIONS):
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

        # Stream any text content
        if message.get("content"):
            yield _sse("text", {"content": message["content"]})

        # Handle tool calls
        tool_calls = message.get("tool_calls") or []
        if not tool_calls or finish == "stop":
            break

        for tc in tool_calls:
            fn = tc.get("function", {})
            tool_name = fn.get("name", "")
            try:
                tool_args = json.loads(fn.get("arguments", "{}"))
            except json.JSONDecodeError:
                tool_args = {}

            yield _sse("tool_call", {"id": tc.get("id", ""), "name": tool_name, "args": tool_args})

            result = await execute_tool(tool_name, tool_args, cfg)

            yield _sse("tool_result", {"id": tc.get("id", ""), "name": tool_name, "result": result[:1000]})

            working_messages.append({
                "role": "tool",
                "tool_call_id": tc.get("id", ""),
                "content": result,
            })

    yield _sse("done", {})


# ── Plan mode ─────────────────────────────────────────────────────────────────

async def plan_stream(
    messages: list[dict],
    model: str,
    cfg: NexusConfig,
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
        yield _sse("step_start", {"index": idx, "description": step})

        step_context = "\n\n".join(accumulated_context[-3:])  # last 3 results as context
        system_extra = (
            f"You are executing step {idx+1} of a plan: '{step}'\n"
            f"Overall goal: {user_query}\n"
            + (f"Context from previous steps:\n{step_context}" if step_context else "")
            + "\nComplete this specific step concisely."
        )

        step_messages = list(messages)
        step_result_parts: list[str] = []

        async for event in agent_stream(step_messages, model, cfg, system_extra=system_extra):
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
        yield _sse("step_done", {"index": idx})

    yield _sse("done", {})
