"""Search tools — semantic and keyword search across the knowledge base."""

from __future__ import annotations

from typing import Annotated

from mcp.server.fastmcp import FastMCP

from nexus.runtime import get_runtime


def _require_project(project: str | None) -> str:
    name = (project or "").strip()
    if not name:
        raise ValueError("project is required; bind the current workspace project explicitly")
    return name


def register(mcp: FastMCP) -> None:

    @mcp.tool()
    async def search(
        query: Annotated[str, "Natural-language or keyword search query"],
        project: Annotated[str, "Project namespace to search"],
        top_k: Annotated[int, "Maximum number of results to return"] = 5,
    ) -> list[dict]:
        """Search the knowledge base using hybrid vector + BM25 retrieval.

        Returns ranked code symbols and document chunks relevant to the query.
        Each result includes the source text, file path, line numbers, and a
        relevance score.
        """
        rt = get_runtime()
        ctx = rt.project(_require_project(project))
        return await ctx.search(query, top_k=top_k)

    @mcp.tool()
    async def search_code(
        query: Annotated[str, "Code-specific search query (function names, patterns, etc.)"],
        language: Annotated[str | None, "Filter by language (python, typescript, go, ...)"] = None,
        kind: Annotated[str | None, "Filter by symbol kind: function|method|class|struct"] = None,
        project: Annotated[str, "Project namespace"] = "",
        top_k: Annotated[int, "Maximum results"] = 5,
    ) -> list[dict]:
        """Search specifically for code symbols.

        Supports optional filtering by programming language and symbol kind
        (function, method, class, struct, interface).
        """
        rt = get_runtime()
        ctx = rt.project(_require_project(project))
        results = await ctx.search(query, top_k=top_k * 3)  # over-fetch then filter

        filtered = results
        if language:
            filtered = [r for r in filtered if r.get("language", "").lower() == language.lower()]
        if kind:
            filtered = [r for r in filtered if r.get("kind", "").lower() == kind.lower()]

        return filtered[:top_k]
