"""MCP tools: persistent memory (remember / recall / forget)."""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from mcp.server.fastmcp import FastMCP
    from nexus.core.config import NexusConfig


def register(mcp: "FastMCP", cfg: "NexusConfig") -> None:
    from nexus.memory.manager import get_memory_manager

    @mcp.tool()
    async def remember(
        content: str,
        type: str = "fact",
        project: str = "",
        tags: str = "",
    ) -> str:
        """Store a memory for future recall.

        type: fact | decision | session | code | note
        tags: comma-separated labels
        project: project name this memory belongs to (optional)
        """
        mgr = get_memory_manager(cfg)
        tag_list = [t.strip() for t in tags.split(",") if t.strip()]
        entry = await mgr.add(content, type=type, project=project, tags=tag_list)
        return f"Remembered [{entry.type}] {entry.id[:8]}: {content[:80]}"

    @mcp.tool()
    async def recall(
        query: str,
        project: str = "",
        type: str = "",
        limit: int = 5,
    ) -> str:
        """Retrieve relevant memories by semantic similarity.

        Returns the most relevant stored memories for the given query.
        """
        mgr = get_memory_manager(cfg)
        entries = await mgr.recall(query, project=project, type=type, limit=limit)
        if not entries:
            return "No relevant memories found."
        lines = []
        for e in entries:
            ts = e.created_at[:10] if e.created_at else "?"
            lines.append(f"[{e.type} | {ts}] {e.content}")
        return "\n\n".join(lines)

    @mcp.tool()
    async def forget(memory_id: str) -> str:
        """Delete a specific memory by its ID."""
        mgr = get_memory_manager(cfg)
        ok = mgr.delete(memory_id)
        return "Deleted." if ok else f"Memory {memory_id} not found."

    @mcp.tool()
    async def list_memories(project: str = "", type: str = "", limit: int = 20) -> str:
        """List stored memories, optionally filtered by project or type."""
        mgr = get_memory_manager(cfg)
        entries = mgr.list(project=project, type=type, limit=limit)
        if not entries:
            return "No memories stored yet."
        lines = []
        for e in entries:
            ts = e.created_at[:10] if e.created_at else "?"
            lines.append(f"[{e.id[:8]}] [{e.type} | {ts}] {e.content[:100]}")
        return "\n".join(lines)
