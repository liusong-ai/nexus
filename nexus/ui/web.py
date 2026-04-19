"""Pure HTML/CSS/JS web UI — mounted at /ui on the FastAPI server."""

from __future__ import annotations

import asyncio
import re
import subprocess
import sys
from dataclasses import asdict
from pathlib import Path

import httpx
import yaml
from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse

from nexus.core.config import NexusConfig

_ANSI = re.compile(r"\x1b\[[0-9;]*[mGKHF]")
_procs: dict[str, subprocess.Popen] = {}


def _config_file() -> Path:
    for c in [Path("config/nexus.yaml"), Path("nexus.yaml"), Path.home() / ".nexus" / "nexus.yaml"]:
        if c.exists():
            return c
    return Path("config/nexus.yaml")


def _fetch_models(btype: str, url: str, key: str) -> tuple[list[str], str]:
    try:
        url = url.rstrip("/")
        if btype == "ollama":
            resp = httpx.get(url.removesuffix("/api") + "/api/tags", timeout=5)
            resp.raise_for_status()
            return [m["name"] for m in resp.json().get("models", [])], ""
        if not url.endswith("/v1"):
            url += "/v1"
        headers = {"Authorization": f"Bearer {key}"} if key else {}
        resp = httpx.get(f"{url}/models", headers=headers, timeout=5)
        resp.raise_for_status()
        return [m["id"] for m in resp.json().get("data", [])], ""
    except Exception as exc:
        return [], str(exc)


# ── HTML ──────────────────────────────────────────────────────────────────────

HTML = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Nexus</title>
<style>
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
:root{
  --bg:#0d1117;--surface:#161b22;--surface2:#21262d;
  --border:#30363d;--border-s:#21262d;
  --text:#e6edf3;--muted:#8b949e;--faint:#484f58;
  --blue:#58a6ff;--green:#3fb950;--red:#f85149;--purple:#a371f7;--orange:#f0883e;
}
body{font-family:-apple-system,'Segoe UI',system-ui,sans-serif;background:var(--bg);color:var(--text);display:flex;height:100vh;overflow:hidden;font-size:14px}

/* ── Sidebar ── */
.sidebar{width:216px;background:var(--surface);border-right:1px solid var(--border-s);display:flex;flex-direction:column;flex-shrink:0}
.logo{padding:18px 16px 14px;border-bottom:1px solid var(--border-s)}
.logo-name{font-size:19px;font-weight:800;background:linear-gradient(90deg,#58a6ff,#a371f7);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text}
.logo-sub{font-size:11px;color:var(--faint);margin-top:3px}
.nav{padding:8px}
.nav-item{display:flex;align-items:center;gap:9px;padding:7px 10px;border-radius:6px;cursor:pointer;color:var(--muted);font-size:13px;font-weight:500;transition:all .15s;user-select:none}
.nav-item:hover{background:var(--surface2);color:var(--text)}
.nav-item.active{background:rgba(88,166,255,.12);color:var(--blue)}
.nav-icon{font-size:14px;width:18px;text-align:center}

/* ── Main ── */
.main{flex:1;overflow-y:auto;background:var(--bg)}
.section{display:none;padding:28px 32px;max-width:960px}
.section.active{display:block}
.sec-head{margin-bottom:24px}
.sec-title{font-size:20px;font-weight:700}
.sec-desc{font-size:13px;color:var(--muted);margin-top:4px}

/* ── Agent cards ── */
.card-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px}
.agent-card{background:var(--surface);border:1px solid var(--border-s);border-radius:10px;padding:18px 20px;transition:border-color .2s}
.agent-card:hover{border-color:var(--border)}
.agent-head{display:flex;align-items:center;gap:12px;margin-bottom:14px}
.agent-icon{width:42px;height:42px;border-radius:9px;display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0}
.agent-name{font-size:15px;font-weight:700}
.agent-desc{font-size:12px;color:var(--muted);margin-top:2px}
.field-lbl{font-size:11px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:5px}
.cmd-row{display:flex;align-items:center;gap:8px;background:#010409;border:1px solid var(--border-s);border-radius:6px;padding:8px 12px;margin-top:10px}
.cmd-text{flex:1;font-family:'JetBrains Mono','SF Mono',monospace;font-size:12px;color:#79c0ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.copy-btn{background:none;border:none;color:var(--faint);cursor:pointer;padding:3px 4px;border-radius:4px;transition:color .15s,background .15s;display:flex;align-items:center;flex-shrink:0}
.copy-btn:hover{color:var(--text);background:var(--surface2)}
.install{font-size:11px;color:var(--faint);margin-top:8px}
.install code{color:var(--muted);font-family:monospace}

/* ── Form ── */
.form-sec{margin-bottom:26px}
.form-sec-title{font-size:11px;font-weight:600;color:var(--faint);text-transform:uppercase;letter-spacing:.08em;padding-bottom:8px;border-bottom:1px solid var(--border-s);margin-bottom:14px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px}
.grid4{display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:12px}
.field{margin-bottom:12px}
label.lbl{display:block;font-size:11px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:5px}
select,input[type=text],input[type=password],input[type=number]{width:100%;height:34px;background:#010409;color:var(--text);border:1px solid var(--border);border-radius:6px;padding:0 10px;font-size:13px;outline:none;transition:border-color .15s,box-shadow .15s;-webkit-appearance:none;appearance:none;line-height:34px}
select{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%238b949e' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 10px center;padding-right:30px}
select:focus,input:focus{border-color:var(--blue);box-shadow:0 0 0 3px rgba(88,166,255,.1)}
.field-row{display:flex;gap:8px;align-items:flex-end;margin-bottom:12px}
.field-row .field{flex:1;margin-bottom:0}
.field-row .btn{margin-bottom:0;flex-shrink:0}

/* ── Buttons ── */
.btn{height:34px;padding:0 14px;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer;border:1px solid;transition:all .15s;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.btn-primary{background:#1a7f37;border-color:#2ea043;color:#fff}
.btn-primary:hover{background:#2ea043}
.btn-secondary{background:var(--surface2);border-color:var(--border);color:var(--muted)}
.btn-secondary:hover{color:var(--text);border-color:var(--muted)}
.btn-danger{background:transparent;border-color:var(--red);color:var(--red)}
.btn-danger:hover{background:rgba(248,81,73,.1)}
.btn-sm{height:28px;padding:0 10px;font-size:12px}
.btn:disabled{opacity:.45;cursor:not-allowed}

/* ── Badges ── */
.badge{display:inline-flex;align-items:center;gap:5px;font-size:12px;padding:3px 8px;border-radius:20px;font-weight:500}
.badge-green{background:rgba(63,185,80,.15);color:var(--green)}
.badge-gray{background:var(--surface2);color:var(--muted)}
.badge-red{background:rgba(248,81,73,.15);color:var(--red)}

/* ── Log box ── */
.log-box{background:#010409;border:1px solid var(--border-s);border-radius:6px;padding:12px 14px;font-family:'JetBrains Mono',monospace;font-size:12px;color:#7ee787;min-height:200px;max-height:380px;overflow-y:auto;white-space:pre-wrap;word-break:break-all;line-height:1.6}

/* ── Service row ── */
.svc-row{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;background:var(--surface);border:1px solid var(--border-s);border-radius:8px;margin-bottom:10px;gap:12px}
.svc-info{min-width:120px}
.svc-name{font-size:14px;font-weight:600}
.svc-url{font-size:11px;color:var(--muted);margin-top:2px;font-family:monospace}
.svc-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}

/* ── Stat grid ── */
.stat-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin-bottom:24px}
.stat-card{background:var(--surface);border:1px solid var(--border-s);border-radius:8px;padding:14px 16px}
.stat-lbl{font-size:11px;color:var(--faint);text-transform:uppercase;letter-spacing:.06em}
.stat-val{font-size:24px;font-weight:700;color:var(--blue);margin-top:4px}

/* ── Toast ── */
.toast{position:fixed;bottom:20px;right:20px;background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:10px 16px;font-size:13px;opacity:0;transform:translateY(6px);transition:all .2s;pointer-events:none;z-index:9999}
.toast.show{opacity:1;transform:translateY(0)}
.toast.ok{border-color:var(--green);color:var(--green)}
.toast.err{border-color:var(--red);color:var(--red)}

/* ── Skills ── */
.skill-cat{margin-bottom:28px}
.skill-cat-title{font-size:11px;font-weight:700;color:var(--faint);text-transform:uppercase;letter-spacing:.1em;padding-bottom:8px;border-bottom:1px solid var(--border-s);margin-bottom:10px;display:flex;align-items:center;justify-content:space-between}
.skill-list{display:flex;flex-direction:column;gap:6px}
.skill-row{display:flex;align-items:center;gap:10px;padding:10px 14px;background:var(--surface);border:1px solid var(--border-s);border-radius:8px;cursor:pointer;transition:border-color .15s}
.skill-row:hover{border-color:var(--border)}
.skill-row.active{border-color:var(--blue);background:rgba(88,166,255,.05)}
.skill-meta{flex:1;min-width:0}
.skill-name{font-size:13px;font-weight:600;color:var(--text)}
.skill-desc{font-size:12px;color:var(--muted);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.skill-persona{font-size:11px;padding:2px 7px;border-radius:10px;background:var(--surface2);color:var(--muted);flex-shrink:0}
.skill-tags{display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap}
.skill-tag{font-size:10px;padding:1px 6px;border-radius:8px;background:rgba(88,166,255,.1);color:var(--blue)}
.skill-editor{background:var(--surface);border:1px solid var(--border-s);border-radius:10px;padding:20px;margin-top:16px}
.skill-editor-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;gap:10px}
.skill-editor-title{font-size:15px;font-weight:700}
.skill-editor-slug{font-size:12px;color:var(--muted);font-family:monospace}
textarea.skill-body{width:100%;min-height:380px;background:#010409;color:#e6edf3;border:1px solid var(--border);border-radius:6px;padding:12px 14px;font-family:'JetBrains Mono','SF Mono',monospace;font-size:12px;line-height:1.7;resize:vertical;outline:none;transition:border-color .15s}
textarea.skill-body:focus{border-color:var(--blue);box-shadow:0 0 0 3px rgba(88,166,255,.1)}
.new-skill-form{background:var(--surface);border:1px solid var(--border-s);border-radius:10px;padding:18px;margin-bottom:20px}

hr{border:none;border-top:1px solid var(--border-s);margin:20px 0}
::-webkit-scrollbar{width:5px;height:5px}
::-webkit-scrollbar-track{background:transparent}
::-webkit-scrollbar-thumb{background:var(--border);border-radius:3px}
</style>
</head>
<body>

<aside class="sidebar">
  <div class="logo">
    <div class="logo-name" style="display:flex;align-items:center;gap:6px"><svg viewBox="0 0 16 16" width="16" height="16" fill="url(#lg)" style="flex-shrink:0"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#58a6ff"/><stop offset="100%" stop-color="#a371f7"/></linearGradient></defs><path d="M9.504.43a1.516 1.516 0 0 1 2.437 1.713L10.415 5.5h2.123c1.57 0 2.454 1.764 1.514 3.033L6.835 15.502a1.516 1.516 0 0 1-2.738-1.22l1.09-3.853H3.01c-1.55 0-2.437-1.737-1.534-2.998L9.504.43Z"/></svg>Nexus</div>
    <div class="logo-sub">Local AI Infrastructure</div>
  </div>
  <nav class="nav">
    <div class="nav-item active" data-sec="launch"   onclick="nav('launch')">  <span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M9.504.43a1.516 1.516 0 0 1 2.437 1.713L10.415 5.5h2.123c1.57 0 2.454 1.764 1.514 3.033L6.835 15.502a1.516 1.516 0 0 1-2.738-1.22l1.09-3.853H3.01c-1.55 0-2.437-1.737-1.534-2.998L9.504.43Z"/></svg></span> Launch</div>
    <div class="nav-item"        data-sec="backend"  onclick="nav('backend')"> <span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M8 0a8.2 8.2 0 0 1 .701.031C9.444.095 9.99.645 9.99 1.31v.532c0 .487.354.877.803.952.372.061.739.142 1.099.241.494.134.862.55.862 1.073v.532c0 .57-.368.997-.846 1.087a6.5 6.5 0 0 0-2.23 1.137c-.423.322-.523.928-.174 1.327l.376.421a1.148 1.148 0 0 1-.083 1.592l-.376.376a1.148 1.148 0 0 1-1.592-.083l-.421-.376c-.399-.35-1.005-.25-1.327.174a6.5 6.5 0 0 0-1.137 2.23c-.09.478-.518.846-1.087.846h-.532c-.523 0-.939-.368-1.073-.862a8.88 8.88 0 0 1-.241-1.099c-.075-.449-.465-.803-.952-.803H1.31c-.665 0-1.215-.546-1.279-1.29A8.2 8.2 0 0 1 0 8a8.2 8.2 0 0 1 .031-.701C.095 6.556.645 6.01 1.31 6.01h.532c.487 0 .877-.354.952-.803.061-.372.142-.739.241-1.099.134-.494.55-.862 1.073-.862h.532c.57 0 .997.368 1.087.846a6.5 6.5 0 0 0 1.137 2.23c.322.423.928.523 1.327.174l.421-.376a1.148 1.148 0 0 1 1.592.083l.376.376a1.148 1.148 0 0 1-.083 1.592l-.376.421c-.35.399-.25 1.005.174 1.327a6.5 6.5 0 0 0 2.23 1.137c.478.09.846.518.846 1.087v.532c0 .523-.368.939-.862 1.073a8.88 8.88 0 0 1-1.099.241c-.449.075-.803.465-.803.952v.532c0 .665-.546 1.215-1.29 1.279A8.2 8.2 0 0 1 8 16a8.2 8.2 0 0 1-.701-.031C6.556 15.905 6.01 15.355 6.01 14.69v-.532c0-.487-.354-.877-.803-.952a8.88 8.88 0 0 1-1.099-.241c-.494-.134-.862-.55-.862-1.073v-.532c0-.57.368-.997.846-1.087a6.5 6.5 0 0 0 2.23-1.137c.423-.322.523-.928.174-1.327l-.376-.421a1.148 1.148 0 0 1 .083-1.592l.376-.376a1.148 1.148 0 0 1 1.592.083l.421.376c.399.35 1.005.25 1.327-.174a6.5 6.5 0 0 0 1.137-2.23c.09-.478.518-.846 1.087-.846h.532c.523 0 .939.368 1.073.862.099.36.18.727.241 1.099.075.449.465.803.952.803h.532c.665 0 1.215.546 1.279 1.29.02.23.031.463.031.701a8.2 8.2 0 0 1-.031.701c-.064.744-.614 1.29-1.279 1.29h-.532c-.487 0-.877.354-.952.803a8.88 8.88 0 0 1-.241 1.099c-.134.494-.55.862-1.073.862h-.532c-.57 0-.997-.368-1.087-.846a6.5 6.5 0 0 0-1.137-2.23c-.322-.423-.928-.523-1.327-.174l-.421.376a1.148 1.148 0 0 1-1.592-.083l-.376-.376a1.148 1.148 0 0 1 .083-1.592l.376-.421c.35-.399.25-1.005-.174-1.327a6.5 6.5 0 0 0-2.23-1.137C1.368 9.997 1 9.57 1 9v-.532c0-.523.368-.939.862-1.073.36-.099.727-.18 1.099-.241.449-.075.803-.465.803-.952V1.31c0-.665.546-1.215 1.29-1.279C5.8.031 5.9.031 6 .031a8 8 0 0 1 2 0ZM8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z"/></svg></span> 后端配置</div>
    <div class="nav-item"        data-sec="index"    onclick="nav('index')">   <span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M1 2.5A1.5 1.5 0 0 1 2.5 1h3A1.5 1.5 0 0 1 7 2.5v3A1.5 1.5 0 0 1 5.5 7h-3A1.5 1.5 0 0 1 1 5.5Zm8 0A1.5 1.5 0 0 1 10.5 1h3A1.5 1.5 0 0 1 15 2.5v3A1.5 1.5 0 0 1 13.5 7h-3A1.5 1.5 0 0 1 9 5.5Zm-8 8A1.5 1.5 0 0 1 2.5 9h3A1.5 1.5 0 0 1 7 10.5v3A1.5 1.5 0 0 1 5.5 15h-3A1.5 1.5 0 0 1 1 13.5Zm8 0A1.5 1.5 0 0 1 10.5 9h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 9 13.5Z"/></svg></span> 索引</div>
    <div class="nav-item"        data-sec="services" onclick="nav('services')"><span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M1.5 2A1.5 1.5 0 0 0 0 3.5v2A1.5 1.5 0 0 0 1.5 7h13A1.5 1.5 0 0 0 16 5.5v-2A1.5 1.5 0 0 0 14.5 2ZM1.5 9A1.5 1.5 0 0 0 0 10.5v2A1.5 1.5 0 0 0 1.5 14h13a1.5 1.5 0 0 0 1.5-1.5v-2A1.5 1.5 0 0 0 14.5 9ZM3 4.5a.5.5 0 1 1 0 1 .5.5 0 0 1 0-1Zm0 6a.5.5 0 1 1 0 1 .5.5 0 0 1 0-1Z"/></svg></span> 服务</div>
    <div class="nav-item"        data-sec="skills"   onclick="nav('skills')">  <span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M0 1.75A.75.75 0 0 1 .75 1h4.253c1.227 0 2.317.59 3 1.501A3.743 3.743 0 0 1 11.006 1h4.245a.75.75 0 0 1 .75.75v10.5a.75.75 0 0 1-.75.75h-4.507a2.25 2.25 0 0 0-1.591.659l-.622.621a.75.75 0 0 1-1.06 0l-.622-.621A2.25 2.25 0 0 0 5.258 13H.75a.75.75 0 0 1-.75-.75Zm7.251 10.324.004-5.073-.002-2.253A2.25 2.25 0 0 0 5.003 2.5H1.5v9h3.757a3.75 3.75 0 0 1 1.994.574ZM8.755 4.75l-.004 7.322a3.752 3.752 0 0 1 1.992-.572H14.5v-9h-3.495a2.25 2.25 0 0 0-2.25 2.25Z"/></svg></span> Skills</div>
    <div class="nav-item"        data-sec="status"   onclick="nav('status')">  <span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M1 11a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1Zm5-4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1Zm5-5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1Z"/></svg></span> 状态</div>
  </nav>
</aside>

<main class="main">

<!-- ── Launch ─────────────────────────────────────────── -->
<section class="section active" id="sec-launch">
  <div class="sec-head">
    <div class="sec-title">Launch</div>
    <div class="sec-desc">复制命令，在终端运行即可启动 Agent。</div>
  </div>
  <div class="card-grid" id="launch-grid"></div>
  <div style="margin-top:14px;display:flex;align-items:center;gap:12px">
    <button class="btn btn-secondary btn-sm" onclick="refreshModels()"><svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7.001 7.001 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.501 5.501 0 0 0 8 2.5ZM1.705 8.005a.75.75 0 0 1 .834.656A5.501 5.501 0 0 0 13.5 8.25c.001-.641-.107-1.26-.31-1.851a.75.75 0 1 1 1.421-.488A7 7 0 0 1 1.66 8.84a.75.75 0 0 1-.656-.834Z"/></svg> 刷新模型列表</button>
    <span id="launch-status" style="font-size:12px;color:var(--muted)"></span>
  </div>
</section>

<!-- ── Backend ────────────────────────────────────────── -->
<section class="section" id="sec-backend">
  <div class="sec-head">
    <div class="sec-title">后端配置</div>
    <div class="sec-desc">配置 LLM 与 Embedding 后端连接参数。</div>
  </div>

  <div class="form-sec">
    <div class="form-sec-title">LLM Backend</div>
    <div class="grid3" style="margin-bottom:12px">
      <div class="field">
        <label class="lbl">后端类型</label>
        <select id="cfg-btype">
          <option value="lmstudio">LM Studio</option>
          <option value="ollama">Ollama</option>
          <option value="mlx">MLX</option>
          <option value="openai_compat">OpenAI Compatible</option>
        </select>
      </div>
      <div class="field">
        <label class="lbl">服务地址</label>
        <input type="text" id="cfg-url" placeholder="http://localhost:1234/v1">
      </div>
      <div class="field">
        <label class="lbl">API Key</label>
        <input type="password" id="cfg-key" placeholder="本地可留空">
      </div>
    </div>
    <div class="field-row">
      <div class="field">
        <label class="lbl">LLM 模型</label>
        <select id="cfg-lmodel" style="width:100%"><option value="">— 点击获取 —</option></select>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="fetchLLMModels()" style="flex-shrink:0;align-self:flex-end;margin-bottom:1px"><svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7.001 7.001 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.501 5.501 0 0 0 8 2.5ZM1.705 8.005a.75.75 0 0 1 .834.656A5.501 5.501 0 0 0 13.5 8.25c.001-.641-.107-1.26-.31-1.851a.75.75 0 1 1 1.421-.488A7 7 0 0 1 1.66 8.84a.75.75 0 0 1-.656-.834Z"/></svg> 获取</button>
    </div>
  </div>

  <div class="form-sec">
    <div class="form-sec-title">Embedding</div>
    <div class="grid2" style="margin-bottom:12px">
      <div class="field">
        <label class="lbl">地址（留空同 LLM）</label>
        <input type="text" id="cfg-eurl" placeholder="http://localhost:1234/v1">
      </div>
      <div class="field">
        <label class="lbl">Key</label>
        <input type="password" id="cfg-ekey">
      </div>
    </div>
    <div class="field-row">
      <div class="field">
        <label class="lbl">Embedding 模型</label>
        <select id="cfg-emodel" style="width:100%"><option value="">— 点击获取 —</option></select>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="fetchEmbedModels()" style="flex-shrink:0;align-self:flex-end;margin-bottom:1px"><svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7.001 7.001 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.501 5.501 0 0 0 8 2.5ZM1.705 8.005a.75.75 0 0 1 .834.656A5.501 5.501 0 0 0 13.5 8.25c.001-.641-.107-1.26-.31-1.851a.75.75 0 1 1 1.421-.488A7 7 0 0 1 1.66 8.84a.75.75 0 0 1-.656-.834Z"/></svg> 获取</button>
    </div>
  </div>

  <div class="form-sec">
    <div class="form-sec-title">高级参数</div>
    <div class="grid4">
      <div class="field"><label class="lbl">Embed Dim</label>   <input type="number" id="cfg-edim"    value="768"></div>
      <div class="field"><label class="lbl">Batch Size</label>  <input type="number" id="cfg-ebatch"  value="32"></div>
      <div class="field"><label class="lbl">超时 (秒)</label>   <input type="number" id="cfg-timeout" value="120"></div>
      <div class="field"><label class="lbl">最大重试</label>    <input type="number" id="cfg-retry"   value="3"></div>
    </div>
  </div>

  <div style="display:flex;gap:10px;align-items:center">
    <button class="btn btn-primary"    onclick="saveConfig()"><svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M2.75 14A1.75 1.75 0 0 1 1 12.25v-8.5C1 2.784 1.784 2 2.75 2h8.5c.966 0 1.75.784 1.75 1.75v1.5a.75.75 0 0 1-1.5 0v-1.5a.25.25 0 0 0-.25-.25h-8.5a.25.25 0 0 0-.25.25v8.5c0 .138.112.25.25.25h.75v-3.25A1.75 1.75 0 0 1 5 9h6a1.75 1.75 0 0 1 1.75 1.75v3.25h.5a.25.25 0 0 0 .25-.25v-5.5a.75.75 0 0 1 1.5 0v5.5A1.75 1.75 0 0 1 13.25 15h-10.5A1.75 1.75 0 0 1 1 13.25v-1a.75.75 0 0 1 1.5 0v1c0 .138.112.25.25.25Zm3.5 0v-3.25a.25.25 0 0 1 .25-.25h6a.25.25 0 0 1 .25.25V14Z"/></svg> 保存配置</button>
    <button class="btn btn-secondary"  onclick="testConn()"><svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm4.879-2.773 4.264 2.559a.25.25 0 0 1 0 .428l-4.264 2.559A.25.25 0 0 1 6 10.559V5.442a.25.25 0 0 1 .379-.215Z"/></svg> 测试连接</button>
    <span id="cfg-status" style="font-size:13px;color:var(--muted)"></span>
  </div>
</section>

<!-- ── Index ──────────────────────────────────────────── -->
<section class="section" id="sec-index">
  <div class="sec-head">
    <div class="sec-title">索引</div>
    <div class="sec-desc">为代码库建立向量索引，支持 RAG 语义搜索。</div>
  </div>
  <div class="grid2" style="margin-bottom:12px">
    <div class="field"><label class="lbl">项目路径</label><input type="text" id="idx-root" placeholder="/path/to/project"></div>
    <div class="field"><label class="lbl">项目名称</label><input type="text" id="idx-project" value="default"></div>
  </div>
  <div style="margin-bottom:14px">
    <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;color:var(--muted)">
      <input type="checkbox" id="idx-rebuild"> 强制全量重建 (--rebuild)
    </label>
  </div>
  <div style="display:flex;gap:8px;margin-bottom:14px">
    <button class="btn btn-primary" id="idx-btn-start" onclick="startIndex()"><svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm4.879-2.773 4.264 2.559a.25.25 0 0 1 0 .428l-4.264 2.559A.25.25 0 0 1 6 10.559V5.442a.25.25 0 0 1 .379-.215Z"/></svg> 开始索引</button>
    <button class="btn btn-danger"  id="idx-btn-stop"  onclick="stopIndex()" disabled><svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm5-3.25v6.5a.75.75 0 0 1-1.5 0v-6.5a.75.75 0 0 1 1.5 0Zm3 0v6.5a.75.75 0 0 1-1.5 0v-6.5a.75.75 0 0 1 1.5 0Z"/></svg> 停止</button>
  </div>
  <div id="idx-log" class="log-box">等待开始…</div>
</section>

<!-- ── Services ───────────────────────────────────────── -->
<section class="section" id="sec-services">
  <div class="sec-head">
    <div class="sec-title">服务</div>
    <div class="sec-desc">管理 Nexus REST API 与 MCP 服务器。</div>
  </div>

  <div class="svc-row">
    <div class="svc-info">
      <div class="svc-name">REST API</div>
      <div class="svc-url" id="svc-api-url">http://127.0.0.1:8000</div>
    </div>
    <div class="svc-actions">
      <span id="svc-api-badge" class="badge badge-gray">未启动</span>
      <input type="text"   id="svc-api-host" value="127.0.0.1" style="width:120px">
      <input type="number" id="svc-api-port" value="8000"      style="width:72px">
      <button class="btn btn-primary btn-sm" onclick="startSvc('api')"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm4.879-2.773 4.264 2.559a.25.25 0 0 1 0 .428l-4.264 2.559A.25.25 0 0 1 6 10.559V5.442a.25.25 0 0 1 .379-.215Z"/></svg> 启动</button>
      <button class="btn btn-danger  btn-sm" onclick="stopSvc('api')"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm5-3.25v6.5a.75.75 0 0 1-1.5 0v-6.5a.75.75 0 0 1 1.5 0Zm3 0v6.5a.75.75 0 0 1-1.5 0v-6.5a.75.75 0 0 1 1.5 0Z"/></svg> 停止</button>
    </div>
  </div>

  <div class="svc-row">
    <div class="svc-info">
      <div class="svc-name">MCP Server</div>
      <div class="svc-url" id="svc-mcp-url">http://127.0.0.1:8080/mcp</div>
    </div>
    <div class="svc-actions">
      <span id="svc-mcp-badge" class="badge badge-gray">未启动</span>
      <select id="svc-mcp-t" style="width:90px" onchange="onMcpTransport()">
        <option value="http">http</option>
        <option value="stdio">stdio</option>
      </select>
      <input type="number" id="svc-mcp-port" value="8080" style="width:72px" oninput="onMcpTransport()">
      <button class="btn btn-primary btn-sm" id="svc-mcp-start" onclick="startSvc('mcp')"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm4.879-2.773 4.264 2.559a.25.25 0 0 1 0 .428l-4.264 2.559A.25.25 0 0 1 6 10.559V5.442a.25.25 0 0 1 .379-.215Z"/></svg> 启动</button>
      <button class="btn btn-danger  btn-sm" onclick="stopSvc('mcp')"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm5-3.25v6.5a.75.75 0 0 1-1.5 0v-6.5a.75.75 0 0 1 1.5 0Zm3 0v6.5a.75.75 0 0 1-1.5 0v-6.5a.75.75 0 0 1 1.5 0Z"/></svg> 停止</button>
    </div>
  </div>

  <hr>
  <div class="form-sec-title">生成 Agent 配置文件</div>
  <p style="font-size:13px;color:var(--muted);margin-bottom:12px">
    生成 <code style="color:var(--blue)">.claude/mcp.json</code>、
    <code style="color:var(--blue)">.continue/config.json</code>、
    <code style="color:var(--blue)">.cursor/mcp.json</code>
  </p>
  <div class="field-row" style="max-width:520px">
    <div class="field"><input type="text" id="init-root" placeholder="/path/to/project"></div>
    <button class="btn btn-secondary" onclick="runInit()" style="flex-shrink:0"><svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M9.504.43a1.516 1.516 0 0 1 2.437 1.713L10.415 5.5h2.123c1.57 0 2.454 1.764 1.514 3.033L6.835 15.502a1.516 1.516 0 0 1-2.738-1.22l1.09-3.853H3.01c-1.55 0-2.437-1.737-1.534-2.998L9.504.43Z"/></svg> nexus init</button>
  </div>
  <div id="init-out" style="font-size:13px;color:var(--muted);margin-top:8px;line-height:1.8"></div>
</section>

<!-- ── Skills ─────────────────────────────────────────── -->
<section class="section" id="sec-skills">
  <div class="sec-head">
    <div class="sec-title">Skills</div>
    <div class="sec-desc">查看、编辑和创建 Persona 驱动的 Skill 模板。</div>
  </div>

  <!-- New skill form -->
  <div class="new-skill-form" id="new-skill-form" style="display:none">
    <div class="form-sec-title" style="margin-bottom:12px">新建 Skill</div>
    <div class="grid4" style="margin-bottom:10px">
      <div class="field"><label class="lbl">名称</label><input type="text" id="ns-name" placeholder="my-skill"></div>
      <div class="field"><label class="lbl">分类</label><input type="text" id="ns-cat" placeholder="engineering"></div>
      <div class="field"><label class="lbl">Persona</label>
        <select id="ns-persona">
          <option value="">— 无 —</option>
          <option value="engineer">engineer</option>
          <option value="architect">architect</option>
          <option value="product">product</option>
          <option value="qa">qa</option>
        </select>
      </div>
      <div class="field"><label class="lbl">描述</label><input type="text" id="ns-desc" placeholder="简短描述"></div>
    </div>
    <div style="display:flex;gap:8px">
      <button class="btn btn-primary btn-sm" onclick="createSkill()"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z"/></svg> 创建</button>
      <button class="btn btn-secondary btn-sm" onclick="document.getElementById('new-skill-form').style.display='none'">取消</button>
    </div>
  </div>

  <!-- Toolbar -->
  <div style="display:flex;gap:8px;align-items:center;margin-bottom:16px;flex-wrap:wrap">
    <button class="btn btn-primary btn-sm" onclick="toggleNewSkillForm()"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z"/></svg> 新建 Skill</button>
    <button class="btn btn-secondary btn-sm" onclick="loadSkills()"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7.001 7.001 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.501 5.501 0 0 0 8 2.5ZM1.705 8.005a.75.75 0 0 1 .834.656A5.501 5.501 0 0 0 13.5 8.25c.001-.641-.107-1.26-.31-1.851a.75.75 0 1 1 1.421-.488A7 7 0 0 1 1.66 8.84a.75.75 0 0 1-.656-.834Z"/></svg> 刷新</button>
    <input type="text" id="skill-filter" placeholder="搜索 skill…" style="width:200px" oninput="filterSkills(this.value)">
    <span id="skills-count" style="font-size:12px;color:var(--muted)"></span>
  </div>

  <div style="display:flex;gap:16px;align-items:flex-start">
    <!-- Left: skill list -->
    <div style="flex:1;min-width:0" id="skills-list-col">
      <div id="skills-list">
        <p style="color:var(--muted);font-size:13px">加载中…</p>
      </div>
    </div>
    <!-- Right: editor -->
    <div style="width:480px;flex-shrink:0" id="skill-editor-col" style="display:none">
      <div class="skill-editor" id="skill-editor" style="display:none">
        <div class="skill-editor-head">
          <div>
            <div class="skill-editor-title" id="ed-title">—</div>
            <div class="skill-editor-slug" id="ed-slug">—</div>
          </div>
          <div style="display:flex;gap:6px">
            <button class="btn btn-primary btn-sm" onclick="saveSkill()"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M2.75 14A1.75 1.75 0 0 1 1 12.25v-8.5C1 2.784 1.784 2 2.75 2h8.5c.966 0 1.75.784 1.75 1.75v1.5a.75.75 0 0 1-1.5 0v-1.5a.25.25 0 0 0-.25-.25h-8.5a.25.25 0 0 0-.25.25v8.5c0 .138.112.25.25.25h.75v-3.25A1.75 1.75 0 0 1 5 9h6a1.75 1.75 0 0 1 1.75 1.75v3.25h.5a.25.25 0 0 0 .25-.25v-5.5a.75.75 0 0 1 1.5 0v5.5A1.75 1.75 0 0 1 13.25 15h-10.5A1.75 1.75 0 0 1 1 13.25v-1a.75.75 0 0 1 1.5 0v1c0 .138.112.25.25.25Zm3.5 0v-3.25a.25.25 0 0 1 .25-.25h6a.25.25 0 0 1 .25.25V14Z"/></svg> 保存</button>
            <button class="btn btn-secondary btn-sm" onclick="closeEditor()"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734L9.06 8l3.22 3.22a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215L8 9.06l-3.22 3.22a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"/></svg></button>
          </div>
        </div>
        <div style="margin-bottom:10px;display:flex;gap:8px;font-size:12px;color:var(--muted)">
          <span id="ed-persona-badge" class="skill-persona"></span>
          <span id="ed-tags-row" class="skill-tags"></span>
        </div>
        <textarea class="skill-body" id="ed-body" spellcheck="false"></textarea>
        <div id="ed-save-status" style="font-size:12px;color:var(--muted);margin-top:6px;text-align:right"></div>
      </div>
    </div>
  </div>
</section>

<!-- ── Status ─────────────────────────────────────────── -->
<section class="section" id="sec-status">
  <div class="sec-head">
    <div class="sec-title">状态</div>
    <div class="sec-desc">索引统计与服务健康检查。</div>
  </div>
  <div style="display:flex;gap:10px;align-items:center;margin-bottom:20px">
    <input type="text" id="st-project" value="default" style="width:180px">
    <button class="btn btn-secondary" onclick="loadStatus()"><svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7.001 7.001 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.501 5.501 0 0 0 8 2.5ZM1.705 8.005a.75.75 0 0 1 .834.656A5.501 5.501 0 0 0 13.5 8.25c.001-.641-.107-1.26-.31-1.851a.75.75 0 1 1 1.421-.488A7 7 0 0 1 1.66 8.84a.75.75 0 0 1-.656-.834Z"/></svg> 刷新</button>
  </div>
  <div class="stat-grid" id="stat-grid"></div>
  <div class="form-sec-title">服务进程</div>
  <div id="svc-tbl"></div>
</section>

</main>

<div class="toast" id="toast"></div>

<script>
const AGENTS = [
  {id:'claude',   name:'Claude',   desc:"Anthropic's coding tool with subagents",  icon:'https://avatars.githubusercontent.com/u/76263028?s=48', bg:'rgba(255,107,53,.12)', border:'rgba(255,107,53,.3)', install:'npm install -g @anthropic-ai/claude-code'},
  {id:'codex',    name:'Codex',    desc:"OpenAI's open-source coding agent",        icon:'https://avatars.githubusercontent.com/u/14957082?s=48', bg:'rgba(16,163,127,.12)', border:'rgba(16,163,127,.3)', install:'npm install -g @openai/codex'},
  {id:'opencode', name:'OpenCode', desc:"SST's terminal coding agent",              icon:'https://opencode.ai/favicon.ico',  bg:'rgba(99,102,241,.12)', border:'rgba(99,102,241,.3)', install:'npm install -g opencode-ai'},
]

let _models = []
let _idxSrc = null

// ── Navigation ──────────────────────────────────────────────────────────────
function nav(id) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'))
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'))
  document.getElementById('sec-' + id).classList.add('active')
  document.querySelector(`[data-sec="${id}"]`).classList.add('active')
}

// ── Toast ───────────────────────────────────────────────────────────────────
function toast(msg, type='ok') {
  const t = document.getElementById('toast')
  t.textContent = msg; t.className = `toast show ${type}`
  setTimeout(() => t.classList.remove('show'), 2600)
}

// ── Launch ──────────────────────────────────────────────────────────────────
function renderCards(models) {
  _models = models
  const opts = models.length
    ? '<option value="">— 不指定模型 —</option>' + models.map(m => `<option value="${X(m)}">${X(m)}</option>`).join('')
    : '<option value="">— 刷新后选择模型 —</option>'

  document.getElementById('launch-grid').innerHTML = AGENTS.map(ag => `
  <div class="agent-card">
    <div class="agent-head">
      <div class="agent-icon" style="background:${ag.bg};border:1px solid ${ag.border}"><img src="${ag.icon}" width="28" height="28" style="border-radius:6px;display:block" onerror="this.outerHTML='<span style=&quot;font-size:16px;font-weight:700;color:#fff&quot;>${ag.name[0]}</span>'"></div>
      <div><div class="agent-name">${ag.name}</div><div class="agent-desc">${ag.desc}</div></div>
    </div>
    <div class="field-lbl">模型</div>
    <select id="sel-${ag.id}" onchange="updCmd('${ag.id}')">${opts}</select>
    <div class="cmd-row">
      <span class="cmd-text" id="cmd-${ag.id}">nexus launch ${ag.id}</span>
      <button class="copy-btn" onclick="cpCmd('${ag.id}')" title="复制">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
          <path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z"/>
          <path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"/>
        </svg>
      </button>
    </div>
    <div class="install">Install: <code>${ag.install}</code></div>
  </div>`).join('')
}

function updCmd(id) {
  const m = document.getElementById('sel-' + id)?.value || ''
  const c = document.getElementById('cmd-' + id)
  if (c) c.textContent = m ? `nexus launch ${id} --model '${m}'` : `nexus launch ${id}`
}

function cpCmd(id) {
  const c = document.getElementById('cmd-' + id)
  if (!c) return
  navigator.clipboard.writeText(c.textContent).then(() => {
    toast('命令已复制')
    const btn = c.parentElement.querySelector('.copy-btn')
    const orig = btn.innerHTML
    btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" fill="#3fb950"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z"/></svg>'
    setTimeout(() => btn.innerHTML = orig, 1500)
  })
}

async function refreshModels() {
  document.getElementById('launch-status').textContent = '获取中…'
  try {
    const r = await fetch('/ui/api/models'); const d = await r.json()
    if (d.models?.length) { renderCards(d.models); document.getElementById('launch-status').textContent = `✅ ${d.models.length} 个模型` }
    else document.getElementById('launch-status').textContent = d.error || '❌ 无模型'
  } catch(e) { document.getElementById('launch-status').textContent = '❌ ' + e.message }
}

// ── Backend config ───────────────────────────────────────────────────────────
async function loadCfg() {
  try {
    const r = await fetch('/ui/api/config'); const c = await r.json()
    document.getElementById('cfg-btype').value   = c.backend_type  || 'lmstudio'
    document.getElementById('cfg-url').value     = c.base_url      || ''
    document.getElementById('cfg-key').value     = c.api_key       || ''
    document.getElementById('cfg-eurl').value    = c.embed_base_url|| ''
    document.getElementById('cfg-ekey').value    = c.embed_api_key || ''
    document.getElementById('cfg-edim').value    = c.embed_dim     || 768
    document.getElementById('cfg-ebatch').value  = c.embed_batch_size || 32
    document.getElementById('cfg-timeout').value = c.request_timeout  || 120
    document.getElementById('cfg-retry').value   = c.max_retries   || 3
    if (c.llm_model)   setOpt('cfg-lmodel',  c.llm_model)
    if (c.embed_model) setOpt('cfg-emodel', c.embed_model)
    // Launch cards intentionally left at "— 不指定模型 —" on load
  } catch(e) { console.warn('loadCfg', e) }
}

function setOpt(id, val) {
  const el = document.getElementById(id); if (!el) return
  if (![...el.options].some(o => o.value === val)) el.add(new Option(val, val))
  el.value = val
}

async function fetchLLMModels() {
  const [bt,u,k] = ['cfg-btype','cfg-url','cfg-key'].map(i => document.getElementById(i).value)
  document.getElementById('cfg-status').textContent = '获取中…'
  try {
    const r = await fetch('/ui/api/models?' + new URLSearchParams({btype:bt,url:u,key:k}))
    const d = await r.json()
    if (d.models?.length) {
      const cur = document.getElementById('cfg-lmodel').value
      document.getElementById('cfg-lmodel').innerHTML = d.models.map(m => `<option value="${X(m)}" ${m===cur?'selected':''}>${X(m)}</option>`).join('')
      document.getElementById('cfg-status').textContent = `✅ ${d.models.length} 个`
    } else document.getElementById('cfg-status').textContent = d.error || '❌ 无模型'
  } catch(e) { document.getElementById('cfg-status').textContent = '❌ '+e.message }
}

async function fetchEmbedModels() {
  const bt = document.getElementById('cfg-btype').value
  const lu = document.getElementById('cfg-url').value, lk = document.getElementById('cfg-key').value
  const eu = document.getElementById('cfg-eurl').value.trim()||lu, ek = document.getElementById('cfg-ekey').value.trim()||lk
  document.getElementById('cfg-status').textContent = '获取中…'
  try {
    const r = await fetch('/ui/api/models?' + new URLSearchParams({btype:bt,url:eu,key:ek}))
    const d = await r.json()
    if (d.models?.length) {
      const cur = document.getElementById('cfg-emodel').value
      document.getElementById('cfg-emodel').innerHTML = d.models.map(m => `<option value="${X(m)}" ${m===cur?'selected':''}>${X(m)}</option>`).join('')
      document.getElementById('cfg-status').textContent = `✅ ${d.models.length} 个`
    } else document.getElementById('cfg-status').textContent = d.error || '❌ 无模型'
  } catch(e) { document.getElementById('cfg-status').textContent = '❌ '+e.message }
}

async function saveConfig() {
  const body = {
    backend_type:    document.getElementById('cfg-btype').value,
    base_url:        document.getElementById('cfg-url').value,
    api_key:         document.getElementById('cfg-key').value,
    llm_model:       document.getElementById('cfg-lmodel').value,
    embed_base_url:  document.getElementById('cfg-eurl').value,
    embed_api_key:   document.getElementById('cfg-ekey').value,
    embed_model:     document.getElementById('cfg-emodel').value,
    embed_dim:       +document.getElementById('cfg-edim').value    || 768,
    embed_batch_size:+document.getElementById('cfg-ebatch').value  || 32,
    request_timeout: +document.getElementById('cfg-timeout').value || 120,
    max_retries:     +document.getElementById('cfg-retry').value   || 3,
  }
  try {
    const r = await fetch('/ui/api/config',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
    const d = await r.json()
    document.getElementById('cfg-status').textContent = d.message || '✅ 已保存'
    toast('配置已保存')
  } catch(e) { toast('保存失败: '+e.message,'err') }
}

async function testConn() {
  const [bt,u,k] = ['cfg-btype','cfg-url','cfg-key'].map(i => document.getElementById(i).value)
  document.getElementById('cfg-status').textContent = '测试中…'
  try {
    const r = await fetch('/ui/api/models?' + new URLSearchParams({btype:bt,url:u,key:k}))
    const d = await r.json()
    document.getElementById('cfg-status').textContent = d.models?.length ? `✅ 连接正常，${d.models.length} 个模型` : (d.error||'❌ 无响应')
  } catch(e) { document.getElementById('cfg-status').textContent = '❌ '+e.message }
}

// ── Index ────────────────────────────────────────────────────────────────────
function startIndex() {
  const root    = document.getElementById('idx-root').value.trim()
  const project = document.getElementById('idx-project').value.trim() || 'default'
  const rebuild = document.getElementById('idx-rebuild').checked
  if (!root) { toast('请填写项目路径','err'); return }
  const log = document.getElementById('idx-log')
  log.textContent = '▶ 开始索引…\n'
  document.getElementById('idx-btn-start').disabled = true
  document.getElementById('idx-btn-stop').disabled  = false
  const p = new URLSearchParams({root, project, rebuild: rebuild?'1':'0'})
  _idxSrc = new EventSource('/ui/api/index/stream?' + p)
  _idxSrc.onmessage = e => { log.textContent += e.data + '\n'; log.scrollTop = log.scrollHeight }
  _idxSrc.addEventListener('done', e => { log.textContent += e.data + '\n'; idxDone() })
  _idxSrc.onerror = () => idxDone()
}
function stopIndex()  { if (_idxSrc) { _idxSrc.close(); _idxSrc = null }; document.getElementById('idx-log').textContent += '\n⏹ 已停止\n'; idxDone() }
function idxDone()    { if (_idxSrc) { _idxSrc.close(); _idxSrc = null }; document.getElementById('idx-btn-start').disabled = false; document.getElementById('idx-btn-stop').disabled = true }

// ── Services ─────────────────────────────────────────────────────────────────
function onMcpTransport() {
  const t = document.getElementById('svc-mcp-t').value
  const port = document.getElementById('svc-mcp-port').value
  const startBtn = document.getElementById('svc-mcp-start')
  if (t === 'stdio') {
    document.getElementById('svc-mcp-url').textContent = 'stdio — 由 Agent 直接调用，无需在此启动'
    document.getElementById('svc-mcp-port').disabled = true
    startBtn.disabled = true
    startBtn.title = 'stdio 模式由 Agent 进程直接启动，不需要在后台运行'
  } else {
    const p = document.getElementById('svc-mcp-port').value || '8080'
    document.getElementById('svc-mcp-url').textContent = `http://127.0.0.1:${p}/mcp`
    document.getElementById('svc-mcp-port').disabled = false
    startBtn.disabled = false
    startBtn.title = ''
  }
}

async function startSvc(name) {
  const params = name === 'api'
    ? {host: document.getElementById('svc-api-host').value, port: +document.getElementById('svc-api-port').value}
    : {transport: document.getElementById('svc-mcp-t').value, port: +document.getElementById('svc-mcp-port').value}
  try {
    const r = await fetch(`/ui/api/services/${name}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(params)})
    const d = await r.json()
    setBadge(name, d.status, d.pid); toast(d.message)
  } catch(e) { toast('❌ '+e.message,'err') }
}

async function stopSvc(name) {
  try {
    const r = await fetch(`/ui/api/services/${name}`,{method:'DELETE'})
    const d = await r.json()
    setBadge(name, 'stopped', null); toast(d.message)
  } catch(e) { toast('❌ '+e.message,'err') }
}

const IC_DOT_ON  = `<svg viewBox="0 0 8 8" width="8" height="8" fill="currentColor"><circle cx="4" cy="4" r="4"/></svg>`
const IC_DOT_OFF = `<svg viewBox="0 0 8 8" width="8" height="8" fill="currentColor"><circle cx="4" cy="4" r="3" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>`

function setBadge(name, status, pid) {
  const el = document.getElementById(`svc-${name}-badge`); if (!el) return
  if (status === 'running') { el.className='badge badge-green'; el.innerHTML=`${IC_DOT_ON} 运行中 (PID ${pid})` }
  else { el.className='badge badge-gray'; el.innerHTML=`${IC_DOT_OFF} 已停止` }
}

async function pollSvcs() {
  try {
    const d = await (await fetch('/ui/api/services')).json()
    for (const [n,i] of Object.entries(d)) setBadge(n, i.status, i.pid)
  } catch {}
}

async function runInit() {
  const root = document.getElementById('init-root').value.trim()
  if (!root) { toast('请填写路径','err'); return }
  document.getElementById('init-out').textContent = '生成中…'
  try {
    const r = await fetch('/ui/api/init',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({root})})
    const d = await r.json()
    document.getElementById('init-out').innerHTML =
      (d.files||[]).map(f=>`✅ <code style="color:var(--blue)">${X(f)}</code>`).join('<br>') || X(d.message)
  } catch(e) { document.getElementById('init-out').textContent = '❌ '+e.message }
}

// ── Status ───────────────────────────────────────────────────────────────────
async function loadStatus() {
  const proj = document.getElementById('st-project').value || 'default'
  try {
    const d = await (await fetch('/ui/api/status?project='+encodeURIComponent(proj))).json()
    document.getElementById('stat-grid').innerHTML = [
      ['向量节点', d.vector_nodes??'—'],['BM25 节点', d.bm25_nodes??'—'],
      ['已索引文件', d.indexed_files??'—'],['后端', d.backend??'—'],
    ].map(([l,v]) => `<div class="stat-card"><div class="stat-lbl">${l}</div><div class="stat-val">${v}</div></div>`).join('')
    const svcs = d.services || {}
    document.getElementById('svc-tbl').innerHTML =
      `<table style="width:100%;border-collapse:collapse;font-size:13px">
       <tr style="border-bottom:1px solid var(--border-s)"><th style="text-align:left;padding:8px 0;color:var(--muted);font-weight:600">服务</th><th style="text-align:left;padding:8px 0;color:var(--muted);font-weight:600">状态</th></tr>
       <tr><td style="padding:8px 0">REST API</td><td>${svcs.api||'—'}</td></tr>
       <tr><td style="padding:8px 0">MCP Server</td><td>${svcs.mcp||'—'}</td></tr>
       </table>`
  } catch(e) { document.getElementById('stat-grid').innerHTML = `<p style="color:var(--red)">${e.message}</p>` }
}

// ── Skills ───────────────────────────────────────────────────────────────────
let _skills = []
let _activeSlug = null

async function loadSkills() {
  try {
    const d = await (await fetch('/ui/api/skills')).json()
    _skills = d.skills || []
    document.getElementById('skills-count').textContent = `${_skills.length} 个 skill`
    renderSkillList(_skills)
  } catch(e) { document.getElementById('skills-list').innerHTML = `<p style="color:var(--red)">${X(e.message)}</p>` }
}

function filterSkills(q) {
  const lq = q.toLowerCase()
  const filtered = lq ? _skills.filter(s =>
    s.name.includes(lq) || s.category.includes(lq) ||
    (s.description||'').toLowerCase().includes(lq) ||
    (s.tags||[]).some(t => t.includes(lq))
  ) : _skills
  renderSkillList(filtered)
}

function renderSkillList(skills) {
  const bycat = {}
  for (const s of skills) (bycat[s.category] = bycat[s.category]||[]).push(s)
  const el = document.getElementById('skills-list')
  if (!skills.length) { el.innerHTML = '<p style="color:var(--muted);font-size:13px">无匹配 skill。</p>'; return }
  el.innerHTML = Object.entries(bycat).sort(([a],[b])=>a.localeCompare(b)).map(([cat, list]) => `
    <div class="skill-cat">
      <div class="skill-cat-title">
        <span>${X(cat)}</span>
        <span style="color:var(--faint);font-weight:400">${list.length}</span>
      </div>
      <div class="skill-list">
        ${list.sort((a,b)=>a.name.localeCompare(b.name)).map(s => `
          <div class="skill-row${_activeSlug===s.slug?' active':''}" onclick="openSkill('${X(s.slug)}')">
            <div class="skill-meta">
              <div class="skill-name">${X(s.name)}</div>
              ${s.description?`<div class="skill-desc">${X(s.description)}</div>`:''}
            </div>
            ${s.persona?`<span class="skill-persona">${X(s.persona)}</span>`:''}
            <div class="skill-tags">${(s.tags||[]).slice(0,3).map(t=>`<span class="skill-tag">${X(t)}</span>`).join('')}</div>
          </div>`).join('')}
      </div>
    </div>`).join('')
}

async function openSkill(slug) {
  _activeSlug = slug
  renderSkillList(document.getElementById('skill-filter').value
    ? _skills.filter(s => {
        const q = document.getElementById('skill-filter').value.toLowerCase()
        return s.name.includes(q)||s.category.includes(q)||(s.description||'').toLowerCase().includes(q)
      }) : _skills)
  try {
    const d = await (await fetch(`/ui/api/skills/${encodeURIComponent(slug)}`)).json()
    if (d.error) { toast(d.error, 'err'); return }
    const editor = document.getElementById('skill-editor')
    editor.style.display = 'block'
    document.getElementById('ed-title').textContent = d.name
    document.getElementById('ed-slug').textContent = d.slug
    document.getElementById('ed-body').value = d.content
    const pb = document.getElementById('ed-persona-badge')
    pb.textContent = d.persona ? d.persona : ''
    pb.style.display = d.persona ? '' : 'none'
    document.getElementById('ed-tags-row').innerHTML = (d.tags||[]).map(t=>`<span class="skill-tag">${X(t)}</span>`).join('')
    document.getElementById('ed-save-status').textContent = ''
    document.getElementById('skill-editor-col').style.display = 'block'
  } catch(e) { toast('加载失败: '+e.message, 'err') }
}

function closeEditor() {
  _activeSlug = null
  document.getElementById('skill-editor').style.display = 'none'
  document.getElementById('skill-editor-col').style.display = 'none'
  renderSkillList(_skills)
}

async function saveSkill() {
  if (!_activeSlug) return
  const content = document.getElementById('ed-body').value
  const st = document.getElementById('ed-save-status')
  st.textContent = '保存中…'
  try {
    const r = await fetch(`/ui/api/skills/${encodeURIComponent(_activeSlug)}`, {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({content})
    })
    const d = await r.json()
    if (d.error) { st.textContent = '❌ '+d.error; toast(d.error,'err'); return }
    st.textContent = '✅ 已保存'
    toast('Skill 已保存')
    await loadSkills()
  } catch(e) { st.textContent = '❌ '+e.message; toast(e.message,'err') }
}

function toggleNewSkillForm() {
  const f = document.getElementById('new-skill-form')
  f.style.display = f.style.display === 'none' ? 'block' : 'none'
}

async function createSkill() {
  const name = document.getElementById('ns-name').value.trim()
  const cat  = document.getElementById('ns-cat').value.trim()
  const persona = document.getElementById('ns-persona').value
  const desc = document.getElementById('ns-desc').value.trim()
  if (!name || !cat) { toast('名称和分类必填', 'err'); return }
  try {
    const r = await fetch('/ui/api/skills', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({name, category: cat, persona, description: desc})
    })
    const d = await r.json()
    if (d.error) { toast(d.error, 'err'); return }
    toast('Skill 已创建')
    document.getElementById('new-skill-form').style.display = 'none'
    await loadSkills()
    openSkill(`${cat}/${name}`)
  } catch(e) { toast(e.message, 'err') }
}

// ── Utils ────────────────────────────────────────────────────────────────────
function X(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;') }

// ── Boot ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  renderCards([])
  await loadCfg()
  await pollSvcs()
  await loadSkills()
  setInterval(pollSvcs, 5000)
})
</script>
</body>
</html>"""


# ── FastAPI router ────────────────────────────────────────────────────────────

def create_ui_router(cfg: NexusConfig) -> APIRouter:
    router = APIRouter(prefix="/ui")

    @router.get("", response_class=HTMLResponse)
    @router.get("/", response_class=HTMLResponse)
    async def ui_page():
        return HTML

    # ── Config ────────────────────────────────────────────────────────────────

    @router.get("/api/config")
    async def get_config():
        b = cfg.backend
        return {
            "backend_type":    b.type,
            "base_url":        b.base_url,
            "api_key":         b.api_key,
            "llm_model":       b.llm_model,
            "embed_base_url":  b.embed_base_url or "",
            "embed_api_key":   b.embed_api_key  or "",
            "embed_model":     b.embed_model,
            "embed_dim":       b.embed_dim,
            "embed_batch_size":b.embed_batch_size,
            "request_timeout": b.request_timeout,
            "max_retries":     b.max_retries,
        }

    @router.post("/api/config")
    async def save_config(request: Request):
        data = await request.json()
        b = cfg.backend
        b.type             = data.get("backend_type",    b.type)
        b.base_url         = data.get("base_url",        b.base_url)
        b.api_key          = data.get("api_key",         b.api_key)
        b.llm_model        = data.get("llm_model",       b.llm_model)   or ""
        b.embed_base_url   = data.get("embed_base_url",  "") or None
        b.embed_api_key    = data.get("embed_api_key",   "") or None
        b.embed_model      = data.get("embed_model",     b.embed_model)  or ""
        b.embed_dim        = int(data.get("embed_dim",        b.embed_dim))
        b.embed_batch_size = int(data.get("embed_batch_size", b.embed_batch_size))
        b.request_timeout  = int(data.get("request_timeout",  b.request_timeout))
        b.max_retries      = int(data.get("max_retries",       b.max_retries))
        path = _config_file()
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "w") as f:
            yaml.safe_dump(asdict(cfg), f, default_flow_style=False, allow_unicode=True)
        return {"message": f"✅ 已保存 → {path}"}

    # ── Models ────────────────────────────────────────────────────────────────

    @router.get("/api/models")
    async def get_models(btype: str = "", url: str = "", key: str = ""):
        models, err = _fetch_models(
            btype or cfg.backend.type,
            url   or cfg.backend.base_url,
            key   or cfg.backend.api_key,
        )
        return {"models": models, "error": err}

    # ── Services ──────────────────────────────────────────────────────────────

    @router.get("/api/services")
    async def get_services():
        out: dict = {}
        for name, proc in _procs.items():
            out[name] = {"status": "running" if proc.poll() is None else "stopped",
                         "pid": proc.pid if proc.poll() is None else None}
        for name in ("api", "mcp"):
            out.setdefault(name, {"status": "stopped", "pid": None})
        return out

    @router.post("/api/services/{name}")
    async def start_service(name: str, request: Request):
        params = await request.json()
        p = _procs.get(name)
        if p and p.poll() is None:
            return {"status": "running", "pid": p.pid, "message": f"⚠️ 已在运行 (PID {p.pid})"}
        if name == "api":
            args = [sys.executable, "-m", "nexus.cli", "serve",
                    "--host", params.get("host", "127.0.0.1"),
                    "--port", str(int(params.get("port", 8000)))]
        elif name == "mcp":
            t = params.get("transport", "stdio")
            args = [sys.executable, "-m", "nexus.cli", "mcp", "--transport", t]
            if t == "http":
                args += ["--port", str(int(params.get("port", 8080)))]
        else:
            return JSONResponse({"message": f"Unknown service: {name}"}, status_code=400)
        _procs[name] = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"status": "running", "pid": _procs[name].pid,
                "message": f"✅ 已启动 (PID {_procs[name].pid})"}

    @router.delete("/api/services/{name}")
    async def stop_service(name: str):
        p = _procs.get(name)
        if p and p.poll() is None:
            p.terminate()
            return {"message": f"⏹ 已停止 {name}"}
        return {"message": f"（{name} 未运行）"}

    # ── Index stream (SSE) ────────────────────────────────────────────────────

    @router.get("/api/index/stream")
    async def index_stream(root: str, project: str = "default", rebuild: str = "0"):
        async def generate():
            args = [sys.executable, "-m", "nexus.cli", "index", root, "-p", project]
            if rebuild == "1":
                args.append("--rebuild")
            proc = subprocess.Popen(
                args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1,
            )
            for line in iter(proc.stdout.readline, ""):  # type: ignore[union-attr]
                clean = _ANSI.sub("", line.rstrip())
                if clean:
                    yield f"data: {clean}\n\n"
                await asyncio.sleep(0)
            proc.wait()
            done = "✅ 索引完成" if proc.returncode == 0 else f"❌ 退出码 {proc.returncode}"
            yield f"event: done\ndata: {done}\n\n"

        return StreamingResponse(generate(), media_type="text/event-stream")

    # ── Status ────────────────────────────────────────────────────────────────

    @router.get("/api/status")
    async def get_status(project: str = "default"):
        r = subprocess.run(
            [sys.executable, "-m", "nexus.cli", "status", "-p", project],
            capture_output=True, text=True, timeout=10,
        )
        out = _ANSI.sub("", r.stdout)

        def _ex(pat: str, default: str = "—") -> str:
            m = re.search(pat, out)
            return m.group(1).strip() if m else default

        svcs: dict[str, str] = {}
        for name, proc in _procs.items():
            svcs[name] = f"🟢 运行中 (PID {proc.pid})" if proc.poll() is None else "⏹ 已停止"
        for name in ("api", "mcp"):
            svcs.setdefault(name, "未启动")

        return {
            "vector_nodes":  _ex(r"Vector nodes\s+(\S+)"),
            "bm25_nodes":    _ex(r"BM25 nodes\s+(\S+)"),
            "indexed_files": _ex(r"Indexed files\s+(\S+)"),
            "backend":       cfg.backend.type,
            "services":      svcs,
        }

    # ── Skills ───────────────────────────────────────────────────────────────

    @router.get("/api/skills")
    async def api_list_skills():
        from nexus.skills.registry import get_registry
        reg = get_registry()
        skills = reg.list()
        return {
            "skills": [
                {
                    "slug":        s.slug,
                    "name":        s.name,
                    "category":    s.category,
                    "description": s.description,
                    "persona":     s.persona,
                    "tags":        s.tags,
                    "expose":      s.expose,
                    "builtin":     str(s.source_path).startswith(
                                       str(Path(__file__).parent.parent / "skills" / "builtin")
                                   ),
                }
                for s in skills
            ]
        }

    @router.get("/api/skills/{slug:path}")
    async def api_get_skill(slug: str):
        from nexus.skills.registry import get_registry
        reg = get_registry()
        skill = reg.get_by_slug(slug)
        if not skill:
            return JSONResponse({"error": f"Skill not found: {slug}"}, status_code=404)
        return {
            "slug":        skill.slug,
            "name":        skill.name,
            "category":    skill.category,
            "description": skill.description,
            "persona":     skill.persona,
            "tags":        skill.tags,
            "expose":      skill.expose,
            "content":     skill.content,
            "source_path": str(skill.source_path),
            "builtin":     str(skill.source_path).startswith(
                               str(Path(__file__).parent.parent / "skills" / "builtin")
                           ),
        }

    @router.post("/api/skills/{slug:path}")
    async def api_save_skill(slug: str, request: Request):
        from nexus.skills.registry import get_registry
        import re as _re
        body = await request.json()
        content: str = body.get("content", "")
        reg = get_registry()
        skill = reg.get_by_slug(slug)
        if not skill:
            return JSONResponse({"error": f"Skill not found: {slug}"}, status_code=404)
        # Write back to source file, preserving frontmatter
        src = skill.source_path.read_text(encoding="utf-8")
        fm_match = _re.match(r"^---\s*\n(.*?)\n---\s*\n", src, _re.DOTALL)
        if fm_match:
            new_src = src[:fm_match.end()] + content.strip() + "\n"
        else:
            new_src = content.strip() + "\n"
        skill.source_path.write_text(new_src, encoding="utf-8")
        reg.reload()
        return {"ok": True, "slug": slug}

    @router.post("/api/skills")
    async def api_create_skill(request: Request):
        from nexus.skills.registry import get_registry
        body = await request.json()
        name     = (body.get("name") or "").strip().replace(" ", "-")
        category = (body.get("category") or "").strip()
        persona  = (body.get("persona") or "").strip()
        desc     = (body.get("description") or "").strip()
        if not name or not category:
            return JSONResponse({"error": "name 和 category 必填"}, status_code=400)
        user_dir = Path.home() / ".nexus" / "skills" / category
        user_dir.mkdir(parents=True, exist_ok=True)
        dest = user_dir / f"{name}.md"
        if dest.exists():
            return JSONResponse({"error": f"已存在: {dest}"}, status_code=409)
        expose_str = "  - slash_command\n  - mcp_tool"
        persona_line = f"persona: {persona}" if persona else "# persona: engineer"
        dest.write_text(
            f"---\nname: {name}\n{persona_line}\ndescription: {desc}\n"
            f"tags: [{category}]\nexpose:\n{expose_str}\n---\n\n"
            f"## Task\n\n描述这个 Skill 的任务内容。\n\n$ARGUMENTS\n\n```\n$SELECTION\n```\n",
            encoding="utf-8",
        )
        get_registry().reload()
        return {"ok": True, "slug": f"{category}/{name}"}

    # ── Init ──────────────────────────────────────────────────────────────────

    @router.post("/api/init")
    async def run_init(request: Request):
        data = await request.json()
        root = (data.get("root") or "").strip()
        if not root:
            return {"files": [], "message": "❌ 请提供路径"}
        r = subprocess.run(
            [sys.executable, "-m", "nexus.cli", "init", root],
            capture_output=True, text=True, timeout=10,
        )
        out = _ANSI.sub("", r.stdout).strip()
        files = [ln.replace("Created", "").strip() for ln in out.splitlines() if "Created" in ln]
        return {"files": files, "message": out or "✅ 完成"}

    return router
