"""BM25Index — sparse keyword index backed by rank-bm25.

Serialized alongside the vector store as bm25.pkl.
Supports incremental add/delete by node ID.
"""

from __future__ import annotations

import logging
import pickle
from pathlib import Path

from nexus.core.storage.base import NodeWithScore, TextNode

log = logging.getLogger(__name__)


class BM25Index:
    def __init__(self, path: Path) -> None:
        self._pkl_path = Path(path) / "bm25.pkl"
        # Parallel lists; kept in sync
        self._ids: list[str] = []
        self._texts: list[str] = []
        self._file_ids: dict[str, list[str]] = {}   # file_path → [node_id, ...]
        self._bm25 = None   # rank_bm25.BM25Okapi — rebuilt on demand
        self._dirty = False
        self._load()

    # ── Mutation ─────────────────────────────────────────────────────────────

    def add(self, nodes: list[TextNode]) -> None:
        for node in nodes:
            if node.id in set(self._ids):
                continue
            self._ids.append(node.id)
            self._texts.append(node.text)
            fp = node.metadata.get("file_path", "")
            self._file_ids.setdefault(fp, []).append(node.id)
        self._dirty = True
        self._bm25 = None
        self._persist()

    def delete(self, node_ids: list[str]) -> None:
        id_set = set(node_ids)
        keep = [(i, t) for i, t in zip(self._ids, self._texts) if i not in id_set]
        self._ids = [x[0] for x in keep]
        self._texts = [x[1] for x in keep]
        for fp in list(self._file_ids):
            self._file_ids[fp] = [i for i in self._file_ids[fp] if i not in id_set]
            if not self._file_ids[fp]:
                del self._file_ids[fp]
        self._dirty = True
        self._bm25 = None
        self._persist()

    def ids_for_file(self, file_path: str) -> list[str]:
        return list(self._file_ids.get(file_path, []))

    # ── Query ────────────────────────────────────────────────────────────────

    def query(self, query_text: str, top_k: int) -> list[NodeWithScore]:
        if not self._ids:
            return []
        bm25 = self._get_bm25()
        tokens = query_text.lower().split()
        scores = bm25.get_scores(tokens)
        ranked = sorted(
            zip(self._ids, self._texts, scores),
            key=lambda x: x[2],
            reverse=True,
        )[:top_k]
        return [
            NodeWithScore(
                node=TextNode(id=nid, text=text),
                score=float(score),
            )
            for nid, text, score in ranked
        ]

    # ── Internal ─────────────────────────────────────────────────────────────

    def _get_bm25(self):
        if self._bm25 is None:
            try:
                from rank_bm25 import BM25Okapi
            except ImportError as exc:
                raise ImportError("Install rank-bm25: pip install rank-bm25") from exc
            corpus = [t.lower().split() for t in self._texts]
            self._bm25 = BM25Okapi(corpus) if corpus else None
        return self._bm25

    def _load(self) -> None:
        if not self._pkl_path.exists():
            return
        try:
            with open(self._pkl_path, "rb") as f:
                data = pickle.load(f)
            self._ids = data.get("ids", [])
            self._texts = data.get("texts", [])
            self._file_ids = data.get("file_ids", {})
            log.debug("Loaded BM25 index: %d nodes", len(self._ids))
        except Exception as exc:
            log.warning("Failed to load BM25 index, starting fresh: %s", exc)

    def _persist(self) -> None:
        self._pkl_path.parent.mkdir(parents=True, exist_ok=True)
        with open(self._pkl_path, "wb") as f:
            pickle.dump(
                {"ids": self._ids, "texts": self._texts, "file_ids": self._file_ids},
                f,
            )

    def __len__(self) -> int:
        return len(self._ids)
