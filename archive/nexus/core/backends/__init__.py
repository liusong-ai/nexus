"""Backend registry and factory."""

from __future__ import annotations

from typing import TYPE_CHECKING

from nexus.core.backends.base import BackendBase
from nexus.core.backends.lmstudio import LMStudioBackend
from nexus.core.backends.mlx import MLXBackend
from nexus.core.backends.ollama import OllamaBackend
from nexus.core.backends.openai_compat import OpenAICompatBackend

if TYPE_CHECKING:
    from nexus.core.config import NexusConfig

_REGISTRY: dict[str, type[BackendBase]] = {
    "lmstudio": LMStudioBackend,
    "mlx": MLXBackend,
    "ollama": OllamaBackend,
    "openai_compat": OpenAICompatBackend,
}


def create_backend(config: "NexusConfig") -> BackendBase:
    backend_type = config.backend.type
    cls = _REGISTRY.get(backend_type)
    if cls is None:
        raise ValueError(
            f"Unknown backend type: {backend_type!r}. "
            f"Valid options: {list(_REGISTRY)}"
        )
    return cls(config.backend)


__all__ = [
    "BackendBase",
    "LMStudioBackend",
    "MLXBackend",
    "OllamaBackend",
    "OpenAICompatBackend",
    "create_backend",
    "_REGISTRY",
]
