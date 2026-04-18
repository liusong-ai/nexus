"""Management tools — index status, project switching, reindex triggers."""

from __future__ import annotations

from typing import Annotated

from mcp.server.fastmcp import FastMCP

from nexus.runtime import get_runtime


def register(mcp: FastMCP) -> None:

    @mcp.tool()
    async def index_status(
        project: Annotated[str, "Project namespace"] = "default",
    ) -> dict:
        """Return statistics about the current index.

        Reports the number of indexed nodes, indexed files, backend type,
        and storage backend in use.
        """
        rt = get_runtime()
        ctx = rt.project(project)
        node_count = ctx.store.count()
        bm25_count = len(ctx.bm25)
        manifest = ctx.indexer._manifest

        return {
            "project": project,
            "vector_nodes": node_count,
            "bm25_nodes": bm25_count,
            "indexed_files": len(manifest),
            "backend": rt.config.backend.type,
            "storage": rt.config.storage.type,
            "embed_model": rt.config.backend.embed_model,
        }

    @mcp.tool()
    async def list_projects() -> list[str]:
        """List all available project namespaces."""
        rt = get_runtime()
        base = rt.config.storage_path("default").parent
        projects = ["default"]
        projects_dir = base / "projects"
        if projects_dir.exists():
            projects += [d.name for d in projects_dir.iterdir() if d.is_dir()]
        return sorted(projects)

    @mcp.tool()
    async def trigger_reindex(
        root: Annotated[str, "Directory path to reindex"],
        project: Annotated[str, "Project namespace"] = "default",
        rebuild: Annotated[bool, "Force full rebuild (ignore manifest)"] = False,
    ) -> dict:
        """Trigger an index build for a directory.

        Runs the full indexer pipeline: file discovery, parsing, embedding,
        and storage.  If rebuild=True, clears the manifest and re-embeds
        everything.  Returns indexing statistics.
        """
        from pathlib import Path
        rt = get_runtime()
        ctx = rt.project(project)
        stats = await ctx.indexer.build(Path(root), rebuild=rebuild)
        return {
            "project": project,
            "root": root,
            "files_scanned": stats.files_scanned,
            "files_indexed": stats.files_indexed,
            "files_skipped": stats.files_skipped,
            "nodes_added": stats.nodes_added,
            "nodes_removed": stats.nodes_removed,
            "errors": stats.errors[:10],  # cap error list
        }

    @mcp.tool()
    async def health_check() -> dict:
        """Check that the backend LLM / embedding service is reachable."""
        rt = get_runtime()
        ok = await rt.backend.health_check()
        return {
            "backend": rt.config.backend.type,
            "base_url": rt.config.backend.base_url,
            "healthy": ok,
        }
