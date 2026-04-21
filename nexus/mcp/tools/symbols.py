"""Symbol tools — precise code symbol lookup by name or file."""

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
    async def lookup_symbol(
        name: Annotated[str, "Exact or partial symbol name to look up"],
        project: Annotated[str, "Project namespace"],
        top_k: Annotated[int, "Maximum results"] = 5,
    ) -> list[dict]:
        """Look up a code symbol by name.

        Searches for functions, methods, classes, structs, and type aliases
        matching the given name.  Partial names are supported (e.g., 'parse'
        matches 'parse_config', 'parse_yaml', etc.).
        """
        rt = get_runtime()
        ctx = rt.project(_require_project(project))
        # BM25 query biased toward exact name matches
        results = await ctx.search(f"symbol name {name} function class method", top_k=top_k * 2)
        # Prioritise exact name matches in metadata
        exact = [r for r in results if name.lower() in r.get("name", "").lower()]
        rest = [r for r in results if r not in exact]
        return (exact + rest)[:top_k]

    @mcp.tool()
    async def get_file_outline(
        file_path: Annotated[str, "Relative or absolute path of the file"],
        project: Annotated[str, "Project namespace"],
    ) -> list[dict]:
        """Return a structured outline of all symbols in a file.

        Provides name, kind, line range, and signature for every indexed symbol
        in the specified file.  Useful for getting a bird's-eye view of a module.
        """
        rt = get_runtime()
        ctx = rt.project(_require_project(project))
        # Query file summary node first, then individual symbol nodes
        results = await ctx.search(f"file summary {file_path}", top_k=30)
        file_results = [
            r for r in results
            if file_path in r.get("file_path", "")
        ]
        outline = []
        for r in file_results:
            if r.get("kind") == "file_summary":
                continue
            outline.append({
                "name": r.get("qualified_name") or r.get("name", ""),
                "kind": r.get("kind", ""),
                "start_line": r.get("start_line"),
                "end_line": r.get("end_line"),
                "signature": r.get("signature", ""),
                "file_path": r.get("file_path", ""),
            })
        return outline

    @mcp.tool()
    async def find_references(
        symbol_name: Annotated[str, "Symbol name to find usages of"],
        project: Annotated[str, "Project namespace"],
        top_k: Annotated[int, "Maximum results"] = 10,
    ) -> list[dict]:
        """Find code that references or uses a given symbol.

        Searches for call sites, imports, and usages of the named symbol across
        the entire indexed codebase.
        """
        rt = get_runtime()
        ctx = rt.project(_require_project(project))
        results = await ctx.search(
            f"usage reference call import {symbol_name}", top_k=top_k
        )
        return [
            r for r in results
            if symbol_name in r.get("text", "")
        ][:top_k]
