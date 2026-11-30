from __future__ import annotations

import logging
import ssl
from typing import Optional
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
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url
        self._pool: Optional[asyncpg.Pool] = None

    async def connect(self) -> None:
        dsn, ssl_context = _prepare_neon_dsn(self._database_url)
        self._pool = await asyncpg.create_pool(
            dsn=dsn,
            ssl=ssl_context,
            min_size=1,
            max_size=5,
            command_timeout=30,
            max_inactive_connection_lifetime=60,
            # Required for Neon pooled connections (PgBouncer transaction pooling)
            statement_cache_size=0,
        )
        await self.init_schema()
        logger.info("Connected to Neon PostgreSQL and verified block_users table.")

    async def init_schema(self) -> None:
        if self._pool is None:
            raise RuntimeError("Database pool is not initialized.")
        async with self._pool.acquire() as conn:
            await conn.execute(CREATE_BLOCK_USERS_TABLE_SQL)
            await conn.execute(CREATE_INDEX_SQL)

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

    async def close(self) -> None:
        if self._pool is not None:
            await self._pool.close()
            self._pool = None
            logger.info("Database pool closed.")
