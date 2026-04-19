"""MCP tools: skills bridge.

Dynamically registers every skill that has 'mcp_tool' in its expose list
as a callable FastMCP tool. Tools are registered at server startup.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from fastmcp import FastMCP
    from nexus.core.config import NexusConfig


def register_skill_tools(mcp: "FastMCP", cfg: "NexusConfig") -> int:
    """Register all MCP-exposed skills as tools. Returns count of registered tools."""
    from nexus.skills.registry import get_registry
    from nexus.skills.runner import SkillRunner

    reg = get_registry()

    # Lazily create the runner when first tool is called
    _runner: SkillRunner | None = None

    def _get_runner() -> SkillRunner:
        nonlocal _runner
        if _runner is None:
            from nexus.runtime import get_runtime
            rt = get_runtime(cfg)
            _runner = SkillRunner(reg, rt.backend)
        return _runner

    skills = reg.list(expose="mcp_tool")
    count = 0

    for skill in skills:
        # Capture loop variable
        _skill = skill
        tool_name = f"skill_{_skill.category}_{_skill.name}".replace("-", "_")
        tool_description = (
            f"[{_skill.category}/{_skill.name}] {_skill.description}"
            + (f" (persona: {_skill.persona})" if _skill.persona else "")
        )

        # Build the tool function dynamically
        async def _tool_fn(
            arguments: str = "",
            selection: str = "",
            __skill=_skill,
        ) -> str:
            """Execute a Nexus skill with the configured LLM backend."""
            runner = _get_runner()
            return await runner.run(__skill, arguments=arguments, selection=selection)

        _tool_fn.__name__ = tool_name
        _tool_fn.__doc__ = tool_description

        mcp.tool(name=tool_name, description=tool_description)(_tool_fn)
        count += 1

    return count
