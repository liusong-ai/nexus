"""Unit tests for agent runtime grounding helpers."""

from pathlib import Path

from nexus.api.agent import _is_repo_level_query, _repository_snapshot


def test_repo_level_query_detection():
    assert _is_repo_level_query("请分析当前项目结构和最近更新")
    assert _is_repo_level_query("summarize the repository structure")
    assert not _is_repo_level_query("write a hello world function")


def test_repository_snapshot_contains_verified_tree(tmp_path: Path):
    root = tmp_path / "localrag"
    root.mkdir()
    (root / "README.md").write_text("# LocalRAG\n\nA local RAG app.\n", encoding="utf-8")
    (root / "CHANGELOG.md").write_text("## [0.5.0] - 2026-04-20\n", encoding="utf-8")
    (root / "app").mkdir()
    (root / "app" / "main.py").write_text("print('ok')\n", encoding="utf-8")
    (root / "docs").mkdir()

    snapshot = _repository_snapshot(root, max_depth=2)

    assert snapshot["project_name"] == "localrag"
    assert snapshot["readme_exists"] is True
    assert snapshot["changelog_exists"] is True
    assert "app" in snapshot["top_level_entries"]
    assert snapshot["doc_summary"]["readme_title"] == "LocalRAG"
    assert snapshot["doc_summary"]["changelog_latest_version"] == "0.5.0"

    tree = snapshot["verified_tree"]
    app_node = next(node for node in tree if node["path"] == "app")
    assert app_node["type"] == "dir"
    child_paths = [child["path"] for child in app_node.get("children", [])]
    assert "main.py" in child_paths
    assert "api_server.py" not in child_paths
