"""Generic OpenAI-compatible backend for any server that speaks the OpenAI API."""

from __future__ import annotations

from typing import TYPE_CHECKING, AsyncIterator

from nexus.core.backends._openai_mixin import OpenAIMixin
from nexus.core.backends.base import BackendBase

if TYPE_CHECKING:
    from nexus.core.config import BackendConfig


class OpenAICompatBackend(OpenAIMixin, BackendBase):
    def __init__(self, config: "BackendConfig") -> None:
        super().__init__(config)
        self._init_clients(config)

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return await self._embed_batch(texts)

    async def complete(self, prompt: str, **kwargs) -> str:
        return await self._complete(prompt, **kwargs)

    async def stream_complete(self, prompt: str, **kwargs) -> AsyncIterator[str]:
        return self._stream_complete(prompt, **kwargs)

    async def health_check(self) -> bool:
        return await self._health_check(self._llm_base_url, self._llm_api_key)
