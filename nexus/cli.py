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
    import subprocess as sp
    import time

    if target not in _LAUNCH_TARGETS:
        console.print(f"[red]Unknown target '{target}'. Supported: {', '.join(_LAUNCH_TARGETS)}[/red]")
        raise SystemExit(1)

    cfg = _load_config(config)

    # ── Model picker ──────────────────────────────────────────────────────
    if model:
        cfg.backend.llm_model = model
    else:
        models = _fetch_models(cfg.backend)
        if models:
            label = f"Select model for {target}:"
            cfg.backend.llm_model = _pick_model(models, cfg.backend.llm_model, label)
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
        time.sleep(3)

    # Verify the selected model is actually loaded / responsive
    try:
        _verify_model(cfg.backend)
    except SystemExit:
        api_proc.terminate()
        raise

    console.print(f"[green]✅ Nexus API ready[/green]  (model: [cyan]{cfg.backend.llm_model}[/cyan])")

    env = os.environ.copy()

    if target == "claude":
        console.print("[bold]Launching Claude Code[/bold] with local backend …\n")
        env["ANTHROPIC_BASE_URL"]   = base_url
        env["ANTHROPIC_AUTH_TOKEN"] = "nexus-local"
        env["ANTHROPIC_API_KEY"]    = ""
        env["ANTHROPIC_MODEL"]      = cfg.backend.llm_model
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
        env["OPENAI_API_BASE"] = oai_base   # older builds
        env["OPENAI_API_KEY"]  = "nexus-local"
        env["CODEX_MODEL"]     = cfg.backend.llm_model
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
        # OpenCode requires @ai-sdk/openai-compatible provider config.
        # OPENCODE_CONFIG_CONTENT is injected as project-level config (no env substitution).
        oc_cfg = {
            "provider": {
                "nexus": {
                    "npm": "@ai-sdk/openai-compatible",
                    "name": "Nexus",
                    "options": {
                        "baseURL": oai_base,
                        "apiKey":  "nexus-local",
                    },
                    "models": {
                        model_id: {"name": model_id},
                    },
                }
            },
            "model": f"nexus/{model_id}",
            "mcp": {
                "nexus": {
                    "command": [sys.executable, "-m", "nexus.mcp.server"],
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

    console.print("\n[dim]Stopping Nexus API proxy…[/dim]")
    api_proc.terminate()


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
    url = f"http://{host}:{port}/ui"
    console.print(f"[bold]Nexus UI[/bold] → {url}")
    app = create_app(cfg)

    if not no_open:
        def _open():
            time.sleep(1.2)
            webbrowser.open(url)
        threading.Thread(target=_open, daemon=True).start()

    uvicorn.run(app, host=host, port=port)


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
