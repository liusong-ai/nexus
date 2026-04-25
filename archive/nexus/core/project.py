"""Shared project identity resolution used by CLI, API server, and Web UI."""

from __future__ import annotations

import subprocess
from pathlib import Path


def resolve_project_name(
    project: str | None = None,
    root: str | Path | None = None,
    *,
    fallback_cwd: bool = False,
) -> str:
    """Return a canonical project name from the available inputs.

    Resolution order:
    1. Explicit ``project`` string (if non-empty after stripping).
    2. Folder name of ``root`` (resolved to an absolute path).
    3. Git repository root folder name (only when ``root`` is given and is a git repo).
    4. ``Path.cwd().name`` — only when ``fallback_cwd=True`` (CLI contexts).
    5. Empty string — server contexts where a missing project means "not specified".
    """
    candidate = (project or "").strip()
    if candidate:
        return candidate

    if root:
        resolved = Path(root).expanduser().resolve()
        lookup = resolved.parent if resolved.is_file() else resolved
        if resolved.is_file():
            git_root = _git_toplevel(lookup)
            if git_root:
                return git_root.name
        name = lookup.name.strip()
        if name:
            return name

        # root path resolved to something without a name (e.g. filesystem root)
        git_root = _git_toplevel(lookup)
        if git_root:
            return git_root.name

    if fallback_cwd:
        return Path.cwd().resolve().name

    return ""


def resolve_workspace_root(
    workspace_root: str | None,
    project: str | None,
    project_meta: dict,
) -> tuple[str, str]:
    """Return (workspace_root, project_name) from available request data.

    ``project_meta`` is the dict loaded from ``project.json`` on disk, which
    may contain a ``workspace_root`` field written at index time.
    """
    root = (workspace_root or "").strip()
    proj = (project or "").strip()

    # Prefer the request-supplied root over what's stored in meta
    if not root and project_meta:
        root = (project_meta.get("workspace_root") or project_meta.get("root") or "").strip()

    if not proj:
        proj = resolve_project_name(root=root or None)

    return root, proj


def _git_toplevel(path: Path) -> Path | None:
    """Return the git repository root for ``path``, or None if not in a repo."""
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--show-toplevel"],
            cwd=str(path),
            capture_output=True,
            text=True,
            timeout=3,
        )
        if out.returncode == 0:
            return Path(out.stdout.strip())
    except Exception:
        pass
    return None
