"""Unit tests for Indexer — uses SimpleStore and mock backend."""

from __future__ import annotations

import asyncio
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock
import pytest

from nexus.core.config import NexusConfig
from nexus.core.storage.simple import SimpleStore
from nexus.rag.bm25 import BM25Index
from nexus.rag.indexer import Indexer, _split_doc, _file_hash


def _make_indexer(tmp_path: Path) -> tuple[Indexer, MagicMock, Path]:
    """Returns (indexer, backend_mock, source_root)."""
    store_path = tmp_path / "store"
    store_path.mkdir()
    root_path = tmp_path / "src"
    root_path.mkdir()

    cfg = NexusConfig()
    cfg.storage.path = str(store_path)
    cfg.index.min_symbol_lines = 2  # allow 2-line functions in tests

    store = SimpleStore(store_path)
    bm25 = BM25Index(store_path)

    backend = MagicMock()
    backend.embed_in_batches = AsyncMock(
        side_effect=lambda texts: [[0.1] * 4 for _ in texts]
    )

    indexer = Indexer(cfg, backend, store, bm25, project="default")
    return indexer, backend, root_path


@pytest.mark.asyncio
async def test_index_python_file(tmp_path):
    try:
        import tree_sitter_python  # noqa: F401
        import rank_bm25  # noqa: F401
    except ImportError:
        pytest.skip("tree-sitter-python or rank-bm25 not installed")

    indexer, backend, root = _make_indexer(tmp_path)
    src = root / "hello.py"
    src.write_text(
        "def add(a, b):\n    return a + b\n\ndef subtract(a, b):\n    return a - b\n"
    )

    stats = await indexer.build(root)

    assert stats.files_indexed >= 1
    assert stats.nodes_added >= 1
    backend.embed_in_batches.assert_called()


@pytest.mark.asyncio
async def test_incremental_no_reindex(tmp_path):
    try:
        import tree_sitter_python  # noqa: F401
        import rank_bm25  # noqa: F401
    except ImportError:
        pytest.skip("tree-sitter-python or rank-bm25 not installed")

    indexer, backend, root = _make_indexer(tmp_path)
    src = root / "foo.py"
    src.write_text("def foo():\n    pass\n")

    await indexer.build(root)
    first_call_count = backend.embed_in_batches.call_count

    # Second build — same content, should skip
    await indexer.build(root)
    assert backend.embed_in_batches.call_count == first_call_count


@pytest.mark.asyncio
async def test_file_hash_changes_trigger_reindex(tmp_path):
    try:
        import tree_sitter_python  # noqa: F401
        import rank_bm25  # noqa: F401
    except ImportError:
        pytest.skip("tree-sitter-python or rank-bm25 not installed")

    indexer, backend, root = _make_indexer(tmp_path)
    src = root / "bar.py"
    src.write_text("def bar():\n    return 1\n")

    await indexer.build(root)

    src.write_text("def bar():\n    return 2\n\ndef baz():\n    return 3\n")
    await indexer.build(root)

    # Should have embedded twice (once per build)
    assert backend.embed_in_batches.call_count >= 2


def test_split_doc(tmp_path):
    doc = tmp_path / "readme.txt"
    doc.write_text(" ".join(f"word{i}" for i in range(200)))
    nodes = _split_doc(doc, chunk_size=50, overlap=10)
    assert len(nodes) > 1
    for n in nodes:
        assert n.text
        assert n.metadata["file_path"] == str(doc)


def test_file_hash_deterministic(tmp_path):
    f = tmp_path / "x.py"
    f.write_bytes(b"hello")
    assert _file_hash(f) == _file_hash(f)


@pytest.mark.asyncio
async def test_remove_file(tmp_path):
    try:
        import tree_sitter_python  # noqa: F401
        import rank_bm25  # noqa: F401
    except ImportError:
        pytest.skip("tree-sitter-python or rank-bm25 not installed")

    indexer, backend, root = _make_indexer(tmp_path)
    src = root / "todelete.py"
    src.write_text("def todelete():\n    pass\n")

    await indexer.build(root)
    initial_nodes = indexer._store.count()

    stats = await indexer.remove_file(src)
    assert indexer._store.count() <= initial_nodes
