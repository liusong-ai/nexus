"""Execute a skill via the configured LLM backend."""

from __future__ import annotations

from typing import AsyncIterator

from nexus.skills.loader import Skill
from nexus.skills.registry import SkillRegistry


class SkillRunner:
    def __init__(self, registry: SkillRegistry, backend):  # backend: BackendBase
        self._registry = registry
        self._backend = backend

    def _build_prompt(self, skill: Skill, arguments: str, selection: str) -> str:
        parts: list[str] = []
        if skill.persona:
            persona = self._registry.persona_text(skill.persona)
            if persona:
                parts.append(persona)
                parts.append("\n---\n")
        parts.append(skill.render(arguments=arguments, selection=selection))
        return "\n".join(parts)

    async def run(
        self,
        skill: Skill,
        arguments: str = "",
        selection: str = "",
        temperature: float = 0.7,
        max_tokens: int | None = None,
    ) -> str:
        prompt = self._build_prompt(skill, arguments, selection)
        kwargs = {}
        if max_tokens:
            kwargs["max_tokens"] = max_tokens
        if skill.model:
            kwargs["model"] = skill.model
        return await self._backend.complete(prompt, temperature=temperature, **kwargs)

    async def stream(
        self,
        skill: Skill,
        arguments: str = "",
        selection: str = "",
        temperature: float = 0.7,
        max_tokens: int | None = None,
    ) -> AsyncIterator[str]:
        prompt = self._build_prompt(skill, arguments, selection)
        kwargs = {}
        if max_tokens:
            kwargs["max_tokens"] = max_tokens
        if skill.model:
            kwargs["model"] = skill.model
        async for token in await self._backend.stream_complete(
            prompt, temperature=temperature, **kwargs
        ):
            yield token
