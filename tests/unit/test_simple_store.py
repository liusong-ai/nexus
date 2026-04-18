"""Unit tests for SimpleStore — no external dependencies."""

import math
import uuid
from pathlib import Path

import pytest

from nexus.core.storage.simple import SimpleStore
from nexus.core.storage.base import TextNode


def _node(text: str, embedding: list[float]) -> TextNode:
    return TextNode(id=str(uuid.uuid4()), text=text, embedding=embedding)


def test_add_and_query(tmp_path):
    store = SimpleStore(tmp_path)
    a = _node("hello world", [1.0, 0.0])
    b = _node("foo bar", [0.0, 1.0])
    store.add([a, b])

    results = store.query([1.0, 0.0], top_k=2)
    assert results[0].node.id == a.id
    assert results[0].score == pytest.approx(1.0)


def test_count(tmp_path):
    store = SimpleStore(tmp_path)
    store.add([_node("x", [1.0, 0.0]), _node("y", [0.0, 1.0])])
    assert store.count() == 2


def test_delete(tmp_path):
    store = SimpleStore(tmp_path)
    n = _node("to delete", [1.0, 0.0])
    store.add([n])
    store.delete([n.id])
    assert store.count() == 0


def test_persistence(tmp_path):
    store1 = SimpleStore(tmp_path)
    n = _node("persistent", [0.5, 0.5])
    store1.add([n])

    store2 = SimpleStore(tmp_path)
    assert store2.count() == 1
    assert store2.query([0.5, 0.5], top_k=1)[0].node.text == "persistent"


def test_backend_registry():
    from nexus.core.backends import _REGISTRY
    assert "lmstudio" in _REGISTRY
    assert "mlx" in _REGISTRY
    assert "ollama" in _REGISTRY
    assert "openai_compat" in _REGISTRY
