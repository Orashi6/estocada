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

CREATE INDEX IF NOT EXISTS idx_block_users_last_started_at
    ON block_users (last_started_at DESC);
