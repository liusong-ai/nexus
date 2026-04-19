"""Export skills as Claude Code slash commands (.claude/commands/)."""

from __future__ import annotations

from pathlib import Path

from nexus.skills.loader import Skill
from nexus.skills.registry import SkillRegistry


class SlashCommandExporter:
    """Writes skills as .md files under <project>/.claude/commands/<category>/."""

    def __init__(self, registry: SkillRegistry):
        self._registry = registry

    def export(
        self,
        root: Path,
        category: str | None = None,
        overwrite: bool = True,
    ) -> list[Path]:
        skills = self._registry.list(
            category=category,
            expose="slash_command",
        )
        created: list[Path] = []
        commands_dir = root / ".claude" / "commands"

        for skill in skills:
            cat_dir = commands_dir / skill.category
            cat_dir.mkdir(parents=True, exist_ok=True)
            dest = cat_dir / f"{skill.name}.md"
            if dest.exists() and not overwrite:
                continue

            content = self._render(skill)
            dest.write_text(content, encoding="utf-8")
            created.append(dest)

        return created

    def _render(self, skill: Skill) -> str:
        parts: list[str] = []

        # Prepend persona system prompt if defined
        if skill.persona:
            persona = self._registry.persona_text(skill.persona)
            if persona:
                parts.append(persona)
                parts.append("\n\n---\n\n")

        parts.append(skill.content)
        return "".join(parts)
