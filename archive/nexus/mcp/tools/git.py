"""MCP tools: Git operations (read-only by default)."""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import TYPE_CHECKING, Annotated

if TYPE_CHECKING:
    from mcp.server.fastmcp import FastMCP


def _run(args: list[str], cwd: str | None = None, timeout: int = 15) -> str:
    try:
        r = subprocess.run(
            args, capture_output=True, text=True, timeout=timeout,
            cwd=cwd or Path.cwd(),
        )
        out = r.stdout.strip()
        err = r.stderr.strip()
        if r.returncode != 0:
            return f"[exit {r.returncode}] {err or out}"
        return out or "(no output)"
    except FileNotFoundError:
        return "git not found — is Git installed?"
    except subprocess.TimeoutExpired:
        return "git command timed out"


def register(mcp: "FastMCP") -> None:

    @mcp.tool()
    async def git_status(
        path: Annotated[str, "Repository path (defaults to current directory)"] = "",
    ) -> str:
        """Show working tree status: staged, unstaged, and untracked files."""
        return _run(["git", "status", "--short", "--branch"], cwd=path or None)

    @mcp.tool()
    async def git_log(
        path: Annotated[str, "Repository path"] = "",
        n: Annotated[int, "Number of commits to show"] = 20,
        branch: Annotated[str, "Branch or ref (defaults to HEAD)"] = "",
    ) -> str:
        """Show recent commit history."""
        args = ["git", "log", f"-{n}", "--oneline", "--decorate"]
        if branch:
            args.append(branch)
        return _run(args, cwd=path or None)

    @mcp.tool()
    async def git_diff(
        path: Annotated[str, "Repository path"] = "",
        ref: Annotated[str, "Commit/branch to diff against (e.g. HEAD~1, main)"] = "",
        file_path: Annotated[str, "Limit diff to this file path (optional)"] = "",
    ) -> str:
        """Show diff of uncommitted changes, or between two refs."""
        args = ["git", "diff"]
        if ref:
            args.append(ref)
        if file_path:
            args += ["--", file_path]
        result = _run(args, cwd=path or None)
        # truncate very large diffs
        if len(result) > 8000:
            result = result[:8000] + "\n... (truncated)"
        return result

    @mcp.tool()
    async def git_blame(
        file_path: Annotated[str, "File to blame"],
        repo_path: Annotated[str, "Repository root path"] = "",
        start_line: Annotated[int, "Start line (1-based, optional)"] = 0,
        end_line: Annotated[int, "End line (1-based, optional)"] = 0,
    ) -> str:
        """Show who last modified each line of a file."""
        args = ["git", "blame", "--date=short", "-w"]
        if start_line and end_line:
            args += [f"-L{start_line},{end_line}"]
        args.append(file_path)
        return _run(args, cwd=repo_path or None)

    @mcp.tool()
    async def git_branches(
        path: Annotated[str, "Repository path"] = "",
        remote: Annotated[bool, "Include remote branches"] = False,
    ) -> str:
        """List branches in the repository."""
        args = ["git", "branch", "-v"]
        if remote:
            args.append("-a")
        return _run(args, cwd=path or None)

    @mcp.tool()
    async def git_show(
        ref: Annotated[str, "Commit hash, tag, or ref to show"],
        path: Annotated[str, "Repository path"] = "",
    ) -> str:
        """Show details of a specific commit."""
        result = _run(["git", "show", "--stat", ref], cwd=path or None)
        if len(result) > 6000:
            result = result[:6000] + "\n... (truncated)"
        return result
