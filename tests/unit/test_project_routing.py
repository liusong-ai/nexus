from pathlib import Path
import subprocess

import nexus.core.project as project_mod


def test_resolve_project_name_prefers_explicit_value(tmp_path: Path):
    root = tmp_path / "localrag"
    root.mkdir()
    assert project_mod.resolve_project_name("custom-name", root=str(root)) == "custom-name"


def test_resolve_project_name_uses_root_folder_name(tmp_path: Path):
    root = tmp_path / "workspace-a"
    root.mkdir()
    assert project_mod.resolve_project_name(root=str(root)) == "workspace-a"


def test_resolve_project_name_uses_parent_folder_for_file_paths(tmp_path: Path):
    root = tmp_path / "workspace-b"
    root.mkdir()
    file_path = root / "README.md"
    file_path.write_text("# demo\n", encoding="utf-8")
    assert project_mod.resolve_project_name(root=str(file_path)) == "workspace-b"


def test_resolve_workspace_root_prefers_request_root_over_meta():
    root, proj = project_mod.resolve_workspace_root(
        "/tmp/live-workspace",
        "",
        {"workspace_root": "/tmp/stale-root"},
    )
    assert root == "/tmp/live-workspace"
    assert proj == "live-workspace"


def test_resolve_workspace_root_backfills_from_meta():
    root, proj = project_mod.resolve_workspace_root(
        "",
        "localrag",
        {"workspace_root": "/tmp/localrag"},
    )
    assert root == "/tmp/localrag"
    assert proj == "localrag"


def test_resolve_workspace_root_backfills_from_meta_root_alias():
    root, proj = project_mod.resolve_workspace_root(
        "",
        "localrag",
        {"root": "/tmp/localrag"},
    )
    assert root == "/tmp/localrag"
    assert proj == "localrag"


def test_resolve_project_name_uses_git_toplevel_when_needed(monkeypatch):
    fake_git_root = Path("/tmp/repo-root")
    monkeypatch.setattr(project_mod, "_git_toplevel", lambda _path: fake_git_root)
    assert project_mod.resolve_project_name(root="/") == "repo-root"


def test_resolve_project_name_uses_git_toplevel_for_file_inside_repo(tmp_path: Path, monkeypatch):
    repo_root = tmp_path / "repo-root"
    repo_root.mkdir()
    file_path = repo_root / "subdir" / "app.py"
    file_path.parent.mkdir(parents=True)
    file_path.write_text("print('ok')\n", encoding="utf-8")
    monkeypatch.setattr(project_mod, "_git_toplevel", lambda _path: repo_root)
    assert project_mod.resolve_project_name(root=str(file_path)) == "repo-root"


def test_resolve_project_name_prefers_nested_git_repo_for_file(tmp_path: Path):
    outer = tmp_path / "outer-repo"
    outer.mkdir()
    subprocess.run(["git", "init"], cwd=outer, capture_output=True, check=True)

    nested = outer / "packages" / "inner-repo"
    nested.mkdir(parents=True)
    subprocess.run(["git", "init"], cwd=nested, capture_output=True, check=True)

    file_path = nested / "src" / "main.py"
    file_path.parent.mkdir(parents=True)
    file_path.write_text("print('nested')\n", encoding="utf-8")

    assert project_mod.resolve_project_name(root=str(file_path)) == "inner-repo"
