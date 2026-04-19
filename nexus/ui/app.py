"""Gradio management panel for Nexus."""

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
_procs: dict[str, subprocess.Popen] = {}

BACKEND_TYPES = ["lmstudio", "mlx", "ollama", "openai_compat"]

AGENTS = [
    {
        "id": "claude",
        "name": "Claude",
        "desc": "Anthropic's coding tool with subagents",
        "emoji": "✳️",
        "bg": "rgba(255,107,53,0.15)",
        "border": "rgba(255,107,53,0.3)",
        "install": "npm install -g @anthropic-ai/claude-code",
    },
    {
        "id": "codex",
        "name": "Codex",
        "desc": "OpenAI's open-source coding agent",
        "emoji": "◼",
        "bg": "rgba(16,163,127,0.15)",
        "border": "rgba(16,163,127,0.3)",
        "install": "npm install -g @openai/codex",
    },
]

BASE_CSS = """
.gradio-container { background: #0a0f1a !important; }
footer { display: none !important; }
.tabs { background: #0a0f1a !important; }
.tab-nav { background: #0d1117 !important; border-bottom: 1px solid #21262d !important; padding: 0 20px !important; gap: 4px !important; }
.tab-nav button { color: #7d8590 !important; font-size: 13px !important; font-weight: 500 !important; padding: 10px 14px !important; border-bottom: 2px solid transparent !important; border-radius: 0 !important; background: transparent !important; transition: color .15s !important; }
.tab-nav button.selected { color: #58a6ff !important; border-bottom-color: #58a6ff !important; }
.tabitem { background: #0a0f1a !important; padding: 20px !important; }
.block { background: #0d1117 !important; border-color: #21262d !important; border-radius: 8px !important; }
label span { color: #8b949e !important; font-size: 12px !important; font-weight: 500 !important; }
input, textarea { background: #010409 !important; color: #e6edf3 !important; border-color: #30363d !important; font-size: 13px !important; border-radius: 6px !important; }
input:focus, textarea:focus { border-color: #58a6ff !important; box-shadow: 0 0 0 3px rgba(88,166,255,.1) !important; }
.wrap.svelte-byatnx { background: #010409 !important; border-color: #30363d !important; }
button.primary { background: #238636 !important; border-color: #2ea043 !important; color: #fff !important; font-weight: 600 !important; border-radius: 6px !important; }
button.primary:hover { background: #2ea043 !important; }
button.secondary { background: #21262d !important; border-color: #30363d !important; color: #c9d1d9 !important; border-radius: 6px !important; }
button.stop { background: #21262d !important; border-color: #f85149 !important; color: #f85149 !important; border-radius: 6px !important; }
.nx-section { color: #484f58 !important; font-size: 11px !important; font-weight: 600 !important; text-transform: uppercase !important; letter-spacing: .08em !important; border-bottom: 1px solid #21262d !important; padding-bottom: 8px !important; margin-bottom: 16px !important; }
"""

NX_HEADER = """
<div style="background:linear-gradient(135deg,#0d1117 0%,#161b22 100%);
            border-bottom:1px solid #21262d;padding:20px 24px 16px">
  <div style="display:flex;align-items:center;gap:10px;margin-bottom:4px">
    <span style="font-size:22px">⚡</span>
    <span style="font-size:22px;font-weight:800;
                 background:linear-gradient(90deg,#58a6ff,#a371f7);
                 -webkit-background-clip:text;-webkit-text-fill-color:transparent;
                 background-clip:text">Nexus</span>
  </div>
  <p style="color:#484f58;font-size:12px;margin:0">
    Local AI infrastructure &mdash; RAG &middot; MCP &middot; Agent Launch
  </p>
</div>
"""


def _strip(text: str) -> str:
    return _ANSI.sub("", text)


def _config_file() -> Path:
    for c in [Path("config/nexus.yaml"), Path("nexus.yaml"), Path.home() / ".nexus" / "nexus.yaml"]:
        if c.exists():
            return c
    return Path("config/nexus.yaml")


def _fetch_models(backend_type: str, url: str, api_key: str) -> tuple[list[str], str]:
    try:
        url = url.rstrip("/")
        if backend_type == "ollama":
            resp = httpx.get(url.removesuffix("/api") + "/api/tags", timeout=5)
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
        return f"🟢 运行中 (PID {p.pid})"
    return f"🔴 已停止 (退出码 {p.returncode})"


def _render_launch(models: list[str], current: str) -> str:
    """Render the full Launch tab as self-contained HTML+JS."""
    opts = "".join(
        f'<option value="{m}" {"selected" if m == current else ""}>{m}</option>'
        for m in (models or [current] if current else [])
    )
    if not opts:
        opts = '<option value="">— 请先刷新模型 —</option>'

    cards_html = ""
    for ag in AGENTS:
        aid = ag["id"]
        default_cmd = f"nexus launch {aid} --model '{current or 'select-a-model'}'"
        cards_html += f"""
<div class="nx-card" id="card-{aid}">
  <div class="nx-card-head">
    <div class="nx-icon" style="background:{ag['bg']};border:1px solid {ag['border']}">
      {ag['emoji']}
    </div>
    <div>
      <div class="nx-name">{ag['name']}</div>
      <div class="nx-desc">{ag['desc']}</div>
    </div>
  </div>
  <div class="nx-field-label">模型</div>
  <div class="nx-row">
    <select class="nx-select" id="sel-{aid}" onchange="updateCmd('{aid}')">
      {opts}
    </select>
  </div>
  <div class="nx-field-label" style="margin-top:12px">命令</div>
  <div class="nx-cmd-row">
    <code class="nx-cmd" id="cmd-{aid}">{default_cmd}</code>
    <button class="nx-copy-btn" onclick="copyCmd('{aid}')" title="复制">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
        <path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z"/>
        <path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"/>
      </svg>
    </button>
  </div>
  <div class="nx-install">
    Install: <span>{ag['install']}</span>
  </div>
</div>
"""

    return f"""
<style>
  .nx-launch-wrap {{
    padding: 8px 0;
    font-family: -apple-system, 'Inter', system-ui, sans-serif;
  }}
  .nx-section-title {{
    font-size: 11px;
    font-weight: 600;
    color: #484f58;
    text-transform: uppercase;
    letter-spacing: .08em;
    border-bottom: 1px solid #21262d;
    padding-bottom: 8px;
    margin-bottom: 20px;
  }}
  .nx-grid {{
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
    gap: 16px;
  }}
  .nx-card {{
    background: #0d1117;
    border: 1px solid #21262d;
    border-radius: 10px;
    padding: 18px 20px;
    transition: border-color .2s;
  }}
  .nx-card:hover {{ border-color: #30363d; }}
  .nx-card-head {{
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 16px;
  }}
  .nx-icon {{
    width: 42px; height: 42px;
    border-radius: 9px;
    display: flex; align-items: center; justify-content: center;
    font-size: 20px;
    flex-shrink: 0;
  }}
  .nx-name {{ font-size: 15px; font-weight: 700; color: #e6edf3; }}
  .nx-desc {{ font-size: 12px; color: #7d8590; margin-top: 1px; }}
  .nx-field-label {{ font-size: 11px; font-weight: 600; color: #7d8590; margin-bottom: 6px; text-transform: uppercase; letter-spacing: .06em; }}
  .nx-row {{ display: flex; gap: 8px; align-items: center; }}
  .nx-select {{
    flex: 1;
    background: #010409;
    color: #e6edf3;
    border: 1px solid #30363d;
    border-radius: 6px;
    padding: 7px 10px;
    font-size: 13px;
    outline: none;
    cursor: pointer;
    appearance: auto;
  }}
  .nx-select:focus {{ border-color: #58a6ff; box-shadow: 0 0 0 3px rgba(88,166,255,.1); }}
  .nx-cmd-row {{
    display: flex;
    align-items: center;
    gap: 8px;
    background: #010409;
    border: 1px solid #21262d;
    border-radius: 6px;
    padding: 8px 12px;
  }}
  .nx-cmd {{
    flex: 1;
    font-family: 'JetBrains Mono', 'Fira Code', 'Menlo', monospace;
    font-size: 12px;
    color: #79c0ff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }}
  .nx-copy-btn {{
    background: none;
    border: none;
    color: #7d8590;
    cursor: pointer;
    padding: 2px 4px;
    border-radius: 4px;
    transition: color .15s, background .15s;
    flex-shrink: 0;
    display: flex;
    align-items: center;
  }}
  .nx-copy-btn:hover {{ color: #e6edf3; background: #21262d; }}
  .nx-install {{
    font-size: 11px;
    color: #484f58;
    margin-top: 10px;
  }}
  .nx-install span {{ color: #7d8590; font-family: monospace; }}
</style>
<div class="nx-launch-wrap">
  <div class="nx-section-title">Agent Launchers</div>
  <div class="nx-grid">
    {cards_html}
  </div>
</div>
<script>
  function updateCmd(agentId) {{
    var sel = document.getElementById('sel-' + agentId);
    var model = sel ? sel.value : 'select-a-model';
    var cmd = document.getElementById('cmd-' + agentId);
    if (cmd) cmd.textContent = "nexus launch " + agentId + " --model '" + model + "'";
  }}
  function copyCmd(agentId) {{
    var cmd = document.getElementById('cmd-' + agentId);
    if (!cmd) return;
    navigator.clipboard.writeText(cmd.textContent).then(function() {{
      var btn = cmd.parentElement.querySelector('.nx-copy-btn');
      var orig = btn.innerHTML;
      btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" fill="#3fb950"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z"/></svg>';
      setTimeout(function() {{ btn.innerHTML = orig; }}, 1500);
    }});
  }}
</script>
"""


def create_ui(cfg: NexusConfig | None = None) -> gr.Blocks:
    cfg = cfg or NexusConfig.default()
    b = cfg.backend

    with gr.Blocks(title="Nexus", css=BASE_CSS) as demo:

        gr.HTML(NX_HEADER)

        with gr.Tabs():

            # ── Launch ────────────────────────────────────────────────────────
            with gr.Tab("🚀 Launch"):
                launch_html = gr.HTML(
                    value=_render_launch(
                        [b.llm_model] if b.llm_model else [],
                        b.llm_model or "",
                    )
                )
                with gr.Row():
                    launch_refresh = gr.Button("🔄 刷新模型列表", variant="secondary", scale=0)
                    launch_status  = gr.Textbox(label="", interactive=False, scale=1, container=False)

                def do_launch_refresh(btype, url, key, current):
                    models, msg = _fetch_models(btype, url, key)
                    return _render_launch(models, current or (models[0] if models else "")), msg

                # We need backend config — wire to config tab values
                _btype_s  = gr.State(b.type)
                _burl_s   = gr.State(b.base_url)
                _bkey_s   = gr.State(b.api_key)
                _bmodel_s = gr.State(b.llm_model)

                launch_refresh.click(
                    do_launch_refresh,
                    [_btype_s, _burl_s, _bkey_s, _bmodel_s],
                    [launch_html, launch_status],
                )

            # ── 后端配置 ──────────────────────────────────────────────────────
            with gr.Tab("⚙️ 后端"):
                gr.HTML('<div class="nx-section">LLM Backend</div>')
                with gr.Row():
                    t_btype = gr.Dropdown(BACKEND_TYPES, value=b.type, label="类型")
                    t_lurl  = gr.Textbox(value=b.base_url, label="地址")
                    t_lkey  = gr.Textbox(value=b.api_key, label="API Key", type="password")
                with gr.Row():
                    t_lmodel = gr.Dropdown(
                        choices=[b.llm_model] if b.llm_model else [],
                        value=b.llm_model or None,
                        label="LLM 模型", allow_custom_value=True, scale=3,
                    )
                    t_lfetch = gr.Button("🔄 获取", scale=1, min_width=80, variant="secondary")

                gr.HTML('<div class="nx-section" style="margin-top:16px">Embedding</div>')
                with gr.Row():
                    t_eurl  = gr.Textbox(value=b.embed_base_url or "", label="地址（留空共用 LLM 地址）")
                    t_ekey  = gr.Textbox(value=b.embed_api_key or "", label="Key", type="password")
                with gr.Row():
                    t_emodel = gr.Dropdown(
                        choices=[b.embed_model] if b.embed_model else [],
                        value=b.embed_model or None,
                        label="Embedding 模型", allow_custom_value=True, scale=3,
                    )
                    t_efetch = gr.Button("🔄 获取", scale=1, min_width=80, variant="secondary")

                with gr.Row():
                    t_edim    = gr.Number(value=b.embed_dim,        label="Embed Dim",  precision=0)
                    t_ebatch  = gr.Number(value=b.embed_batch_size, label="Batch Size", precision=0)
                    t_timeout = gr.Number(value=b.request_timeout,  label="超时(秒)",   precision=0)
                    t_retry   = gr.Number(value=b.max_retries,      label="最大重试",   precision=0)

                with gr.Row():
                    t_save = gr.Button("💾 保存配置", variant="primary")
                    t_test = gr.Button("🩺 测试连接", variant="secondary")
                t_bstatus = gr.Textbox(label="状态", interactive=False, lines=1)

                def fetch_llm(btype, url, key):
                    models, msg = _fetch_models(btype, url, key)
                    return gr.Dropdown(choices=models, value=models[0] if models else None), msg

                def fetch_embed(btype, eurl, ekey, lurl, lkey):
                    url = eurl.strip() or lurl
                    key = ekey.strip() or lkey
                    models, msg = _fetch_models(btype, url, key)
                    return gr.Dropdown(choices=models, value=models[0] if models else None), msg

                t_lfetch.click(fetch_llm, [t_btype, t_lurl, t_lkey], [t_lmodel, t_bstatus])
                t_efetch.click(fetch_embed, [t_btype, t_eurl, t_ekey, t_lurl, t_lkey], [t_emodel, t_bstatus])

                # Keep launch states in sync when backend changes
                t_btype.change(lambda x: x, t_btype, _btype_s)
                t_lurl.change(lambda x: x, t_lurl, _burl_s)
                t_lkey.change(lambda x: x, t_lkey, _bkey_s)
                t_lmodel.change(lambda x: x, t_lmodel, _bmodel_s)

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
                t_test.click(
                    lambda bt, u, k: _fetch_models(bt, u, k)[1],
                    [t_btype, t_lurl, t_lkey], t_bstatus,
                )

            # ── 索引 ──────────────────────────────────────────────────────────
            with gr.Tab("📚 索引"):
                gr.HTML('<div class="nx-section">Build Index</div>')
                with gr.Row():
                    i_root    = gr.Textbox(label="项目路径", placeholder="/path/to/project", scale=3)
                    i_project = gr.Textbox(label="项目名", value="default", scale=1)
                i_rebuild = gr.Checkbox(label="强制全量重建 (--rebuild)")
                with gr.Row():
                    i_btn  = gr.Button("▶ 开始索引", variant="primary")
                    i_stop = gr.Button("⏹ 停止", variant="stop")
                i_log = gr.Textbox(label="日志", lines=18, interactive=False)

                _iproc: list[subprocess.Popen | None] = [None]

                def run_index(root, project, rebuild):
                    if not root.strip():
                        yield "❌ 请填写项目路径"
                        return
                    args = [sys.executable, "-m", "nexus.cli", "index", root.strip(), "-p", project]
                    if rebuild:
                        args.append("--rebuild")
                    _iproc[0] = subprocess.Popen(
                        args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1,
                    )
                    log = ""
                    for line in iter(_iproc[0].stdout.readline, ""):
                        log += _strip(line)
                        yield log
                    _iproc[0].wait()
                    tail = "✅ 完成" if _iproc[0].returncode == 0 else f"❌ 退出码 {_iproc[0].returncode}"
                    yield log + f"\n{tail}"

                def stop_index():
                    if _iproc[0] and _iproc[0].poll() is None:
                        _iproc[0].terminate()
                        return "⏹ 已终止"
                    return "（当前没有运行中的索引）"

                idx_ev = i_btn.click(run_index, [i_root, i_project, i_rebuild], i_log)
                i_stop.click(stop_index, outputs=i_log, cancels=[idx_ev])

            # ── 查询 ──────────────────────────────────────────────────────────
            with gr.Tab("🔍 查询"):
                gr.HTML('<div class="nx-section">Semantic Search</div>')
                with gr.Row():
                    q_project = gr.Textbox(label="项目名", value="default", scale=1)
                    q_topk    = gr.Slider(1, 20, value=cfg.query.top_k, step=1, label="Top-K", scale=2)
                q_input = gr.Textbox(label="查询内容", placeholder="how does authentication work?", lines=2)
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
                    return _strip(r.stdout) + (f"\n\n[stderr]\n{r.stderr.strip()}" if r.stderr.strip() else "")

                q_btn.click(do_query, [q_input, q_project, q_topk], q_out)
                q_input.submit(do_query, [q_input, q_project, q_topk], q_out)

            # ── 服务 ──────────────────────────────────────────────────────────
            with gr.Tab("🖥 服务"):
                gr.HTML('<div class="nx-section">REST API</div>')
                with gr.Row():
                    s_api_host  = gr.Textbox(value=cfg.api.host, label="Host", scale=2)
                    s_api_port  = gr.Number(value=cfg.api.port,  label="端口", precision=0, scale=1)
                    s_api_start = gr.Button("▶ 启动", variant="primary", scale=1)
                    s_api_stop  = gr.Button("⏹ 停止", variant="stop",    scale=1)
                s_api_status = gr.Textbox(label="状态", interactive=False, lines=1)

                gr.HTML('<div class="nx-section" style="margin-top:16px">MCP Server</div>')
                with gr.Row():
                    s_mcp_t     = gr.Dropdown(["stdio", "http"], value=cfg.mcp.transport, label="传输协议", scale=1)
                    s_mcp_port  = gr.Number(value=cfg.mcp.http_port, label="端口 (HTTP)", precision=0, scale=1)
                    s_mcp_start = gr.Button("▶ 启动", variant="primary", scale=1)
                    s_mcp_stop  = gr.Button("⏹ 停止", variant="stop",    scale=1)
                s_mcp_status = gr.Textbox(label="状态", interactive=False, lines=1)

                gr.HTML('<div class="nx-section" style="margin-top:16px">生成 Agent 配置</div>')
                with gr.Row():
                    init_root = gr.Textbox(label="项目路径", placeholder="/path/to/project", scale=3)
                    init_btn  = gr.Button("⚙️ nexus init", variant="primary", scale=1)
                init_out = gr.Textbox(label="输出", interactive=False, lines=3)

                def _start(key: str, args: list[str]) -> str:
                    p = _procs.get(key)
                    if p and p.poll() is None:
                        return f"⚠️ 已在运行 (PID {p.pid})"
                    _procs[key] = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    return f"✅ 已启动 (PID {_procs[key].pid})"

                def _stop(key: str, label: str) -> str:
                    p = _procs.get(key)
                    if p and p.poll() is None:
                        p.terminate()
                        return f"⏹ 已停止 {label}"
                    return f"（{label} 未运行）"

                s_api_start.click(
                    lambda h, p: _start("api", [sys.executable, "-m", "nexus.cli", "serve",
                                                "--host", h, "--port", str(int(p))]),
                    [s_api_host, s_api_port], s_api_status,
                )
                s_api_stop.click(lambda: _stop("api", "REST API"), outputs=s_api_status)
                s_mcp_start.click(
                    lambda t, p: _start("mcp", [sys.executable, "-m", "nexus.cli", "mcp",
                                                "--transport", t]
                                        + (["--port", str(int(p))] if t == "http" else [])),
                    [s_mcp_t, s_mcp_port], s_mcp_status,
                )
                s_mcp_stop.click(lambda: _stop("mcp", "MCP"), outputs=s_mcp_status)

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
                gr.HTML('<div class="nx-section">System Status</div>')
                with gr.Row():
                    st_project = gr.Textbox(label="项目名", value="default", scale=2)
                    st_refresh = gr.Button("🔄 刷新", variant="secondary", scale=1)
                st_index = gr.Markdown()
                st_svc   = gr.Markdown()

                def refresh_status(project):
                    r = subprocess.run(
                        [sys.executable, "-m", "nexus.cli", "status", "-p", project],
                        capture_output=True, text=True,
                    )
                    idx = (f"```\n{_strip(r.stdout.strip())}\n```"
                           if r.stdout.strip() else f"❌ {r.stderr.strip()}")
                    svc = "\n".join([
                        "| 服务 | 状态 |", "|------|------|",
                        f"| REST API | {_proc_label('api')} |",
                        f"| MCP      | {_proc_label('mcp')} |",
                    ])
                    return idx, svc

                st_refresh.click(refresh_status, st_project, [st_index, st_svc])

    return demo


def launch(cfg: NexusConfig | None = None, **kwargs) -> None:
    demo = create_ui(cfg)
    demo.launch(**kwargs)
