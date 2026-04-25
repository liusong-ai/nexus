"""Optional cross-encoder reranker pass.

Three modes:
  - passthrough: no reranking (disabled)
  - flag_embedding: BAAI/bge-reranker via FlagEmbedding (requires [reranker] extra)
  - sentence_transformers: any cross-encoder model via sentence-transformers
"""

from __future__ import annotations

import asyncio
import logging
from typing import Literal

from nexus.core.config import NexusConfig
from nexus.core.storage.base import NodeWithScore

log = logging.getLogger(__name__)

RerankerMode = Literal["passthrough", "flag_embedding", "sentence_transformers"]


class Reranker:
    def __init__(self, config: NexusConfig) -> None:
        self._enabled = config.query.use_reranker
        self._model_name = config.query.reranker_model
        self._top_k = config.query.reranker_top_k
        self._model = None  # lazy-loaded

    async def rerank(
        self,
        query: str,
        nodes: list[NodeWithScore],
        *,
        top_k: int | None = None,
    ) -> list[NodeWithScore]:
        """Rerank *nodes* and return the top *top_k* results."""
        if not self._enabled or not nodes:
            return nodes[: (top_k or len(nodes))]

        top_k = top_k or self._top_k
        candidates = nodes[: self._top_k]  # only pass top candidates to reranker

        try:
            scored = await self._score(query, candidates)
        except Exception as exc:
            log.warning("Reranker failed, falling back to original order: %s", exc)
            return nodes[:top_k]

        scored.sort(key=lambda x: x.score, reverse=True)
        return scored[:top_k]

    async def _score(
        self, query: str, candidates: list[NodeWithScore]
    ) -> list[NodeWithScore]:
        model = self._get_model()
        pairs = [(query, nws.node.text) for nws in candidates]

        loop = asyncio.get_event_loop()
        scores = await loop.run_in_executor(None, lambda: model.predict(pairs))

        return [
            NodeWithScore(node=nws.node, score=float(s))
            for nws, s in zip(candidates, scores)
        ]

    def _get_model(self):
        if self._model is not None:
            return self._model

        # Try FlagEmbedding first (preferred for bge-reranker models)
        try:
            from FlagEmbedding import FlagReranker  # type: ignore[import-untyped]
            self._model = FlagReranker(self._model_name, use_fp16=True)
            log.info("Loaded reranker via FlagEmbedding: %s", self._model_name)
            return self._model
        except ImportError:
            pass

        # Fall back to sentence-transformers CrossEncoder
        try:
            from sentence_transformers import CrossEncoder  # type: ignore[import-untyped]
            self._model = CrossEncoder(self._model_name)
            log.info("Loaded reranker via CrossEncoder: %s", self._model_name)
            return self._model
        except ImportError as exc:
            raise ImportError(
                "Install a reranker backend:\n"
                "  pip install 'nexus-ai[reranker]'   # FlagEmbedding\n"
                "  pip install sentence-transformers   # CrossEncoder"
            ) from exc
