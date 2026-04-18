"""Unit tests for BM25Index."""

import uuid
import pytest

from nexus.core.storage.base import TextNode
from nexus.rag.bm25 import BM25Index


def _node(text: str, file_path: str = "a.py") -> TextNode:
    return TextNode(
        id=str(uuid.uuid4()),
        text=text,
        metadata={"file_path": file_path},
    )


def test_add_and_query(tmp_path):
    try:
        import rank_bm25  # noqa: F401
    except ImportError:
        pytest.skip("rank-bm25 not installed")

    idx = BM25Index(tmp_path)
    n1 = _node("the quick brown fox jumps over the lazy dog")
    n2 = _node("hello world python code function class")
    n3 = _node("database query select insert update table")
    n4 = _node("network socket connection http request response")
    idx.add([n1, n2, n3, n4])

    results = idx.query("fox jumps dog", top_k=4)
    assert results, "Expected at least one result"
    assert results[0].node.id == n1.id


def test_delete(tmp_path):
    try:
        import rank_bm25  # noqa: F401
    except ImportError:
        pytest.skip("rank-bm25 not installed")

    idx = BM25Index(tmp_path)
    n = _node("some text here")
    idx.add([n])
    idx.delete([n.id])
    assert len(idx) == 0


def test_ids_for_file(tmp_path):
    try:
        import rank_bm25  # noqa: F401
    except ImportError:
        pytest.skip("rank-bm25 not installed")

    idx = BM25Index(tmp_path)
    n1 = _node("foo", file_path="a.py")
    n2 = _node("bar", file_path="b.py")
    idx.add([n1, n2])
    assert n1.id in idx.ids_for_file("a.py")
    assert n2.id not in idx.ids_for_file("a.py")


def test_persistence(tmp_path):
    try:
        import rank_bm25  # noqa: F401
    except ImportError:
        pytest.skip("rank-bm25 not installed")

    idx1 = BM25Index(tmp_path)
    n = _node("persistent node content")
    idx1.add([n])

    idx2 = BM25Index(tmp_path)
    assert len(idx2) == 1


def test_rrf_fuse():
    from nexus.rag.retriever import _rrf_fuse
    from nexus.core.storage.base import TextNode, NodeWithScore

    def nws(nid: str) -> NodeWithScore:
        return NodeWithScore(node=TextNode(id=nid, text=nid), score=1.0)

    dense = [nws("a"), nws("b"), nws("c")]
    sparse = [nws("b"), nws("c"), nws("d")]
    fused = _rrf_fuse(dense, sparse, top_k=4)

    ids = [n.node.id for n in fused]
    # "b" and "c" appear in both lists, should rank higher than "a" or "d"
    assert ids[0] in ("b", "c")
    assert ids[1] in ("b", "c")
    assert len(fused) == 4
