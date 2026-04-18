"""MLX backend — mlx-lm server at http://localhost:8080/v1.

Supports a separate embedding backend (LM Studio or local sentence-transformers)
since mlx-lm doesn't expose an embedding endpoint natively.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, AsyncIterator

from nexus.core.backends._openai_mixin import OpenAIMixin
from nexus.core.backends.base import BackendBase

if TYPE_CHECKING:
    from nexus.core.config import BackendConfig


class MLXBackend(OpenAIMixin, BackendBase):
    def __init__(self, config: "BackendConfig") -> None:
        super().__init__(config)
        self._init_clients(config)
        self._local_embed = config.embed_provider == "local"
        self._local_embedder = None  # lazy-loaded

    async def embed(self, texts: list[str]) -> list[list[float]]:
        if self._local_embed:
            return await self._local_embed_batch(texts)
        return await self._embed_batch(texts)

    async def _local_embed_batch(self, texts: list[str]) -> list[list[float]]:
        if self._local_embedder is None:
            try:
                from sentence_transformers import SentenceTransformer  # type: ignore[import-untyped]
            except ImportError as exc:
                raise ImportError(
                    "Install sentence-transformers: pip install 'nexus-ai[local-embed]'"
                ) from exc
            self._local_embedder = SentenceTransformer(self._embed_model)

        import asyncio
        loop = asyncio.get_event_loop()
        vecs = await loop.run_in_executor(
            None, lambda: self._local_embedder.encode(texts, convert_to_numpy=True)
        )
        return [v.tolist() for v in vecs]

    async def complete(self, prompt: str, **kwargs) -> str:
        return await self._complete(prompt, **kwargs)

    async def stream_complete(self, prompt: str, **kwargs) -> AsyncIterator[str]:
        return self._stream_complete(prompt, **kwargs)

    async def health_check(self) -> bool:
        return await self._health_check(self._llm_base_url, self._llm_api_key)
