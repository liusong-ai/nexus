"""NexusConfig — single source of truth for all runtime configuration."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

import yaml


@dataclass
class BackendConfig:
    type: Literal["lmstudio", "mlx", "ollama", "openai_compat"] = "lmstudio"
    base_url: str = "http://localhost:1234/v1"
    api_key: str = "lm-studio"
    llm_model: str = "qwen2.5-coder-7b-instruct"
    embed_model: str = "nomic-embed-text-v1.5"
    embed_dim: int = 768
    request_timeout: int = 120
    embed_batch_size: int = 32
    max_retries: int = 3

    # Optional separate embedding backend
    embed_base_url: str | None = None
    embed_api_key: str | None = None

    # Local sentence-transformers embedding
    embed_provider: Literal["api", "local"] = "api"


@dataclass
class StorageConfig:
    type: Literal["chroma", "simple"] = "chroma"
    path: str = "~/.nexus/indexes"


@dataclass
class IndexConfig:
    skip_dirs: list[str] = field(default_factory=lambda: [
        "node_modules", ".git", ".venv", "venv", "__pycache__",
        "dist", "build", ".next", ".nuxt", "target", ".cargo", "vendor",
    ])
    skip_patterns: list[str] = field(default_factory=lambda: [
        "*.test.ts", "*.test.tsx", "*.spec.js", "*.spec.ts",
        "*_test.py", "test_*.py", "*.min.js", "*.min.css",
        "*.map", "*.lock", "*.pyc", "*.egg-info",
    ])
    include_extensions: list[str] = field(default_factory=lambda: [
        ".py", ".ts", ".tsx", ".js", ".jsx", ".go", ".rs", ".java",
        ".c", ".cpp", ".cs", ".rb", ".php", ".swift", ".kt",
        ".md", ".txt", ".rst", ".json", ".yaml", ".yml", ".toml",
    ])
    doc_chunk_size: int = 512
    doc_chunk_overlap: int = 64
    max_symbol_tokens: int = 1024
    min_symbol_lines: int = 3
    include_file_summary: bool = True
    include_imports: bool = True


@dataclass
class QueryConfig:
    top_k: int = 5
    dense_top_k: int = 20
    sparse_top_k: int = 20
    use_reranker: bool = False
    reranker_model: str = "BAAI/bge-reranker-base"
    reranker_top_k: int = 10


@dataclass
class ToolsConfig:
    terminal_allow_all: bool = False   # allow arbitrary shell commands (off by default)


@dataclass
class MCPConfig:
    transport: Literal["stdio", "http"] = "stdio"
    http_port: int = 3000
    prewarm: bool = False


@dataclass
class APIConfig:
    host: str = "127.0.0.1"
    port: int = 8000
    cors_origins: list[str] = field(default_factory=lambda: ["http://localhost:*"])
    api_key: str | None = None


@dataclass
class LoggingConfig:
    level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    file: str = "~/.nexus/nexus.log"
    max_size_mb: int = 10


@dataclass
class NexusConfig:
    backend: BackendConfig = field(default_factory=BackendConfig)
    storage: StorageConfig = field(default_factory=StorageConfig)
    index: IndexConfig = field(default_factory=IndexConfig)
    query: QueryConfig = field(default_factory=QueryConfig)
    mcp: MCPConfig = field(default_factory=MCPConfig)
    api: APIConfig = field(default_factory=APIConfig)
    logging: LoggingConfig = field(default_factory=LoggingConfig)
    tools: ToolsConfig = field(default_factory=ToolsConfig)

    @classmethod
    def from_yaml(cls, path: str | Path) -> "NexusConfig":
        path = Path(path).expanduser().resolve()
        with open(path) as f:
            data = yaml.safe_load(f) or {}
        return cls._from_dict(data)

    @classmethod
    def _from_dict(cls, data: dict) -> "NexusConfig":
        def _build(dc_cls, src: dict):
            hints = dc_cls.__dataclass_fields__
            kwargs = {}
            for k, fld in hints.items():
                if k not in src:
                    continue
                val = src[k]
                # nested dataclass
                inner_type = fld.type
                if isinstance(val, dict) and hasattr(inner_type, "__dataclass_fields__"):
                    val = _build(inner_type, val)
                kwargs[k] = val
            return dc_cls(**kwargs)

        cfg = cls()
        for section, dc_cls in [
            ("backend", BackendConfig),
            ("storage", StorageConfig),
            ("index", IndexConfig),
            ("query", QueryConfig),
            ("mcp", MCPConfig),
            ("api", APIConfig),
            ("logging", LoggingConfig),
            ("tools", ToolsConfig),
        ]:
            if section in data and isinstance(data[section], dict):
                setattr(cfg, section, _build(dc_cls, data[section]))
        return cfg

    def storage_path(self, project: str = "default") -> Path:
        base = Path(self.storage.path).expanduser()
        if project == "default":
            return base / "default"
        return base / "projects" / project

    @classmethod
    def default(cls) -> "NexusConfig":
        config_candidates = [
            Path("config/nexus.yaml"),
            Path("nexus.yaml"),
            Path.home() / ".nexus" / "nexus.yaml",
        ]
        for candidate in config_candidates:
            if candidate.exists():
                return cls.from_yaml(candidate)
        return cls()
