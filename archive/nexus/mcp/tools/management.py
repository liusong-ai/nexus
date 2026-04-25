"""Management tools — index status, project switching, reindex triggers."""

from __future__ import annotations

from typing import Annotated

from mcp.server.fastmcp import FastMCP

from nexus.runtime import get_runtime


def _require_project(project: str | None, root: str | None = None) -> str:
    name = (project or "").strip()
    if name:
        return name
    if root:
        from pathlib import Path
        return Path(root).expanduser().resolve().name
    raise ValueError("project is required; bind the current workspace project explicitly")


def register(mcp: FastMCP) -> None:

    @mcp.tool()
    async def index_status(
        project: Annotated[str, "Project namespace"],
    ) -> dict:
        """Return statistics about the current index.

        Reports the number of indexed nodes, indexed files, backend type,
        and storage backend in use.
        """
        rt = get_runtime()
        ctx = rt.project(_require_project(project))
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
        from nexus.core.storage.factory import create_store
        rt = get_runtime()
        projects_dir = rt.config.storage_path("placeholder").parent
        projects = []
        if projects_dir.exists():
            for d in projects_dir.iterdir():
                if not d.is_dir():
                    continue
                if (d / "manifest.json").exists():
                    projects.append(d.name)
                    continue
                try:
                    if create_store(rt.config, d.name).count() > 0:
                        projects.append(d.name)
                except Exception:
                    continue
        return sorted(projects)

    @mcp.tool()
    async def trigger_reindex(
        root: Annotated[str, "Directory path to reindex"],
        project: Annotated[str, "Project namespace"] = "",
        rebuild: Annotated[bool, "Force full rebuild (ignore manifest)"] = False,
    ) -> dict:
        """Trigger an index build for a directory.

        Runs the full indexer pipeline: file discovery, parsing, embedding,
        and storage.  If rebuild=True, clears the manifest and re-embeds
        everything.  Returns indexing statistics.
        """
        from pathlib import Path
        rt = get_runtime()
        root_path = Path(root).expanduser().resolve()
        if not root_path.exists() or not root_path.is_dir():
            raise ValueError(f"Index root does not exist or is not a directory: {root}")
        project_name = _require_project(project, root)
        ctx = rt.project(project_name)
        stats = await ctx.indexer.build(root_path, rebuild=rebuild)
        return {
            "project": project_name,
            "root": str(root_path),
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
