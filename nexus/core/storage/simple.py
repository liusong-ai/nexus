"""SimpleStore — file-backed JSON vector store, no external dependencies.

Loads entire index into memory on startup. Recommended for projects < 10k nodes.
Cosine similarity computed in pure Python (no numpy required, but numpy is used
when available for speed).
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from nexus.core.storage.base import NodeWithScore, TextNode, VectorStoreBase


def _cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    mag_a = math.sqrt(sum(x * x for x in a))
    mag_b = math.sqrt(sum(x * x for x in b))
    if mag_a == 0 or mag_b == 0:
        return 0.0
    return dot / (mag_a * mag_b)


class SimpleStore(VectorStoreBase):
    def __init__(self, path: Path) -> None:
        self._path = Path(path) / "simple_store.json"
        self._nodes: dict[str, TextNode] = {}
        self._load()

    def _load(self) -> None:
        if not self._path.exists():
            return
        with open(self._path) as f:
            raw = json.load(f)
        for item in raw:
            node = TextNode(
                id=item["id"],
                text=item["text"],
                embedding=item.get("embedding"),
                metadata=item.get("metadata", {}),
            )
            self._nodes[node.id] = node

    def _save(self) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        data = [
            {
                "id": n.id,
                "text": n.text,
                "embedding": n.embedding,
                "metadata": n.metadata,
            }
            for n in self._nodes.values()
        ]
        with open(self._path, "w") as f:
            json.dump(data, f)

    def add(self, nodes: list[TextNode]) -> None:
        for node in nodes:
            self._nodes[node.id] = node
        self._save()

    def query(self, embedding: list[float], top_k: int) -> list[NodeWithScore]:
        scored = [
            NodeWithScore(node=n, score=_cosine(embedding, n.embedding or []))
            for n in self._nodes.values()
            if n.embedding
        ]
        scored.sort(key=lambda x: x.score, reverse=True)
        return scored[:top_k]

    def delete(self, node_ids: list[str]) -> None:
        for nid in node_ids:
            self._nodes.pop(nid, None)
        self._save()

    def count(self) -> int:
        return len(self._nodes)
