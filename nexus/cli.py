"""Nexus CLI — entry point for human operators.

Commands:
    nexus index   — build or update an index
    nexus query   — interactive REPL query
    nexus serve   — start the REST API server
    nexus mcp     — start the MCP server
    nexus status  — show index statistics
    nexus init    — generate agent config files
"""

from __future__ import annotations

import asyncio
import socket
import subprocess as sp
import sys
import time
from pathlib import Path

import click
from rich.console import Console
from rich.table import Table
from rich.panel import Panel

console = Console()


def _load_config(config_path: str | None) -> "NexusConfig":
    from nexus.core.config import NexusConfig
    if config_path:
        return NexusConfig.from_yaml(config_path)
    return NexusConfig.default()


def _resolve_project_name(project: str | None, root: str | Path | None = None) -> str:
    candidate = (project or "").strip()
    if candidate:
        return candidate
    if root:
        root_name = Path(root).expanduser().resolve().name.strip()
        if root_name:
            return root_name
    return Path.cwd().resolve().name


def _find_available_port(host: str, preferred: int, attempts: int = 20) -> int:
    for port in range(preferred, preferred + attempts):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind((host, port))
            except OSError:
                continue
            return port
    raise click.ClickException(f"No available port found near {preferred}")


def _wait_for_http(url: str, timeout_s: float = 15.0) -> bool:
    try:
        import httpx as _httpx
    except ImportError:
        time.sleep(min(timeout_s, 3.0))
        return True

    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            resp = _httpx.get(url, timeout=1.0)
            if resp.status_code < 500:
                return True
        except Exception:
            pass
        time.sleep(0.35)
    return False


def _ensure_startup_model(cfg: "NexusConfig", model: str | None, label: str) -> None:
    if model:
        cfg.backend.llm_model = model
        return
    if not sys.stdin.isatty():
        return
    models = _fetch_models(cfg.backend)
    if models:
        cfg.backend.llm_model = _pick_model(models, cfg.backend.llm_model, label)


def _start_background_api(cfg: "NexusConfig", config_path: str | None) -> tuple[sp.Popen[bytes], int]:
    host = cfg.api.host
    port = _find_available_port(host, cfg.api.port)
    args = [sys.executable, "-m", "nexus.cli", "serve", "--host", host, "--port", str(port)]
    if config_path:
        args += ["--config", config_path]
    proc = sp.Popen(args, stdout=sp.DEVNULL, stderr=sp.DEVNULL)
    if not _wait_for_http(f"http://{host}:{port}/v1/health"):
        proc.terminate()
        raise click.ClickException("REST API did not start in time")
    return proc, port


def _start_background_mcp(cfg: "NexusConfig", config_path: str | None) -> tuple[sp.Popen[bytes], int]:
    host = "127.0.0.1"
    port = _find_available_port(host, cfg.mcp.http_port)
    args = [
        sys.executable,
        "-m",
        "nexus.cli",
        "mcp",
        "--transport",
        "http",
        "--port",
        str(port),
    ]
    if config_path:
        args += ["--config", config_path]
    proc = sp.Popen(args, stdout=sp.DEVNULL, stderr=sp.DEVNULL)
    time.sleep(1.0)
    return proc, port


def _run_terminal_chat(project: str, model: str | None, mode: str, config: str | None) -> None:
    from nexus.terminal.chat import run_chat

    cfg = _load_config(config)
    _ensure_startup_model(cfg, model, "Select startup model:")

    api_proc = None
    mcp_proc = None
    try:
        api_proc, api_port = _start_background_api(cfg, config)
        mcp_proc, mcp_port = _start_background_mcp(cfg, config)
        console.print(
            Panel(
                f"[bold]Nexus[/bold]  model=[cyan]{cfg.backend.llm_model}[/cyan]  "
                f"project=[cyan]{project}[/cyan]  mode=[cyan]{mode}[/cyan]\n"
                f"[dim]REST API[/dim] http://{cfg.api.host}:{api_port}    "
                f"[dim]MCP[/dim] http://127.0.0.1:{mcp_port}/mcp",
                border_style="blue",
            )
        )
        asyncio.run(run_chat(cfg, project=project, mode=mode))
    finally:
        if mcp_proc and mcp_proc.poll() is None:
            mcp_proc.terminate()
        if api_proc and api_proc.poll() is None:
            api_proc.terminate()


@click.group(invoke_without_command=True)
@click.version_option("0.5.0", prog_name="nexus")
@click.option("--project", "-p", default=None, help="Project namespace for the default chat session")
@click.option("--model", "-m", default=None, help="LLM model override for the default chat session")
@click.option("--mode", type=click.Choice(["chat", "agent", "plan"]), default="chat", help="Default interaction mode")
@click.option("--config", "-c", default=None, help="Path to nexus.yaml")
@click.pass_context
def main(
    ctx: click.Context,
    project: str,
    model: str | None,
    mode: str,
    config: str | None,
) -> None:
    """Nexus — local AI infrastructure for RAG, MCP, and agent integration."""
    if ctx.invoked_subcommand is None:
        _run_terminal_chat(_resolve_project_name(project), model, mode, config)


# ── nexus index ───────────────────────────────────────────────────────────────

@main.command()
@click.argument("root", default=".", type=click.Path(exists=True))
@click.option("--project", "-p", default=None, help="Project namespace")
@click.option("--rebuild", is_flag=True, help="Force full rebuild")
@click.option("--config", "-c", default=None, help="Path to nexus.yaml")
def index(root: str, project: str, rebuild: bool, config: str | None) -> None:
    """Build or update the index for a directory."""
    cfg = _load_config(config)
    root_path = Path(root).resolve()
    project_name = _resolve_project_name(project, root_path)

    console.print(f"[bold]Indexing[/bold] {root_path}  (project: [cyan]{project_name}[/cyan])")
    if rebuild:
        console.print("[yellow]Rebuild mode — clearing manifest[/yellow]")

    async def _run() -> None:
        from nexus.runtime import get_runtime
        rt = get_runtime(cfg)
        ctx = rt.project(project_name)

        with console.status("Indexing…"):
            stats = await ctx.indexer.build(root_path, rebuild=rebuild)

        table = Table(show_header=False, box=None, padding=(0, 2))
        table.add_row("Files scanned", str(stats.files_scanned))
        table.add_row("Files indexed", f"[green]{stats.files_indexed}[/green]")
        table.add_row("Files skipped", str(stats.files_skipped))
        table.add_row("Nodes added",   f"[green]{stats.nodes_added}[/green]")
        table.add_row("Nodes removed", str(stats.nodes_removed))
        if stats.errors:
            table.add_row("Errors", f"[red]{len(stats.errors)}[/red]")
        console.print(Panel(table, title="Index complete", border_style="green"))
        if stats.errors:
            for err in stats.errors[:5]:
                console.print(f"  [red]•[/red] {err}")

    asyncio.run(_run())


# ── nexus query ───────────────────────────────────────────────────────────────

@main.command()
@click.option("--project", "-p", default=None)
@click.option("--top-k", "-k", default=5, type=int)
@click.option("--config", "-c", default=None)
@click.argument("query_text", nargs=-1)
def query(project: str, top_k: int, config: str | None, query_text: tuple) -> None:
    """Search the index.  Runs interactively if no query is given."""
    cfg = _load_config(config)
    project_name = _resolve_project_name(project)

    async def _search(q: str) -> None:
        from nexus.runtime import get_runtime
        rt = get_runtime(cfg)
        ctx = rt.project(project_name)
        results = await ctx.search(q, top_k=top_k)
        _print_results(q, results)

    if query_text:
        asyncio.run(_search(" ".join(query_text)))
        return

    # Interactive REPL
    console.print("[bold]Nexus Query REPL[/bold]  (Ctrl-C to exit)")
    console.print(f"Project: [cyan]{project_name}[/cyan]  top_k={top_k}\n")
    while True:
        try:
            q = console.input("[bold green]>[/bold green] ").strip()
        except (KeyboardInterrupt, EOFError):
            console.print("\n[dim]Bye[/dim]")
            break
        if not q:
            continue
        asyncio.run(_search(q))


def _print_results(query: str, results: list[dict]) -> None:
    if not results:
        console.print("[yellow]No results.[/yellow]")
        return
    console.print(f"\n[bold]{len(results)} result(s)[/bold] for: [italic]{query}[/italic]\n")
    for i, r in enumerate(results, 1):
        title = (
            f"[{i}] {r.get('kind','chunk')}: "
            f"[cyan]{r.get('qualified_name') or r.get('name') or r.get('file_path','?')}[/cyan]"
            f"  [dim]{r.get('file_path','')}:{r.get('start_line','?')}[/dim]"
            f"  score=[yellow]{r.get('score', 0):.4f}[/yellow]"
        )
        snippet = r["text"][:300].strip().replace("\n", " ")
        console.print(f"{title}\n  {snippet}\n")


# ── nexus status ──────────────────────────────────────────────────────────────

@main.command()
@click.option("--project", "-p", default=None)
@click.option("--config", "-c", default=None)
def status(project: str, config: str | None) -> None:
    """Show index statistics."""
    import json

    cfg = _load_config(config)
    project_name = _resolve_project_name(project)
    project_path = cfg.storage_path(project_name)
    manifest_path = project_path / "manifest.json"
    indexed_files = 0
    if manifest_path.exists():
        try:
            indexed_files = len(json.loads(manifest_path.read_text(encoding="utf-8")))
        except Exception:
            indexed_files = 0

    vector_nodes = 0
    bm25_nodes = 0
    if project_path.exists():
        from nexus.core.storage.factory import create_store
        from nexus.rag.bm25 import BM25Index
        vector_nodes = create_store(cfg, project_name).count()
        bm25_nodes = len(BM25Index(project_path))

    table = Table(show_header=False, box=None, padding=(0, 2))
    table.add_row("Project",       f"[cyan]{project_name}[/cyan]")
    table.add_row("Backend",       cfg.backend.type)
    table.add_row("Storage",       cfg.storage.type)
    table.add_row("Vector nodes",  str(vector_nodes))
    table.add_row("BM25 nodes",    str(bm25_nodes))
    table.add_row("Indexed files", str(indexed_files))
    console.print(Panel(table, title="Nexus Status", border_style="blue"))


# ── nexus serve ───────────────────────────────────────────────────────────────

@main.command()
@click.option("--host", default=None)
@click.option("--port", "-p", type=int, default=None)
@click.option("--config", "-c", default=None)
def serve(host: str | None, port: int | None, config: str | None) -> None:
    """Start the REST API server."""
    import uvicorn
    from nexus.api.server import create_app

    cfg = _load_config(config)
    h = host or cfg.api.host
    p = port or cfg.api.port

    console.print(f"[bold]Nexus API[/bold] → http://{h}:{p}")
    app = create_app(cfg)
    uvicorn.run(app, host=h, port=p)


# ── nexus mcp ─────────────────────────────────────────────────────────────────

@main.command()
@click.option("--transport", type=click.Choice(["stdio", "http"]), default=None)
@click.option("--port", type=int, default=None)
@click.option("--config", "-c", default=None)
def mcp(transport: str | None, port: int | None, config: str | None) -> None:
    """Start the MCP server (stdio or HTTP)."""
    from nexus.mcp.server import create_mcp_server

    cfg = _load_config(config)
    t = transport or cfg.mcp.transport
    p = port or cfg.mcp.http_port

    console.print(f"[bold]Nexus MCP[/bold] (transport={t})")
    srv = create_mcp_server(cfg)
    if t == "http":
        import uvicorn
        uvicorn.run(srv.streamable_http_app(), host="127.0.0.1", port=p)
    else:
        srv.run(transport="stdio")


# ── nexus launch ──────────────────────────────────────────────────────────────

_LAUNCH_TARGETS = ("claude", "codex", "opencode")


def _fetch_models(backend: "BackendConfig") -> list[str]:  # type: ignore[name-defined]
    try:
        import httpx as _httpx
        if backend.type == "ollama":
            resp = _httpx.get(backend.base_url.rstrip("/") + "/api/tags", timeout=5)
            return [m["name"] for m in resp.json().get("models", [])]
        else:
            url = backend.base_url.rstrip("/")
            if not url.endswith("/v1"):
                url += "/v1"
            resp = _httpx.get(
                url + "/models",
                headers={"Authorization": f"Bearer {backend.api_key}"},
                timeout=5,
            )
            return [m["id"] for m in resp.json().get("data", [])]
    except Exception:
        return []


def _pick_model(models: list[str], current: str, label: str) -> str:
    if not models:
        return current
    try:
        import questionary
        default = current if current in models else models[0]
        selected = questionary.select(label, choices=models, default=default).ask()
        return selected or default
    except ImportError:
        console.print(f"\n[bold]{label}[/bold]\n")
        for i, m in enumerate(models, 1):
            marker = "►" if m == current else " "
            console.print(f"  {marker} {i}. {m}")
        console.print()
        choice = click.prompt("Model number", default="1").strip()
        try:
            return models[int(choice) - 1]
        except (ValueError, IndexError):
            return models[0]


def _verify_model(backend: "BackendConfig") -> None:  # type: ignore[name-defined]
    try:
        import httpx as _httpx
        _test = _httpx.post(
            backend.base_url.rstrip("/") + "/v1/chat/completions",
            json={"model": backend.llm_model,
                  "messages": [{"role": "user", "content": "hi"}],
                  "max_tokens": 1, "stream": False},
            headers={"Authorization": f"Bearer {backend.api_key}"},
            timeout=10,
        )
        if _test.status_code not in (200, 201):
            console.print(
                f"[red]Model '{backend.llm_model}' is not loaded in the backend "
                f"(HTTP {_test.status_code}).[/red]\n"
                "Please load it in LM Studio → Local Server first, then retry."
            )
            raise SystemExit(1)
    except SystemExit:
        raise
    except Exception as exc:
        if "Timeout" in type(exc).__name__:
            console.print(
                f"[red]Timeout checking model '{backend.llm_model}'.[/red]  "
                "Make sure it is loaded in LM Studio → Local Server."
            )
            raise SystemExit(1)


@main.command("launch")
@click.argument("target", default="claude")
@click.option("--model", default=None, help="Override local LLM model")
@click.option("--api-port", type=int, default=None, help="Nexus API port (default from config)")
@click.option("--config", "-c", default=None)
def launch(target: str, model: str | None, api_port: int | None, config: str | None) -> None:
    """Launch an AI agent backed by the local Nexus API.

    Supported targets: claude, codex, opencode.

    Examples:

      nexus launch claude

      nexus launch codex

      nexus launch opencode

      nexus launch claude --model qwen3:35b
    """
    import os
    if target not in _LAUNCH_TARGETS:
        console.print(f"[red]Unknown target '{target}'. Supported: {', '.join(_LAUNCH_TARGETS)}[/red]")
        raise SystemExit(1)

    cfg = _load_config(config)

    # ── Model picker ──────────────────────────────────────────────────────
    _ensure_startup_model(cfg, model, f"Select model for {target}:")
    console.print(f"  Using: [cyan]{cfg.backend.llm_model}[/cyan]\n")

    host = cfg.api.host
    api_proc = None
    mcp_proc = None
    api_actual_port = api_port
    try:
        if api_actual_port is None:
            api_proc, api_actual_port = _start_background_api(cfg, config)
        else:
            api_actual_port = _find_available_port(host, api_actual_port)
            console.print(f"[bold]Starting Nexus API proxy[/bold] → http://{host}:{api_actual_port}")
            args = [sys.executable, "-m", "nexus.cli", "serve", "--host", host, "--port", str(api_actual_port)]
            if config:
                args += ["--config", config]
            api_proc = sp.Popen(args, stdout=sp.DEVNULL, stderr=sp.DEVNULL)
            if not _wait_for_http(f"http://{host}:{api_actual_port}/v1/health"):
                raise click.ClickException("API server did not start in time")

        mcp_proc, mcp_port = _start_background_mcp(cfg, config)
        base_url = f"http://{host}:{api_actual_port}"
        console.print(f"[green]✅ Nexus API ready[/green]  [dim]{base_url}[/dim]")
        console.print(f"[green]✅ Nexus MCP ready[/green]  [dim]http://127.0.0.1:{mcp_port}/mcp[/dim]")

        _verify_model(cfg.backend)

        env = os.environ.copy()

        if target == "claude":
            console.print("[bold]Launching Claude Code[/bold] with local backend …\n")
            env["ANTHROPIC_BASE_URL"] = base_url
            env["ANTHROPIC_AUTH_TOKEN"] = "nexus-local"
            env["ANTHROPIC_API_KEY"] = ""
            env["ANTHROPIC_MODEL"] = cfg.backend.llm_model
            try:
                sp.run(["claude"], env=env)
            except FileNotFoundError:
                console.print(
                    "[red]Claude Code CLI not found.[/red]  "
                    "Install it: [bold]npm install -g @anthropic-ai/claude-code[/bold]"
                )

        elif target == "codex":
            console.print("[bold]Launching Codex[/bold] with local backend …\n")
            oai_base = base_url + "/v1"
            env["OPENAI_BASE_URL"] = oai_base
            env["OPENAI_API_BASE"] = oai_base
            env["OPENAI_API_KEY"] = "nexus-local"
            env["CODEX_MODEL"] = cfg.backend.llm_model
            try:
                sp.run(["codex", "--oss"], env=env)
            except FileNotFoundError:
                console.print(
                    "[red]Codex CLI not found.[/red]  "
                    "Install it: [bold]npm install -g @openai/codex[/bold]"
                )

        elif target == "opencode":
            import json as _json

            console.print("[bold]Launching OpenCode[/bold] with local backend …\n")
            oai_base = base_url + "/v1"
            model_id = cfg.backend.llm_model or "local"
            oc_cfg = {
                "provider": {
                    "nexus": {
                        "npm": "@ai-sdk/openai-compatible",
                        "name": "Nexus",
                        "options": {
                            "baseURL": oai_base,
                            "apiKey": "nexus-local",
                        },
                        "models": {
                            model_id: {"name": model_id},
                        },
                    }
                },
                "model": f"nexus/{model_id}",
                "mcp": {
                    "nexus": {
                        "type": "remote",
                        "url": f"http://127.0.0.1:{mcp_port}/mcp",
                        "enabled": True,
                    }
                },
            }
            env["OPENCODE_CONFIG_CONTENT"] = _json.dumps(oc_cfg)
            try:
                sp.run(["opencode"], env=env)
            except FileNotFoundError:
                console.print(
                    "[red]OpenCode CLI not found.[/red]  "
                    "Install it: [bold]npm install -g opencode-ai[/bold]"
                )
    finally:
        console.print("\n[dim]Stopping Nexus services…[/dim]")
        if mcp_proc and mcp_proc.poll() is None:
            mcp_proc.terminate()
        if api_proc and api_proc.poll() is None:
            api_proc.terminate()


# ── nexus chat ────────────────────────────────────────────────────────────────

@main.command("chat")
@click.option("--project", "-p", default=None, help="Project namespace for RAG")
@click.option("--model", "-m", default=None, help="LLM model override")
@click.option("--mode", type=click.Choice(["chat", "agent", "plan"]), default="chat", help="Interaction mode")
@click.option("--config", "-c", default=None)
def chat(project: str, model: str | None, mode: str, config: str | None) -> None:
    """Interactive terminal chat (supports Agent and Plan modes).

    Slash commands inside the REPL:
      /mode chat|agent|plan   — switch mode
      /project <name>         — switch project
      /clear                  — clear history
      /tools                  — list available tools
      /exit or Ctrl-C/D       — quit
    """
    _run_terminal_chat(_resolve_project_name(project), model, mode, config)


# ── nexus ui ──────────────────────────────────────────────────────────────────

@main.command("ui")
@click.option("--host", default="127.0.0.1", show_default=True)
@click.option("--port", type=int, default=7860, show_default=True)
@click.option("--no-open", is_flag=True, help="Don't open browser automatically")
@click.option("--config", "-c", default=None)
def ui(host: str, port: int, no_open: bool, config: str | None) -> None:
    """Launch the Nexus web management panel."""
    import threading
    import time
    import webbrowser
    import uvicorn
    from nexus.api.server import create_app

    cfg = _load_config(config)
    ui_port = _find_available_port(host, port)
    url = f"http://{host}:{ui_port}/ui"
    console.print(f"[bold]Nexus UI[/bold] → {url}")
    console.print("[dim]MCP companion[/dim] → will auto-start on page load")
    app = create_app(cfg)

    if not no_open:
        def _open():
            time.sleep(1.2)
            webbrowser.open(url)
        threading.Thread(target=_open, daemon=True).start()

    uvicorn.run(app, host=host, port=ui_port)


# ── nexus init ────────────────────────────────────────────────────────────────

@main.command("init")
@click.argument("root", default=".", type=click.Path())
@click.option("--config", "-c", default=None)
def init_project(root: str, config: str | None) -> None:
    """Generate agent config files for a project.

    Creates .claude/mcp.json (Claude Code) and .continue/config.json (Continue)
    in the target directory.
    """
    from nexus.agents.generator import generate_configs
    from nexus.skills.registry import get_registry
    from nexus.skills.exporter import SlashCommandExporter

    cfg = _load_config(config)
    root_path = Path(root).resolve()

    generated = generate_configs(root_path, cfg)
    for path in generated:
        console.print(f"[green]Created[/green] {path}")

    # Sync builtin skills as slash commands
    reg = get_registry()
    exporter = SlashCommandExporter(reg)
    skill_files = exporter.export(root_path)
    if skill_files:
        console.print(f"\n[bold]Skills[/bold] → .claude/commands/ "
                      f"([cyan]{len(skill_files)}[/cyan] files)")
        for p in sorted(skill_files):
            console.print(f"  [green]✓[/green] {p.relative_to(root_path)}")


# ── nexus skills ──────────────────────────────────────────────────────────────

@main.group("skills")
def skills_group() -> None:
    """Manage and sync persona-driven skill templates."""


@skills_group.command("list")
@click.option("--category", "-c", default=None, help="Filter by category")
@click.option("--tag", "-t", default=None, help="Filter by tag")
def skills_list(category: str | None, tag: str | None) -> None:
    """List all available skills."""
    from nexus.skills.registry import get_registry

    reg = get_registry()
    skills = reg.list(category=category, tag=tag)

    if not skills:
        console.print("[yellow]No skills found.[/yellow]")
        return

    by_cat: dict[str, list] = {}
    for s in skills:
        by_cat.setdefault(s.category, []).append(s)

    for cat, cat_skills in sorted(by_cat.items()):
        table = Table(
            title=f"[bold cyan]{cat}[/bold cyan]",
            show_header=True,
            header_style="bold",
            box=None,
            padding=(0, 2),
        )
        table.add_column("Name", style="green", no_wrap=True)
        table.add_column("Persona", style="yellow", no_wrap=True)
        table.add_column("Tags")
        table.add_column("Description")
        for s in sorted(cat_skills, key=lambda x: x.name):
            table.add_row(
                s.name,
                s.persona or "—",
                ", ".join(s.tags),
                s.description,
            )
        console.print(table)
        console.print()


@skills_group.command("sync")
@click.argument("root", default=".", type=click.Path())
@click.option("--category", "-c", default=None, help="Sync only this category")
@click.option("--no-overwrite", is_flag=True, help="Skip files that already exist")
def skills_sync(root: str, category: str | None, no_overwrite: bool) -> None:
    """Export skills as Claude Code slash commands into <root>/.claude/commands/."""
    from nexus.skills.registry import get_registry
    from nexus.skills.exporter import SlashCommandExporter

    reg = get_registry()
    exporter = SlashCommandExporter(reg)
    root_path = Path(root).resolve()
    created = exporter.export(root_path, category=category, overwrite=not no_overwrite)

    if not created:
        console.print("[yellow]No skills exported (nothing to do or all skipped).[/yellow]")
        return

    console.print(f"[bold]Exported {len(created)} skill(s) to .claude/commands/[/bold]\n")
    for p in sorted(created):
        rel = p.relative_to(root_path)
        console.print(f"  [green]✓[/green] {rel}")

    console.print(
        f"\n[dim]Use in Claude Code: "
        f"/[category]/[skill-name]  e.g. /engineering/code-review[/dim]"
    )


@skills_group.command("run")
@click.argument("slug")  # category/name
@click.option("--args", "-a", default="", help="Arguments passed to $ARGUMENTS")
@click.option("--config", "-c", default=None)
def skills_run(slug: str, args: str, config: str | None) -> None:
    """Run a skill with the configured LLM backend.

    SLUG format: category/name  e.g.  engineering/code-review
    """
    from nexus.skills.registry import get_registry
    from nexus.skills.runner import SkillRunner

    reg = get_registry()
    skill = reg.get_by_slug(slug)
    if not skill:
        console.print(f"[red]Skill not found:[/red] {slug}")
        console.print("Run [bold]nexus skills list[/bold] to see available skills.")
        raise SystemExit(1)

    cfg = _load_config(config)

    async def _run() -> None:
        from nexus.runtime import get_runtime
        rt = get_runtime(cfg)
        runner = SkillRunner(reg, rt.backend)
        console.print(
            f"[bold]Running[/bold] [cyan]{slug}[/cyan] "
            f"(persona: {skill.persona or 'none'}) …\n"
        )
        console.rule()
        async for token in runner.stream(skill, arguments=args):
            console.print(token, end="")
        console.print()
        console.rule()

    asyncio.run(_run())


@skills_group.command("new")
@click.argument("name")
@click.option("--category", "-c", required=True, help="Category (e.g. engineering)")
@click.option("--persona", "-p", default=None, help="Persona to inherit")
@click.option("--description", "-d", default="", help="Short description")
@click.option("--output", "-o", default=None, help="Output directory (default: ~/.nexus/skills/)")
def skills_new(
    name: str,
    category: str,
    persona: str | None,
    description: str,
    output: str | None,
) -> None:
    """Scaffold a new skill file from a template."""
    base = Path(output) if output else Path.home() / ".nexus" / "skills"
    cat_dir = base / category
    cat_dir.mkdir(parents=True, exist_ok=True)
    dest = cat_dir / f"{name}.md"

    if dest.exists():
        console.print(f"[yellow]Already exists:[/yellow] {dest}")
        raise SystemExit(1)

    expose_list = "- slash_command\n  - mcp_tool"
    tags = f"[{category}]"
    persona_line = f"persona: {persona}" if persona else "# persona: engineer"

    content = f"""---
name: {name}
{persona_line}
description: {description}
tags: {tags}
expose:
  {expose_list}
---

## Task

Describe what this skill should do. Use `$ARGUMENTS` for CLI input and `$SELECTION`
for selected code/text passed by the editor.

$ARGUMENTS

```
$SELECTION
```
"""
    dest.write_text(content, encoding="utf-8")
    console.print(f"[green]Created[/green] {dest}")
    console.print(
        f"\n[dim]Edit the file, then run:[/dim]\n"
        f"  nexus skills sync ./your-project"
    )


if __name__ == "__main__":
    main()
