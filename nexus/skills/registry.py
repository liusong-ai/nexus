"""In-process skill registry — singleton per process."""

from __future__ import annotations

from pathlib import Path

from nexus.skills.loader import Skill, SkillLoader


class SkillRegistry:
    def __init__(self, *extra_dirs: Path):
        self._loader = SkillLoader(*extra_dirs)
        self._cache: list[Skill] | None = None

    # ── Cache ─────────────────────────────────────────────────────────────────

    def _skills(self) -> list[Skill]:
        if self._cache is None:
            self._cache = self._loader.load_all()
        return self._cache

    def reload(self) -> None:
        self._cache = None

    # ── Queries ───────────────────────────────────────────────────────────────

    def list(
        self,
        category: str | None = None,
        tag: str | None = None,
        expose: str | None = None,
    ) -> list[Skill]:
        skills = self._skills()
        if category:
            skills = [s for s in skills if s.category == category]
        if tag:
            skills = [s for s in skills if tag in s.tags]
        if expose:
            skills = [s for s in skills if expose in s.expose]
        return skills

    def get(self, category: str, name: str) -> Skill | None:
        for s in self._skills():
            if s.category == category and s.name == name:
                return s
        return None

    def get_by_slug(self, slug: str) -> Skill | None:
        cat, _, name = slug.partition("/")
        return self.get(cat, name) if name else None

    def categories(self) -> list[str]:
        return sorted({s.category for s in self._skills()})

    def persona_text(self, name: str) -> str | None:
        return self._loader.load_persona(name)

    @property
    def loader(self) -> SkillLoader:
        return self._loader


_registry: SkillRegistry | None = None


def get_registry(*extra_dirs: Path) -> SkillRegistry:
    global _registry
    if _registry is None:
        _registry = SkillRegistry(*extra_dirs)
    return _registry
