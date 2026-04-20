"""Skill file discovery and parsing."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml


@dataclass
class Skill:
    name: str
    category: str
    description: str
    persona: str | None
    tags: list[str]
    expose: list[str]
    content: str          # markdown body (frontmatter stripped)
    source_path: Path
    model: str | None = None  # override default LLM model for this skill

    @property
    def slug(self) -> str:
        return f"{self.category}/{self.name}"

    def render(self, arguments: str = "", selection: str = "") -> str:
        """Substitute $ARGUMENTS and $SELECTION placeholders."""
        out = self.content
        out = out.replace("$ARGUMENTS", arguments)
        out = out.replace("$SELECTION", selection)
        return out.strip()


_FM_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n", re.DOTALL)


def _parse_file(path: Path, root: Path) -> Skill | None:
    text = path.read_text(encoding="utf-8")
    fm: dict[str, Any] = {}
    body = text

    m = _FM_RE.match(text)
    if m:
        try:
            fm = yaml.safe_load(m.group(1)) or {}
        except yaml.YAMLError:
            fm = {}
        body = text[m.end():].strip()

    # category = immediate parent dir name (relative to root)
    rel = path.relative_to(root)
    parts = rel.parts
    category = parts[0] if len(parts) > 1 else "common"
    if category == "personas":
        return None  # personas are not skills

    name: str = fm.get("name") or path.stem
    expose = fm.get("expose") or ["slash_command", "mcp_tool"]
    if isinstance(expose, str):
        expose = [expose]

    return Skill(
        name=name,
        category=category,
        description=fm.get("description", ""),
        persona=fm.get("persona"),
        tags=fm.get("tags") or [],
        expose=expose,
        content=body,
        source_path=path,
        model=fm.get("model"),
    )


class SkillLoader:
    """Discovers skills from one or more root directories.

    Priority (highest last, so later dirs win): builtin → global → project.
    """

    BUILTIN_DIR = Path(__file__).parent / "builtin"

    def __init__(self, *extra_dirs: Path):
        self._dirs: list[Path] = [self.BUILTIN_DIR, *extra_dirs]

    # ── Public API ────────────────────────────────────────────────────────────

    def load_all(self) -> list[Skill]:
        seen: dict[str, Skill] = {}
        for d in self._dirs:
            if not d.exists():
                continue
            for path in sorted(d.rglob("*.md")):
                if "personas" in path.parts:
                    continue
                skill = _parse_file(path, d)
                if skill:
                    seen[skill.slug] = skill  # later dir overwrites
        return list(seen.values())

    def load_persona(self, name: str) -> str | None:
        """Return the raw markdown body of a persona file, newest dir first."""
        for d in reversed(self._dirs):
            p = d / "personas" / f"{name}.md"
            if p.exists():
                text = p.read_text(encoding="utf-8")
                m = _FM_RE.match(text)
                return text[m.end():].strip() if m else text.strip()
        return None

    def load_by_slug(self, slug: str) -> Skill | None:
        for skill in self.load_all():
            if skill.slug == slug:
                return skill
        return None
