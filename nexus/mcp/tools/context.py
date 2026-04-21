"""Context tools — retrieve context windows optimised for agent prompts."""

from __future__ import annotations

from typing import Annotated

from mcp.server.fastmcp import FastMCP

from nexus.runtime import get_runtime

_DEFAULT_PROMPT_TEMPLATE = """\
<context>
The following code and documentation is relevant to your task.

{results}
</context>
"""

_RESULT_TEMPLATE = """\
### [{index}] {kind}: {name}  ({file_path}:{start_line})
{text}
"""


def _require_project(project: str | None) -> str:
    name = (project or "").strip()
    if not name:
        raise ValueError("project is required; bind the current workspace project explicitly")
    return name


def register(mcp: FastMCP) -> None:

    @mcp.tool()
    async def get_context(
        query: Annotated[str, "What the agent needs context for"],
        project: Annotated[str, "Project namespace"],
        top_k: Annotated[int, "Number of context chunks"] = 5,
        format: Annotated[str, "Output format: 'markdown' or 'raw'"] = "markdown",
    ) -> str:
        """Retrieve a context window formatted for LLM prompt injection.

        Returns relevant code and documentation formatted as a markdown block
        ready to be inserted into an agent's system or user prompt.
        """
        rt = get_runtime()
        ctx = rt.project(_require_project(project))
        results = await ctx.search(query, top_k=top_k)

        if format == "raw":
            return "\n\n---\n\n".join(r["text"] for r in results)

        parts = []
        for i, r in enumerate(results, start=1):
            parts.append(_RESULT_TEMPLATE.format(
                index=i,
                kind=r.get("kind", "chunk"),
                name=r.get("qualified_name") or r.get("name") or r.get("file_path", ""),
                file_path=r.get("file_path", ""),
                start_line=r.get("start_line", "?"),
                text=r["text"],
            ))

        return _DEFAULT_PROMPT_TEMPLATE.format(results="\n".join(parts))

    @mcp.tool()
    async def get_related_context(
        file_path: Annotated[str, "File path to find related code for"],
        project: Annotated[str, "Project namespace"],
        top_k: Annotated[int, "Number of related chunks"] = 5,
    ) -> list[dict]:
        """Return code and docs related to a given file.

        Finds symbols and documents that are semantically related to the
        specified file, useful for understanding dependencies and callers.
        """
        rt = get_runtime()
        ctx = rt.project(_require_project(project))
        import os
        filename = os.path.basename(file_path)
        stem = os.path.splitext(filename)[0]
        results = await ctx.search(f"related to {stem} module imports", top_k=top_k * 2)
        return [r for r in results if r.get("file_path", "") != file_path][:top_k]
