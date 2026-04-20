"""MCP tools: Web search and URL fetching.

Uses DuckDuckGo (no API key required) for search.
Falls back to a direct HTTP fetch for URL content.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Annotated

if TYPE_CHECKING:
    from mcp.server.fastmcp import FastMCP


def register(mcp: "FastMCP") -> None:

    @mcp.tool()
    async def web_search(
        query: Annotated[str, "Search query"],
        max_results: Annotated[int, "Maximum number of results to return"] = 8,
    ) -> str:
        """Search the web using DuckDuckGo. Returns titles, URLs, and snippets."""
        try:
            from duckduckgo_search import DDGS
            results = []
            with DDGS() as ddgs:
                for r in ddgs.text(query, max_results=max_results):
                    results.append(
                        f"**{r.get('title', '')}**\n"
                        f"{r.get('href', '')}\n"
                        f"{r.get('body', '')}"
                    )
            if not results:
                return "No results found."
            return "\n\n---\n\n".join(results)
        except ImportError:
            return (
                "duckduckgo-search is not installed. "
                "Run: pip install duckduckgo-search"
            )
        except Exception as e:
            return f"Search failed: {e}"

    @mcp.tool()
    async def fetch_url(
        url: Annotated[str, "URL to fetch"],
        max_chars: Annotated[int, "Maximum characters to return"] = 8000,
    ) -> str:
        """Fetch the text content of a URL. Returns cleaned plain text."""
        try:
            import httpx
            headers = {"User-Agent": "Mozilla/5.0 (compatible; Nexus/1.0)"}
            async with httpx.AsyncClient(timeout=20, follow_redirects=True) as client:
                resp = await client.get(url, headers=headers)
                resp.raise_for_status()
                content_type = resp.headers.get("content-type", "")
                if "html" in content_type:
                    text = _strip_html(resp.text)
                else:
                    text = resp.text
                if len(text) > max_chars:
                    text = text[:max_chars] + "\n... (truncated)"
                return text
        except Exception as e:
            return f"Failed to fetch {url}: {e}"

    @mcp.tool()
    async def search_docs(
        query: Annotated[str, "What to look up in documentation"],
        site: Annotated[str, "Restrict search to a specific site (e.g. docs.python.org)"] = "",
    ) -> str:
        """Search technical documentation via DuckDuckGo site search."""
        full_query = f"site:{site} {query}" if site else query
        try:
            from duckduckgo_search import DDGS
            results = []
            with DDGS() as ddgs:
                for r in ddgs.text(full_query, max_results=6):
                    results.append(
                        f"**{r.get('title', '')}**\n"
                        f"{r.get('href', '')}\n"
                        f"{r.get('body', '')}"
                    )
            return "\n\n---\n\n".join(results) if results else "No results found."
        except ImportError:
            return "duckduckgo-search is not installed. Run: pip install duckduckgo-search"
        except Exception as e:
            return f"Search failed: {e}"


def _strip_html(html: str) -> str:
    """Very lightweight HTML → plain text."""
    import re
    # remove scripts and styles
    html = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", html, flags=re.DOTALL | re.IGNORECASE)
    # remove tags
    html = re.sub(r"<[^>]+>", " ", html)
    # decode common entities
    for ent, ch in [("&amp;", "&"), ("&lt;", "<"), ("&gt;", ">"),
                    ("&nbsp;", " "), ("&quot;", '"'), ("&#39;", "'")]:
        html = html.replace(ent, ch)
    # collapse whitespace
    html = re.sub(r"\n{3,}", "\n\n", re.sub(r"[ \t]+", " ", html))
    return html.strip()
