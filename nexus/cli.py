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
import sys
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


@click.group()
@click.version_option("0.1.0", prog_name="nexus")
def main() -> None:
    """Nexus — local AI infrastructure for RAG, MCP, and agent integration."""


# ── nexus index ───────────────────────────────────────────────────────────────

@main.command()
@click.argument("root", default=".", type=click.Path(exists=True))
@click.option("--project", "-p", default="default", help="Project namespace")
@click.option("--rebuild", is_flag=True, help="Force full rebuild")
@click.option("--config", "-c", default=None, help="Path to nexus.yaml")
def index(root: str, project: str, rebuild: bool, config: str | None) -> None:
    """Build or update the index for a directory."""
    cfg = _load_config(config)
    root_path = Path(root).resolve()

    console.print(f"[bold]Indexing[/bold] {root_path}  (project: [cyan]{project}[/cyan])")
    if rebuild:
        console.print("[yellow]Rebuild mode — clearing manifest[/yellow]")

    async def _run() -> None:
        from nexus.runtime import get_runtime
        rt = get_runtime(cfg)
        ctx = rt.project(project)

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
@click.option("--project", "-p", default="default")
@click.option("--top-k", "-k", default=5, type=int)
@click.option("--config", "-c", default=None)
@click.argument("query_text", nargs=-1)
def query(project: str, top_k: int, config: str | None, query_text: tuple) -> None:
    """Search the index.  Runs interactively if no query is given."""
    cfg = _load_config(config)

    async def _search(q: str) -> None:
        from nexus.runtime import get_runtime
        rt = get_runtime(cfg)
        ctx = rt.project(project)
        results = await ctx.search(q, top_k=top_k)
        _print_results(q, results)

    if query_text:
        asyncio.run(_search(" ".join(query_text)))
        return

    # Interactive REPL
    console.print("[bold]Nexus Query REPL[/bold]  (Ctrl-C to exit)")
    console.print(f"Project: [cyan]{project}[/cyan]  top_k={top_k}\n")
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
@click.option("--project", "-p", default="default")
@click.option("--config", "-c", default=None)
def status(project: str, config: str | None) -> None:
    """Show index statistics."""
    cfg = _load_config(config)

    from nexus.runtime import get_runtime
    rt = get_runtime(cfg)
    ctx = rt.project(project)

    table = Table(show_header=False, box=None, padding=(0, 2))
    table.add_row("Project",       f"[cyan]{project}[/cyan]")
    table.add_row("Backend",       cfg.backend.type)
    table.add_row("Storage",       cfg.storage.type)
    table.add_row("Vector nodes",  str(ctx.store.count()))
    table.add_row("BM25 nodes",    str(len(ctx.bm25)))
    table.add_row("Indexed files", str(len(ctx.indexer._manifest)))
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
        srv.run(transport="streamable-http", port=p)
    else:
        srv.run(transport="stdio")


# ── nexus launch ──────────────────────────────────────────────────────────────

@main.command("launch")
@click.argument("target", default="claude")
@click.option("--model", default=None, help="Override local LLM model")
@click.option("--api-port", type=int, default=None, help="Nexus API port (default from config)")
@click.option("--config", "-c", default=None)
def launch(target: str, model: str | None, api_port: int | None, config: str | None) -> None:
    """Launch an AI agent backed by the local Nexus API proxy.

    Sets ANTHROPIC_BASE_URL → Nexus, then starts the target agent.
    Currently supported targets: claude (Claude Code CLI).

    Examples:

      nexus launch claude

      nexus launch claude --model qwen3:35b
    """
    import os
    import subprocess as sp
    import time

    if target != "claude":
        console.print(f"[red]Unknown target '{target}'. Supported: claude[/red]")
        raise SystemExit(1)

    cfg = _load_config(config)

    # ── Model picker ──────────────────────────────────────────────────────
    if model:
        cfg.backend.llm_model = model
    else:
        # Fetch available models from the configured backend
        try:
            import httpx as _httpx
            b = cfg.backend
            if b.type == "ollama":
                resp = _httpx.get(b.base_url.rstrip("/") + "/api/tags", timeout=5)
                models = [m["name"] for m in resp.json().get("models", [])]
            else:
                url = b.base_url.rstrip("/")
                if not url.endswith("/v1"):
                    url += "/v1"
                resp = _httpx.get(
                    url + "/models",
                    headers={"Authorization": f"Bearer {b.api_key}"},
                    timeout=5,
                )
                models = [m["id"] for m in resp.json().get("data", [])]
        except Exception:
            models = []

        if models:
            try:
                import questionary
                default = cfg.backend.llm_model if cfg.backend.llm_model in models else models[0]
                selected = questionary.select(
                    "Select model for Claude Code:",
                    choices=models,
                    default=default,
                ).ask()
                cfg.backend.llm_model = selected or default
            except ImportError:
                # fallback: numbered list
                console.print("\n[bold]Select model for Claude Code:[/bold]\n")
                for i, m in enumerate(models, 1):
                    marker = "►" if m == cfg.backend.llm_model else " "
                    console.print(f"  {marker} {i}. {m}")
                console.print()
                choice = click.prompt("Model number", default="1").strip()
                try:
                    cfg.backend.llm_model = models[int(choice) - 1]
                except (ValueError, IndexError):
                    cfg.backend.llm_model = models[0]
            console.print(f"  Using: [cyan]{cfg.backend.llm_model}[/cyan]\n")

    port = api_port or cfg.api.port
    host = cfg.api.host
    base_url = f"http://{host}:{port}"

    # Start Nexus API server in background
    console.print(f"[bold]Starting Nexus API proxy[/bold] → {base_url}")
    api_proc = sp.Popen(
        [sys.executable, "-m", "nexus.cli", "serve", "--host", host, "--port", str(port)],
        stdout=sp.DEVNULL, stderr=sp.DEVNULL,
    )

    # Wait for health endpoint (up to 15 s)
    try:
        import httpx as _httpx
        for _ in range(30):
            try:
                r = _httpx.get(f"{base_url}/v1/health", timeout=1)
                if r.status_code == 200:
                    break
            except Exception:
                pass
            time.sleep(0.5)
        else:
            console.print("[red]API server did not start in time.[/red]")
            api_proc.terminate()
            raise SystemExit(1)
    except ImportError:
        time.sleep(3)   # httpx not available — blind wait

    console.print(f"[green]✅ Nexus API ready[/green]  (model: [cyan]{cfg.backend.llm_model}[/cyan])")
    console.print("[bold]Launching Claude Code[/bold] with local backend …\n")

    env = os.environ.copy()
    env["ANTHROPIC_BASE_URL"]   = base_url
    env["ANTHROPIC_AUTH_TOKEN"] = "nexus-local"   # mirrors ollama's approach
    env["ANTHROPIC_API_KEY"]    = ""              # explicitly empty so SDK uses AUTH_TOKEN
    env["ANTHROPIC_MODEL"]      = cfg.backend.llm_model  # shown in Claude Code header

    try:
        sp.run(["claude"], env=env)
    except FileNotFoundError:
        console.print(
            "[red]Claude Code CLI not found.[/red]  "
            "Install it: [bold]npm install -g @anthropic-ai/claude-code[/bold]"
        )
    finally:
        console.print("\n[dim]Stopping Nexus API proxy…[/dim]")
        api_proc.terminate()


# ── nexus ui ──────────────────────────────────────────────────────────────────

@main.command("ui")
@click.option("--host", default="127.0.0.1", show_default=True)
@click.option("--port", type=int, default=7860, show_default=True)
@click.option("--share", is_flag=True, help="Create a public Gradio share link")
@click.option("--config", "-c", default=None)
def ui(host: str, port: int, share: bool, config: str | None) -> None:
    """Launch the Gradio management panel."""
    try:
        from nexus.ui.app import launch
    except ImportError:
        console.print(
            "[red]Gradio is not installed.[/red]  "
            "Run: [bold]pip install 'nexus-ai\\[ui]'[/bold]"
        )
        raise SystemExit(1)
    cfg = _load_config(config)
    console.print(f"[bold]Nexus UI[/bold] → http://{host}:{port}")
    launch(cfg, server_name=host, server_port=port, share=share)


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
    cfg = _load_config(config)
    root_path = Path(root).resolve()
    generated = generate_configs(root_path, cfg)
    for path in generated:
        console.print(f"[green]Created[/green] {path}")


if __name__ == "__main__":
    main()
