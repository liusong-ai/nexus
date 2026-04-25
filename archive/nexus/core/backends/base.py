"""Abstract base class for all LLM + embedding backends."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import TYPE_CHECKING, AsyncIterator

if TYPE_CHECKING:
    from nexus.core.config import BackendConfig


class BackendBase(ABC):
    """Common interface every backend must implement."""

    def __init__(self, config: "BackendConfig") -> None:
        self._config = config

    # ── Embedding ────────────────────────────────────────────────────────────

    @abstractmethod
    async def embed(self, texts: list[str]) -> list[list[float]]:
        """Return one embedding vector per input text."""
        ...

    # ── Completion ───────────────────────────────────────────────────────────

    @abstractmethod
    async def complete(self, prompt: str, **kwargs) -> str:
        """Return the full completion for *prompt* as a string."""
        ...

    @abstractmethod
    async def stream_complete(self, prompt: str, **kwargs) -> AsyncIterator[str]:
        """Yield completion tokens incrementally."""
        ...

    # ── Health ───────────────────────────────────────────────────────────────

    @abstractmethod
    async def health_check(self) -> bool:
        """Return True if the backend is reachable and ready."""
        ...

    # ── Helpers ──────────────────────────────────────────────────────────────

    async def embed_in_batches(self, texts: list[str]) -> list[list[float]]:
        """Embed *texts* in config-sized batches, respecting embed_batch_size."""
        size = self._config.embed_batch_size or 32
        results: list[list[float]] = []
        for i in range(0, len(texts), size):
            batch = texts[i : i + size]
            results.extend(await self.embed(batch))
        return results
