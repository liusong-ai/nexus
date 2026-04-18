"""FileWatcher — incremental index updates via watchdog.

Monitors a directory tree and calls Indexer.update_file / remove_file on
changes.  Debounces rapid successive events (e.g., editor auto-save) with
a 500 ms settle window.
"""

from __future__ import annotations

import asyncio
import logging
import threading
from pathlib import Path

from nexus.rag.indexer import Indexer

log = logging.getLogger(__name__)

_SETTLE_SECS = 0.5   # wait this long after last event before re-indexing


class FileWatcher:
    def __init__(self, root: Path, indexer: Indexer, loop: asyncio.AbstractEventLoop) -> None:
        self._root = root
        self._indexer = indexer
        self._loop = loop
        self._observer = None
        self._pending: dict[Path, str] = {}   # path → "modified" | "deleted"
        self._lock = threading.Lock()
        self._timer: threading.Timer | None = None

    def start(self) -> None:
        try:
            from watchdog.observers import Observer  # type: ignore[import-untyped]
            from watchdog.events import FileSystemEventHandler, FileSystemEvent  # type: ignore[import-untyped]
        except ImportError as exc:
            raise ImportError("Install watchdog: pip install watchdog") from exc

        watcher = self

        class _Handler(FileSystemEventHandler):
            def on_modified(self, event: "FileSystemEvent") -> None:
                if not event.is_directory:
                    watcher._enqueue(Path(event.src_path), "modified")

            def on_created(self, event: "FileSystemEvent") -> None:
                if not event.is_directory:
                    watcher._enqueue(Path(event.src_path), "modified")

            def on_deleted(self, event: "FileSystemEvent") -> None:
                if not event.is_directory:
                    watcher._enqueue(Path(event.src_path), "deleted")

            def on_moved(self, event: "FileSystemEvent") -> None:
                if not event.is_directory:
                    watcher._enqueue(Path(event.src_path), "deleted")
                    watcher._enqueue(Path(event.dest_path), "modified")

        from watchdog.observers import Observer
        self._observer = Observer()
        self._observer.schedule(_Handler(), str(self._root), recursive=True)
        self._observer.start()
        log.info("FileWatcher started on %s", self._root)

    def stop(self) -> None:
        if self._observer:
            self._observer.stop()
            self._observer.join()
            self._observer = None
        if self._timer:
            self._timer.cancel()
        log.info("FileWatcher stopped")

    # ── Debounce ─────────────────────────────────────────────────────────────

    def _enqueue(self, path: Path, event_type: str) -> None:
        with self._lock:
            # A delete always wins over a pending modify
            if event_type == "deleted" or path not in self._pending:
                self._pending[path] = event_type
            if self._timer:
                self._timer.cancel()
            self._timer = threading.Timer(_SETTLE_SECS, self._flush)
            self._timer.daemon = True
            self._timer.start()

    def _flush(self) -> None:
        with self._lock:
            events = dict(self._pending)
            self._pending.clear()
            self._timer = None

        if not events:
            return

        log.debug("FileWatcher flush: %d events", len(events))
        asyncio.run_coroutine_threadsafe(self._process(events), self._loop)

    async def _process(self, events: dict[Path, str]) -> None:
        cfg_exts = set(self._indexer._cfg.index.include_extensions)
        for path, kind in events.items():
            if path.suffix.lower() not in cfg_exts:
                continue
            try:
                if kind == "deleted":
                    await self._indexer.remove_file(path)
                    log.info("Removed index entries for %s", path.name)
                else:
                    stats = await self._indexer.update_file(path)
                    if stats.files_indexed:
                        log.info(
                            "Re-indexed %s → %d nodes", path.name, stats.nodes_added
                        )
            except Exception as exc:
                log.warning("Error processing %s: %s", path, exc)
