"""Interactive terminal chat for Nexus.

Supports three modes:
  chat   — RAG + memory augmented conversation
  agent  — autonomous tool-calling loop
  plan   — generate plan then execute step by step
"""

from __future__ import annotations

import asyncio
import json
import sys
from typing import Any

from rich.console import Console
from rich.markdown import Markdown
from rich.panel import Panel
from rich.prompt import Prompt
from rich.rule import Rule
from rich.text import Text
from rich import print as rprint

from nexus.core.config import NexusConfig

console = Console()

_MODE_LABELS = {
    "chat":  "[bold cyan]CHAT[/bold cyan]",
    "agent": "[bold yellow]AGENT[/bold yellow]",
    "plan":  "[bold magenta]PLAN[/bold magenta]",
}

_HELP = """
[bold]Slash commands:[/bold]
  /mode chat|agent|plan   Switch interaction mode
  /project <name>         Switch active project
  /model <name>           Switch model
  /clear                  Clear conversation history
  /tools                  List available tools
  /help                   Show this help
  /exit                   Quit  (also Ctrl-C / Ctrl-D)
"""


# ── Main entry point ──────────────────────────────────────────────────────────

async def run_chat(cfg: NexusConfig, project: str = "default", mode: str = "chat") -> None:
    history: list[dict] = []
    model = cfg.backend.llm_model

    console.print(Panel(
        f"[bold]Nexus Chat[/bold]  model=[cyan]{model}[/cyan]  "
        f"project=[cyan]{project}[/cyan]  mode={_MODE_LABELS[mode]}\n"
        "[dim]Type /help for commands, Ctrl-C to exit[/dim]",
        border_style="blue",
    ))

    while True:
        # ── Prompt ────────────────────────────────────────────────────────────
        try:
            mode_tag = {"chat": "💬", "agent": "🤖", "plan": "📋"}[mode]
            user_input = Prompt.ask(f"\n{mode_tag} [bold green]You[/bold green]").strip()
        except (KeyboardInterrupt, EOFError):
            console.print("\n[dim]Bye.[/dim]")
            break

        if not user_input:
            continue

        # ── Slash commands ────────────────────────────────────────────────────
        if user_input.startswith("/"):
            parts = user_input[1:].split(maxsplit=1)
            cmd = parts[0].lower()
            arg = parts[1] if len(parts) > 1 else ""

            if cmd in ("exit", "quit", "q"):
                console.print("[dim]Bye.[/dim]")
                break
            elif cmd == "clear":
                history.clear()
                console.print("[dim]History cleared.[/dim]")
            elif cmd == "help":
                console.print(_HELP)
            elif cmd == "mode":
                if arg in ("chat", "agent", "plan"):
                    mode = arg
                    console.print(f"Mode → {_MODE_LABELS[mode]}")
                else:
                    console.print("[red]Usage: /mode chat|agent|plan[/red]")
            elif cmd == "project":
                if arg:
                    project = arg
                    console.print(f"Project → [cyan]{project}[/cyan]")
                else:
                    console.print("[red]Usage: /project <name>[/red]")
            elif cmd == "tools":
                from nexus.api.agent import TOOL_DEFS
                console.print("[bold]Available tools:[/bold]")
                for t in TOOL_DEFS:
                    fn = t["function"]
                    console.print(f"  [cyan]{fn['name']}[/cyan]  {fn.get('description','')[:80]}")
            elif cmd == "model":
                if arg:
                    model = arg
                    cfg.backend.llm_model = model
                    console.print(f"Model → [cyan]{model}[/cyan]")
            else:
                console.print(f"[red]Unknown command: /{cmd}[/red]  Type /help for help.")
            continue

        # ── Add user message to history ───────────────────────────────────────
        history.append({"role": "user", "content": user_input})
        console.print()

        # ── Dispatch by mode ──────────────────────────────────────────────────
        assistant_reply = ""

        if mode == "chat":
            assistant_reply = await _run_chat_mode(history, model, project, cfg)
        elif mode == "agent":
            assistant_reply = await _run_agent_mode(history, model, cfg)
        elif mode == "plan":
            assistant_reply = await _run_plan_mode(history, model, cfg)

        if assistant_reply:
            history.append({"role": "assistant", "content": assistant_reply})


# ── Chat mode ─────────────────────────────────────────────────────────────────

async def _run_chat_mode(history: list[dict], model: str, project: str, cfg: NexusConfig) -> str:
    import httpx
    from nexus.memory.manager import get_memory_manager
    from nexus.runtime import get_runtime

    user_query = history[-1]["content"]
    system_parts: list[str] = []

    # memory
    try:
        mgr = get_memory_manager(cfg)
        memories = await mgr.recall(user_query, limit=4)
        if memories:
            system_parts.append("## Relevant memories\n" + "\n".join(f"- {e.content}" for e in memories))
    except Exception:
        pass

    # RAG
    try:
        rt = get_runtime(cfg)
        ctx = rt.project(project)
        results = await ctx.search(user_query, top_k=3)
        if results:
            snippets = [f"```\n# {r.get('file_path','')}:{r.get('start_line','?')}\n{r['text'][:300]}\n```"
                        for r in results]
            system_parts.append("## Code context\n" + "\n\n".join(snippets))
    except Exception:
        pass

    messages = list(history)
    if system_parts:
        messages = [{"role": "system", "content": "\n\n".join(system_parts)}] + messages

    oai_url = cfg.backend.base_url.rstrip("/") + "/chat/completions"
    headers = {"Authorization": f"Bearer {cfg.backend.api_key}"}
    full = ""

    console.print("[bold blue]Nexus[/bold blue] ", end="")
    try:
        async with httpx.AsyncClient(timeout=cfg.backend.request_timeout) as client:
            async with client.stream("POST", oai_url, json={"model": model, "messages": messages, "stream": True}, headers=headers) as resp:
                resp.raise_for_status()
                buf = ""
                async for line in resp.aiter_lines():
                    if not line.startswith("data: "):
                        continue
                    raw = line[6:].strip()
                    if raw == "[DONE]":
                        break
                    try:
                        delta = json.loads(raw).get("choices", [{}])[0].get("delta", {})
                        rc = delta.get("reasoning_content")
                        c  = delta.get("content")
                        if rc:
                            pass  # skip thinking tokens silently
                        if c:
                            full += c
                            console.print(c, end="")
                    except Exception:
                        pass
    except Exception as e:
        console.print(f"\n[red]Error: {e}[/red]")

    console.print()  # newline after streaming
    return full


# ── Agent mode ────────────────────────────────────────────────────────────────

async def _run_agent_mode(history: list[dict], model: str, cfg: NexusConfig) -> str:
    from nexus.api.agent import agent_stream

    full_text = ""
    with console.status("[yellow]Agent thinking…[/yellow]", spinner="dots"):
        pass  # just show initial status

    console.print(f"[bold yellow]🤖 Agent[/bold yellow]  mode  [dim](model: {model})[/dim]")

    async for chunk in agent_stream(history, model, cfg):
        try:
            evt = json.loads(chunk[len("data: "):].strip())
        except Exception:
            continue

        t = evt.get("type")

        if t == "tool_call":
            summary = evt.get("summary") or evt["name"]
            console.print(f"  [cyan]▶[/cyan] {summary}")

        elif t == "tool_result":
            result = evt.get("result", "")
            preview = "\n".join(result.splitlines()[:8]).strip()[:500]
            icon = "✅" if not evt.get("error") else "❌"
            duration_ms = evt.get("duration_ms")
            suffix = f" [dim]({duration_ms} ms)[/dim]" if duration_ms else ""
            console.print(f"  {icon} [dim]{preview or '(no output)'}[/dim]{suffix}")

        elif t == "text" and evt.get("content"):
            if not full_text:
                console.print("\n[bold blue]Nexus[/bold blue]")
            full_text += evt["content"]
            console.print(evt["content"], end="")

        elif t == "error":
            console.print(f"\n[red]Error: {evt.get('message')}[/red]")

    if full_text:
        console.print()
    return full_text


# ── Plan mode ─────────────────────────────────────────────────────────────────

async def _run_plan_mode(history: list[dict], model: str, cfg: NexusConfig) -> str:
    from nexus.api.agent import plan_stream

    full_text = ""
    current_step = -1
    steps: list[str] = []

    console.print(f"[bold magenta]📋 Plan[/bold magenta]  mode  [dim](model: {model})[/dim]")

    async for chunk in plan_stream(history, model, cfg):
        try:
            evt = json.loads(chunk[len("data: "):].strip())
        except Exception:
            continue

        t = evt.get("type")

        if t == "plan":
            steps = evt.get("steps", [])
            console.print("\n[bold]Plan:[/bold]")
            for i, s in enumerate(steps, 1):
                console.print(f"  [dim]{i}.[/dim] {s}")
            console.print()

        elif t == "step_start":
            idx = evt.get("index", 0)
            current_step = idx
            desc = steps[idx] if idx < len(steps) else evt.get("description", "")
            console.print(Rule(f"[magenta]Step {idx+1}[/magenta]  {desc}", style="magenta"))

        elif t == "step_done":
            idx = evt.get("index", 0)
            console.print(f"  [green]✓ Step {idx+1} done[/green]")

        elif t == "tool_call":
            summary = evt.get("summary") or evt["name"]
            console.print(f"  [cyan]▶[/cyan] {summary}")

        elif t == "tool_result":
            result = evt.get("result", "")
            preview = "\n".join(result.splitlines()[:6]).strip()[:400]
            duration_ms = evt.get("duration_ms")
            suffix = f" [dim]({duration_ms} ms)[/dim]" if duration_ms else ""
            console.print(f"  [dim]→ {preview or '(no output)'}[/dim]{suffix}")

        elif t == "text" and evt.get("content"):
            full_text += evt["content"]
            console.print(evt["content"], end="")

        elif t == "error":
            console.print(f"\n[red]Error: {evt.get('message')}[/red]")

    if full_text:
        console.print()
    return full_text
