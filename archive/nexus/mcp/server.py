"""Nexus MCP server entry point.

Supports two transports:
  stdio  — for local agent integration (Claude Code, Cline, Roo, etc.)
  http   — for remote/browser agents

Run:
    python -m nexus.mcp.server                      # stdio (default)
    python -m nexus.mcp.server --transport http     # HTTP on port 3000
"""

from __future__ import annotations

import logging

from mcp.server.fastmcp import FastMCP

from nexus.core.config import NexusConfig
from nexus.runtime import get_runtime
from nexus.mcp.tools import search, symbols, context, management, memory as memory_tools
from nexus.mcp.tools import git, terminal, web, sql

log = logging.getLogger(__name__)


def create_mcp_server(config: NexusConfig | None = None) -> FastMCP:
    cfg = config or NexusConfig.default()
    get_runtime(cfg)  # initialise singleton early

    mcp = FastMCP(
        name="nexus",
        instructions=(
            "Nexus is a local AI infrastructure platform providing code search, "
            "RAG retrieval, and context assembly for AI agents. "
            "Use the search tools to find relevant code and documentation. "
            "Use get_context to retrieve formatted context for your prompts."
        ),
    )

    search.register(mcp)
    symbols.register(mcp)
    context.register(mcp)
    management.register(mcp)
    memory_tools.register(mcp, cfg)
    git.register(mcp)
    terminal.register(mcp, allow_all=cfg.tools.terminal_allow_all)
    web.register(mcp)
    sql.register(mcp)

    from nexus.mcp.tools.skills import register_skill_tools
    n = register_skill_tools(mcp, cfg)
    log.debug("Registered %d skill tools", n)

    if cfg.mcp.prewarm:
        import asyncio
        rt = get_runtime()
        asyncio.get_event_loop().run_until_complete(rt.prewarm())

    return mcp


def main() -> None:
    import argparse
    parser = argparse.ArgumentParser(description="Nexus MCP server")
    parser.add_argument("--transport", choices=["stdio", "http"], default=None)
    parser.add_argument("--port", type=int, default=None)
    parser.add_argument("--config", default=None)
    args = parser.parse_args()

    cfg = NexusConfig.from_yaml(args.config) if args.config else NexusConfig.default()

    transport = args.transport or cfg.mcp.transport
    port = args.port or cfg.mcp.http_port

    _setup_logging(cfg)
    mcp = create_mcp_server(cfg)

    log.info("Starting Nexus MCP server (transport=%s, port=%s)", transport, port)
    if transport == "http":
        import uvicorn
        app = mcp.streamable_http_app()
        uvicorn.run(app, host="127.0.0.1", port=port)
    else:
        mcp.run(transport="stdio")


def _setup_logging(cfg: NexusConfig) -> None:
    import os
    from pathlib import Path

    level = getattr(logging, cfg.logging.level, logging.INFO)
    log_path = Path(cfg.logging.file).expanduser()
    log_path.parent.mkdir(parents=True, exist_ok=True)

    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        handlers=[
            logging.StreamHandler(),
            logging.handlers.RotatingFileHandler(
                log_path,
                maxBytes=cfg.logging.max_size_mb * 1024 * 1024,
                backupCount=3,
            ),
        ],
    )


if __name__ == "__main__":
    import logging.handlers
    main()
