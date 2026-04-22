"""Pure HTML/CSS/JS web UI — mounted at /ui on the FastAPI server."""

from __future__ import annotations

import asyncio
import json
import os
import re
import socket
import subprocess
import sys
import time
from dataclasses import asdict
from pathlib import Path
from typing import Any

import httpx
import yaml
from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse

from nexus.core.config import NexusConfig

_ANSI = re.compile(r"\x1b\[[0-9;]*[mGKHF]")
_procs: dict[str, subprocess.Popen] = {}
_service_meta: dict[str, dict[str, Any]] = {}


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


def _find_available_port(host: str, preferred: int, attempts: int = 20) -> int:
    for port in range(preferred, preferred + attempts):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind((host, port))
            except OSError:
                continue
            return port
    raise RuntimeError(f"No available port near {preferred}")


def _http_ok(url: str) -> bool:
    try:
        r = httpx.get(url, timeout=0.8)
        return r.status_code < 500
    except Exception:
        return False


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
@keyframes blink{0%,100%{opacity:1}50%{opacity:0}}
.nav-icon{font-size:14px;width:18px;text-align:center}

/* ── Main ── */
.main{flex:1;overflow-y:auto;background:var(--bg)}
.section{display:none;padding:28px 32px;max-width:960px}
.section.active{display:block}
#sec-chat{padding:0;max-width:none}
#sec-chat.active{display:flex;flex-direction:row;height:calc(100vh - 60px)}
#chat-toolbar select{width:auto;height:28px;line-height:28px;font-size:12px;background-color:var(--surface3,#161b22);border-color:var(--border);padding:0 26px 0 8px}
#chat-toolbar select:focus{box-shadow:none}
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
.mode-btn{background:transparent;color:var(--fg-muted);transition:all .15s}
.mode-btn:hover{color:var(--text)}
.mode-active{background:var(--blue)!important;color:#fff!important}
.plan-block{margin:4px 0 12px}
.plan-step{display:flex;align-items:flex-start;gap:10px;padding:6px 2px;font-size:13px;color:var(--fg-muted);transition:color .2s;cursor:pointer;user-select:none}
.plan-step:hover .step-label{opacity:.8}
.plan-step.step-done-row{color:var(--text)}
.step-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0;transition:background .3s}
.step-dot.dot-pending{background:var(--surface3,#2d333b);border:1px solid var(--border)}
.step-dot.dot-running{background:var(--blue);box-shadow:0 0 0 0 rgba(88,166,255,.6);animation:breathe 1.4s ease-in-out infinite}
.step-dot.dot-done{background:#3fb950}
@keyframes breathe{0%,100%{box-shadow:0 0 0 0 rgba(88,166,255,.5)}50%{box-shadow:0 0 0 5px rgba(88,166,255,0)}}
.step-drawer{display:none;margin:0 0 4px 18px;padding:5px 8px;font-size:11px;color:var(--muted);border-left:2px solid var(--border);max-height:160px;overflow-y:auto;white-space:pre-wrap;word-break:break-all;line-height:1.5}
.step-drawer.open{display:block}
.agent-result{margin-top:10px;padding-top:10px;border-top:1px solid var(--border)}
.think-box{display:none;margin-bottom:8px;padding:10px 12px;border:1px solid color-mix(in srgb,var(--blue) 24%,var(--border) 76%);border-radius:10px;background:linear-gradient(90deg,rgba(88,166,255,.045),rgba(88,166,255,.012) 34%,transparent 60%),rgba(255,255,255,.02);overflow:hidden}
.think-head{display:flex;align-items:center;gap:10px;margin-bottom:6px}
.think-head-copy{min-width:0;flex:1}
.think-title{font-size:12px;color:var(--text);font-weight:600}
.think-meta{font-size:11px;color:var(--muted)}
.think-status-icon{flex-shrink:0}
.think-status-icon.done{width:8px;height:8px;border-radius:50%;background:#3fb950;box-shadow:0 0 0 3px rgba(63,185,80,.12)}
.think-status-icon.live{display:inline-flex;align-items:center;gap:2px;min-width:16px}
.think-status-icon.live span{width:3px;height:3px;border-radius:50%;background:var(--blue);opacity:.3;animation:thinkPulse 1.2s ease-in-out infinite}
.think-status-icon.live span:nth-child(2){animation-delay:.15s}
.think-status-icon.live span:nth-child(3){animation-delay:.3s}
.think-activity{display:inline-flex;align-items:center;gap:3px;flex-shrink:0;margin-left:auto;opacity:.82}
.think-activity span{width:2px;border-radius:999px;background:color-mix(in srgb,var(--blue) 78%,#9cc2ff 22%);animation:thinkBars 1s ease-in-out infinite}
.think-activity span:nth-child(1){height:8px}
.think-activity span:nth-child(2){height:12px;animation-delay:.12s}
.think-activity span:nth-child(3){height:7px;animation-delay:.24s}
.think-activity span:nth-child(4){height:10px;animation-delay:.36s}
.think-steps{display:flex;flex-direction:column;gap:6px}
.think-step{display:flex;align-items:flex-start;gap:8px;font-size:12px;color:var(--muted);line-height:1.5}
.think-step.done{color:var(--text)}
.think-step-running .step-dot{margin-top:5px}
.think-raw{display:none;margin-top:8px;padding-left:16px;border-left:2px solid color-mix(in srgb,var(--blue) 30%,var(--border) 70%);font-size:11px;color:var(--muted);white-space:pre-wrap;line-height:1.55;max-height:320px;overflow-y:auto}
.think-box.disc .think-head{cursor:pointer;user-select:none;margin-bottom:0}
.think-box.disc .think-head:hover .think-title{color:var(--blue)}
.think-box.disc .think-steps{display:none}
.think-box.disc .think-raw{display:none}
.think-box.disc.disc-open .think-raw{display:block}
.think-disc-arrow{margin-left:auto;font-size:11px;color:var(--muted);transition:transform .2s;flex-shrink:0;padding-left:4px}
.think-box.disc.disc-open .think-disc-arrow{transform:rotate(90deg)}
@keyframes thinkPulse{0%,100%{opacity:.26;transform:translateY(0)}50%{opacity:1;transform:translateY(-1px)}}
@keyframes thinkBars{0%,100%{transform:scaleY(.55);opacity:.34}50%{transform:scaleY(1);opacity:1}}
.web-abar-s{display:inline-block;width:2px;border-radius:999px;background:color-mix(in srgb,var(--blue) 80%,#9cc2ff 20%);animation:thinkBars .95s ease-in-out infinite}
.wsess-item{display:flex;align-items:center;gap:4px;padding:7px 6px;border-radius:6px;cursor:pointer;border:1px solid transparent;transition:background .1s}
.wsess-item:hover{background:rgba(255,255,255,.05)}
.wsess-active{background:rgba(88,166,255,.1)!important;border-color:rgba(88,166,255,.25)!important}
.wsess-body{flex:1;min-width:0}
.wsess-title{font-size:12px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.88}
.wsess-meta{font-size:10.5px;opacity:.4;margin-top:1px;white-space:nowrap}
.wsess-del{flex-shrink:0;opacity:0;background:none;border:none;padding:3px;cursor:pointer;color:var(--fg-muted);border-radius:4px;display:flex;align-items:center;transition:opacity .1s}
.wsess-item:hover .wsess-del{opacity:.4}
.wsess-del:hover{opacity:1!important;background:rgba(248,81,73,.18);color:#f85149}
.worktree-card{margin-top:12px;border:1px solid rgba(255,255,255,.08);border-radius:12px;background:rgba(20,24,31,.96);box-shadow:0 8px 20px rgba(0,0,0,.18);overflow:hidden}
.worktree-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 12px;background:rgba(255,255,255,.01);cursor:pointer;list-style:none;user-select:none}
.worktree-head::-webkit-details-marker{display:none}
.worktree-title{display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:#f0f6fc}
.worktree-summary{font-size:11px;color:#9fb3c8;opacity:.84}
.worktree-list{display:flex;flex-direction:column}
.worktree-row{display:grid;grid-template-columns:1fr auto auto;gap:10px;padding:6px 12px;border-top:1px solid rgba(255,255,255,.04);font-size:12px;transition:background .15s ease}
.worktree-row:first-child{border-top:none}
.worktree-row:hover{background:rgba(88,166,255,.06)}
.worktree-row.has-diff{display:block;padding:0}
.worktree-row-head{display:grid;grid-template-columns:1fr auto auto;gap:10px;padding:8px 12px;align-items:center;cursor:pointer;list-style:none}
.worktree-row-head::-webkit-details-marker{display:none}
.worktree-row.has-diff:hover{background:transparent}
.worktree-row.has-diff .worktree-row-head:hover{background:rgba(88,166,255,.06)}
.worktree-diff{margin:0 12px 10px;padding:10px 12px;border-radius:8px;background:rgba(255,255,255,.02);border:1px solid rgba(255,255,255,.05);overflow-x:auto;font-size:11px;line-height:1.55;color:#c9d1d9;font-family:'JetBrains Mono','SF Mono',monospace;white-space:pre}
.worktree-diff-label{font-size:11px;color:#9fb3c8;margin:2px 12px 8px}
.worktree-path{color:#f0f6fc;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.worktree-stat{color:#c9d1d9;font-family:'JetBrains Mono','SF Mono',monospace}
.worktree-badge{font-size:11px;color:#58a6ff;font-weight:700}
.worktree-added{color:#3fb950;font-weight:700}
.worktree-deleted{color:#f85149;font-weight:700}
.worktree-more{padding:8px 12px 10px;font-size:11px;color:#9fb3c8}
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
    <div class="nav-item active" data-sec="chat"     onclick="nav('chat')">    <span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M1 2.75C1 1.784 1.784 1 2.75 1h10.5c.966 0 1.75.784 1.75 1.75v7.5A1.75 1.75 0 0 1 13.25 12H9.06l-2.573 2.573A1.458 1.458 0 0 1 4 13.543V12H2.75A1.75 1.75 0 0 1 1 10.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h4.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"/></svg></span> 对话</div>
    <div class="nav-item"        data-sec="skills"   onclick="nav('skills')">  <span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M0 1.75A.75.75 0 0 1 .75 1h4.253c1.227 0 2.317.59 3 1.501A3.743 3.743 0 0 1 11.006 1h4.245a.75.75 0 0 1 .75.75v10.5a.75.75 0 0 1-.75.75h-4.507a2.25 2.25 0 0 0-1.591.659l-.622.621a.75.75 0 0 1-1.06 0l-.622-.621A2.25 2.25 0 0 0 5.258 13H.75a.75.75 0 0 1-.75-.75Zm7.251 10.324.004-5.073-.002-2.253A2.25 2.25 0 0 0 5.003 2.5H1.5v9h3.757a3.75 3.75 0 0 1 1.994.574ZM8.755 4.75l-.004 7.322a3.752 3.752 0 0 1 1.992-.572H14.5v-9h-3.495a2.25 2.25 0 0 0-2.25 2.25Z"/></svg></span> Skills</div>
    <div class="nav-item"        data-sec="memory"   onclick="nav('memory')">  <span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M8 1.5A6.5 6.5 0 1 0 14.5 8 6.507 6.507 0 0 0 8 1.5ZM0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm9 3a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM6.92 6.085c.081-.16.19-.299.34-.398.145-.097.371-.187.74-.187.28 0 .553.087.738.225A.613.613 0 0 1 9 6.25c0 .177-.04.264-.077.318a.956.956 0 0 1-.277.245c-.076.051-.158.1-.258.161l-.007.004a7.728 7.728 0 0 0-.313.195 2.416 2.416 0 0 0-.692.661.75.75 0 0 0 1.248.832.956.956 0 0 1 .276-.245 6.3 6.3 0 0 1 .26-.16l.006-.004c.093-.057.204-.123.313-.195.222-.149.487-.355.692-.662.214-.32.329-.702.329-1.15 0-.76-.36-1.348-.863-1.725A2.76 2.76 0 0 0 8 4c-.631 0-1.155.16-1.572.438-.413.276-.68.638-.849.977a.75.75 0 0 0 1.342.67Z"/></svg></span> 记忆</div>
    <div class="nav-item"        data-sec="projects" onclick="nav('projects')"><span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M1.75 0h3.5C6.216 0 7 .784 7 1.75v3.5A1.75 1.75 0 0 1 5.25 7h-3.5A1.75 1.75 0 0 1 0 5.25v-3.5C0 .784.784 0 1.75 0Zm0 9h3.5C6.216 9 7 9.784 7 10.75v3.5A1.75 1.75 0 0 1 5.25 16h-3.5A1.75 1.75 0 0 1 0 14.25v-3.5C0 9.784.784 9 1.75 9Zm7.5-9h3.5c.966 0 1.75.784 1.75 1.75v3.5A1.75 1.75 0 0 1 12.75 7h-3.5A1.75 1.75 0 0 1 7.5 5.25v-3.5C7.5.784 8.284 0 9.25 0Zm0 9h3.5c.966 0 1.75.784 1.75 1.75v3.5A1.75 1.75 0 0 1 12.75 16h-3.5A1.75 1.75 0 0 1 7.5 14.25v-3.5c0-.966.784-1.75 1.75-1.75Z"/></svg></span> 项目</div>
    <div style="height:1px;background:var(--border-s);margin:6px 8px"></div>
    <div class="nav-item"        data-sec="launch"   onclick="nav('launch')">  <span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M9.504.43a1.516 1.516 0 0 1 2.437 1.713L10.415 5.5h2.123c1.57 0 2.454 1.764 1.514 3.033L6.835 15.502a1.516 1.516 0 0 1-2.738-1.22l1.09-3.853H3.01c-1.55 0-2.437-1.737-1.534-2.998L9.504.43Z"/></svg></span> Launch</div>
    <div class="nav-item"        data-sec="backend"  onclick="nav('backend')"> <span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M8 0a8.2 8.2 0 0 1 .701.031C9.444.095 9.99.645 9.99 1.31v.532c0 .487.354.877.803.952.372.061.739.142 1.099.241.494.134.862.55.862 1.073v.532c0 .57-.368.997-.846 1.087a6.5 6.5 0 0 0-2.23 1.137c-.423.322-.523.928-.174 1.327l.376.421a1.148 1.148 0 0 1-.083 1.592l-.376.376a1.148 1.148 0 0 1-1.592-.083l-.421-.376c-.399-.35-1.005-.25-1.327.174a6.5 6.5 0 0 0-1.137 2.23c-.09.478-.518.846-1.087.846h-.532c-.523 0-.939-.368-1.073-.862a8.88 8.88 0 0 1-.241-1.099c-.075-.449-.465-.803-.952-.803H1.31c-.665 0-1.215-.546-1.279-1.29A8.2 8.2 0 0 1 0 8a8.2 8.2 0 0 1 .031-.701C.095 6.556.645 6.01 1.31 6.01h.532c.487 0 .877-.354.952-.803.061-.372.142-.739.241-1.099.134-.494.55-.862 1.073-.862h.532c.57 0 .997.368 1.087.846a6.5 6.5 0 0 0 1.137 2.23c.322.423.928.523 1.327.174l.421-.376a1.148 1.148 0 0 1 1.592.083l.376.376a1.148 1.148 0 0 1-.083 1.592l-.376.421c-.35.399-.25 1.005.174 1.327a6.5 6.5 0 0 0 2.23 1.137c.478.09.846.518.846 1.087v.532c0 .523-.368.939-.862 1.073a8.88 8.88 0 0 1-1.099.241c-.449.075-.803.465-.803.952v.532c0 .665-.546 1.215-1.29 1.279A8.2 8.2 0 0 1 8 16a8.2 8.2 0 0 1-.701-.031C6.556 15.905 6.01 15.355 6.01 14.69v-.532c0-.487-.354-.877-.803-.952a8.88 8.88 0 0 1-1.099-.241c-.494-.134-.862-.55-.862-1.073v-.532c0-.57.368-.997.846-1.087a6.5 6.5 0 0 0 2.23-1.137c.423-.322.523-.928.174-1.327l-.376-.421a1.148 1.148 0 0 1 .083-1.592l.376-.376a1.148 1.148 0 0 1 1.592.083l.421.376c.399.35 1.005.25 1.327-.174a6.5 6.5 0 0 0 1.137-2.23c.09-.478.518-.846 1.087-.846h.532c.523 0 .939.368 1.073.862.099.36.18.727.241 1.099.075.449.465.803.952.803h.532c.665 0 1.215.546 1.279 1.29.02.23.031.463.031.701a8.2 8.2 0 0 1-.031.701c-.064.744-.614 1.29-1.279 1.29h-.532c-.487 0-.877.354-.952.803a8.88 8.88 0 0 1-.241 1.099c-.134.494-.55.862-1.073.862h-.532c-.57 0-.997-.368-1.087-.846a6.5 6.5 0 0 0-1.137-2.23c-.322-.423-.928-.523-1.327-.174l-.421.376a1.148 1.148 0 0 1-1.592-.083l-.376-.376a1.148 1.148 0 0 1 .083-1.592l.376-.421c.35-.399.25-1.005-.174-1.327a6.5 6.5 0 0 0-2.23-1.137C1.368 9.997 1 9.57 1 9v-.532c0-.523.368-.939.862-1.073.36-.099.727-.18 1.099-.241.449-.075.803-.465.803-.952V1.31c0-.665.546-1.215 1.29-1.279C5.8.031 5.9.031 6 .031a8 8 0 0 1 2 0ZM8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z"/></svg></span> 后端配置</div>
    <div class="nav-item"        data-sec="services" onclick="nav('services')"><span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M1.5 2A1.5 1.5 0 0 0 0 3.5v2A1.5 1.5 0 0 0 1.5 7h13A1.5 1.5 0 0 0 16 5.5v-2A1.5 1.5 0 0 0 14.5 2ZM1.5 9A1.5 1.5 0 0 0 0 10.5v2A1.5 1.5 0 0 0 1.5 14h13a1.5 1.5 0 0 0 1.5-1.5v-2A1.5 1.5 0 0 0 14.5 9ZM3 4.5a.5.5 0 1 1 0 1 .5.5 0 0 1 0-1Zm0 6a.5.5 0 1 1 0 1 .5.5 0 0 1 0-1Z"/></svg></span> 服务</div>
    <div class="nav-item"        data-sec="status"   onclick="nav('status')">  <span class="nav-icon"><svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M1 11a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1Zm5-4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1Zm5-5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1Z"/></svg></span> 状态</div>
  </nav>
</aside>

<main class="main">

<!-- ── Launch ─────────────────────────────────────────── -->
<section class="section" id="sec-launch">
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
        <label class="lbl">默认 LLM 模型 <span style="font-weight:400;color:var(--fg-muted);font-size:11px">（客户端未指定时使用）</span></label>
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

<!-- ── Services ───────────────────────────────────────── -->
<section class="section" id="sec-services">
  <div class="sec-head">
    <div class="sec-title">服务</div>
    <div class="sec-desc">管理 Nexus REST API 与 MCP 服务器。</div>
  </div>

  <div class="svc-row">
    <div class="svc-info">
      <div class="svc-name">REST API</div>
      <div class="svc-url" id="svc-api-url">http://127.0.0.1:7860</div>
    </div>
    <div class="svc-actions">
      <span id="svc-api-badge" class="badge badge-gray">未启动</span>
      <input type="text"   id="svc-api-host" value="127.0.0.1" style="width:120px">
      <input type="number" id="svc-api-port" value="7860"      style="width:72px">
      <button class="btn btn-primary btn-sm" id="svc-api-start" onclick="startSvc('api')"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm4.879-2.773 4.264 2.559a.25.25 0 0 1 0 .428l-4.264 2.559A.25.25 0 0 1 6 10.559V5.442a.25.25 0 0 1 .379-.215Z"/></svg> 启动</button>
      <button class="btn btn-danger  btn-sm" id="svc-api-stop" onclick="stopSvc('api')"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm5-3.25v6.5a.75.75 0 0 1-1.5 0v-6.5a.75.75 0 0 1 1.5 0Zm3 0v6.5a.75.75 0 0 1-1.5 0v-6.5a.75.75 0 0 1 1.5 0Z"/></svg> 停止</button>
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

<!-- ── Projects ──────────────────────────────────────── -->
<section class="section" id="sec-projects">
  <div class="sec-head">
    <div class="sec-title">项目</div>
    <div class="sec-desc">管理已索引的代码库，Nexus 会从中检索上下文供 AI 使用。</div>
  </div>
  <div class="form-sec">
    <div class="form-sec-title">添加项目</div>
    <div class="grid2" style="margin-bottom:10px">
      <div class="field">
        <label class="lbl">项目名称</label>
        <input type="text" id="proj-name" placeholder="myproject">
      </div>
      <div class="field">
        <label class="lbl">代码根目录</label>
        <div style="display:flex;gap:6px">
          <input type="text" id="proj-root" placeholder="/path/to/project" style="flex:1">
          <button class="btn btn-secondary btn-sm" onclick="openProjBrowse()" style="white-space:nowrap;height:34px"><svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor" style="margin-right:3px"><path d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2C6.07 1.26 5.55 1 5 1Z"/></svg>浏览</button>
        </div>
      </div>
    </div>
    <div id="proj-dir-browser" style="display:none;margin-bottom:10px;background:var(--surface3,#161b22);border:1px solid var(--border);border-radius:6px;overflow:hidden">
      <div style="display:flex;align-items:center;gap:6px;padding:6px 10px;border-bottom:1px solid var(--border);background:var(--surface2)">
        <button onclick="projDirBrowseUp()" style="background:none;border:none;cursor:pointer;color:var(--fg-muted);padding:2px 6px;border-radius:4px;font-size:12px">↑ 上级</button>
        <span id="proj-dir-browse-path" style="font-size:11px;color:var(--fg-muted);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span>
        <button onclick="selectProjDir()" style="background:var(--blue);color:#fff;border:none;cursor:pointer;padding:3px 10px;border-radius:4px;font-size:12px">选择此目录</button>
        <button onclick="document.getElementById('proj-dir-browser').style.display='none'" style="background:none;border:none;cursor:pointer;color:var(--fg-muted);font-size:12px;padding:2px 6px">✕</button>
      </div>
      <div id="proj-dir-browse-list" style="max-height:180px;overflow-y:auto;padding:4px 0"></div>
    </div>
    <div style="display:flex;gap:8px;align-items:center">
      <button class="btn btn-primary" onclick="indexProject()"><svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M2.75 14A1.75 1.75 0 0 1 1 12.25v-2.5a.75.75 0 0 1 1.5 0v2.5c0 .138.112.25.25.25h10.5a.25.25 0 0 0 .25-.25v-2.5a.75.75 0 0 1 1.5 0v2.5A1.75 1.75 0 0 1 13.25 14ZM11.78 4.72a.749.749 0 1 1-1.06 1.06L8.75 3.811V9.25a.75.75 0 0 1-1.5 0V3.811L5.28 5.78a.749.749 0 1 1-1.06-1.06l3.25-3.25a.749.749 0 0 1 1.06 0Z"/></svg> 开始索引</button>
      <label style="display:flex;align-items:center;gap:6px;font-size:13px;color:var(--fg-muted);cursor:pointer">
        <input type="checkbox" id="proj-rebuild" style="width:14px;height:14px"> 强制重建
      </label>
    </div>
    <div id="proj-log" style="display:none;margin-top:12px;background:var(--surface2);border-radius:6px;padding:12px;font-family:monospace;font-size:12px;color:var(--fg-muted);max-height:200px;overflow-y:auto;white-space:pre-wrap"></div>
  </div>
  <div class="form-sec">
    <div class="form-sec-title" style="display:flex;align-items:center;justify-content:space-between">
      已索引项目
      <button class="btn btn-secondary btn-sm" onclick="loadProjects()"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7.001 7.001 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.501 5.501 0 0 0 8 2.5ZM1.705 8.005a.75.75 0 0 1 .834.656A5.501 5.501 0 0 0 13.5 8.25c.001-.641-.107-1.26-.31-1.851a.75.75 0 1 1 1.421-.488A7 7 0 0 1 1.66 8.84a.75.75 0 0 1-.656-.834Z"/></svg> 刷新</button>
    </div>
    <div id="proj-list" style="margin-top:8px"></div>
  </div>
</section>

<!-- ── Chat ───────────────────────────────────────────── -->
<section class="section active" id="sec-chat" style="flex-direction:row;padding:0;overflow:hidden">
  <!-- Sessions sidebar -->
  <div id="chat-sessions-sidebar" style="width:220px;flex-shrink:0;display:flex;flex-direction:column;border-right:1px solid var(--border);background:var(--surface2);overflow:hidden">
    <div style="padding:12px 10px 8px;display:flex;align-items:center;justify-content:space-between;flex-shrink:0;border-bottom:1px solid var(--border)">
      <span style="font-size:12px;font-weight:600;opacity:.8">History</span>
      <button onclick="newSession()" style="background:none;border:none;cursor:pointer;color:var(--blue);padding:3px;border-radius:4px;display:flex;align-items:center;gap:4px;font-size:11px;font-weight:500" title="New conversation">
        <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z"/></svg>
        New
      </button>
    </div>
    <div id="web-session-list" style="flex:1;overflow-y:auto;padding:6px 6px"></div>
  </div>
  <!-- Chat main area -->
  <div style="flex:1;display:flex;flex-direction:column;min-width:0;overflow:hidden">
  <div id="chat-messages" style="flex:1;overflow-y:auto;padding:24px 10%;display:flex;flex-direction:column;gap:20px">
    <div id="chat-placeholder" style="text-align:center;color:var(--fg-muted);font-size:13px;margin:auto;padding:60px 0">
      <div style="font-size:40px;margin-bottom:16px">💬</div>
      <div style="font-size:15px;font-weight:500;color:var(--text)">开始与本地模型对话</div>
      <div style="font-size:12px;margin-top:8px;opacity:.6">自动注入代码上下文与历史记忆</div>
    </div>
  </div>
  <div id="web-activity-strip" style="display:none;align-items:center;gap:8px;padding:5px 10% 4px;flex-shrink:0;border-top:1px solid var(--border);background:var(--surface1,var(--bg))">
    <div id="web-activity-bars" style="display:inline-flex;align-items:center;gap:2px;flex-shrink:0">
      <span class="web-abar-s" style="height:7px"></span><span class="web-abar-s" style="height:11px;animation-delay:.12s"></span><span class="web-abar-s" style="height:6px;animation-delay:.24s"></span><span class="web-abar-s" style="height:9px;animation-delay:.36s"></span>
    </div>
    <span id="web-activity-title" style="font-size:11px;font-weight:600;color:var(--text);flex-shrink:0"></span>
    <span style="font-size:11px;color:var(--fg-muted);opacity:.5;flex-shrink:0">·</span>
    <span id="web-activity-sub" style="font-size:11px;color:var(--fg-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0"></span>
  </div>
  <div style="padding:12px 10% 20px;flex-shrink:0">
    <div id="chat-dir-picker" style="display:none;background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:8px">
      <div style="font-size:12px;color:var(--fg-muted);margin-bottom:6px">选择或输入项目目录路径，自动索引并切换到该项目</div>
      <div style="display:flex;gap:6px">
        <input type="text" id="chat-dir-input" placeholder="/path/to/your/project" style="flex:1;height:30px;font-size:12px" onkeydown="if(event.key==='Enter')indexFromChat()" oninput="clearDirBrowse()">
        <button class="btn btn-secondary btn-sm" onclick="openDirBrowse(document.getElementById('chat-dir-input').value)" style="white-space:nowrap"><svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor" style="margin-right:3px"><path d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2C6.07 1.26 5.55 1 5 1Z"/></svg>浏览</button>
        <button class="btn btn-secondary btn-sm" onclick="toggleDirPicker()">取消</button>
      </div>
      <div id="chat-dir-browser" style="display:none;margin-top:8px;background:var(--surface3,#161b22);border:1px solid var(--border);border-radius:6px;overflow:hidden">
        <div style="display:flex;align-items:center;gap:6px;padding:6px 10px;border-bottom:1px solid var(--border);background:var(--surface2)">
          <button onclick="dirBrowseUp()" style="background:none;border:none;cursor:pointer;color:var(--fg-muted);padding:2px 6px;border-radius:4px;font-size:12px" title="上一级">↑ 上级</button>
          <span id="dir-browse-path" style="font-size:11px;color:var(--fg-muted);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span>
          <button onclick="selectCurrentDir()" style="background:var(--blue);color:#fff;border:none;cursor:pointer;padding:3px 10px;border-radius:4px;font-size:12px">选择此目录</button>
        </div>
        <div id="dir-browse-list" style="max-height:180px;overflow-y:auto;padding:4px 0"></div>
      </div>
      <div id="chat-dir-log" style="display:none;margin-top:8px;font-family:monospace;font-size:11px;color:var(--fg-muted);max-height:80px;overflow-y:auto;white-space:pre-wrap;background:var(--surface3,#161b22);border-radius:4px;padding:6px"></div>
    </div>
    <div style="background:var(--surface2);border:1px solid var(--border);border-radius:12px;overflow:hidden;transition:border-color .15s" onfocusin="this.style.borderColor='var(--blue)'" onfocusout="this.style.borderColor='var(--border)'">
      <textarea id="chat-input" placeholder="给模型发送消息..." style="display:block;width:100%;resize:none;height:52px;max-height:200px;font-family:inherit;font-size:14px;background:transparent;border:none;color:var(--text);outline:none;line-height:1.6;overflow-y:auto;padding:14px 16px;box-sizing:border-box" onkeydown="chatKeydown(event)" oninput="this.style.height='52px';this.style.height=Math.min(this.scrollHeight,200)+'px'"></textarea>
      <!-- Secondary options panel (hidden by default) -->
      <div id="chat-opts-panel" style="display:none;padding:7px 12px;border-top:1px solid var(--border-s);background:var(--surface3,#161b22)">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <select id="chat-project" onchange="handleChatProjectChange(this.value)" style="width:120px;height:26px;font-size:11px;line-height:26px"></select>
          <button onclick="toggleDirPicker()" id="chat-dir-btn" style="background:none;border:1px solid var(--border);cursor:pointer;color:var(--fg-muted);padding:2px 7px;border-radius:5px;font-size:11px;white-space:nowrap;height:26px;display:flex;align-items:center;gap:3px" title="添加项目目录">
            <svg viewBox="0 0 16 16" width="10" height="10" fill="currentColor"><path d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2C6.07 1.26 5.55 1 5 1Z"/></svg> 添加目录
          </button>
          <div style="width:1px;height:14px;background:var(--border)"></div>
          <label style="display:flex;align-items:center;gap:4px;font-size:12px;color:var(--fg-muted);cursor:pointer;white-space:nowrap"><input type="checkbox" id="chat-rag" checked style="width:12px;height:12px;accent-color:var(--blue)"> RAG</label>
          <label style="display:flex;align-items:center;gap:4px;font-size:12px;color:var(--fg-muted);cursor:pointer;white-space:nowrap"><input type="checkbox" id="chat-mem" checked style="width:12px;height:12px;accent-color:var(--blue)"> 记忆</label>
          <div style="width:1px;height:14px;background:var(--border)"></div>
          <select id="chat-skill" style="max-width:140px;height:26px;font-size:11px;line-height:26px" title="选择 Skill 后，该 Skill 的 prompt 模板将注入到本次对话">
            <option value="">— Skill —</option>
          </select>
          <div style="flex:1"></div>
          <button onclick="fetchChatModels()" style="background:none;border:none;cursor:pointer;color:var(--fg-muted);padding:3px;border-radius:4px;display:flex;align-items:center" title="刷新模型列表"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7.001 7.001 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.501 5.501 0 0 0 8 2.5ZM1.705 8.005a.75.75 0 0 1 .834.656A5.501 5.501 0 0 0 13.5 8.25c.001-.641-.107-1.26-.31-1.851a.75.75 0 1 1 1.421-.488A7 7 0 0 1 1.66 8.84a.75.75 0 0 1-.656-.834Z"/></svg></button>
          <button onclick="clearChat()" style="background:none;border:none;cursor:pointer;color:var(--fg-muted);padding:3px;border-radius:4px;display:flex;align-items:center" title="清空对话"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M11 1.75V3h2.25a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1 0-1.5H5V1.75C5 .784 5.784 0 6.75 0h2.5C10.216 0 11 .784 11 1.75ZM4.496 6.675l.66 6.6a.25.25 0 0 0 .249.225h5.19a.25.25 0 0 0 .249-.225l.66-6.6a.75.75 0 0 1 1.492.149l-.66 6.6A1.748 1.748 0 0 1 10.595 15h-5.19a1.75 1.75 0 0 1-1.741-1.576l-.66-6.6a.75.75 0 1 1 1.492-.149Z"/></svg></button>
        </div>
        <div style="display:flex;align-items:center;gap:8px;justify-content:space-between;margin-top:8px">
          <div id="chat-project-health" style="display:none;flex:1;min-width:0;font-size:11px;color:var(--fg-muted);padding:6px 8px;border:1px solid var(--border);border-radius:6px;background:var(--surface2)"></div>
          <label style="display:flex;align-items:center;gap:5px;font-size:11px;color:var(--fg-muted);white-space:nowrap;cursor:pointer">
            <input type="checkbox" id="chat-debug" onchange="setChatDebug(this.checked)" style="width:12px;height:12px;accent-color:var(--blue)"> Debug trace
          </label>
        </div>
      </div>
      <div id="chat-toolbar" style="display:flex;align-items:center;gap:6px;padding:8px 12px;border-top:1px solid var(--border)">
        <!-- Mode buttons -->
        <div id="chat-mode-btns" style="display:flex;gap:2px;background:var(--surface3,#161b22);border:1px solid var(--border);border-radius:6px;padding:2px">
          <button onclick="setChatMode('chat')" id="mode-chat" class="mode-btn mode-active" style="padding:2px 8px;border-radius:4px;border:none;cursor:pointer;font-size:11px;white-space:nowrap">Chat</button>
          <button onclick="setChatMode('agent')" id="mode-agent" class="mode-btn" style="padding:2px 8px;border-radius:4px;border:none;cursor:pointer;font-size:11px;white-space:nowrap">Agent</button>
          <button onclick="setChatMode('plan')" id="mode-plan" class="mode-btn" style="padding:2px 8px;border-radius:4px;border:none;cursor:pointer;font-size:11px;white-space:nowrap">Plan</button>
        </div>
        <!-- right: model + context toggle + send -->
        <div style="flex:1"></div>
        <select id="chat-model" onchange="setChatModel(this.value)" style="max-width:180px">
          <option value="">— 加载模型 —</option>
        </select>
        <button id="chat-opts-btn" onclick="toggleChatOpts()" title="上下文与工具选项" style="background:none;border:1px solid var(--border);cursor:pointer;color:var(--fg-muted);width:28px;height:28px;border-radius:6px;display:flex;align-items:center;justify-content:center;transition:color .15s,border-color .15s,background .15s">
          <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M8 0a8.2 8.2 0 0 1 .701.031C9.444.095 9.99.645 9.99 1.31v.532c0 .487.354.877.803.952.372.061.739.142 1.099.241.494.134.862.55.862 1.073v.532c0 .57-.368.997-.846 1.087a6.5 6.5 0 0 0-2.23 1.137c-.423.322-.523.928-.174 1.327l.376.421a1.148 1.148 0 0 1-.083 1.592l-.376.376a1.148 1.148 0 0 1-1.592-.083l-.421-.376c-.399-.35-1.005-.25-1.327.174a6.5 6.5 0 0 0-1.137 2.23c-.09.478-.518.846-1.087.846h-.532c-.523 0-.939-.368-1.073-.862a8.88 8.88 0 0 1-.241-1.099c-.075-.449-.465-.803-.952-.803H1.31c-.665 0-1.215-.546-1.279-1.29A8.2 8.2 0 0 1 0 8a8.2 8.2 0 0 1 .031-.701C.095 6.556.645 6.01 1.31 6.01h.532c.487 0 .877-.354.952-.803.061-.372.142-.739.241-1.099.134-.494.55-.862 1.073-.862h.532c.57 0 .997.368 1.087.846a6.5 6.5 0 0 0 1.137 2.23c.322.423.928.523 1.327.174l.421-.376a1.148 1.148 0 0 1 1.592.083l.376.376a1.148 1.148 0 0 1-.083 1.592l-.376.421c-.35.399-.25 1.005.174 1.327a6.5 6.5 0 0 0 2.23 1.137c.478.09.846.518.846 1.087v.532c0 .523-.368.939-.862 1.073a8.88 8.88 0 0 1-1.099.241c-.449.075-.803.465-.803.952v.532c0 .665-.546 1.215-1.29 1.279A8.2 8.2 0 0 1 8 16a8.2 8.2 0 0 1-.701-.031C6.556 15.905 6.01 15.355 6.01 14.69v-.532c0-.487-.354-.877-.803-.952a8.88 8.88 0 0 1-1.099-.241c-.494-.134-.862-.55-.862-1.073v-.532c0-.57.368-.997.846-1.087a6.5 6.5 0 0 0 2.23-1.137c.423-.322.523-.928.174-1.327l-.376-.421a1.148 1.148 0 0 1 .083-1.592l.376-.376a1.148 1.148 0 0 1 1.592.083l.421.376c.399.35 1.005.25 1.327-.174a6.5 6.5 0 0 0 1.137-2.23c.09-.478.518-.846 1.087-.846h.532c.523 0 .939.368 1.073.862.099.36.18.727.241 1.099.075.449.465.803.952.803h.532c.665 0 1.215.546 1.279 1.29.02.23.031.463.031.701a8.2 8.2 0 0 1-.031.701c-.064.744-.614 1.29-1.279 1.29h-.532c-.487 0-.877.354-.952.803a8.88 8.88 0 0 1-.241 1.099c-.134.494-.55.862-1.073.862h-.532c-.57 0-.997-.368-1.087-.846a6.5 6.5 0 0 0-1.137-2.23c-.322-.423-.928-.523-1.327-.174l-.421.376a1.148 1.148 0 0 1-1.592-.083l-.376-.376a1.148 1.148 0 0 1 .083-1.592l.376-.421c.35-.399.25-1.005-.174-1.327a6.5 6.5 0 0 0-2.23-1.137C1.368 9.997 1 9.57 1 9v-.532c0-.523.368-.939.862-1.073.36-.099.727-.18 1.099-.241.449-.075.803-.465.803-.952V1.31c0-.665.546-1.215 1.29-1.279C5.8.031 5.9.031 6 .031a8 8 0 0 1 2 0ZM8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z"/></svg>
        </button>
        <button id="chat-send-btn" onclick="sendChat()" style="width:30px;height:30px;border-radius:7px;background:var(--blue);border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:opacity .15s" title="发送 (Enter)">
          <svg viewBox="0 0 16 16" width="13" height="13" fill="white"><path d="M.989 8 .064 2.68a1.342 1.342 0 0 1 1.85-1.462l13.402 5.744a1.13 1.13 0 0 1 0 2.076L1.913 14.782a1.343 1.343 0 0 1-1.85-1.463Z"/></svg>
        </button>
      </div>
    </div>
    <div style="text-align:center;font-size:11px;color:var(--fg-muted);margin-top:8px;opacity:.5">Enter 发送 · Shift+Enter 换行</div>
  </div>
  </div><!-- end chat-main -->
</section>

<!-- ── Memory ──────────────────────────────────────────── -->
<section class="section" id="sec-memory">
  <div class="sec-head">
    <div class="sec-title">记忆</div>
    <div class="sec-desc">持久化存储的 AI 记忆，跨会话保留上下文。</div>
  </div>
  <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap">
    <input type="text" id="mem-search" placeholder="语义搜索..." style="flex:1;min-width:200px" oninput="debounceMemSearch()">
    <select id="mem-filter-type" onchange="loadMemories()" style="width:130px">
      <option value="">全部类型</option>
      <option value="fact">事实</option>
      <option value="decision">决策</option>
      <option value="session">会话</option>
      <option value="code">代码</option>
      <option value="note">笔记</option>
    </select>
    <button class="btn btn-secondary" onclick="loadMemories()"><svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7.001 7.001 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.501 5.501 0 0 0 8 2.5ZM1.705 8.005a.75.75 0 0 1 .834.656A5.501 5.501 0 0 0 13.5 8.25c.001-.641-.107-1.26-.31-1.851a.75.75 0 1 1 1.421-.488A7 7 0 0 1 1.66 8.84a.75.75 0 0 1-.656-.834Z"/></svg> 刷新</button>
  </div>
  <div class="form-sec" style="margin-bottom:16px">
    <div class="form-sec-title">手动添加记忆</div>
    <div class="grid2" style="margin-bottom:8px">
      <div class="field">
        <label class="lbl">类型</label>
        <select id="mem-add-type">
          <option value="fact">事实</option>
          <option value="decision">决策</option>
          <option value="note">笔记</option>
          <option value="code">代码</option>
          <option value="session">会话</option>
        </select>
      </div>
      <div class="field">
        <label class="lbl">项目（可选）</label>
        <input type="text" id="mem-add-project" placeholder="localrag">
      </div>
    </div>
    <div class="field" style="margin-bottom:8px">
      <label class="lbl">内容</label>
      <textarea id="mem-add-content" placeholder="记录一条记忆..." style="width:100%;resize:vertical;min-height:70px;font-family:inherit;font-size:13px;padding:8px;background:var(--surface2);border:1px solid var(--border);border-radius:6px;color:var(--text);box-sizing:border-box"></textarea>
    </div>
    <button class="btn btn-primary btn-sm" onclick="addMemory()"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z"/></svg> 保存记忆</button>
  </div>
  <div id="mem-list" style="display:flex;flex-direction:column;gap:8px"></div>
  <div id="mem-empty" style="display:none;text-align:center;color:var(--fg-muted);font-size:13px;padding:32px">还没有记忆。对话或手动添加后将显示在这里。</div>
</section>

<!-- ── Status ─────────────────────────────────────────── -->
<section class="section" id="sec-status">
  <div class="sec-head">
    <div class="sec-title">状态</div>
    <div class="sec-desc">索引统计与服务健康检查。</div>
  </div>
  <div style="display:flex;gap:10px;align-items:center;margin-bottom:20px">
    <input type="text" id="st-project" placeholder="项目名" style="width:180px">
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
  if (id === 'chat') {
    if (document.getElementById('chat-model').options.length <= 1) fetchChatModels()
    if (document.getElementById('chat-skill').options.length <= 1) loadChatSkills()
    renderWebSessionList()
  }
  if (id === 'projects') loadProjects()
  if (id === 'memory') loadMemories()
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
  if (status === 'running') {
    const pidText = pid ? ` (PID ${pid})` : ''
    el.className='badge badge-green'; el.innerHTML=`${IC_DOT_ON} 运行中${pidText}`
  }
  else { el.className='badge badge-gray'; el.innerHTML=`${IC_DOT_OFF} 已停止` }
}

function syncApiServiceControls(info) {
  const host = document.getElementById('svc-api-host')
  const port = document.getElementById('svc-api-port')
  const start = document.getElementById('svc-api-start')
  const stop = document.getElementById('svc-api-stop')
  if (!host || !port || !start || !stop) return

  const embedded = Boolean(info?.embedded)
  const actualPort = info?.port || ''
  if (actualPort) port.value = actualPort

  host.disabled = embedded
  port.disabled = embedded
  start.disabled = embedded
  stop.disabled = embedded

  const title = embedded ? '当前 UI 进程已内置 REST API，无需单独启动或停止' : ''
  start.title = title
  stop.title = title
}

async function pollSvcs() {
  try {
    const d = await (await fetch('/ui/api/services')).json()
    for (const [n,i] of Object.entries(d)) {
      setBadge(n, i.status, i.pid)
      if (i.url && document.getElementById(`svc-${n}-url`)) {
        document.getElementById(`svc-${n}-url`).textContent = i.url
      }
      if (i.port && document.getElementById(`svc-${n}-port`)) {
        document.getElementById(`svc-${n}-port`).value = i.port
      }
      if (n === 'api') syncApiServiceControls(i)
    }
    return d
  } catch {}
  return null
}

async function ensureUiServices() {
  const services = await pollSvcs()
  if (services?.mcp?.status !== 'running') {
    await startSvc('mcp')
    await pollSvcs()
  }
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
  const proj = document.getElementById('st-project').value.trim()
  if (!proj) { toast('请输入项目名'); return }
  try {
    const d = await (await fetch('/ui/api/status?project='+encodeURIComponent(proj))).json()
    document.getElementById('stat-grid').innerHTML = [
      ['向量节点', d.vector_nodes??'—'],['BM25 节点', d.bm25_nodes??'—'],
      ['已索引文件', d.indexed_files??'—'],['后端', d.backend??'—'],
      ['索引状态', d.indexed ? (d.empty ? '空索引' : (d.stale ? '需刷新' : '健康')) : '未索引'],['工作区', d.workspace_root||'—'],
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

// ── Projects ──────────────────────────────────────────────────────────────────
function toggleDirPicker() {
  const p = document.getElementById('chat-dir-picker')
  p.style.display = p.style.display === 'none' ? 'block' : 'none'
  if (p.style.display === 'block') document.getElementById('chat-dir-input').focus()
}

let _dirBrowseCurrent = ''
async function openDirBrowse(path) {
  const browser = document.getElementById('chat-dir-browser')
  browser.style.display = 'block'
  await loadDirBrowse(path || '')
}
function clearDirBrowse() {
  document.getElementById('chat-dir-browser').style.display = 'none'
}
async function loadDirBrowse(path) {
  const list = document.getElementById('dir-browse-list')
  const pathEl = document.getElementById('dir-browse-path')
  list.innerHTML = '<div style="padding:8px 12px;color:var(--fg-muted);font-size:12px">加载中...</div>'
  try {
    const r = await fetch('/ui/api/browse?path=' + encodeURIComponent(path))
    const d = await r.json()
    if (d.error) { list.innerHTML = `<div style="padding:8px 12px;color:#f85149;font-size:12px">${X(d.error)}</div>`; return }
    _dirBrowseCurrent = d.path
    pathEl.textContent = d.path
    pathEl.title = d.path
    document.getElementById('chat-dir-input').value = d.path
    const dirs = d.entries.filter(e => e.is_dir)
    if (!dirs.length) {
      list.innerHTML = '<div style="padding:8px 12px;color:var(--fg-muted);font-size:12px">（无子目录）</div>'
      return
    }
    list.innerHTML = dirs.map(e =>
      `<div data-path="${e.path.replace(/"/g,'&quot;')}" class="dir-entry" style="display:flex;align-items:center;gap:8px;padding:5px 12px;cursor:pointer;font-size:12px;color:var(--text)" onmouseover="this.style.background='var(--surface2)'" onmouseout="this.style.background=''">
        <svg viewBox="0 0 16 16" width="12" height="12" fill="var(--blue)" style="flex-shrink:0;pointer-events:none"><path d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2C6.07 1.26 5.55 1 5 1Z"/></svg>
        <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;pointer-events:none">${X(e.name)}</span>
      </div>`
    ).join('')
    list.onclick = e => { const el = e.target.closest('.dir-entry'); if (el) loadDirBrowse(el.dataset.path) }
  } catch(err) {
    list.innerHTML = `<div style="padding:8px 12px;color:#f85149;font-size:12px">请求失败: ${X(String(err))}</div>`
  }
}
async function dirBrowseUp() {
  const pathEl = document.getElementById('dir-browse-path')
  const cur = pathEl.textContent || _dirBrowseCurrent
  if (!cur) return
  const parts = cur.replace(/\\/g, '/').split('/').filter(Boolean)
  parts.pop()
  const parent = (parts.length ? '/' + parts.join('/') : '/') || '/'
  await loadDirBrowse(parent)
}
function selectCurrentDir() {
  document.getElementById('chat-dir-browser').style.display = 'none'
  const path = document.getElementById('chat-dir-input').value
  if (path) indexFromChat()
}

// Projects page dir browser (reuses same backend, different DOM)
let _projDirCurrent = ''
async function openProjBrowse() {
  const browser = document.getElementById('proj-dir-browser')
  browser.style.display = 'block'
  await loadProjDirBrowse(document.getElementById('proj-root').value || '')
}
async function loadProjDirBrowse(path) {
  const list = document.getElementById('proj-dir-browse-list')
  const pathEl = document.getElementById('proj-dir-browse-path')
  list.innerHTML = '<div style="padding:8px 12px;color:var(--fg-muted);font-size:12px">加载中...</div>'
  try {
    const r = await fetch('/ui/api/browse?path=' + encodeURIComponent(path))
    const d = await r.json()
    if (d.error) { list.innerHTML = `<div style="padding:8px 12px;color:#f85149;font-size:12px">${X(d.error)}</div>`; return }
    _projDirCurrent = d.path
    pathEl.textContent = d.path
    pathEl.title = d.path
    document.getElementById('proj-root').value = d.path
    const dirs = d.entries.filter(e => e.is_dir)
    if (!dirs.length) { list.innerHTML = '<div style="padding:8px 12px;color:var(--fg-muted);font-size:12px">（无子目录）</div>'; return }
    list.innerHTML = dirs.map(e =>
      `<div data-path="${e.path.replace(/"/g,'&quot;')}" class="proj-dir-entry" style="display:flex;align-items:center;gap:8px;padding:5px 12px;cursor:pointer;font-size:12px;color:var(--text)" onmouseover="this.style.background='var(--surface2)'" onmouseout="this.style.background=''">
        <svg viewBox="0 0 16 16" width="12" height="12" fill="var(--blue)" style="flex-shrink:0;pointer-events:none"><path d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2C6.07 1.26 5.55 1 5 1Z"/></svg>
        <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;pointer-events:none">${X(e.name)}</span>
      </div>`
    ).join('')
    list.onclick = e => { const el = e.target.closest('.proj-dir-entry'); if (el) loadProjDirBrowse(el.dataset.path) }
  } catch(err) {
    list.innerHTML = `<div style="padding:8px 12px;color:#f85149;font-size:12px">请求失败: ${X(String(err))}</div>`
  }
}
async function projDirBrowseUp() {
  const cur = document.getElementById('proj-dir-browse-path').textContent || _projDirCurrent
  if (!cur) return
  const parts = cur.replace(/\\/g, '/').split('/').filter(Boolean)
  parts.pop()
  await loadProjDirBrowse((parts.length ? '/' + parts.join('/') : '/') || '/')
}
function selectProjDir() {
  document.getElementById('proj-dir-browser').style.display = 'none'
  const path = document.getElementById('proj-root').value
  if (path && !document.getElementById('proj-name').value) {
    document.getElementById('proj-name').value = path.replace(/\\/g,'/').split('/').filter(Boolean).pop() || ''
  }
  if (path) indexProject()
}

async function indexFromChat() {
  const root = document.getElementById('chat-dir-input').value.trim()
  if (!root) { toast('请输入目录路径'); return }
  const name = root.replace(/\\/g,'/').split('/').filter(Boolean).pop() || 'project'
  // save root for background re-index on each chat message
  try { const m = JSON.parse(localStorage.getItem('nexus_proj_roots') || '{}'); m[name] = root; localStorage.setItem('nexus_proj_roots', JSON.stringify(m)) } catch(_) {}
  document.getElementById('chat-dir-picker').style.display = 'none'
  document.getElementById('chat-dir-input').value = ''
  // fire-and-forget background index, switch project selector when done
  fetch('/v1/index', {
    method: 'POST',
    headers: {'Content-Type':'application/json'},
    body: JSON.stringify({root, project: name, rebuild: false}),
  }).then(() => loadProjects().then(() => {
    const sel = document.getElementById('chat-project')
    for (let o of sel.options) if (o.value === name) { sel.value = name; break }
  })).catch(() => {})
}

async function loadProjects() {
  const list = document.getElementById('proj-list')
  try {
    const r = await fetch('/v1/projects')
    if (!r.ok) throw new Error(r.status)
    const d = await r.json()
    if (!d.projects?.length) { list.innerHTML = '<div style="color:var(--fg-muted);font-size:13px">暂无项目</div>'; return }
  const rows = await Promise.all(d.projects.map(async p => {
    let stats = {vector_nodes:0, indexed_files:0, indexed:false, empty:true, stale:false}
    try { const s = await fetch(`/v1/status/${p}`); stats = await s.json() } catch {}
    try {
      if (stats.workspace_root) {
        const roots = JSON.parse(localStorage.getItem('nexus_proj_roots') || '{}')
        roots[p] = stats.workspace_root
        localStorage.setItem('nexus_proj_roots', JSON.stringify(roots))
      }
    } catch (_) {}
    const healthBadge = !stats.indexed
      ? '<span class="badge badge-gray">未索引</span>'
      : stats.empty
        ? '<span class="badge" style="background:rgba(240,136,62,.14);color:var(--orange)">空索引</span>'
        : stats.stale
          ? '<span class="badge" style="background:rgba(240,136,62,.14);color:var(--orange)">需刷新</span>'
          : '<span class="badge badge-green">健康</span>'
    const canDelete = true
    return `<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:var(--surface2);border-radius:6px;margin-bottom:6px">
      <div>
        <div style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:500;color:var(--text)">${p}${healthBadge}</div>
        <div style="font-size:11px;color:var(--fg-muted);margin-top:2px">${stats.indexed_files||0} 文件 · ${stats.vector_nodes||0} 向量节点${stats.last_updated ? ' · 更新于 '+stats.last_updated : ''}${stats.workspace_root ? ' · '+stats.workspace_root : ''}</div>
      </div>
      <div style="display:flex;gap:6px">
        <button class="btn btn-secondary btn-sm" onclick="reindexProject('${p}', ${JSON.stringify(stats.workspace_root || '')})">重新索引</button>
        ${canDelete ? `<button class="btn btn-sm" style="background:rgba(248,81,73,.12);color:#f85149;border-color:rgba(248,81,73,.3)" onclick="deleteProject('${p}')">删除</button>` : ''}
      </div>
    </div>`
  }))
    list.innerHTML = rows.join('')
    const sel = document.getElementById('chat-project')
    const prev = sel.value
    sel.innerHTML = '<option value="">— 选择项目 —</option>' + d.projects.map(p => `<option value="${p}">${p}</option>`).join('')
    if (prev && d.projects.includes(prev)) sel.value = prev
    await refreshChatProjectHealth(sel.value)
    _loadSessionsFromStorage()
  } catch(e) {
    list.innerHTML = `<div style="color:#f85149;font-size:13px">加载失败: ${e.message} — 请确认 API 服务已启动</div>`
  }
}

async function deleteProject(name) {
  if (!confirm(`确定要删除项目 "${name}" 的全部索引数据吗？`)) return
  const r = await fetch(`/v1/projects/${encodeURIComponent(name)}`, {method:'DELETE'})
  if (r.ok) { toast(`已删除项目: ${name}`); loadProjects() }
  else { const d = await r.json(); toast('删除失败: ' + (d.detail||r.status)) }
}

async function indexProject() {
  const root = document.getElementById('proj-root').value.trim()
  const name = document.getElementById('proj-name').value.trim() || root.replace(/\\/g,'/').split('/').filter(Boolean).pop() || ''
  const rebuild = document.getElementById('proj-rebuild').checked
  if (!root) { toast('请输入代码根目录'); return }
  if (!name) { toast('无法从目录推断项目名'); return }
  const log = document.getElementById('proj-log')
  log.style.display = 'block'; log.textContent = ''
  const url = `/ui/api/index/stream?root=${encodeURIComponent(root)}&project=${encodeURIComponent(name)}&rebuild=${rebuild?1:0}`
  const src = new EventSource(url)
  src.onmessage = e => { log.textContent += e.data + '\n'; log.scrollTop = log.scrollHeight }
  src.onerror = () => { src.close(); loadProjects() }
}

async function reindexProject(name, rootHint='') {
  document.getElementById('proj-name').value = name
  document.getElementById('proj-rebuild').checked = true
  let root = rootHint || ''
  if (!root) {
    try {
      const roots = JSON.parse(localStorage.getItem('nexus_proj_roots') || '{}')
      root = roots[name] || ''
    } catch (_) {}
  }
  if (!root) {
    try {
      const r = await fetch('/ui/api/status?project=' + encodeURIComponent(name))
      if (r.ok) {
        const d = await r.json()
        root = d.workspace_root || ''
      }
    } catch (_) {}
  }
  document.getElementById('proj-root').value = root
  if (root) {
    toast(`已载入 ${name} 的根目录，开始重新索引`)
    indexProject()
    return
  }
  toast(`未找到 ${name} 的根目录，请先在上方填写或浏览选择目录`)
}

// ── Chat sessions ──────────────────────────────────────────────────────────────
let _chatHistory = []
let _chatStreaming = false
let _chatMode = 'chat'  // 'chat' | 'agent' | 'plan'
let _sessions = []
let _currentSessionId = null
const _MAX_SESSIONS = 50

function _genSessId() { return 'sess_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7) }

function _sessTitle(messages) {
  const first = messages.find(m => m.role === 'user')
  if (!first) return 'New conversation'
  const txt = typeof first.content === 'string' ? first.content : 'New conversation'
  return txt.slice(0, 48).trim() + (txt.length > 48 ? '…' : '')
}

function _relTime(ts) {
  if (!ts) return ''
  const d = Date.now() - ts
  if (d < 60000) return 'just now'
  if (d < 3600000) return Math.floor(d / 60000) + 'm ago'
  if (d < 86400000) return Math.floor(d / 3600000) + 'h ago'
  if (d < 7 * 86400000) return Math.floor(d / 86400000) + 'd ago'
  return new Date(ts).toLocaleDateString()
}

function _chatSessionScope() {
  const project = document.getElementById('chat-project')?.value || ''
  return project ? `project:${project}` : 'global'
}

function _saveSessions() {
  try { localStorage.setItem(`nexus_sessions:${_chatSessionScope()}`, JSON.stringify(_sessions)) } catch(_) {}
}

function _loadSessionsFromStorage() {
  try { _sessions = JSON.parse(localStorage.getItem(`nexus_sessions:${_chatSessionScope()}`) || '[]') } catch(_) { _sessions = [] }
  _currentSessionId = null
  _chatHistory = []
  const box = document.getElementById('chat-messages')
  if (box) {
    box.innerHTML = '<div id="chat-placeholder" style="text-align:center;color:var(--fg-muted);font-size:13px;margin:auto;padding:40px 0"><div style="font-size:32px;margin-bottom:12px">💬</div><div>开始与本地模型对话</div></div>'
  }
  renderWebSessionList()
}

function handleChatProjectChange(projectName) {
  saveCurrentSession()
  refreshChatProjectHealth(projectName)
  _loadSessionsFromStorage()
}

function renderWebSessionList() {
  const list = document.getElementById('web-session-list')
  if (!list) return
  if (!_sessions.length) {
    list.innerHTML = '<div style="text-align:center;color:var(--fg-muted);font-size:12px;padding:24px 8px;opacity:.5">No history yet</div>'
    return
  }
  list.innerHTML = _sessions.map(s => {
    const active = s.id === _currentSessionId
    return `<div class="wsess-item${active ? ' wsess-active' : ''}" onclick="switchSession('${X(s.id)}')" title="${X(s.title || '')}">
      <div class="wsess-body">
        <div class="wsess-title">${X(s.title || 'New conversation')}</div>
        <div class="wsess-meta">${X(_relTime(s.updatedAt))} · ${X(s.mode || 'chat')}</div>
      </div>
      <button class="wsess-del" onclick="event.stopPropagation();deleteSession('${X(s.id)}')" title="Delete">
        <svg viewBox="0 0 16 16" width="10" height="10" fill="currentColor"><path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734L9.06 8l3.22 3.22a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215L8 9.06l-3.22 3.22a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"/></svg>
      </button>
    </div>`
  }).join('')
}

function saveCurrentSession() {
  if (_chatHistory.length < 2) return
  const now = Date.now()
  const title = _sessTitle(_chatHistory)
  if (_currentSessionId) {
    const idx = _sessions.findIndex(s => s.id === _currentSessionId)
    if (idx >= 0) {
      _sessions[idx] = { ..._sessions[idx], title, messages: [..._chatHistory], updatedAt: now, mode: _chatMode }
      _sessions.sort((a, b) => b.updatedAt - a.updatedAt)
    } else {
      _sessions.unshift({ id: _currentSessionId, title, messages: [..._chatHistory], createdAt: now, updatedAt: now, mode: _chatMode })
    }
  } else {
    _currentSessionId = _genSessId()
    _sessions.unshift({ id: _currentSessionId, title, messages: [..._chatHistory], createdAt: now, updatedAt: now, mode: _chatMode })
  }
  if (_sessions.length > _MAX_SESSIONS) _sessions.splice(_MAX_SESSIONS)
  _saveSessions()
  renderWebSessionList()
}

function newSession() {
  saveCurrentSession()
  _chatHistory = []
  _currentSessionId = null
  const box = document.getElementById('chat-messages')
  box.innerHTML = '<div id="chat-placeholder" style="text-align:center;color:var(--fg-muted);font-size:13px;margin:auto;padding:40px 0"><div style="font-size:32px;margin-bottom:12px">💬</div><div>开始与本地模型对话</div></div>'
  renderWebSessionList()
}

function switchSession(id) {
  saveCurrentSession()
  const s = _sessions.find(s => s.id === id)
  if (!s) return
  _currentSessionId = s.id
  _chatHistory = [...(s.messages || [])]
  if (s.mode) setChatMode(s.mode)
  // Re-render chat history
  const box = document.getElementById('chat-messages')
  box.innerHTML = ''
  _chatHistory.forEach(m => {
    if (m.role === 'user') _appendUserMsg(m.content)
    else if (m.role === 'assistant') {
      const msgId = 'ai-' + Date.now() + Math.random()
      const els = _appendAiMsg(msgId)
      els.content.innerHTML = _renderContent(m.content || '')
      els.stopThinking && els.stopThinking('Completed')
    }
  })
  renderWebSessionList()
}

function deleteSession(id) {
  _sessions = _sessions.filter(s => s.id !== id)
  _saveSessions()
  if (_currentSessionId === id) {
    _currentSessionId = null
    _chatHistory = []
    const box = document.getElementById('chat-messages')
    box.innerHTML = '<div id="chat-placeholder" style="text-align:center;color:var(--fg-muted);font-size:13px;margin:auto;padding:40px 0"><div style="font-size:32px;margin-bottom:12px">💬</div><div>开始与本地模型对话</div></div>'
  }
  renderWebSessionList()
}

function setChatMode(mode) {
  _chatMode = mode
  document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('mode-active'))
  document.getElementById('mode-' + mode).classList.add('mode-active')
  const ragLbl = document.getElementById('chat-rag').closest('label')
  const memLbl = document.getElementById('chat-mem').closest('label')
  if (ragLbl) ragLbl.style.opacity = mode === 'chat' ? '1' : '.4'
  if (memLbl) memLbl.style.opacity = mode === 'chat' ? '1' : '.4'
}

function setChatDebug(enabled) {
  try { localStorage.setItem('nexus_chat_debug', enabled ? '1' : '0') } catch (_) {}
}

function isChatDebugEnabled() {
  return Boolean(document.getElementById('chat-debug')?.checked)
}

function setChatModel(model) {
  try {
    if (model) localStorage.setItem('nexus_chat_model', model)
    else localStorage.removeItem('nexus_chat_model')
  } catch (_) {}
}

function getSavedChatModel() {
  try { return localStorage.getItem('nexus_chat_model') || '' } catch (_) { return '' }
}

async function refreshChatProjectHealth(projectName = '') {
  const el = document.getElementById('chat-project-health')
  if (!el) return
  const project = projectName || document.getElementById('chat-project')?.value || ''
  if (!project) {
    el.style.display = 'none'
    el.innerHTML = ''
    return
  }
  try {
    const r = await fetch('/ui/api/status?project=' + encodeURIComponent(project))
    if (!r.ok) throw new Error(String(r.status))
    const d = await r.json()
    const hasRoot = Boolean(d.workspace_root)
    const state = !d.indexed
      ? hasRoot
        ? { label: '未索引', color: 'var(--fg-muted)', action: '开始索引', actionFn: 'reindexCurrentChatProject()', note: '项目已绑定目录，但还没有可用索引' }
        : { label: '未索引', color: 'var(--fg-muted)', action: '绑定目录', actionFn: 'toggleDirPicker()', note: '请先绑定项目目录，再创建索引' }
      : d.empty
        ? { label: '空索引', color: 'var(--orange)', action: '重新索引', actionFn: 'reindexCurrentChatProject()', note: '索引存在，但当前没有可用文件或向量节点' }
        : d.stale
          ? { label: '需刷新', color: 'var(--orange)', action: '重新索引', actionFn: 'reindexCurrentChatProject()', note: '检测到仓库变化或索引已过期，建议重新索引' }
          : { label: '健康', color: 'var(--green)', action: '', actionFn: '', note: '当前项目索引可直接用于检索和 Agent 工作流' }
    const secondary = d.workspace_root ? X(d.workspace_root) : '尚未绑定工作区目录'
    const meta = `${d.indexed_files || 0} 文件 · ${d.vector_nodes || 0} 向量节点`
    el.style.display = 'block'
    el.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <div style="min-width:0;display:flex;flex-direction:column;gap:2px">
          <div style="display:flex;align-items:center;gap:8px">
            <strong style="font-size:11px;color:var(--text)">${X(project)}</strong>
            <span style="font-size:11px;color:${state.color}">${state.label}</span>
            <span style="font-size:11px;color:var(--fg-muted)">${meta}</span>
          </div>
          <div style="font-size:10px;color:var(--fg-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${secondary}</div>
          <div style="font-size:10px;color:var(--fg-muted)">${state.note || ''}</div>
        </div>
        ${state.action ? `<button class="btn btn-secondary btn-sm" onclick="${state.actionFn}" style="white-space:nowrap">${state.action}</button>` : ''}
      </div>`
  } catch (e) {
    el.style.display = 'block'
    el.innerHTML = `<span style="color:#f85149">项目状态加载失败: ${X(e.message || String(e))}</span>`
  }
}

function reindexCurrentChatProject() {
  const project = document.getElementById('chat-project')?.value || ''
  if (!project) return
  const roots = JSON.parse(localStorage.getItem('nexus_proj_roots') || '{}')
  const root = roots[project] || ''
  if (!root) {
    toggleDirPicker()
    toast(`请先为 ${project} 绑定目录`)
    return
  }
  document.getElementById('chat-dir-input').value = root
  indexFromChat()
}

function toggleChatOpts() {
  const panel = document.getElementById('chat-opts-panel')
  const btn   = document.getElementById('chat-opts-btn')
  const open  = panel.style.display === 'none'
  panel.style.display = open ? 'block' : 'none'
  btn.style.color        = open ? 'var(--blue)' : 'var(--fg-muted)'
  btn.style.borderColor  = open ? 'var(--blue)' : 'var(--border)'
  btn.style.background   = open ? 'rgba(88,166,255,.1)' : 'none'
}

async function fetchChatModels() {
  try {
    const r = await fetch('/v1/models')
    const d = await r.json()
    const models = (d.data||[]).filter(m => m.id && !m.id.toLowerCase().includes('embed'))
    const sel = document.getElementById('chat-model')
    if (!models.length) { toast('未获取到模型，请确认 API 服务已启动'); return }
    const prev = sel.value || getSavedChatModel()
    sel.innerHTML = models.map(m => `<option value="${m.id}">${m.id}</option>`).join('')
    if (prev && models.find(m => m.id === prev)) {
      sel.value = prev
    }
    setChatModel(sel.value)
  } catch(e) { toast('获取模型失败: ' + e.message) }
}

async function loadChatSkills() {
  try {
    const r = await fetch('/v1/skills')
    if (!r.ok) return
    const d = await r.json()
    const skills = d.skills || []
    if (!skills.length) return
    const sel = document.getElementById('chat-skill')
    const prev = sel.value
    sel.innerHTML = '<option value="">— Skill —</option>' +
      skills.map(s => `<option value="${s.slug}" title="${X(s.description)}">${s.category}/${s.name}</option>`).join('')
    if (prev) sel.value = prev
  } catch(e) { console.warn('loadChatSkills:', e) }
}

function clearChat() { newSession() }

function chatKeydown(e) {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat() }
}

function _escHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;') }

function _renderContent(text) {
  // basic code block rendering
  return _escHtml(text).replace(/```([\s\S]*?)```/g, '<pre style="background:var(--surface3,#1e1e1e);border-radius:6px;padding:10px 12px;overflow-x:auto;font-size:12px;margin:6px 0;white-space:pre">$1</pre>')
                       .replace(/`([^`]+)`/g, '<code style="background:var(--surface3,#1e1e1e);padding:1px 5px;border-radius:3px;font-size:12px">$1</code>')
}

function _formatSecs(ms) {
  return `${Math.max(0, Math.round(ms / 1000))}s`
}

function _toolSummary(evt) {
  return evt.summary || evt.name || '处理中'
}

function _reviewStatTotal(files, key) {
  return (files || []).reduce((sum, file) => sum + Math.max(0, Number(file[key]) || 0), 0)
}

function _renderReviewChangesCard(files, opts={}) {
  const items = (files || []).slice(0, opts.limit || 8)
  if (!items.length) return ''
  const totalCount = Number((files || []).length || items.length || 0)
  const totalAdded = _reviewStatTotal(files, 'added')
  const totalDeleted = _reviewStatTotal(files, 'deleted')
  const subtitle = opts.subtitle ? `<div class="worktree-more" style="margin:6px 0 10px">${X(opts.subtitle)}</div>` : ''
  return `
    <details class="worktree-card"${opts.open ? ' open' : ''}>
      <summary class="worktree-head">
        <div class="worktree-title">${totalCount} file changed${totalCount === 1 ? '' : 'd'} <span class="worktree-stat"><span class="worktree-added">+${totalAdded}</span> / <span class="worktree-deleted">-${totalDeleted}</span></span></div>
        <div class="worktree-summary">Review changes</div>
      </summary>
      <div class="worktree-list">
        ${subtitle}
        ${items.map(f => {
          const hasDiff = Boolean((f.diff || '').trim())
          if (!hasDiff) {
            return `
              <div class="worktree-row">
                <div class="worktree-path">${X(f.path)}</div>
                <div class="worktree-badge">${X(f.status || 'modified')}</div>
                <div class="worktree-stat"><span class="worktree-added">+${f.added ?? 0}</span> / <span class="worktree-deleted">-${f.deleted ?? 0}</span></div>
              </div>
            `
          }
          return `
            <details class="worktree-row has-diff">
              <summary class="worktree-row-head">
                <div class="worktree-path">${X(f.path)}</div>
                <div class="worktree-badge">${X(f.status || 'modified')}</div>
                <div class="worktree-stat"><span class="worktree-added">+${f.added ?? 0}</span> / <span class="worktree-deleted">-${f.deleted ?? 0}</span></div>
              </summary>
              <div class="worktree-diff-label">Diff preview</div>
              <pre class="worktree-diff">${X(f.diff || '')}</pre>
            </details>
          `
        }).join('')}
        ${totalCount > items.length ? `<div class="worktree-more">+${totalCount - items.length} more files</div>` : ''}
      </div>
    </details>`
}

async function _loadWorktreeSummary(projectName = '') {
  try {
    const roots = JSON.parse(localStorage.getItem('nexus_proj_roots') || '{}')
    const project = projectName || document.getElementById('chat-project')?.value || ''
    const root = project ? (roots[project] || '') : ''
    const qs = new URLSearchParams()
    if (project) qs.set('project', project)
    if (root) qs.set('root', root)
    const r = await fetch('/ui/api/worktree' + (qs.toString() ? '?' + qs.toString() : ''))
    if (!r.ok) return null
    const d = await r.json()
    return d.files?.length ? d : null
  } catch {
    return null
  }
}

function _renderWorktreeCard(data) {
  return _renderReviewChangesCard(data.files || [], {
    subtitle: 'Workspace snapshot of repository changes detected for this run.',
    open: false,
  })
}

function _renderFileChangeCard(files) {
  return _renderReviewChangesCard(files || [], {
    subtitle: 'Task-scoped file edits captured directly from agent write operations.',
    open: true,
  })
}

function _appendUserMsg(text) {
  const box = document.getElementById('chat-messages')
  document.getElementById('chat-placeholder')?.remove()
  const div = document.createElement('div')
  div.style.cssText = 'display:flex;justify-content:flex-end;margin-bottom:4px'
  div.innerHTML = `<div style="max-width:72%;background:color-mix(in srgb,var(--surface2) 92%,#141414 8%);color:var(--text);border:1px solid color-mix(in srgb,var(--border) 78%,transparent);border-radius:12px 12px 3px 12px;padding:10px 14px;font-size:13px;line-height:1.6;white-space:pre-wrap">${_escHtml(text)}</div>`
  box.appendChild(div)
  box.scrollTop = box.scrollHeight
}

function _appendAiMsg(id) {
  const box = document.getElementById('chat-messages')
  document.getElementById('chat-placeholder')?.remove()
  const wrap = document.createElement('div')
  wrap.style.cssText = 'display:flex;gap:10px;align-items:flex-start;margin-bottom:4px'
  wrap.innerHTML = `
    <div style="width:28px;height:28px;border-radius:50%;background:linear-gradient(135deg,#58a6ff,#a371f7);display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:2px">
      <svg viewBox="0 0 16 16" width="13" height="13" fill="white"><path d="M9.504.43a1.516 1.516 0 0 1 2.437 1.713L10.415 5.5h2.123c1.57 0 2.454 1.764 1.514 3.033L6.835 15.502a1.516 1.516 0 0 1-2.738-1.22l1.09-3.853H3.01c-1.55 0-2.437-1.737-1.534-2.998L9.504.43Z"/></svg>
    </div>
    <div style="flex:1;min-width:0">
      <div id="${id}-think" class="think-box">
        <div class="think-head">
          <div class="think-status-icon live" id="${id}-think-icon"><span></span><span></span><span></span></div>
          <div class="think-head-copy">
            <div class="think-title" id="${id}-think-label">Thinking</div>
          </div>
          <div class="think-meta" id="${id}-think-meta">0s</div>
          <div class="think-activity" id="${id}-think-activity"><span></span><span></span><span></span><span></span></div>
        </div>
        <div id="${id}-think-steps" class="think-steps"></div>
        <div id="${id}-think-body" class="think-raw"></div>
        <div id="${id}-think-debug" class="think-raw" style="display:none"></div>
      </div>
      <div id="${id}" style="font-size:13px;line-height:1.7;color:var(--text)"></div>
    </div>`
  box.appendChild(wrap)
  box.scrollTop = box.scrollHeight
  let timer = null
  const startedAt = Date.now()
  function setThinkingState(label) {
    const think = document.getElementById(id + '-think')
    const title = document.getElementById(id + '-think-label')
    const meta = document.getElementById(id + '-think-meta')
    const icon = document.getElementById(id + '-think-icon')
    const activity = document.getElementById(id + '-think-activity')
    if (think) think.style.display = 'block'
    if (title && label) title.textContent = label
    if (meta) meta.textContent = _formatSecs(Date.now() - startedAt)
    if (icon) icon.className = 'think-status-icon live'
    if (activity) activity.style.display = 'inline-flex'
    if (!timer) {
      timer = setInterval(() => {
        const nowMeta = document.getElementById(id + '-think-meta')
        if (nowMeta) nowMeta.textContent = _formatSecs(Date.now() - startedAt)
      }, 1000)
    }
  }
  function stopThinking(label) {
    if (timer) clearInterval(timer)
    timer = null
    const thinkEl = document.getElementById(id + '-think')
    const title = document.getElementById(id + '-think-label')
    const meta = document.getElementById(id + '-think-meta')
    const icon = document.getElementById(id + '-think-icon')
    const activity = document.getElementById(id + '-think-activity')
    if (title && label) title.textContent = label
    if (meta) meta.textContent = _formatSecs(Date.now() - startedAt)
    if (icon) icon.className = 'think-status-icon done'
    if (activity) activity.style.display = 'none'
    // Convert to collapsible disclosure if there is reasoning content
    const bodyEl = document.getElementById(id + '-think-body')
    const debugEl = document.getElementById(id + '-think-debug')
    if (thinkEl && ((bodyEl && bodyEl.textContent.trim()) || (debugEl && debugEl.textContent.trim()))) {
      thinkEl.classList.add('disc')
      const headEl = thinkEl.querySelector('.think-head')
      if (headEl && !headEl.querySelector('.think-disc-arrow')) {
        const arrow = document.createElement('span')
        arrow.className = 'think-disc-arrow'
        arrow.textContent = '›'
        headEl.appendChild(arrow)
        headEl.addEventListener('click', () => thinkEl.classList.toggle('disc-open'))
      }
    }
  }
  return {
    content: document.getElementById(id),
    think: document.getElementById(id + '-think'),
    thinkSteps: document.getElementById(id + '-think-steps'),
    thinkBody: document.getElementById(id + '-think-body'),
    thinkDebug: document.getElementById(id + '-think-debug'),
    setThinkingState,
    stopThinking,
    scroll: () => { box.scrollTop = box.scrollHeight }
  }
}

async function sendChat() {
  if (_chatStreaming) return
  const input = document.getElementById('chat-input')
  const text = input.value.trim()
  if (!text) return
  // silent background incremental re-index of current project
  try {
    const proj = document.getElementById('chat-project').value
    const roots = JSON.parse(localStorage.getItem('nexus_proj_roots') || '{}')
    if (proj && roots[proj]) fetch('/v1/index', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({root:roots[proj],project:proj,rebuild:false})}).catch(()=>{})
  } catch(_) {}
  input.value = ''
  input.style.height = '40px'
  _chatHistory.push({role:'user', content:text})
  _appendUserMsg(text)
  const msgId = 'ai-' + Date.now()
  const els = _appendAiMsg(msgId)

  const model = document.getElementById('chat-model').value
  const project = document.getElementById('chat-project').value
  const useRag = document.getElementById('chat-rag').checked
  const useMem = document.getElementById('chat-mem').checked
  const skillSlug = document.getElementById('chat-skill').value
  _chatStreaming = true
  document.getElementById('chat-send-btn').style.opacity = '.5'
  let thinking = ''

  // Agent / Plan modes
  if (_chatMode === 'agent' || _chatMode === 'plan') {
    const roots = JSON.parse(localStorage.getItem('nexus_proj_roots') || '{}')
    const workspace_root = roots[project] || ''
    const endpoint = _chatMode === 'plan' ? '/v1/nexus/plan' : '/v1/nexus/agent'
    try {
      const resp = await fetch(endpoint, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({messages: _chatHistory, model, project, workspace_root})
      })
      if (!resp.ok) {
        els.content.innerHTML = '<span style="color:#f85149">请求失败 ' + resp.status + '</span>'
        return
      }
      await _handleAgentStream(resp, els, _chatMode)
    } catch(e) {
      _hideActivityStrip()
      els.content.innerHTML = '<span style="color:#f85149">错误: ' + _escHtml(e.message) + '</span>'
    } finally {
      _chatStreaming = false
      document.getElementById('chat-send-btn').style.opacity = '1'
    }
    return
  }

  // if a skill is selected, run it directly (no RAG/memory, one LLM call)
  if (skillSlug) {
    try {
      const [cat, sname] = skillSlug.split('/')
      const sr = await fetch(`/v1/skills/${cat}/${sname}/run`, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({arguments: text, selection: '', temperature: 0.7})
      })
      if (sr.ok) {
        const sd = await sr.json()
        els.content.style.whiteSpace = 'pre-wrap'
        els.content.textContent = sd.result
        _chatHistory.push({role:'assistant', content: sd.result})
        saveCurrentSession()
      } else {
        els.content.innerHTML = '<span style="color:#f85149">Skill 执行失败</span>'
      }
    } catch(e) {
      els.content.innerHTML = '<span style="color:#f85149">Skill 错误: ' + _escHtml(String(e)) + '</span>'
    }
    _chatStreaming = false
    document.getElementById('chat-send-btn').style.opacity = '1'
    return
  }

  try {
    const resp = await fetch('/v1/nexus/chat', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({messages: _chatHistory, model, project, use_rag:useRag, use_memory:useMem, stream:true})
    })
    if (!resp.ok) {
      const err = await resp.text()
      els.content.innerHTML = '<span style="color:#f85149">请求失败 ' + resp.status + ': ' + _escHtml(err) + '</span>'
      return
    }
    const reader = resp.body.getReader()
    const dec = new TextDecoder()
    let buf = '', full = ''
    els.setThinkingState('Working…')
    while (true) {
      const {done, value} = await reader.read()
      if (done) break
      buf += dec.decode(value, {stream:true})
      const lines = buf.split('\n')
      buf = lines.pop()
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        const raw = line.slice(6).trim()
        if (raw === '[DONE]') continue
        try {
          const delta = JSON.parse(raw).choices?.[0]?.delta || {}
          if (delta.reasoning_content) {
            thinking += delta.reasoning_content
            els.setThinkingState('Thinking…')
            if (els.thinkBody) {
              els.thinkBody.style.display = 'block'
              els.thinkBody.textContent = thinking
            }
          }
          if (delta.content) {
            if (thinking && !full && els.thinkBody) els.thinkBody.style.display = 'none'
            full += delta.content
            els.content.innerHTML = _renderContent(full)
            els.scroll()
          }
        } catch {}
      }
    }
    if (!full) full = '（无回复）'
    if (thinking) els.stopThinking('Completed')
    els.content.innerHTML = _renderContent(full)
    const worktree = await _loadWorktreeSummary(project)
    if (worktree) els.content.insertAdjacentHTML('beforeend', _renderWorktreeCard(worktree))
    els.scroll()
    _chatHistory.push({role:'assistant', content:full})
  } catch(e) {
    els.content.innerHTML = '<span style="color:#f85149">错误: ' + _escHtml(e.message) + '</span>'
  } finally {
    els.stopThinking(thinking ? 'Thought process' : 'Completed')
    _chatStreaming = false
    document.getElementById('chat-send-btn').style.opacity = '1'
    saveCurrentSession()
  }
}

// ── Agent / Plan stream handler ───────────────────────────────────────────────
function _setActivityStrip(title, sub) {
  const strip = document.getElementById('web-activity-strip')
  if (!strip) return
  strip.style.display = 'flex'
  const t = document.getElementById('web-activity-title')
  const s = document.getElementById('web-activity-sub')
  if (t) t.textContent = title || ''
  if (s) s.textContent = sub || ''
}

function _hideActivityStrip() {
  const strip = document.getElementById('web-activity-strip')
  if (strip) strip.style.display = 'none'
}

async function _handleAgentStream(resp, els, mode) {
  const reader = resp.body.getReader()
  const dec = new TextDecoder()
  let buf = '', fullText = ''
  const fileChanges = []
  const auditEntries = []
  _setActivityStrip(mode === 'plan' ? 'Planning' : 'Thinking', 'Preparing the next action')
    els.setThinkingState(mode === 'plan' ? 'Planning…' : 'Working…')

  // ── Plan mode helpers ─────────────────────────────────────────────────────

  function _renderPlan(steps) {
    const c = document.createElement('div')
    c.className = 'plan-block'
    c.id = 'plan-container'
    c.innerHTML = steps.map((s, i) =>
      `<div class="plan-step" id="plan-step-${i}" onclick="document.getElementById('step-drawer-${i}')?.classList.toggle('open')">
        <div class="step-dot dot-pending" id="step-dot-${i}"></div>
        <div style="min-width:0">
          <div class="step-label" id="step-label-${i}">${X(s)}</div>
          <div id="step-meta-${i}" style="font-size:11px;color:var(--muted);margin-top:2px"></div>
        </div>
      </div>`
    ).join('')
    els.content.appendChild(c)
  }

  // Get or create a step's collapsible drawer
  function _getDrawer(idx) {
    let d = document.getElementById('step-drawer-' + idx)
    if (!d) {
      const row = document.getElementById('plan-step-' + idx)
      if (row) {
        d = document.createElement('div')
        d.className = 'step-drawer'
        d.id = 'step-drawer-' + idx
        row.insertAdjacentElement('afterend', d)
      }
    }
    return d
  }

  // ── Agent mode helpers ────────────────────────────────────────────────────

  let agentIndicator = null
  function _ensureAgentIndicator(summary='Thinking') {
    if (!agentIndicator) {
      agentIndicator = document.createElement('div')
      agentIndicator.className = 'think-step think-step-running'
      agentIndicator.innerHTML = `<div class="step-dot dot-running" id="agent-dot"></div><span id="agent-status">${X(summary)}</span>`
      els.thinkSteps.appendChild(agentIndicator)
    }
    if (els.think) {
      els.think.style.display = 'block'
    }
  }
  function _updateAgentStatus(text) {
    _ensureAgentIndicator(text)
    const s = document.getElementById('agent-status')
    if (s) s.textContent = text
  }
  function _finishAgentIndicator() {
    const dot = document.getElementById('agent-dot')
    if (dot) dot.className = 'step-dot dot-done'
    const s = document.getElementById('agent-status')
    if (s) s.textContent = 'Completed'
  }

  function _appendThinkingStep(summary, done=false) {
    if (!summary || !els.thinkSteps) return
    const row = document.createElement('div')
    row.className = `think-step${done ? ' done' : ''}`
    row.innerHTML = `<div class="step-dot ${done ? 'dot-done' : 'dot-running'}" style="margin-top:5px"></div><div>${X(summary)}</div>`
    els.thinkSteps.appendChild(row)
  }

  function _renderAuditTrace() {
    if (!isChatDebugEnabled() || !auditEntries.length || !els.thinkDebug) return
    els.thinkDebug.style.display = 'block'
    els.thinkDebug.innerHTML = `
      <div style="font-size:11px;color:var(--fg-muted);margin:8px 0 6px">Debug trace</div>
      ${auditEntries.map(entry => `
        <div style="font-size:11px;line-height:1.6;color:var(--fg-muted);padding:6px 8px;border:1px solid var(--border-s);border-radius:6px;background:var(--surface3,#161b22);margin-bottom:6px">
          ${X(entry)}
        </div>
      `).join('')}`
  }

  // ── Final result div ──────────────────────────────────────────────────────

  let resultDiv = null
  function _getResultDiv() {
    if (!resultDiv) {
      resultDiv = document.createElement('div')
      resultDiv.className = 'agent-result'
      els.content.appendChild(resultDiv)
    }
    return resultDiv
  }

  // ── Stream reading loop ───────────────────────────────────────────────────

  while (true) {
    const {done, value} = await reader.read()
    if (done) break
    buf += dec.decode(value, {stream:true})
    const lines = buf.split('\n')
    buf = lines.pop()

    for (const line of lines) {
      if (!line.startsWith('data: ')) continue
      const raw = line.slice(6).trim()
      let evt
      try { evt = JSON.parse(raw) } catch { continue }

      const stepIdx = evt.step ?? -1   // -1 means not inside a plan step

      // ── plan ───────────────────────────────────────────────────────────
      if (evt.type === 'plan') {
        _setActivityStrip('Planning', `${(evt.steps || []).length} steps`)
        els.setThinkingState('Planning…')
        _renderPlan(evt.steps || [])
      }

      // ── step_start ─────────────────────────────────────────────────────
      else if (evt.type === 'step_start') {
        const dot = document.getElementById('step-dot-' + evt.index)
        if (dot) dot.className = 'step-dot dot-running'
        const meta = document.getElementById('step-meta-' + evt.index)
        if (meta) meta.textContent = 'Running…'
        _setActivityStrip('Working', evt.description || `Step ${evt.index + 1}`)
        els.setThinkingState(`Working · step ${evt.index + 1}`)
      }

      // ── step_done ──────────────────────────────────────────────────────
      else if (evt.type === 'step_done') {
        const dot = document.getElementById('step-dot-' + evt.index)
        if (dot) dot.className = 'step-dot dot-done'
        const row = document.getElementById('plan-step-' + evt.index)
        if (row) row.classList.add('step-done-row')
        const meta = document.getElementById('step-meta-' + evt.index)
        if (meta) meta.textContent = evt.duration_ms ? `Done in ${_formatSecs(evt.duration_ms)}` : 'Done'
        // collapse drawer when step finishes
        const d = document.getElementById('step-drawer-' + evt.index)
        if (d) d.classList.remove('open')
      }

      // ── thinking ───────────────────────────────────────────────────────
      else if (evt.type === 'thinking') {
        const bodyEl = els.thinkBody
        if (bodyEl) {
          bodyEl.style.display = 'block'
          bodyEl.textContent = (bodyEl.textContent || '') + (evt.content || '')
          els.scroll()
        }
        _setActivityStrip('Thinking', 'Reasoning through the problem')
        els.setThinkingState('Thinking…')
      }

      // ── task_state ─────────────────────────────────────────────────────
      else if (evt.type === 'task_state') {
        _setActivityStrip(evt.title || 'Working', evt.detail || '')
        const label = evt.title || 'Working'
        const detail = evt.detail ? ` · ${evt.detail}` : ''
        if (evt.state === 'completed') {
          els.stopThinking(label)
        } else if (evt.state === 'cancelled' || evt.state === 'errored') {
          els.setThinkingState(label + detail)
        } else {
          els.setThinkingState(label + detail)
        }
      }

      // ── tool_call ──────────────────────────────────────────────────────
      else if (evt.type === 'tool_call') {
        const summary = _toolSummary(evt)
        if (stepIdx >= 0) {
          // Plan mode: show what's happening inside the step drawer
          const d = _getDrawer(stepIdx)
          if (d) {
            d.classList.add('open')
            const prev = d.dataset.log || ''
            d.dataset.log = prev + `• ${summary}\n`
            d.textContent = d.dataset.log
          }
          _setActivityStrip('Working', summary)
        } else {
          // Agent mode: single status line
          _updateAgentStatus('Working · ' + summary)
          _appendThinkingStep(summary)
          _setActivityStrip('Working', summary)
        }
      }

      // ── tool_result ────────────────────────────────────────────────────
      else if (evt.type === 'tool_result') {
        if (stepIdx < 0) {
          const label = evt.duration_ms ? `Done in ${_formatSecs(evt.duration_ms)}` : 'Done'
          _updateAgentStatus(label)
          _setActivityStrip('Working', label)
        }
      }

      // ── audit_log ────────────────────────────────────────────────────────
      else if (evt.type === 'audit_log') {
        const action = evt.action || evt.tool || 'audit'
        const detail = evt.message || evt.detail || ''
        const source = evt.source_type ? ` [${evt.source_type}]` : ''
        auditEntries.push(`${action}${source}${detail ? ' · ' + detail : ''}`)
        _renderAuditTrace()
      }

      // ── file_change ─────────────────────────────────────────────────────
      else if (evt.type === 'file_change') {
        const diff = String(evt.diff || '')
        const added = diff.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++')).length
        const deleted = diff.split('\n').filter(l => l.startsWith('-') && !l.startsWith('---')).length
        const idx = fileChanges.findIndex(f => f.path === evt.path)
        const next = { path: evt.path || '', status: evt.status || 'modified', added, deleted, diff }
        if (idx >= 0) fileChanges[idx] = next
        else fileChanges.push(next)
      }

      // ── text ───────────────────────────────────────────────────────────
      else if (evt.type === 'text' && evt.content) {
        if (stepIdx >= 0 && mode === 'plan') {
          // Per-step text → step drawer (hidden, user can click to expand)
          const d = _getDrawer(stepIdx)
          if (d) {
            d.dataset.log = (d.dataset.log || '') + evt.content
            d.textContent = d.dataset.log
          }
        } else {
          // Final summary (or agent mode text) → main result div
          fullText += evt.content
          _getResultDiv().innerHTML = _renderContent(fullText)
          els.scroll()
        }
      }

      // ── error ──────────────────────────────────────────────────────────
      else if (evt.type === 'error') {
        _getResultDiv().innerHTML += `<div style="color:#f85149;margin-top:6px">错误: ${X(evt.message)}</div>`
      }

      // ── done ───────────────────────────────────────────────────────────
      else if (evt.type === 'done') {
        _hideActivityStrip()
        els.stopThinking(mode === 'plan' ? 'Plan completed' : 'Completed')
        _finishAgentIndicator()
        if (fullText) {
          if (!fileChanges.length) {
            const worktree = await _loadWorktreeSummary(project)
            if (worktree) _getResultDiv().insertAdjacentHTML('beforeend', _renderWorktreeCard(worktree))
          }
          _chatHistory.push({role:'assistant', content: fullText})
        }
        saveCurrentSession()
      }
    }
  }
  if (fileChanges.length) {
    _getResultDiv().insertAdjacentHTML('beforeend', _renderFileChangeCard(fileChanges))
  }
}

// ── Memory ─────────────────────────────────────────────────────────────────────
let _memSearchTimer = null

function debounceMemSearch() {
  clearTimeout(_memSearchTimer)
  _memSearchTimer = setTimeout(loadMemories, 400)
}

async function loadMemories() {
  const q = document.getElementById('mem-search').value.trim()
  const type = document.getElementById('mem-filter-type').value
  let url = '/ui/api/memory?limit=50'
  if (q) url += '&q=' + encodeURIComponent(q)
  if (type) url += '&type=' + encodeURIComponent(type)
  const r = await fetch(url)
  const d = await r.json()
  const list = document.getElementById('mem-list')
  const empty = document.getElementById('mem-empty')
  if (!d.memories?.length) { list.innerHTML = ''; empty.style.display = 'block'; return }
  empty.style.display = 'none'
  const typeColors = {fact:'rgba(88,166,255,.2)',decision:'rgba(163,113,247,.2)',session:'rgba(63,185,80,.2)',code:'rgba(255,166,0,.2)',note:'rgba(248,81,73,.2)'}
  const typeNames = {fact:'事实',decision:'决策',session:'会话',code:'代码',note:'笔记'}
  list.innerHTML = d.memories.map(m => `
    <div style="background:var(--surface2);border-radius:6px;padding:12px 14px;border-left:3px solid ${(typeColors[m.type]||'rgba(128,128,128,.3)').replace('.2)','.6)')}">
      <div style="display:flex;align-items:flex-start;gap:8px">
        <span style="font-size:11px;padding:2px 7px;border-radius:10px;background:${typeColors[m.type]||'rgba(128,128,128,.2)'};color:var(--text);white-space:nowrap;flex-shrink:0">${typeNames[m.type]||m.type}</span>
        <span style="font-size:13px;color:var(--text);line-height:1.5;flex:1">${_escHtml(m.content)}</span>
        <button onclick="deleteMemory('${m.id}')" style="background:none;border:none;cursor:pointer;color:var(--fg-muted);padding:0;flex-shrink:0" title="删除">
          <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M11 1.75V3h2.25a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1 0-1.5H5V1.75C5 .784 5.784 0 6.75 0h2.5C10.216 0 11 .784 11 1.75ZM4.496 6.675l.66 6.6a.25.25 0 0 0 .249.225h5.19a.25.25 0 0 0 .249-.225l.66-6.6a.75.75 0 0 1 1.492.149l-.66 6.6A1.748 1.748 0 0 1 10.595 15h-5.19a1.75 1.75 0 0 1-1.741-1.576l-.66-6.6a.75.75 0 1 1 1.492-.149Z"/></svg>
        </button>
      </div>
      <div style="font-size:11px;color:var(--fg-muted);margin-top:6px">${m.project?'项目: '+m.project+' · ':''} ${m.created_at?.slice(0,16)||''}</div>
    </div>`).join('')
}

async function addMemory() {
  const content = document.getElementById('mem-add-content').value.trim()
  if (!content) { toast('请输入记忆内容'); return }
  const type = document.getElementById('mem-add-type').value
  const project = document.getElementById('mem-add-project').value.trim()
  const r = await fetch('/ui/api/memory', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({content, type, project})})
  if (r.ok) { document.getElementById('mem-add-content').value = ''; toast('记忆已保存'); loadMemories() }
  else toast('保存失败')
}

async function deleteMemory(id) {
  const r = await fetch('/ui/api/memory/' + id, {method:'DELETE'})
  if (r.ok) { toast('已删除'); loadMemories() }
  else toast('删除失败')
}

// ── Boot ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  renderCards([])
  await loadCfg()
  await ensureUiServices()
  await loadSkills()
  await fetchChatModels()
  const modelSel = document.getElementById('chat-model')
  const savedModel = getSavedChatModel()
  if (modelSel && savedModel && [...modelSel.options].some(o => o.value === savedModel)) {
    modelSel.value = savedModel
  }
  await loadProjects()
  const debugCb = document.getElementById('chat-debug')
  if (debugCb) debugCb.checked = localStorage.getItem('nexus_chat_debug') === '1'
  await refreshChatProjectHealth(document.getElementById('chat-project')?.value || '')
  _loadSessionsFromStorage()
  renderWebSessionList()
  loadChatSkills()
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
    async def get_services(request: Request):
        api_url = str(request.base_url).rstrip("/")
        api_port = request.url.port or cfg.api.port
        out: dict[str, dict[str, Any]] = {
            "api": {
                "status": "running",
                "pid": os.getpid(),
                "url": api_url,
                "port": api_port,
                "embedded": True,
            }
        }
        mcp_port = _service_meta.get("mcp", {}).get("port", cfg.mcp.http_port)
        mcp_url = f"http://127.0.0.1:{mcp_port}/mcp"
        mcp_proc = _procs.get("mcp")
        if mcp_proc and mcp_proc.poll() is None:
            out["mcp"] = {"status": "running", "pid": mcp_proc.pid, "url": mcp_url, "port": mcp_port}
        elif _http_ok(mcp_url):
            out["mcp"] = {"status": "running", "pid": None, "url": mcp_url, "port": mcp_port}
        else:
            out["mcp"] = {"status": "stopped", "pid": None, "url": mcp_url, "port": mcp_port}
        return out

    @router.post("/api/services/{name}")
    async def start_service(name: str, request: Request):
        params = await request.json()
        p = _procs.get(name)
        if p and p.poll() is None:
            return {"status": "running", "pid": p.pid, "message": f"⚠️ 已在运行 (PID {p.pid})"}
        if name == "api":
            return {
                "status": "running",
                "pid": os.getpid(),
                "url": str(request.base_url).rstrip("/"),
                "port": request.url.port or cfg.api.port,
                "embedded": True,
                "message": "✅ 当前 UI 进程已内置 REST API",
            }
        elif name == "mcp":
            t = params.get("transport", "stdio")
            port = int(params.get("port", cfg.mcp.http_port))
            if t == "http":
                port = _find_available_port("127.0.0.1", port)
            args = [sys.executable, "-m", "nexus.cli", "mcp", "--transport", t]
            if t == "http":
                args += ["--port", str(port)]
        else:
            return JSONResponse({"message": f"Unknown service: {name}"}, status_code=400)
        _procs[name] = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        _service_meta[name] = {"port": port} if name == "mcp" and t == "http" else {}
        return {"status": "running", "pid": _procs[name].pid,
                "url": f"http://127.0.0.1:{port}/mcp" if name == "mcp" and t == "http" else "stdio",
                "port": port if name == "mcp" and t == "http" else None,
                "message": f"✅ 已启动 (PID {_procs[name].pid})"}

    @router.delete("/api/services/{name}")
    async def stop_service(name: str):
        if name == "api":
            return {"message": "当前 UI 进程承载 REST API，不能在这里停止。"}
        p = _procs.get(name)
        if p and p.poll() is None:
            p.terminate()
            _service_meta.pop(name, None)
            return {"message": f"⏹ 已停止 {name}"}
        return {"message": f"（{name} 未运行）"}

    # ── Index stream (SSE) ────────────────────────────────────────────────────

    @router.get("/api/index/stream")
    async def index_stream(root: str, project: str = "", rebuild: str = "0"):
        async def generate():
            args = [sys.executable, "-m", "nexus.cli", "index", root]
            if project:
                args += ["-p", project]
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

    # ── Directory browser ─────────────────────────────────────────────────────

    @router.get("/api/browse")
    async def browse_dir(path: str = ""):
        import os
        from pathlib import Path
        try:
            if not path:
                p = Path.home()
            else:
                p = Path(path).expanduser().resolve()
            if not p.is_dir():
                p = p.parent
            entries = []
            try:
                for item in sorted(p.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower())):
                    if item.name.startswith("."):
                        continue
                    entries.append({"name": item.name, "path": str(item), "is_dir": item.is_dir()})
            except PermissionError:
                pass
            return {"path": str(p), "parent": str(p.parent) if p != p.parent else None, "entries": entries}
        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=400)

    # ── Status ────────────────────────────────────────────────────────────────

    @router.get("/api/status")
    async def get_status(project: str = ""):
        if not project:
            return JSONResponse({"error": "project required"}, status_code=400)
        from nexus.core.storage.factory import create_store
        from nexus.rag.bm25 import BM25Index

        path = cfg.storage_path(project)
        manifest_path = path / "manifest.json"
        meta_path = path / "project.json"
        indexed_files = 0
        last_updated = None
        last_indexed_at = None
        workspace_root = ""
        manifest_age_seconds = None
        if meta_path.exists():
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                last_indexed_at = meta.get("last_indexed_at")
                workspace_root = meta.get("root", "")
            except Exception:
                pass
        if manifest_path.exists():
            try:
                indexed_files = len(json.loads(manifest_path.read_text(encoding="utf-8")))
            except Exception:
                indexed_files = 0
            ts = manifest_path.stat().st_mtime
            last_updated = time.strftime("%Y-%m-%d %H:%M", time.localtime(ts))
            manifest_age_seconds = max(0, int(time.time() - ts))

        vector_nodes = 0
        bm25_nodes = 0
        if path.exists():
            try:
                vector_nodes = create_store(cfg, project).count()
            except Exception:
                vector_nodes = 0
            try:
                bm25_nodes = len(BM25Index(path))
            except Exception:
                bm25_nodes = 0

        indexed = manifest_path.exists() or vector_nodes > 0 or bm25_nodes > 0
        empty = indexed_files == 0 and vector_nodes == 0 and bm25_nodes == 0
        stale = False
        if manifest_path.exists() and workspace_root:
            latest = 0.0
            skip_dirs = set(cfg.index.skip_dirs)
            for dirpath, dirnames, filenames in os.walk(Path(workspace_root).expanduser()):
                dirnames[:] = [d for d in dirnames if not d.startswith(".") and d not in skip_dirs]
                for filename in filenames:
                    if filename.startswith("."):
                        continue
                    try:
                        ts = (Path(dirpath) / filename).stat().st_mtime
                    except OSError:
                        continue
                    latest = max(latest, ts)
            stale = bool(latest and latest > manifest_path.stat().st_mtime)

        svcs: dict[str, str] = {}
        for name, proc in _procs.items():
            svcs[name] = f"🟢 运行中 (PID {proc.pid})" if proc.poll() is None else "⏹ 已停止"
        for name in ("api", "mcp"):
            svcs.setdefault(name, "未启动")

        return {
            "project": project,
            "vector_nodes": vector_nodes,
            "bm25_nodes": bm25_nodes,
            "indexed_files": indexed_files,
            "last_updated": last_updated,
            "last_indexed_at": last_indexed_at,
            "workspace_root": workspace_root,
            "manifest_age_seconds": manifest_age_seconds,
            "indexed": indexed,
            "empty": empty,
            "stale": stale,
            "backend": cfg.backend.type,
            "services": svcs,
        }

    @router.get("/api/worktree")
    async def get_worktree(project: str = "", root: str = ""):
        try:
            target_root = None
            if root:
                try:
                    target_root = Path(root).expanduser().resolve()
                except Exception:
                    target_root = None
            if target_root is None and project:
                meta_path = cfg.storage_path(project) / "project.json"
                if meta_path.exists():
                    try:
                        meta = json.loads(meta_path.read_text(encoding="utf-8"))
                        meta_root = (meta.get("root") or "").strip()
                        if meta_root:
                            target_root = Path(meta_root).expanduser().resolve()
                    except Exception:
                        target_root = None

            git_cwd = str(target_root) if target_root and target_root.exists() else None
            root = subprocess.run(
                ["git", "rev-parse", "--show-toplevel"],
                capture_output=True,
                text=True,
                timeout=3,
                cwd=git_cwd,
            )
            if root.returncode != 0:
                return {"summary": "", "files": []}
            repo = root.stdout.strip()
            relative_prefix = ""
            if target_root:
                try:
                    relative_prefix = os.path.relpath(str(target_root), repo)
                except ValueError:
                    relative_prefix = ""
                if relative_prefix == ".":
                    relative_prefix = ""
            status = subprocess.run(
                ["git", "status", "--short"],
                capture_output=True,
                text=True,
                timeout=5,
                cwd=repo,
            )
            numstat = subprocess.run(
                ["git", "diff", "--numstat"],
                capture_output=True,
                text=True,
                timeout=5,
                cwd=repo,
            )
            status_map: dict[str, str] = {}
            for line in status.stdout.splitlines():
                if not line.strip():
                    continue
                code = line[:2].strip() or "??"
                path = line[3:].strip()
                if relative_prefix:
                    prefix = relative_prefix.rstrip("/\\") + "/"
                    if not path.startswith(prefix):
                        continue
                    path = path[len(prefix):]
                status_map[path] = code

            files: list[dict[str, Any]] = []
            added_total = 0
            deleted_total = 0
            for line in numstat.stdout.splitlines():
                parts = line.split("\t")
                if len(parts) != 3:
                    continue
                added_raw, deleted_raw, path = parts
                if relative_prefix:
                    prefix = relative_prefix.rstrip("/\\") + "/"
                    if not path.startswith(prefix):
                        continue
                    path = path[len(prefix):]
                added = int(added_raw) if added_raw.isdigit() else 0
                deleted = int(deleted_raw) if deleted_raw.isdigit() else 0
                added_total += added
                deleted_total += deleted
                files.append({
                    "path": path,
                    "status": status_map.get(path, "M"),
                    "added": added,
                    "deleted": deleted,
                })

            for path, code in status_map.items():
                if any(f["path"] == path for f in files):
                    continue
                files.append({
                    "path": path,
                    "status": code,
                    "added": "-",
                    "deleted": "-",
                })

            summary = f"{len(files)} files changed  +{added_total} -{deleted_total}" if files else ""
            return {"repo": repo, "root": str(target_root) if target_root else repo, "summary": summary, "files": files}
        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=500)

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

    # ── Projects UI API ───────────────────────────────────────────────────────

    @router.delete("/api/projects/{name}")
    async def ui_delete_project(name: str):
        import shutil
        path = cfg.storage_path(name)
        if not path.exists():
            return JSONResponse({"error": "not found"}, status_code=404)
        shutil.rmtree(path, ignore_errors=True)
        from nexus.runtime import get_runtime
        get_runtime(cfg)._projects.pop(name, None)
        return {"deleted": name}

    # ── Memory UI API ─────────────────────────────────────────────────────────

    @router.get("/api/memory")
    async def ui_list_memory(q: str = "", type: str = "", limit: int = 50):
        from nexus.memory.manager import get_memory_manager
        mgr = get_memory_manager(cfg)
        if q:
            entries = await mgr.recall(q, type=type, limit=limit)
        else:
            entries = mgr.list(type=type, limit=limit)
        return {
            "memories": [
                {"id": e.id, "content": e.content, "type": e.type,
                 "project": e.project, "tags": e.tags, "created_at": e.created_at}
                for e in entries
            ]
        }

    @router.post("/api/memory")
    async def ui_add_memory(request: Request):
        from nexus.memory.manager import get_memory_manager
        body = await request.json()
        if not body.get("content"):
            return JSONResponse({"error": "content required"}, status_code=400)
        mgr = get_memory_manager(cfg)
        entry = await mgr.add(
            body["content"],
            type=body.get("type", "fact"),
            project=body.get("project", ""),
            tags=body.get("tags") or [],
        )
        return {"id": entry.id, "created_at": entry.created_at}

    @router.delete("/api/memory/{memory_id}")
    async def ui_delete_memory(memory_id: str):
        from nexus.memory.manager import get_memory_manager
        mgr = get_memory_manager(cfg)
        ok = mgr.delete(memory_id)
        if not ok:
            return JSONResponse({"error": "not found"}, status_code=404)
        return {"deleted": memory_id}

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
