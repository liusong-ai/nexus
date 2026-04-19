"""MCP tools: skills bridge.

Dynamically registers every skill that has 'mcp_tool' in its expose list
as a callable FastMCP tool. Tools are registered at server startup.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from mcp.server.fastmcp import FastMCP
    from nexus.core.config import NexusConfig


def register_skill_tools(mcp: "FastMCP", cfg: "NexusConfig") -> int:
    """Register all MCP-exposed skills as tools. Returns count registered."""
    from nexus.skills.registry import get_registry
    from nexus.skills.runner import SkillRunner

    reg = get_registry()
    runner_box: list[SkillRunner] = []  # mutable container for lazy init

    def _get_runner() -> SkillRunner:
        if not runner_box:
            from nexus.runtime import get_runtime
            runner_box.append(SkillRunner(reg, get_runtime(cfg).backend))
        return runner_box[0]

    def _make_tool(captured_skill):
        """Factory that captures the skill in its own closure scope."""
        async def tool_fn(arguments: str = "", selection: str = "") -> str:
            return await _get_runner().run(
                captured_skill, arguments=arguments, selection=selection
            )
        return tool_fn

    skills = reg.list(expose="mcp_tool")
    for skill in skills:
        tool_name = f"skill_{skill.category}_{skill.name}".replace("-", "_")
        description = (
            f"[{skill.category}/{skill.name}] {skill.description}"
            + (f" (persona: {skill.persona})" if skill.persona else "")
        )
        fn = _make_tool(skill)
        fn.__name__ = tool_name
        fn.__doc__ = description
        mcp.tool(name=tool_name, description=description)(fn)

    return len(skills)
