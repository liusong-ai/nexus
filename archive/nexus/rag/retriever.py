"""HybridRetriever — dense + sparse retrieval fused with Reciprocal Rank Fusion."""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass

from nexus.core.backends.base import BackendBase
from nexus.core.config import NexusConfig
from nexus.core.storage.base import NodeWithScore, VectorStoreBase
from nexus.rag.bm25 import BM25Index

log = logging.getLogger(__name__)


@dataclass
class RetrievalResult:
    nodes: list[NodeWithScore]
    dense_count: int
    sparse_count: int
    fused_count: int


class HybridRetriever:
    """Combine vector search (dense) and BM25 (sparse) with RRF fusion."""

    def __init__(
        self,
        config: NexusConfig,
        backend: BackendBase,
        vector_store: VectorStoreBase,
        bm25_index: BM25Index,
    ) -> None:
        self._cfg = config
        self._backend = backend
        self._store = vector_store
        self._bm25 = bm25_index

    async def retrieve(self, query: str, *, top_k: int | None = None) -> RetrievalResult:
        qcfg = self._cfg.query
        top_k = top_k or qcfg.top_k
        dense_k = qcfg.dense_top_k
        sparse_k = qcfg.sparse_top_k

        # Run dense and sparse in parallel
        query_emb_task = asyncio.create_task(self._backend.embed([query]))
        sparse_results = self._bm25.query(query, top_k=sparse_k)
        query_emb = (await query_emb_task)[0]

        dense_results = self._store.query(query_emb, top_k=dense_k)
        log.debug(
            "Dense: %d  Sparse: %d", len(dense_results), len(sparse_results)
        )

        fused = _rrf_fuse(dense_results, sparse_results, top_k=top_k)
        return RetrievalResult(
            nodes=fused,
            dense_count=len(dense_results),
            sparse_count=len(sparse_results),
            fused_count=len(fused),
        )


# ── RRF ──────────────────────────────────────────────────────────────────────

def _rrf_fuse(
    dense: list[NodeWithScore],
    sparse: list[NodeWithScore],
    *,
    top_k: int,
    k: int = 60,
) -> list[NodeWithScore]:
    """Reciprocal Rank Fusion.

    score(d) = Σ  1 / (k + rank_i(d))
    """
    scores: dict[str, float] = {}
    id_to_node: dict[str, NodeWithScore] = {}

    for rank, nws in enumerate(dense, start=1):
        nid = nws.node.id
        scores[nid] = scores.get(nid, 0.0) + 1.0 / (k + rank)
        id_to_node[nid] = nws

    for rank, nws in enumerate(sparse, start=1):
        nid = nws.node.id
        scores[nid] = scores.get(nid, 0.0) + 1.0 / (k + rank)
        if nid not in id_to_node:
            id_to_node[nid] = nws

    ranked = sorted(scores.items(), key=lambda x: x[1], reverse=True)[:top_k]
    return [
        NodeWithScore(node=id_to_node[nid].node, score=score)
        for nid, score in ranked
    ]
