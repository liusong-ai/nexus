"""MCP tools: SQL query execution.

Supports:
  - SQLite  (built-in, zero config)
  - PostgreSQL / MySQL via connection string (requires psycopg2 / pymysql)

Connection strings:
  sqlite:///path/to/db.sqlite
  postgresql://user:pass@host:5432/dbname
  mysql://user:pass@host:3306/dbname
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Annotated

if TYPE_CHECKING:
    from mcp.server.fastmcp import FastMCP

# Simple in-process connection cache (conn_string → connection)
_conn_cache: dict[str, object] = {}


def _get_sqlite(path: str):
    import sqlite3
    key = f"sqlite:{path}"
    if key not in _conn_cache:
        _conn_cache[key] = sqlite3.connect(path, check_same_thread=False)
    return _conn_cache[key]


def _execute_query(conn_str: str, sql: str, max_rows: int) -> str:
    """Execute SQL and return formatted results."""
    import json

    sql = sql.strip()
    is_write = sql.upper().lstrip().startswith(("INSERT", "UPDATE", "DELETE", "DROP", "CREATE", "ALTER", "TRUNCATE"))

    if conn_str.startswith("sqlite:///"):
        import sqlite3
        path = conn_str[len("sqlite:///"):]
        conn = _get_sqlite(path)
        cur = conn.cursor()
        cur.execute(sql)
        if is_write:
            conn.commit()
            return f"OK — {cur.rowcount} rows affected"
        rows = cur.fetchmany(max_rows + 1)
        cols = [d[0] for d in cur.description] if cur.description else []
        truncated = len(rows) > max_rows
        rows = rows[:max_rows]
        return _format_table(cols, rows, truncated)

    elif conn_str.startswith("postgresql://") or conn_str.startswith("postgres://"):
        try:
            import psycopg2
            import psycopg2.extras
        except ImportError:
            return "psycopg2 not installed. Run: pip install psycopg2-binary"
        conn = psycopg2.connect(conn_str)
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(sql)
        if is_write:
            conn.commit()
            return f"OK — {cur.rowcount} rows affected"
        rows = cur.fetchmany(max_rows + 1)
        truncated = len(rows) > max_rows
        rows = [dict(r) for r in rows[:max_rows]]
        cols = list(rows[0].keys()) if rows else []
        return _format_table(cols, [list(r.values()) for r in rows], truncated)

    elif conn_str.startswith("mysql://"):
        try:
            import pymysql
        except ImportError:
            return "pymysql not installed. Run: pip install pymysql"
        # parse mysql://user:pass@host:port/db
        import re
        m = re.match(r"mysql://([^:]+):([^@]*)@([^:/]+)(?::(\d+))?/(.+)", conn_str)
        if not m:
            return "Invalid MySQL connection string"
        user, pwd, host, port, db = m.groups()
        conn = pymysql.connect(host=host, user=user, password=pwd, database=db,
                               port=int(port or 3306), cursorclass=pymysql.cursors.DictCursor)
        with conn.cursor() as cur:
            cur.execute(sql)
            if is_write:
                conn.commit()
                return f"OK — {cur.rowcount} rows affected"
            rows = cur.fetchmany(max_rows + 1)
            truncated = len(rows) > max_rows
            rows = rows[:max_rows]
            cols = list(rows[0].keys()) if rows else []
            return _format_table(cols, [list(r.values()) for r in rows], truncated)
    else:
        return f"Unsupported connection string: {conn_str[:40]}..."


def _format_table(cols: list, rows: list, truncated: bool) -> str:
    if not rows:
        return "(no rows returned)"
    col_widths = [max(len(str(c)), max((len(str(r[i])) for r in rows), default=0))
                  for i, c in enumerate(cols)]
    sep = "+-" + "-+-".join("-" * w for w in col_widths) + "-+"
    header = "| " + " | ".join(str(c).ljust(w) for c, w in zip(cols, col_widths)) + " |"
    lines = [sep, header, sep]
    for row in rows:
        lines.append("| " + " | ".join(str(v).ljust(w) for v, w in zip(row, col_widths)) + " |")
    lines.append(sep)
    if truncated:
        lines.append(f"(showing first {len(rows)} rows — more results omitted)")
    return "\n".join(lines)


def register(mcp: "FastMCP") -> None:

    @mcp.tool()
    async def sql_query(
        connection: Annotated[str, "Connection string: sqlite:///path.db | postgresql://... | mysql://..."],
        query: Annotated[str, "SQL query to execute"],
        max_rows: Annotated[int, "Maximum rows to return"] = 100,
    ) -> str:
        """Execute a SQL query and return results as a formatted table.

        Supports SQLite (built-in), PostgreSQL (requires psycopg2-binary),
        and MySQL (requires pymysql).
        """
        try:
            return _execute_query(connection, query, max_rows)
        except Exception as e:
            return f"Query failed: {e}"

    @mcp.tool()
    async def sql_schema(
        connection: Annotated[str, "Connection string: sqlite:///path.db | postgresql://... | mysql://..."],
        table: Annotated[str, "Table name (leave empty to list all tables)"] = "",
    ) -> str:
        """Inspect database schema — list tables or describe a specific table."""
        try:
            if connection.startswith("sqlite:///"):
                path = connection[len("sqlite:///"):]
                conn = _get_sqlite(path)
                cur = conn.cursor()
                if not table:
                    cur.execute("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') ORDER BY name")
                    rows = cur.fetchall()
                    return "\n".join(f"{r[1]:5}  {r[0]}" for r in rows) or "(no tables)"
                else:
                    cur.execute(f"PRAGMA table_info({table})")
                    rows = cur.fetchall()
                    return _format_table(["cid","name","type","notnull","dflt","pk"], rows, False)
            elif connection.startswith("postgresql://") or connection.startswith("postgres://"):
                try:
                    import psycopg2
                except ImportError:
                    return "psycopg2 not installed"
                conn = psycopg2.connect(connection)
                cur = conn.cursor()
                if not table:
                    cur.execute("SELECT table_name, table_type FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name")
                else:
                    cur.execute("SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name=%s ORDER BY ordinal_position", (table,))
                rows = cur.fetchall()
                cols = [d[0] for d in cur.description]
                return _format_table(cols, rows, False)
            else:
                return "Schema inspection not yet supported for this database type"
        except Exception as e:
            return f"Schema error: {e}"
