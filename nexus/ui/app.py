"""Gradio management panel for Nexus.

Tabs:
    后端配置  — backend type, URLs, model picker (auto-fetched), save + test
    索引      — project path, incremental / rebuild, live log stream
    查询      — keyword search with top-k slider
    服务管理  — start / stop REST API and MCP server
    状态      — index statistics + service health
"""

from __future__ import annotations

import re
import subprocess
import sys
from dataclasses import asdict
from pathlib import Path

import gradio as gr
import httpx
import yaml

from nexus.core.config import NexusConfig

_ANSI = re.compile(r"\x1b\[[0-9;]*[mGKHF]")
_procs: dict[str, subprocess.Popen] = {}   # "api" | "mcp"

BACKEND_TYPES = ["lmstudio", "mlx", "ollama", "openai_compat"]


def _strip(text: str) -> str:
    return _ANSI.sub("", text)


def _config_file() -> Path:
    for c in [
        Path("config/nexus.yaml"),
        Path("nexus.yaml"),
        Path.home() / ".nexus" / "nexus.yaml",
    ]:
        if c.exists():
            return c
    return Path("config/nexus.yaml")


def _fetch_models(backend_type: str, url: str, api_key: str) -> tuple[list[str], str]:
    """Return (model_ids, status_message) from the backend /v1/models or /api/tags."""
    try:
        url = url.rstrip("/")
        if backend_type == "ollama":
            base = url.removesuffix("/api")
            resp = httpx.get(f"{base}/api/tags", timeout=5)
            resp.raise_for_status()
            models = [m["name"] for m in resp.json().get("models", [])]
        else:
            if not url.endswith("/v1"):
                url = f"{url}/v1"
            headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
            resp = httpx.get(f"{url}/models", headers=headers, timeout=5)
            resp.raise_for_status()
            models = [m["id"] for m in resp.json().get("data", [])]
        return models, f"✅ 发现 {len(models)} 个模型"
    except Exception as exc:
        return [], f"❌ {exc}"


def _proc_label(key: str) -> str:
    p = _procs.get(key)
    if p is None:
        return "未启动"
    if p.poll() is None:
        return f"运行中 (PID {p.pid})"
    return f"已停止 (退出码 {p.returncode})"


def create_ui(cfg: NexusConfig | None = None) -> gr.Blocks:
    cfg = cfg or NexusConfig.default()
    b = cfg.backend

    with gr.Blocks(title="Nexus 管理面板") as demo:
        gr.Markdown("# ⚡ Nexus — 本地 AI 基础设施管理")

        with gr.Tabs():

            # ── 后端配置 ──────────────────────────────────────────────────────
            with gr.Tab("🔧 后端配置"):
                with gr.Row():
                    t_btype   = gr.Dropdown(BACKEND_TYPES, value=b.type, label="后端类型")
                    t_lurl    = gr.Textbox(value=b.base_url, label="LLM 地址")
                    t_lkey    = gr.Textbox(value=b.api_key, label="API Key", type="password")

                with gr.Row():
                    _lm_choices = [b.llm_model] if b.llm_model else []
                    t_lmodel  = gr.Dropdown(
                        choices=_lm_choices, value=b.llm_model or None,
                        label="LLM 模型", allow_custom_value=True, scale=3,
                        info="可手动输入，或点击「获取模型」从后端拉取",
                    )
                    t_lfetch  = gr.Button("🔄 获取模型", scale=1, min_width=100)

                gr.Markdown("**Embedding**（留空则与 LLM 共用地址 / Key）")
                with gr.Row():
                    t_eurl    = gr.Textbox(value=b.embed_base_url or "", label="Embedding 地址（可选）")
                    t_ekey    = gr.Textbox(value=b.embed_api_key or "", label="Embedding Key", type="password")
                with gr.Row():
                    _em_choices = [b.embed_model] if b.embed_model else []
                    t_emodel  = gr.Dropdown(
                        choices=_em_choices, value=b.embed_model or None,
                        label="Embedding 模型", allow_custom_value=True, scale=3,
                        info="可手动输入，或点击「获取模型」从后端拉取",
                    )
                    t_efetch  = gr.Button("🔄 获取模型", scale=1, min_width=100)

                with gr.Row():
                    t_edim    = gr.Number(value=b.embed_dim,        label="Embed Dim",  precision=0)
                    t_ebatch  = gr.Number(value=b.embed_batch_size, label="Batch Size", precision=0)
                    t_timeout = gr.Number(value=b.request_timeout,  label="超时(秒)",   precision=0)
                    t_retry   = gr.Number(value=b.max_retries,      label="最大重试",   precision=0)

                with gr.Row():
                    t_save = gr.Button("💾 保存配置", variant="primary")
                    t_test = gr.Button("🩺 测试连接")
                t_bstatus = gr.Textbox(label="状态", interactive=False, lines=1)

                # ── 获取模型列表 ──────────────────────────────────────────
                def fetch_llm(btype, url, key):
                    models, msg = _fetch_models(btype, url, key)
                    first = models[0] if models else None
                    return gr.Dropdown(choices=models, value=first), msg

                def fetch_embed(btype, eurl, ekey, lurl, lkey):
                    url = eurl.strip() or lurl
                    key = ekey.strip() or lkey
                    models, msg = _fetch_models(btype, url, key)
                    first = models[0] if models else None
                    return gr.Dropdown(choices=models, value=first), msg

                t_lfetch.click(fetch_llm,   [t_btype, t_lurl, t_lkey],                [t_lmodel, t_bstatus])
                t_efetch.click(fetch_embed, [t_btype, t_eurl, t_ekey, t_lurl, t_lkey], [t_emodel, t_bstatus])

                # ── 保存 ─────────────────────────────────────────────────
                def save_backend(btype, lurl, lkey, lmodel, eurl, ekey, emodel,
                                 edim, ebatch, to, retry):
                    cfg.backend.type             = btype
                    cfg.backend.base_url         = lurl
                    cfg.backend.api_key          = lkey
                    cfg.backend.llm_model        = lmodel or ""
                    cfg.backend.embed_base_url   = eurl.strip() or None
                    cfg.backend.embed_api_key    = ekey.strip() or None
                    cfg.backend.embed_model      = emodel or ""
                    cfg.backend.embed_dim        = int(edim)
                    cfg.backend.embed_batch_size = int(ebatch)
                    cfg.backend.request_timeout  = int(to)
                    cfg.backend.max_retries      = int(retry)
                    path = _config_file()
                    path.parent.mkdir(parents=True, exist_ok=True)
                    with open(path, "w") as f:
                        yaml.safe_dump(asdict(cfg), f, default_flow_style=False, allow_unicode=True)
                    return f"✅ 已保存 → {path}"

                t_save.click(
                    save_backend,
                    [t_btype, t_lurl, t_lkey, t_lmodel, t_eurl, t_ekey, t_emodel,
                     t_edim, t_ebatch, t_timeout, t_retry],
                    t_bstatus,
                )

                def test_conn(btype, url, key):
                    _, msg = _fetch_models(btype, url, key)
                    return msg

                t_test.click(test_conn, [t_btype, t_lurl, t_lkey], t_bstatus)

            # ── 索引 ──────────────────────────────────────────────────────────
            with gr.Tab("📚 索引"):
                with gr.Row():
                    i_root    = gr.Textbox(label="项目路径", placeholder="/path/to/your/project", scale=3)
                    i_project = gr.Textbox(label="项目名称", value="default", scale=1)
                i_rebuild = gr.Checkbox(label="强制全量重建 (--rebuild)", value=False)
                with gr.Row():
                    i_btn  = gr.Button("▶ 开始索引", variant="primary")
                    i_stop = gr.Button("⏹ 停止", variant="stop")
                i_log = gr.Textbox(
                    label="日志", lines=18, interactive=False,
                )

                _iproc: list[subprocess.Popen | None] = [None]

                def run_index(root, project, rebuild):
                    if not root.strip():
                        yield "❌ 请填写项目路径"
                        return
                    args = [sys.executable, "-m", "nexus.cli", "index",
                            root.strip(), "-p", project]
                    if rebuild:
                        args.append("--rebuild")
                    _iproc[0] = subprocess.Popen(
                        args,
                        stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                        text=True, bufsize=1,
                    )
                    log = ""
                    for line in iter(_iproc[0].stdout.readline, ""):
                        log += _strip(line)
                        yield log
                    _iproc[0].wait()
                    tail = "✅ 索引完成" if _iproc[0].returncode == 0 \
                           else f"❌ 退出码 {_iproc[0].returncode}"
                    yield log + f"\n{tail}"

                def stop_index():
                    if _iproc[0] and _iproc[0].poll() is None:
                        _iproc[0].terminate()
                        return "⏹ 已终止索引进程"
                    return "（当前没有运行中的索引任务）"

                idx_event = i_btn.click(run_index, [i_root, i_project, i_rebuild], i_log)
                i_stop.click(stop_index, outputs=i_log, cancels=[idx_event])

            # ── 查询 ──────────────────────────────────────────────────────────
            with gr.Tab("🔍 查询"):
                with gr.Row():
                    q_project = gr.Textbox(label="项目名称", value="default", scale=1)
                    q_topk    = gr.Slider(1, 20, value=cfg.query.top_k, step=1,
                                          label="Top-K", scale=2)
                q_input = gr.Textbox(
                    label="查询内容",
                    placeholder="how does authentication work?",
                    lines=2,
                )
                q_btn = gr.Button("🔍 搜索", variant="primary")
                q_out = gr.Textbox(label="结果", lines=20, interactive=False)

                def do_query(q, project, k):
                    if not q.strip():
                        return "请输入查询内容"
                    r = subprocess.run(
                        [sys.executable, "-m", "nexus.cli", "query",
                         q.strip(), "-p", project, "-k", str(int(k))],
                        capture_output=True, text=True,
                    )
                    out = _strip(r.stdout)
                    err = r.stderr.strip()
                    return out + (f"\n\n[stderr]\n{err}" if err else "")

                q_btn.click(do_query, [q_input, q_project, q_topk], q_out)
                q_input.submit(do_query, [q_input, q_project, q_topk], q_out)

            # ── 服务管理 ──────────────────────────────────────────────────────
            with gr.Tab("🚀 服务管理"):
                gr.Markdown("### REST API 服务器")
                with gr.Row():
                    s_api_host  = gr.Textbox(value=cfg.api.host, label="Host", scale=2)
                    s_api_port  = gr.Number(value=cfg.api.port,  label="端口", precision=0, scale=1)
                    s_api_start = gr.Button("▶ 启动", variant="primary", scale=1)
                    s_api_stop  = gr.Button("⏹ 停止", variant="stop",    scale=1)
                s_api_status = gr.Textbox(label="API 状态", interactive=False, lines=1)

                gr.Markdown("### MCP 服务器")
                with gr.Row():
                    s_mcp_t     = gr.Dropdown(["stdio", "http"], value=cfg.mcp.transport,
                                              label="传输协议", scale=1)
                    s_mcp_port  = gr.Number(value=cfg.mcp.http_port, label="端口（HTTP 模式）",
                                            precision=0, scale=1)
                    s_mcp_start = gr.Button("▶ 启动", variant="primary", scale=1)
                    s_mcp_stop  = gr.Button("⏹ 停止", variant="stop",    scale=1)
                s_mcp_status = gr.Textbox(label="MCP 状态", interactive=False, lines=1)

                def _start(key: str, args: list[str]) -> str:
                    p = _procs.get(key)
                    if p and p.poll() is None:
                        return f"⚠️ 已在运行 (PID {p.pid})"
                    _procs[key] = subprocess.Popen(
                        args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    )
                    return f"✅ 已启动 (PID {_procs[key].pid})"

                def _stop(key: str, label: str) -> str:
                    p = _procs.get(key)
                    if p and p.poll() is None:
                        p.terminate()
                        return f"⏹ 已停止 {label}"
                    return f"（{label} 未运行）"

                def api_start(host, port):
                    return _start("api", [
                        sys.executable, "-m", "nexus.cli", "serve",
                        "--host", host, "--port", str(int(port)),
                    ])

                def api_stop():
                    return _stop("api", "REST API")

                def mcp_start(transport, port):
                    args = [sys.executable, "-m", "nexus.cli", "mcp",
                            "--transport", transport]
                    if transport == "http":
                        args += ["--port", str(int(port))]
                    return _start("mcp", args)

                def mcp_stop():
                    return _stop("mcp", "MCP")

                s_api_start.click(api_start, [s_api_host, s_api_port], s_api_status)
                s_api_stop.click(api_stop,   outputs=s_api_status)
                s_mcp_start.click(mcp_start, [s_mcp_t, s_mcp_port],   s_mcp_status)
                s_mcp_stop.click(mcp_stop,   outputs=s_mcp_status)

                gr.Markdown("### 生成 Agent 配置文件")
                gr.Markdown("生成 `.claude/mcp.json`、`.continue/config.json`、`.cursor/mcp.json`")
                with gr.Row():
                    init_root = gr.Textbox(
                        label="项目路径", placeholder="/path/to/your/project", scale=3,
                    )
                    init_btn = gr.Button("⚙️ nexus init", variant="primary", scale=1)
                init_out = gr.Textbox(label="输出", interactive=False, lines=3)

                def do_init(root):
                    if not root.strip():
                        return "❌ 请填写项目路径"
                    r = subprocess.run(
                        [sys.executable, "-m", "nexus.cli", "init", root.strip()],
                        capture_output=True, text=True,
                    )
                    out = _strip(r.stdout).strip()
                    err = r.stderr.strip()
                    return out + (f"\n{err}" if err else "") or "✅ 完成"

                init_btn.click(do_init, init_root, init_out)

            # ── 状态 ──────────────────────────────────────────────────────────
            with gr.Tab("📊 状态"):
                st_project = gr.Textbox(label="项目名称", value="default")
                st_refresh = gr.Button("🔄 刷新")
                st_index   = gr.Markdown()
                st_svc     = gr.Markdown()

                def refresh(project):
                    r = subprocess.run(
                        [sys.executable, "-m", "nexus.cli", "status", "-p", project],
                        capture_output=True, text=True,
                    )
                    index_md = (
                        f"```\n{_strip(r.stdout.strip())}\n```"
                        if r.stdout.strip()
                        else f"❌ {r.stderr.strip()}"
                    )
                    svc_md = "\n".join([
                        "| 服务 | 状态 |",
                        "|------|------|",
                        f"| REST API | {_proc_label('api')} |",
                        f"| MCP      | {_proc_label('mcp')} |",
                    ])
                    return index_md, svc_md

                st_refresh.click(refresh, st_project, [st_index, st_svc])

    return demo


def launch(cfg: NexusConfig | None = None, **kwargs) -> None:
    demo = create_ui(cfg)
    kwargs.setdefault("theme", gr.themes.Soft())
    demo.launch(**kwargs)
