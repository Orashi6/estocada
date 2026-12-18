from __future__ import annotations

import asyncio
import datetime as dt
import logging
import time
from typing import Any, Optional

import aiohttp

from db import Database, _serialize_value

logger = logging.getLogger(__name__)


def _clean_rows(rows: list[Any]) -> list[dict[str, Any]]:
    return [{k: _serialize_value(v) for k, v in dict(r).items()} for r in rows]


def _clean_row(row: Any) -> dict[str, Any]:
    return {k: _serialize_value(v) for k, v in dict(row).items()} if row else {}


# ======================================================================
# XON MAFIA ADAPTER
# ======================================================================

async def xon_mafia_overview(db: Database) -> dict[str, Any]:
    assert db._pool is not None
    async with db._pool.acquire() as conn:
        u = await conn.fetchrow(
            """
            SELECT
                COUNT(*)::BIGINT AS total_users,
                COUNT(*) FILTER (WHERE is_banned = 1)::BIGINT AS banned_users,
                COALESCE(SUM(xon_coin), 0)::BIGINT AS total_coins,
                COALESCE(SUM(olmos), 0)::BIGINT AS total_olmos,
                COALESCE(SUM(games_played), 0)::BIGINT AS total_games
            FROM users;
            """
        )
        clans_count = await conn.fetchval("SELECT COUNT(*)::BIGINT FROM clans;")
        promos_count = await conn.fetchval("SELECT COUNT(*)::BIGINT FROM promo_codes;")
        channels_count = await conn.fetchval("SELECT COUNT(*)::BIGINT FROM required_channels;")
        stars_row = await conn.fetchrow(
            """
            SELECT
                COUNT(*)::BIGINT AS payments_count,
                COALESCE(SUM(stars), 0)::BIGINT AS total_stars
            FROM star_payments;
            """
        )
        settings_rows = await conn.fetch("SELECT key, value FROM bot_settings;")
        settings = {str(r["key"]): str(r["value"]) for r in settings_rows}

        promos = _clean_rows(
            await conn.fetch(
                "SELECT code, coin, olmos, max_uses, used_count, created_at "
                "FROM promo_codes ORDER BY created_at DESC LIMIT 15;"
            )
        )
        channels = _clean_rows(
            await conn.fetch(
                "SELECT channel_id, title, invite_url FROM required_channels ORDER BY created_at DESC;"
            )
        )

    return {
        "kind": "xon_mafia",
        "kpis": [
            {"label": "Jami o'yinchilar", "value": int(u["total_users"] or 0)},
            {"label": "Ban qilingan", "value": int(u["banned_users"] or 0), "tone": "red"},
            {"label": "Jami Xon Coin", "value": int(u["total_coins"] or 0)},
            {"label": "Jami Olmos", "value": int(u["total_olmos"] or 0), "tone": "accent"},
            {"label": "Klanlar", "value": int(clans_count or 0)},
            {"label": "Stars tushum", "value": int(stars_row["total_stars"] or 0), "tone": "green"},
            {"label": "Promokodlar", "value": int(promos_count or 0)},
            {"label": "Majburiy kanallar", "value": int(channels_count or 0)},
        ],
        "toggles": [
            {
                "key": "maintenance_mode",
                "label": "Texnik ishlar rejimi",
                "value": settings.get("maintenance_mode", "0") in ("1", "true", "True"),
            },
            {
                "key": "double_event",
                "label": "2x Event (Bonus)",
                "value": settings.get("double_event", "0") in ("1", "true", "True"),
            },
            {
                "key": "olmos_sell_enabled",
                "label": "Olmos sotish yoqilgan",
                "value": settings.get("olmos_sell_enabled", "1") in ("1", "true", "True"),
            },
        ],
        "promos": promos,
        "channels": channels,
    }


async def xon_mafia_search_users(db: Database, query: str, limit: int = 20) -> list[dict[str, Any]]:
    assert db._pool is not None
    q = query.strip()
    async with db._pool.acquire() as conn:
        if q:
            rows = await conn.fetch(
                """
                SELECT user_id, username, full_name, xon_coin, olmos,
                       games_played, wins, kills, is_banned, created_at
                FROM users
                WHERE CAST(user_id AS TEXT) ILIKE $1
                   OR COALESCE(username, '') ILIKE $1
                   OR COALESCE(full_name, '') ILIKE $1
                ORDER BY olmos DESC, xon_coin DESC
                LIMIT $2;
                """,
                f"%{q}%",
                limit,
            )
        else:
            rows = await conn.fetch(
                """
                SELECT user_id, username, full_name, xon_coin, olmos,
                       games_played, wins, kills, is_banned, created_at
                FROM users
                ORDER BY olmos DESC, xon_coin DESC
                LIMIT $1;
                """,
                limit,
            )
    return _clean_rows(rows)


async def xon_mafia_action(db: Database, action: str, payload: dict[str, Any]) -> dict[str, Any]:
    assert db._pool is not None
    async with db._pool.acquire() as conn:
        if action == "toggle_setting":
            key = str(payload.get("key", "")).strip()
            if key not in ("maintenance_mode", "double_event", "olmos_sell_enabled"):
                raise ValueError("Ruxsat etilmagan sozlama kaliti.")
            val = "1" if bool(payload.get("value")) else "0"
            await conn.execute(
                """
                INSERT INTO bot_settings (key, value) VALUES ($1, $2)
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
                """,
                key,
                val,
            )
            return {"message": f"{key} = {val} saqlandi."}

        if action == "adjust_balance":
            user_id = int(payload["user_id"])
            coin_delta = int(payload.get("coin_delta", 0))
            olmos_delta = int(payload.get("olmos_delta", 0))
            row = await conn.fetchrow(
                """
                UPDATE users
                SET xon_coin = GREATEST(0, xon_coin + $2),
                    olmos = GREATEST(0, olmos + $3)
                WHERE user_id = $1
                RETURNING user_id, full_name, xon_coin, olmos, is_banned;
                """,
                user_id,
                coin_delta,
                olmos_delta,
            )
            if not row:
                raise LookupError("O'yinchi topilmadi.")
            return {"message": "Balans yangilandi.", "user": _clean_row(row)}

        if action == "toggle_ban":
            user_id = int(payload["user_id"])
            banned = 1 if bool(payload.get("banned")) else 0
            row = await conn.fetchrow(
                """
                UPDATE users SET is_banned = $2
                WHERE user_id = $1
                RETURNING user_id, full_name, is_banned;
                """,
                user_id,
                banned,
            )
            if not row:
                raise LookupError("O'yinchi topilmadi.")
            return {
                "message": "Foydalanuvchi ban qilindi." if banned else "Ban olib tashlandi.",
                "user": _clean_row(row),
            }

        if action == "create_promo":
            code = str(payload.get("code", "")).strip().upper()
            if not code:
                raise ValueError("Promokod nomi bo'sh bo'lmasligi kerak.")
            coin = max(0, int(payload.get("coin", 0)))
            olmos = max(0, int(payload.get("olmos", 0)))
            max_uses = max(1, int(payload.get("max_uses", 10)))
            now_iso = dt.datetime.now(dt.timezone.utc).isoformat()
            await conn.execute(
                """
                INSERT INTO promo_codes (code, coin, olmos, max_uses, used_count, created_at)
                VALUES ($1, $2, $3, $4, 0, $5)
                ON CONFLICT (code) DO UPDATE SET
                    coin = EXCLUDED.coin,
                    olmos = EXCLUDED.olmos,
                    max_uses = EXCLUDED.max_uses;
                """,
                code,
                coin,
                olmos,
                max_uses,
                now_iso,
            )
            return {"message": f"Promokod yaratildi: {code}"}

        if action == "delete_promo":
            code = str(payload.get("code", "")).strip()
            await conn.execute("DELETE FROM promo_codes WHERE code = $1;", code)
            return {"message": f"Promokod o'chirildi: {code}"}

    raise ValueError(f"Noma'lum amal: {action}")


# ======================================================================
# GIFTILOLISHBOT ADAPTER
# ======================================================================

async def giftbot_overview(db: Database) -> dict[str, Any]:
    assert db._pool is not None
    async with db._pool.acquire() as conn:
        u = await conn.fetchrow(
            """
            SELECT
                COUNT(*)::BIGINT AS total_users,
                COALESCE(SUM(balance), 0)::BIGINT AS total_balance,
                COUNT(*) FILTER (WHERE COALESCE(is_vip, FALSE) = TRUE)::BIGINT AS vip_users
            FROM users;
            """
        )
        o = await conn.fetchrow(
            """
            SELECT
                COUNT(*)::BIGINT AS total_orders,
                COUNT(*) FILTER (WHERE status = 'pending')::BIGINT AS pending_orders,
                COALESCE(SUM(price) FILTER (WHERE status IN ('done', 'completed', 'sent', 'ok')), 0)::BIGINT AS revenue
            FROM orders;
            """
        )
        t = await conn.fetchrow(
            """
            SELECT
                COUNT(*) FILTER (WHERE status = 'pending')::BIGINT AS pending_topups,
                COALESCE(SUM(amount) FILTER (WHERE status = 'pending'), 0)::BIGINT AS pending_topups_sum
            FROM topups;
            """
        )
        blocked_count = await conn.fetchval("SELECT COUNT(*)::BIGINT FROM blocked_users;")
        settings_rows = await conn.fetch("SELECT key, value FROM settings;")
        settings = {str(r["key"]): str(r["value"]) for r in settings_rows}

        pending_topups = _clean_rows(
            await conn.fetch(
                """
                SELECT tp.id, tp.tg_id, u.username, tp.amount, tp.status, tp.card, tp.created
                FROM topups tp
                LEFT JOIN users u ON u.tg_id = tp.tg_id
                WHERE tp.status = 'pending'
                ORDER BY tp.created DESC
                LIMIT 20;
                """
            )
        )
        pending_orders = _clean_rows(
            await conn.fetch(
                """
                SELECT o.id, o.tg_id, u.username, o.gift_id, o.stars, o.price,
                       o.target, o.status, o.created
                FROM orders o
                LEFT JOIN users u ON u.tg_id = o.tg_id
                WHERE o.status = 'pending'
                ORDER BY o.created DESC
                LIMIT 20;
                """
            )
        )
        promos = _clean_rows(
            await conn.fetch(
                """
                SELECT id, code, kind, value, max_uses, used_count, active
                FROM promocodes
                ORDER BY id DESC
                LIMIT 15;
                """
            )
        )

    return {
        "kind": "giftolishbot",
        "kpis": [
            {"label": "Jami userlar", "value": int(u["total_users"] or 0)},
            {"label": "Umumiy balans", "value": int(u["total_balance"] or 0)},
            {"label": "VIP userlar", "value": int(u["vip_users"] or 0), "tone": "accent"},
            {"label": "Kutilayotgan topup", "value": int(t["pending_topups"] or 0), "tone": "amber"},
            {"label": "Kutilayotgan buyurtma", "value": int(o["pending_orders"] or 0), "tone": "amber"},
            {"label": "Jami buyurtmalar", "value": int(o["total_orders"] or 0), "tone": "green"},
            {"label": "Bloklanganlar", "value": int(blocked_count or 0), "tone": "red"},
            {"label": "Topup summa (pend.)", "value": int(t["pending_topups_sum"] or 0)},
        ],
        "toggles": [
            {
                "key": "maintenance",
                "label": "Texnik ishlar (Maintenance)",
                "value": settings.get("maintenance", "0") == "1",
            },
        ],
        "pending_topups": pending_topups,
        "pending_orders": pending_orders,
        "promos": promos,
    }


async def giftbot_search_users(db: Database, query: str, limit: int = 20) -> list[dict[str, Any]]:
    assert db._pool is not None
    q = query.strip()
    async with db._pool.acquire() as conn:
        if q:
            rows = await conn.fetch(
                """
                SELECT u.id, u.tg_id, u.username, u.balance,
                       COALESCE(u.is_vip, FALSE) AS is_vip,
                       COALESCE(u.ref_count, 0) AS ref_count,
                       COALESCE(u.active_discount, 0) AS active_discount,
                       (b.tg_id IS NOT NULL) AS is_blocked,
                       u.created
                FROM users u
                LEFT JOIN blocked_users b ON b.tg_id = u.tg_id
                WHERE CAST(u.tg_id AS TEXT) ILIKE $1
                   OR COALESCE(u.username, '') ILIKE $1
                ORDER BY u.balance DESC, u.id DESC
                LIMIT $2;
                """,
                f"%{q}%",
                limit,
            )
        else:
            rows = await conn.fetch(
                """
                SELECT u.id, u.tg_id, u.username, u.balance,
                       COALESCE(u.is_vip, FALSE) AS is_vip,
                       COALESCE(u.ref_count, 0) AS ref_count,
                       COALESCE(u.active_discount, 0) AS active_discount,
                       (b.tg_id IS NOT NULL) AS is_blocked,
                       u.created
                FROM users u
                LEFT JOIN blocked_users b ON b.tg_id = u.tg_id
                ORDER BY u.balance DESC, u.id DESC
                LIMIT $1;
                """,
                limit,
            )
    return _clean_rows(rows)


async def giftbot_action(db: Database, action: str, payload: dict[str, Any]) -> dict[str, Any]:
    assert db._pool is not None
    async with db._pool.acquire() as conn:
        if action == "toggle_setting":
            key = str(payload.get("key", "")).strip()
            if key not in ("maintenance",):
                raise ValueError("Ruxsat etilmagan sozlama kaliti.")
            val = "1" if bool(payload.get("value")) else "0"
            await conn.execute(
                """
                INSERT INTO settings (key, value) VALUES ($1, $2)
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
                """,
                key,
                val,
            )
            return {"message": f"{key} = {val} saqlandi."}

        if action == "adjust_balance":
            tg_id = int(payload["tg_id"])
            delta = int(payload.get("delta", 0))
            row = await conn.fetchrow(
                """
                UPDATE users
                SET balance = GREATEST(0, balance + $2)
                WHERE tg_id = $1
                RETURNING tg_id, username, balance;
                """,
                tg_id,
                delta,
            )
            if not row:
                raise LookupError("Foydalanuvchi topilmadi.")
            return {"message": "Balans yangilandi.", "user": _clean_row(row)}

        if action == "toggle_vip":
            tg_id = int(payload["tg_id"])
            is_vip = bool(payload.get("is_vip"))
            row = await conn.fetchrow(
                """
                UPDATE users SET is_vip = $2
                WHERE tg_id = $1
                RETURNING tg_id, username, is_vip;
                """,
                tg_id,
                is_vip,
            )
            if not row:
                raise LookupError("Foydalanuvchi topilmadi.")
            return {"message": "VIP yoqildi." if is_vip else "VIP o'chirildi.", "user": _clean_row(row)}

        if action == "toggle_block":
            tg_id = int(payload["tg_id"])
            blocked = bool(payload.get("blocked"))
            reason = str(payload.get("reason") or "Admin Mini App")
            admin_id = int(payload.get("admin_id") or 0)
            if blocked:
                await conn.execute(
                    """
                    INSERT INTO blocked_users (tg_id, reason, blocked_by, created)
                    VALUES ($1, $2, $3, $4)
                    ON CONFLICT (tg_id) DO UPDATE SET reason = EXCLUDED.reason;
                    """,
                    tg_id,
                    reason,
                    admin_id,
                    int(time.time()),
                )
                return {"message": f"User {tg_id} bloklandi."}
            await conn.execute("DELETE FROM blocked_users WHERE tg_id = $1;", tg_id)
            return {"message": f"User {tg_id} blokdan chiqarildi."}

        if action == "approve_topup":
            topup_id = int(payload["topup_id"])
            async with conn.transaction():
                tp = await conn.fetchrow(
                    "SELECT id, tg_id, amount, status FROM topups WHERE id = $1 FOR UPDATE;",
                    topup_id,
                )
                if not tp:
                    raise LookupError("Topup topilmadi.")
                if tp["status"] != "pending":
                    raise ValueError(f"Topup allaqachon '{tp['status']}' holatida.")
                await conn.execute(
                    "UPDATE topups SET status = 'approved' WHERE id = $1;",
                    topup_id,
                )
                await conn.execute(
                    "UPDATE users SET balance = balance + $2 WHERE tg_id = $1;",
                    tp["tg_id"],
                    tp["amount"],
                )
            return {"message": f"Topup #{topup_id} tasdiqlandi (+{tp['amount']} so'm)."}

        if action == "reject_topup":
            topup_id = int(payload["topup_id"])
            res = await conn.execute(
                "UPDATE topups SET status = 'rejected' WHERE id = $1 AND status = 'pending';",
                topup_id,
            )
            if not res.endswith("1"):
                raise ValueError("Kutilayotgan topup topilmadi.")
            return {"message": f"Topup #{topup_id} rad etildi."}

        if action == "update_order_status":
            order_id = int(payload["order_id"])
            new_status = str(payload.get("status", "")).strip().lower()
            if new_status not in ("done", "completed", "cancelled", "rejected", "pending"):
                raise ValueError("Noto'g'ri buyurtma statusi.")
            res = await conn.execute(
                "UPDATE orders SET status = $2 WHERE id = $1;",
                order_id,
                new_status,
            )
            if not res.endswith("1"):
                raise LookupError("Buyurtma topilmadi.")
            return {"message": f"Buyurtma #{order_id} -> {new_status}."}

        if action == "create_promo":
            code = str(payload.get("code", "")).strip().upper()
            if not code:
                raise ValueError("Promokod bo'sh bo'lmasligi kerak.")
            kind = str(payload.get("kind", "balance")).strip().lower()
            if kind not in ("balance", "discount"):
                kind = "balance"
            value = max(1, int(payload.get("value", 1000)))
            max_uses = max(0, int(payload.get("max_uses", 10)))
            await conn.execute(
                """
                INSERT INTO promocodes (code, kind, value, max_uses, used_count, active, created)
                VALUES ($1, $2, $3, $4, 0, TRUE, $5)
                ON CONFLICT (code) DO UPDATE SET
                    kind = EXCLUDED.kind,
                    value = EXCLUDED.value,
                    max_uses = EXCLUDED.max_uses,
                    active = TRUE;
                """,
                code,
                kind,
                value,
                max_uses,
                int(time.time()),
            )
            return {"message": f"Promokod yaratildi: {code}"}

        if action == "delete_promo":
            promo_id = int(payload["promo_id"])
            await conn.execute("DELETE FROM promocodes WHERE id = $1;", promo_id)
            return {"message": f"Promokod #{promo_id} o'chirildi."}

    raise ValueError(f"Noma'lum amal: {action}")


# ======================================================================
# DEULXDUELBOT ADAPTER
# ======================================================================

async def duelbot_overview(db: Database) -> dict[str, Any]:
    assert db._pool is not None
    async with db._pool.acquire() as conn:
        u = await conn.fetchrow(
            """
            SELECT
                COUNT(*)::BIGINT AS total_profiles,
                COUNT(*) FILTER (WHERE COALESCE(started_bot, FALSE) = TRUE)::BIGINT AS started_users,
                COUNT(*) FILTER (WHERE COALESCE(is_banned, FALSE) = TRUE)::BIGINT AS banned_users,
                COALESCE(SUM(wins), 0)::BIGINT AS total_wins
            FROM user_profiles;
            """
        )
        duels_count = await conn.fetchval("SELECT COUNT(*)::BIGINT FROM duel_history;")
        castles_count = await conn.fetchval("SELECT COUNT(*)::BIGINT FROM user_castles;")
        teams_count = await conn.fetchval("SELECT COUNT(*)::BIGINT FROM teams;")
        fsub_count = await conn.fetchval("SELECT COUNT(*)::BIGINT FROM force_sub_channels;")
        stars_row = await conn.fetchrow(
            """
            SELECT
                COUNT(*)::BIGINT AS payments_count,
                COALESCE(SUM(amount), 0)::BIGINT AS total_stars
            FROM star_payments;
            """
        )
        bosses = _clean_rows(
            await conn.fetch(
                """
                SELECT boss_id, boss_name, current_hp, max_hp, reward_pool, status, last_hit_name
                FROM world_bosses
                ORDER BY boss_id DESC
                LIMIT 10;
                """
            )
        )
        settings = _clean_rows(
            await conn.fetch("SELECT key, value FROM bot_settings ORDER BY key ASC;")
        )

    return {
        "kind": "duelbot",
        "kpis": [
            {"label": "Jami profillar", "value": int(u["total_profiles"] or 0)},
            {"label": "Bot userlari", "value": int(u["started_users"] or 0), "tone": "accent"},
            {"label": "Jami duellar", "value": int(duels_count or 0)},
            {"label": "Qal'alar", "value": int(castles_count or 0)},
            {"label": "Jamoalar", "value": int(teams_count or 0)},
            {"label": "Stars tushum", "value": int(stars_row["total_stars"] or 0), "tone": "green"},
            {"label": "Ban qilingan", "value": int(u["banned_users"] or 0), "tone": "red"},
            {"label": "FSub kanallar", "value": int(fsub_count or 0)},
        ],
        "bosses": bosses,
        "settings": settings,
    }


async def duelbot_search_users(db: Database, query: str, limit: int = 20) -> list[dict[str, Any]]:
    assert db._pool is not None
    q = query.strip()
    async with db._pool.acquire() as conn:
        if q:
            rows = await conn.fetch(
                """
                SELECT user_id, name, username, avg_score, season_points, rank_title,
                       wins, losses, draws,
                       COALESCE(streak_shields, 0) AS streak_shields,
                       COALESCE(is_banned, FALSE) AS is_banned
                FROM user_profiles
                WHERE CAST(user_id AS TEXT) ILIKE $1
                   OR COALESCE(username, '') ILIKE $1
                   OR COALESCE(name, '') ILIKE $1
                ORDER BY season_points DESC, avg_score DESC
                LIMIT $2;
                """,
                f"%{q}%",
                limit,
            )
        else:
            rows = await conn.fetch(
                """
                SELECT user_id, name, username, avg_score, season_points, rank_title,
                       wins, losses, draws,
                       COALESCE(streak_shields, 0) AS streak_shields,
                       COALESCE(is_banned, FALSE) AS is_banned
                FROM user_profiles
                ORDER BY season_points DESC, avg_score DESC
                LIMIT $1;
                """,
                limit,
            )
    return _clean_rows(rows)


async def duelbot_action(db: Database, action: str, payload: dict[str, Any]) -> dict[str, Any]:
    assert db._pool is not None
    async with db._pool.acquire() as conn:
        if action == "adjust_player":
            user_id = int(payload["user_id"])
            pts_delta = float(payload.get("season_points_delta", 0))
            shields_delta = int(payload.get("shields_delta", 0))
            row = await conn.fetchrow(
                """
                UPDATE user_profiles
                SET season_points = GREATEST(0, season_points + $2),
                    streak_shields = GREATEST(0, COALESCE(streak_shields, 0) + $3)
                WHERE user_id = $1
                RETURNING user_id, name, season_points, streak_shields, is_banned;
                """,
                user_id,
                pts_delta,
                shields_delta,
            )
            if not row:
                raise LookupError("O'yinchi topilmadi.")
            return {"message": "O'yinchi ma'lumoti yangilandi.", "user": _clean_row(row)}

        if action == "toggle_ban":
            user_id = int(payload["user_id"])
            banned = bool(payload.get("banned"))
            row = await conn.fetchrow(
                """
                UPDATE user_profiles SET is_banned = $2
                WHERE user_id = $1
                RETURNING user_id, name, is_banned;
                """,
                user_id,
                banned,
            )
            if not row:
                raise LookupError("O'yinchi topilmadi.")
            return {
                "message": "O'yinchi ban qilindi." if banned else "Ban olib tashlandi.",
                "user": _clean_row(row),
            }

        if action == "set_setting":
            key = str(payload.get("key", "")).strip()
            if not key:
                raise ValueError("Setting key bo'sh bo'lmasligi kerak.")
            value = int(payload["value"])
            await conn.execute(
                """
                INSERT INTO bot_settings (key, value) VALUES ($1, $2)
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
                """,
                key,
                value,
            )
            return {"message": f"{key} = {value} saqlandi."}

        if action == "finish_boss":
            boss_id = int(payload["boss_id"])
            res = await conn.execute(
                """
                UPDATE world_bosses
                SET status = 'defeated', current_hp = 0, defeated_at = $2
                WHERE boss_id = $1;
                """,
                boss_id,
                int(time.time()),
            )
            if not res.endswith("1"):
                raise LookupError("Boss topilmadi.")
            return {"message": f"World Boss #{boss_id} yakunlandi."}

    raise ValueError(f"Noma'lum amal: {action}")


# ======================================================================
# BLOCK GUIDE BOT (5-BOT) ADAPTER
# ======================================================================

async def block_guide_overview(db: Database) -> dict[str, Any]:
    stats = await db.get_block_users_stats()
    return {
        "kind": "block_guide",
        "kpis": [
            {"label": "Jami userlar", "value": int(stats.get("total_users", 0))},
            {"label": "24 soat faol", "value": int(stats.get("active_24h", 0)), "tone": "accent"},
            {"label": "24 soat yangi", "value": int(stats.get("new_24h", 0)), "tone": "green"},
            {"label": "Jami /start", "value": int(stats.get("total_starts", 0))},
            {"label": "Instagram bosgan", "value": int(stats.get("instagram_count", 0))},
            {"label": "Telegram bosgan", "value": int(stats.get("telegram_count", 0))},
        ],
    }


async def block_guide_search_users(db: Database, query: str, limit: int = 20) -> list[dict[str, Any]]:
    assert db._pool is not None
    q = query.strip()
    async with db._pool.acquire() as conn:
        if q:
            rows = await conn.fetch(
                """
                SELECT id, telegram_id, username, full_name, start_count,
                       last_choice, first_started_at, last_started_at
                FROM block_users
                WHERE CAST(telegram_id AS TEXT) ILIKE $1
                   OR COALESCE(username, '') ILIKE $1
                   OR COALESCE(full_name, '') ILIKE $1
                ORDER BY last_started_at DESC
                LIMIT $2;
                """,
                f"%{q}%",
                limit,
            )
        else:
            rows = await conn.fetch(
                """
                SELECT id, telegram_id, username, full_name, start_count,
                       last_choice, first_started_at, last_started_at
                FROM block_users
                ORDER BY last_started_at DESC
                LIMIT $1;
                """,
                limit,
            )
    return _clean_rows(rows)


# ======================================================================
# DISPATCHERS & BROADCAST
# ======================================================================

async def get_bot_overview(kind: str, db: Database) -> dict[str, Any]:
    if kind == "xon_mafia":
        return await xon_mafia_overview(db)
    if kind == "giftolishbot":
        return await giftbot_overview(db)
    if kind == "duelbot":
        return await duelbot_overview(db)
    if kind == "block_guide":
        return await block_guide_overview(db)
    return {"kind": kind, "kpis": []}


async def search_bot_users(kind: str, db: Database, query: str, limit: int = 20) -> list[dict[str, Any]]:
    if kind == "xon_mafia":
        return await xon_mafia_search_users(db, query, limit)
    if kind == "giftolishbot":
        return await giftbot_search_users(db, query, limit)
    if kind == "duelbot":
        return await duelbot_search_users(db, query, limit)
    if kind == "block_guide":
        return await block_guide_search_users(db, query, limit)
    return []


async def execute_bot_action(
    kind: str, db: Database, action: str, payload: dict[str, Any]
) -> dict[str, Any]:
    if kind == "xon_mafia":
        return await xon_mafia_action(db, action, payload)
    if kind == "giftolishbot":
        return await giftbot_action(db, action, payload)
    if kind == "duelbot":
        return await duelbot_action(db, action, payload)
    raise ValueError(f"Ushbu bot turi uchun tezkor amal qo'llab-quvvatlanmaydi: {kind}")


async def get_broadcast_recipient_ids(kind: str, db: Database) -> list[int]:
    assert db._pool is not None
    async with db._pool.acquire() as conn:
        if kind == "xon_mafia":
            rows = await conn.fetch("SELECT user_id AS uid FROM users WHERE is_banned = 0;")
        elif kind == "giftolishbot":
            rows = await conn.fetch(
                """
                SELECT u.tg_id AS uid
                FROM users u
                LEFT JOIN blocked_users b ON b.tg_id = u.tg_id
                WHERE b.tg_id IS NULL;
                """
            )
        elif kind == "duelbot":
            rows = await conn.fetch(
                """
                SELECT user_id AS uid
                FROM user_profiles
                WHERE COALESCE(started_bot, FALSE) = TRUE
                  AND COALESCE(is_banned, FALSE) = FALSE;
                """
            )
        elif kind == "block_guide":
            rows = await conn.fetch("SELECT telegram_id AS uid FROM block_users;")
        else:
            return []
    return [int(r["uid"]) for r in rows if r["uid"]]


async def send_bot_broadcast(
    bot_token: str,
    recipient_ids: list[int],
    text: str,
    session: aiohttp.ClientSession,
) -> dict[str, int]:
    """Send an HTML message via Telegram Bot API with safe rate limiting."""
    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    sent = 0
    failed = 0

    for uid in recipient_ids:
        try:
            async with session.post(
                url,
                json={"chat_id": uid, "text": text, "parse_mode": "HTML"},
            ) as resp:
                if resp.status == 200:
                    sent += 1
                elif resp.status == 429:
                    data = await resp.json()
                    retry_after = int(data.get("parameters", {}).get("retry_after", 2))
                    await asyncio.sleep(min(retry_after, 10))
                    failed += 1
                else:
                    failed += 1
        except Exception:
            failed += 1
        # Keep comfortably below Telegram's 30 msg/sec global limit
        await asyncio.sleep(0.05)

    return {"total": len(recipient_ids), "sent": sent, "failed": failed}
