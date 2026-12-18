from __future__ import annotations

import datetime as dt
import decimal
import json
import logging
import ssl
import uuid
from typing import Any, Optional
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import asyncpg

logger = logging.getLogger(__name__)

CREATE_BLOCK_USERS_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS block_users (
    id BIGSERIAL PRIMARY KEY,
    telegram_id BIGINT UNIQUE NOT NULL,
    username TEXT,
    first_name TEXT,
    last_name TEXT,
    full_name TEXT,
    language_code TEXT,
    first_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    start_count INTEGER NOT NULL DEFAULT 1,
    last_choice TEXT
);
"""

CREATE_INDEX_SQL = """
CREATE INDEX IF NOT EXISTS idx_block_users_last_started_at
    ON block_users (last_started_at DESC);
"""

UPSERT_USER_START_SQL = """
INSERT INTO block_users (
    telegram_id,
    username,
    first_name,
    last_name,
    full_name,
    language_code,
    first_started_at,
    last_started_at,
    start_count
)
VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW(), 1)
ON CONFLICT (telegram_id) DO UPDATE SET
    username = EXCLUDED.username,
    first_name = EXCLUDED.first_name,
    last_name = EXCLUDED.last_name,
    full_name = EXCLUDED.full_name,
    language_code = EXCLUDED.language_code,
    last_started_at = NOW(),
    start_count = block_users.start_count + 1;
"""

UPDATE_USER_CHOICE_SQL = """
UPDATE block_users
SET last_choice = $2
WHERE telegram_id = $1;
"""


def _quote_ident(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _serialize_value(val: Any) -> Any:
    if val is None or isinstance(val, (str, int, float, bool)):
        return val
    if isinstance(val, (dt.datetime, dt.date, dt.time)):
        return val.isoformat()
    if isinstance(val, decimal.Decimal):
        return float(val)
    if isinstance(val, uuid.UUID):
        return str(val)
    if isinstance(val, (bytes, bytearray, memoryview)):
        return bytes(val).hex()
    if isinstance(val, (list, dict)):
        return val
    return str(val)


def _coerce_value(raw: Any, data_type: str, udt_name: str) -> Any:
    if raw is None:
        return None
    if isinstance(raw, str) and raw == "" and data_type not in ("text", "character varying", "character"):
        return None

    dt_lower = data_type.lower()
    if dt_lower in ("smallint", "integer", "bigint"):
        return int(raw)
    if dt_lower in ("real", "double precision"):
        return float(raw)
    if dt_lower in ("numeric", "decimal"):
        return decimal.Decimal(str(raw))
    if dt_lower == "boolean":
        if isinstance(raw, bool):
            return raw
        return str(raw).strip().lower() in ("true", "1", "yes", "on", "ha")
    if dt_lower in ("json", "jsonb"):
        if isinstance(raw, (dict, list)):
            return json.dumps(raw)
        return str(raw)
    if "timestamp" in dt_lower and isinstance(raw, str):
        text = raw.strip()
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        return dt.datetime.fromisoformat(text)
    if dt_lower == "date" and isinstance(raw, str):
        return dt.date.fromisoformat(raw.strip())
    if udt_name == "uuid" and isinstance(raw, str):
        return uuid.UUID(raw.strip())
    return raw


def _prepare_neon_dsn(database_url: str) -> tuple[str, Optional[ssl.SSLContext]]:
    """
    Normalize a Neon PostgreSQL URL for asyncpg:
    - Converts postgres:// to postgresql://
    - Removes parameters asyncpg does not accept in DSN (e.g. channel_binding, sslmode)
    - Returns an SSL context when sslmode is required (default for Neon)
    """
    url = database_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]

    parsed = urlparse(url)
    query_params = dict(parse_qsl(parsed.query, keep_blank_values=True))

    sslmode = query_params.pop("sslmode", None)
    query_params.pop("channel_binding", None)

    clean_query = urlencode(query_params)
    clean_dsn = urlunparse(parsed._replace(query=clean_query))

    ssl_context: Optional[ssl.SSLContext] = None
    needs_ssl = (
        sslmode in ("require", "verify-ca", "verify-full", "prefer")
        or (sslmode is None and "neon.tech" in (parsed.hostname or ""))
    )
    if needs_ssl:
        ssl_context = ssl.create_default_context()
        if sslmode in (None, "require", "prefer"):
            ssl_context.check_hostname = False
            ssl_context.verify_mode = ssl.CERT_NONE

    return clean_dsn, ssl_context


class Database:
    def __init__(self, database_url: str, init_block_users: bool = True) -> None:
        self._database_url = database_url
        self._init_block_users = init_block_users
        self._pool: Optional[asyncpg.Pool] = None

    @property
    def is_connected(self) -> bool:
        return self._pool is not None

    async def connect(self) -> None:
        dsn, ssl_context = _prepare_neon_dsn(self._database_url)
        self._pool = await asyncpg.create_pool(
            dsn=dsn,
            ssl=ssl_context,
            # min_size=0 lets Neon Serverless auto-suspend when idle (saves Free Tier CU-hours!)
            min_size=0,
            max_size=5,
            command_timeout=30,
            max_inactive_connection_lifetime=30,
            # Required for Neon pooled connections (PgBouncer transaction pooling)
            statement_cache_size=0,
        )
        if self._init_block_users:
            await self.init_schema()
        logger.info("Connected to PostgreSQL (init_block_users=%s).", self._init_block_users)

    async def ensure_connected(self) -> bool:
        if self._pool is not None:
            return True
        try:
            await self.connect()
            return True
        except Exception as exc:
            logger.warning("Database reconnect failed: %s", exc)
            return False

    async def init_schema(self) -> None:
        if self._pool is None:
            raise RuntimeError("Database pool is not initialized.")
        async with self._pool.acquire() as conn:
            await conn.execute(CREATE_BLOCK_USERS_TABLE_SQL)
            await conn.execute(CREATE_INDEX_SQL)

    async def ping(self) -> bool:
        if self._pool is None:
            return False
        async with self._pool.acquire() as conn:
            val = await conn.fetchval("SELECT 1;")
            return val == 1

    async def log_user_start(
        self,
        telegram_id: int,
        username: Optional[str],
        first_name: Optional[str],
        last_name: Optional[str],
        full_name: Optional[str],
        language_code: Optional[str],
    ) -> None:
        if self._pool is None:
            logger.warning("Database pool not initialized; skipping log_user_start.")
            return
        async with self._pool.acquire() as conn:
            await conn.execute(
                UPSERT_USER_START_SQL,
                telegram_id,
                username,
                first_name,
                last_name,
                full_name,
                language_code,
            )

    async def update_user_choice(self, telegram_id: int, choice: str) -> None:
        if self._pool is None:
            return
        async with self._pool.acquire() as conn:
            await conn.execute(UPDATE_USER_CHOICE_SQL, telegram_id, choice)

    async def get_block_users_stats(self) -> dict[str, Any]:
        if self._pool is None:
            return {}
        async with self._pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT
                    COUNT(*)::BIGINT AS total_users,
                    COUNT(*) FILTER (
                        WHERE last_started_at >= NOW() - INTERVAL '24 hours'
                    )::BIGINT AS active_24h,
                    COUNT(*) FILTER (
                        WHERE first_started_at >= NOW() - INTERVAL '24 hours'
                    )::BIGINT AS new_24h,
                    COUNT(*) FILTER (WHERE last_choice = 'instagram')::BIGINT AS instagram_count,
                    COUNT(*) FILTER (WHERE last_choice = 'telegram')::BIGINT AS telegram_count,
                    COALESCE(SUM(start_count), 0)::BIGINT AS total_starts
                FROM block_users;
                """
            )
            return {k: int(v) for k, v in dict(row).items()} if row else {}

    # ------------------------------------------------------------------
    # Generic table discovery & safe CRUD for Unified Admin Mini App
    # ------------------------------------------------------------------

    async def list_tables(self, allowed_tables: Optional[list[str]] = None) -> list[dict[str, Any]]:
        if self._pool is None:
            raise RuntimeError("Database pool is not initialized.")

        async with self._pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT
                    t.table_name,
                    COALESCE(s.n_live_tup, 0)::BIGINT AS approx_rows
                FROM information_schema.tables t
                LEFT JOIN pg_stat_user_tables s
                    ON s.schemaname = t.table_schema AND s.relname = t.table_name
                WHERE t.table_schema = 'public'
                  AND t.table_type = 'BASE TABLE'
                ORDER BY t.table_name ASC;
                """
            )

            allowed_set = set(allowed_tables) if allowed_tables else None
            tables: list[dict[str, Any]] = []
            for r in rows:
                tname = str(r["table_name"])
                if allowed_set is not None and tname not in allowed_set:
                    continue
                exact_count = await conn.fetchval(f"SELECT COUNT(*)::BIGINT FROM {_quote_ident(tname)};")
                meta = await self._get_table_metadata_conn(conn, tname)
                tables.append(
                    {
                        "name": tname,
                        "row_count": int(exact_count or 0),
                        "primary_key": meta["primary_key"],
                        "columns": meta["columns"],
                    }
                )
            return tables

    async def _assert_valid_table(
        self,
        conn: asyncpg.Connection,
        table_name: str,
        allowed_tables: Optional[list[str]] = None,
    ) -> str:
        if allowed_tables and table_name not in allowed_tables:
            raise ValueError(f"Jadvalga ruxsat yo'q: {table_name}")
        exists = await conn.fetchval(
            """
            SELECT 1
            FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_type = 'BASE TABLE'
              AND table_name = $1;
            """,
            table_name,
        )
        if not exists:
            raise ValueError(f"Jadval topilmadi: {table_name}")
        return table_name

    async def _get_table_metadata_conn(
        self, conn: asyncpg.Connection, table_name: str
    ) -> dict[str, Any]:
        cols_rows = await conn.fetch(
            """
            SELECT
                column_name,
                data_type,
                udt_name,
                is_nullable,
                column_default
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = $1
            ORDER BY ordinal_position ASC;
            """,
            table_name,
        )

        pk_rows = await conn.fetch(
            """
            SELECT kcu.column_name
            FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu
                ON tc.constraint_name = kcu.constraint_name
               AND tc.table_schema = kcu.table_schema
            WHERE tc.table_schema = 'public'
              AND tc.table_name = $1
              AND tc.constraint_type = 'PRIMARY KEY'
            ORDER BY kcu.ordinal_position ASC;
            """,
            table_name,
        )
        pk_cols = [str(r["column_name"]) for r in pk_rows]
        primary_key = pk_cols[0] if len(pk_cols) == 1 else None

        columns = [
            {
                "name": str(r["column_name"]),
                "data_type": str(r["data_type"]),
                "udt_name": str(r["udt_name"]),
                "nullable": r["is_nullable"] == "YES",
                "has_default": r["column_default"] is not None,
                "is_primary_key": str(r["column_name"]) == primary_key,
            }
            for r in cols_rows
        ]
        return {
            "table": table_name,
            "primary_key": primary_key,
            "columns": columns,
        }

    async def fetch_table_rows(
        self,
        table_name: str,
        limit: int = 25,
        offset: int = 0,
        search: str = "",
        sort_by: str = "",
        sort_dir: str = "desc",
        allowed_tables: Optional[list[str]] = None,
    ) -> dict[str, Any]:
        if self._pool is None:
            raise RuntimeError("Database pool is not initialized.")

        limit = max(1, min(int(limit), 100))
        offset = max(0, int(offset))
        direction = "ASC" if str(sort_dir).lower() == "asc" else "DESC"

        async with self._pool.acquire() as conn:
            valid_table = await self._assert_valid_table(conn, table_name, allowed_tables)
            meta = await self._get_table_metadata_conn(conn, valid_table)
            col_names = [c["name"] for c in meta["columns"]]
            q_table = _quote_ident(valid_table)

            if sort_by and sort_by in col_names:
                order_col = sort_by
            elif "last_started_at" in col_names:
                order_col = "last_started_at"
            elif "created_at" in col_names:
                order_col = "created_at"
            elif meta["primary_key"]:
                order_col = meta["primary_key"]
            else:
                order_col = col_names[0]

            where_sql = ""
            params: list[Any] = []
            search_clean = search.strip()
            if search_clean:
                clauses = [f"CAST({_quote_ident(c)} AS TEXT) ILIKE $1" for c in col_names]
                where_sql = "WHERE " + " OR ".join(clauses)
                params.append(f"%{search_clean}%")

            total = await conn.fetchval(
                f"SELECT COUNT(*)::BIGINT FROM {q_table} {where_sql};",
                *params,
            )

            p_limit = len(params) + 1
            p_offset = len(params) + 2
            rows = await conn.fetch(
                f"SELECT * FROM {q_table} {where_sql} "
                f"ORDER BY {_quote_ident(order_col)} {direction} NULLS LAST "
                f"LIMIT ${p_limit} OFFSET ${p_offset};",
                *params,
                limit,
                offset,
            )

            serialized_rows = [
                {k: _serialize_value(v) for k, v in dict(r).items()} for r in rows
            ]

            return {
                "table": valid_table,
                "primary_key": meta["primary_key"],
                "columns": meta["columns"],
                "total": int(total or 0),
                "limit": limit,
                "offset": offset,
                "sort_by": order_col,
                "sort_dir": direction.lower(),
                "rows": serialized_rows,
            }

    async def insert_table_row(
        self,
        table_name: str,
        payload: dict[str, Any],
        allowed_tables: Optional[list[str]] = None,
    ) -> dict[str, Any]:
        if self._pool is None:
            raise RuntimeError("Database pool is not initialized.")

        async with self._pool.acquire() as conn:
            valid_table = await self._assert_valid_table(conn, table_name, allowed_tables)
            meta = await self._get_table_metadata_conn(conn, valid_table)
            col_map = {c["name"]: c for c in meta["columns"]}

            insert_cols: list[str] = []
            values: list[Any] = []
            for key, raw_val in payload.items():
                if key not in col_map:
                    continue
                col_info = col_map[key]
                if col_info["has_default"] and (raw_val is None or raw_val == ""):
                    continue
                insert_cols.append(key)
                values.append(_coerce_value(raw_val, col_info["data_type"], col_info["udt_name"]))

            if not insert_cols:
                raise ValueError("Kiritish uchun kamida bitta maydon bo'lishi kerak.")

            q_table = _quote_ident(valid_table)
            q_cols = ", ".join(_quote_ident(c) for c in insert_cols)
            placeholders = ", ".join(f"${i}" for i in range(1, len(values) + 1))

            row = await conn.fetchrow(
                f"INSERT INTO {q_table} ({q_cols}) VALUES ({placeholders}) RETURNING *;",
                *values,
            )
            return {k: _serialize_value(v) for k, v in dict(row).items()} if row else {}

    async def update_table_row(
        self,
        table_name: str,
        pk_value: Any,
        payload: dict[str, Any],
        allowed_tables: Optional[list[str]] = None,
    ) -> dict[str, Any]:
        if self._pool is None:
            raise RuntimeError("Database pool is not initialized.")

        async with self._pool.acquire() as conn:
            valid_table = await self._assert_valid_table(conn, table_name, allowed_tables)
            meta = await self._get_table_metadata_conn(conn, valid_table)
            pk_col = meta["primary_key"]
            if not pk_col:
                raise ValueError("Ushbu jadvalda yagona Primary Key yo'q — tahrirlab bo'lmaydi.")

            col_map = {c["name"]: c for c in meta["columns"]}
            pk_info = col_map[pk_col]
            coerced_pk = _coerce_value(pk_value, pk_info["data_type"], pk_info["udt_name"])

            set_parts: list[str] = []
            values: list[Any] = []
            for key, raw_val in payload.items():
                if key not in col_map or key == pk_col:
                    continue
                col_info = col_map[key]
                values.append(_coerce_value(raw_val, col_info["data_type"], col_info["udt_name"]))
                set_parts.append(f"{_quote_ident(key)} = ${len(values)}")

            if not set_parts:
                raise ValueError("Yangilash uchun maydon tanlanmadi.")

            values.append(coerced_pk)
            pk_param_idx = len(values)
            q_table = _quote_ident(valid_table)

            row = await conn.fetchrow(
                f"UPDATE {q_table} SET {', '.join(set_parts)} "
                f"WHERE {_quote_ident(pk_col)} = ${pk_param_idx} RETURNING *;",
                *values,
            )
            if row is None:
                raise LookupError(f"Qator topilmadi ({pk_col}={pk_value}).")
            return {k: _serialize_value(v) for k, v in dict(row).items()}

    async def delete_table_row(
        self,
        table_name: str,
        pk_value: Any,
        allowed_tables: Optional[list[str]] = None,
    ) -> bool:
        if self._pool is None:
            raise RuntimeError("Database pool is not initialized.")

        async with self._pool.acquire() as conn:
            valid_table = await self._assert_valid_table(conn, table_name, allowed_tables)
            meta = await self._get_table_metadata_conn(conn, valid_table)
            pk_col = meta["primary_key"]
            if not pk_col:
                raise ValueError("Ushbu jadvalda yagona Primary Key yo'q — o'chirib bo'lmaydi.")

            col_map = {c["name"]: c for c in meta["columns"]}
            pk_info = col_map[pk_col]
            coerced_pk = _coerce_value(pk_value, pk_info["data_type"], pk_info["udt_name"])
            q_table = _quote_ident(valid_table)

            res = await conn.execute(
                f"DELETE FROM {q_table} WHERE {_quote_ident(pk_col)} = $1;",
                coerced_pk,
            )
            return res.endswith("1")

    async def close(self) -> None:
        if self._pool is not None:
            await self._pool.close()
            self._pool = None
            logger.info("Database pool closed.")


class DatabaseManager:
    """Manages the main Neon DB plus optional extra DB pools configured per bot."""

    def __init__(self, main_db: Database) -> None:
        self.main_db = main_db
        self._extra_dbs: dict[str, Database] = {}

    async def get_for_bot(self, bot_id: str, database_url: str, use_main_db: bool) -> Database:
        if use_main_db and not database_url:
            if not await self.main_db.ensure_connected():
                raise RuntimeError("Asosiy Neon DB ulanmagan (kvota yoki ulanish xatosi).")
            return self.main_db
        if not database_url:
            raise ValueError(f"{bot_id} uchun database_url ulanmagan.")
        if bot_id not in self._extra_dbs:
            extra = Database(database_url, init_block_users=False)
            await extra.connect()
            self._extra_dbs[bot_id] = extra
        return self._extra_dbs[bot_id]

    async def close_extra(self) -> None:
        for bot_id, db in list(self._extra_dbs.items()):
            try:
                await db.close()
            except Exception:
                logger.exception("Failed closing extra DB for %s", bot_id)
        self._extra_dbs.clear()
