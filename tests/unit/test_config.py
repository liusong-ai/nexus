"""Unit tests for NexusConfig loading."""

import textwrap
import tempfile
from pathlib import Path

import pytest

from nexus.core.config import NexusConfig, BackendConfig


def test_default_config():
    cfg = NexusConfig()
    assert cfg.backend.type == "lmstudio"
    assert cfg.storage.type == "chroma"
    assert cfg.query.top_k == 5


def test_from_yaml(tmp_path):
    yaml_content = textwrap.dedent("""\
        backend:
          type: ollama
          base_url: "http://localhost:11434"
          llm_model: "qwen2.5-coder:7b"
          embed_model: "nomic-embed-text"
          embed_dim: 768
          embed_batch_size: 1
        query:
          top_k: 10
    """)
    cfg_file = tmp_path / "nexus.yaml"
    cfg_file.write_text(yaml_content)

    cfg = NexusConfig.from_yaml(cfg_file)
    assert cfg.backend.type == "ollama"
    assert cfg.backend.llm_model == "qwen2.5-coder:7b"
    assert cfg.query.top_k == 10
    # unset sections keep defaults
    assert cfg.storage.type == "chroma"


def test_storage_path_default():
    cfg = NexusConfig()
    p = cfg.storage_path("default")
    assert p.name == "default"


def test_storage_path_project():
    cfg = NexusConfig()
    p = cfg.storage_path("my-app")
    assert p.parts[-2] == "projects"
    assert p.name == "my-app"
