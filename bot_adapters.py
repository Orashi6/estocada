from __future__ import annotations

import asyncio
import datetime as dt
import logging
import time
from typing import Any

import aiohttp

from db import Database, _serialize_value

logger = logging.getLogger(__name__)


def _clean_rows(rows: list[Any]) -> list[dict[str, Any]]:
    return [{k: _serialize_value(v) for k, v in dict(r).items()} for r in rows]


def _clean_row(row: Any) -> dict[str, Any]:
    return {k: _serialize_value(v) for k, v in dict(row).items()} if row else {}


# ======================================================================
# HUB LIVE METRICS (fast lightweight summary per connected bot)
# ======================================================================

async def get_hub_bot_metrics(kind: str, db: Database) -> dict[str, Any]:
    if not db.is_connected or db._pool is None:
        return {"users": 0, "alerts": 0, "subtitle_metric": ""}
    async with db._pool.acquire() as conn:
        if kind == "xon_mafia":
            users = int(await conn.fetchval("SELECT COUNT(*)::BIGINT FROM users;") or 0)
            clans = int(await conn.fetchval("SELECT COUNT(*)::BIGINT FROM clans;") or 0)
            maint = await conn.fetchval(
                "SELECT value FROM bot_settings WHERE key = 'maintenance_mode';"
            )
            return {
                "users": users,
                "alerts": 1 if str(maint or "0") in ("1", "true", "True") else 0,
                "alert_label": "Texnik ishlar" if str(maint or "0") in ("1", "true", "True") else "",
                "subtitle_metric": f"{users:,} o'yinchi · {clans} klan".replace(",", " "),
            }

        if kind == "giftolishbot":
            users = int(await conn.fetchval("SELECT COUNT(*)::BIGINT FROM users;") or 0)
            p_topups = int(
                await conn.fetchval(
                    "SELECT COUNT(*)::BIGINT FROM topups WHERE status = 'pending';"
                )
                or 0
            )
            p_orders = int(
                await conn.fetchval(
                    "SELECT COUNT(*)::BIGINT FROM orders WHERE status = 'pending';"
                )
                or 0
            )
            alerts = p_topups + p_orders
            return {
                "users": users,
                "alerts": alerts,
                "alert_label": f"{alerts} kutilmoqda" if alerts else "",
                "subtitle_metric": f"{users:,} user · {p_topups} topup · {p_orders} buyurtma".replace(
                    ",", " "
                ),
            }

        if kind == "duelbot":
            users = int(await conn.fetchval("SELECT COUNT(*)::BIGINT FROM user_profiles;") or 0)
            duels = int(await conn.fetchval("SELECT COUNT(*)::BIGINT FROM duel_history;") or 0)
            active_boss = int(
                await conn.fetchval(
                    "SELECT COUNT(*)::BIGINT FROM world_bosses WHERE status = 'active';"
                )
                or 0
            )
            return {
                "users": users,
                "alerts": active_boss,
                "alert_label": f"{active_boss} faol boss" if active_boss else "",
                "subtitle_metric": f"{users:,} profil · {duels:,} duel".replace(",", " "),
            }

        if kind == "block_guide":
            users = int(await conn.fetchval("SELECT COUNT(*)::BIGINT FROM block_users;") or 0)
            active_24h = int(
                await conn.fetchval(
                    "SELECT COUNT(*)::BIGINT FROM block_users "
                    "WHERE last_started_at >= NOW() - INTERVAL '24 hours';"
                )
                or 0
            )
            return {
                "users": users,
                "alerts": 0,
                "alert_label": "",
                "subtitle_metric": f"{users:,} user · {active_24h} faol (24s)".replace(",", " "),
            }

    return {"users": 0, "alerts": 0, "alert_label": "", "subtitle_metric": ""}


# ======================================================================
# XON MAFIA ADAPTER (Full Control)
# ======================================================================

XM_EDITABLE_SETTINGS = [
    ("welcome_coin", "Welcome Coin bonusi"),
    ("exchange_buy_coin", "Olmos kursi (Coin)"),
    ("exchange_daily_limit_olmos", "Kunlik almashish limiti"),
    ("transfer_limit_coin", "Kunlik o'tkazma limiti"),
    ("vip_price_olmos", "VIP narxi (Olmos)"),
]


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
        clans_count = int(await conn.fetchval("SELECT COUNT(*)::BIGINT FROM clans;") or 0)
        groups_count = int(
            await conn.fetchval("SELECT COUNT(DISTINCT chat_id)::BIGINT FROM group_stats;") or 0
        )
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
                "FROM promo_codes ORDER BY created_at DESC LIMIT 20;"
            )
        )
        channels = _clean_rows(
            await conn.fetch(
                "SELECT channel_id, title, invite_url, created_at "
                "FROM required_channels ORDER BY created_at DESC;"
            )
        )
        sub_admins = _clean_rows(
            await conn.fetch(
                "SELECT user_id, added_by, permissions, created_at "
                "FROM sub_admins ORDER BY created_at DESC;"
            )
        )
        clans = _clean_rows(
            await conn.fetch("SELECT id, name, tag FROM clans ORDER BY id DESC LIMIT 15;")
        )
        recent_payments = _clean_rows(
            await conn.fetch(
                "SELECT id, user_id, olmos, stars, created_at "
                "FROM star_payments ORDER BY id DESC LIMIT 12;"
            )
        )
        audit_logs = _clean_rows(
            await conn.fetch(
                "SELECT id, admin_id, action, target, details, created_at "
                "FROM admin_audit_logs ORDER BY id DESC LIMIT 12;"
            )
        )

    economy_settings = [
        {"key": k, "label": lbl, "value": settings.get(k, "")}
        for k, lbl in XM_EDITABLE_SETTINGS
    ]

    return {
        "kind": "xon_mafia",
        "kpis": [
            {"label": "O'yinchilar", "value": int(u["total_users"] or 0)},
            {"label": "Banlar", "value": int(u["banned_users"] or 0), "tone": "red"},
            {"label": "Jami Coin", "value": int(u["total_coins"] or 0)},
            {"label": "Jami Olmos", "value": int(u["total_olmos"] or 0), "tone": "accent"},
            {"label": "Klanlar", "value": clans_count},
            {"label": "Faol guruhlar", "value": groups_count},
            {"label": "Stars tushum", "value": int(stars_row["total_stars"] or 0), "tone": "green"},
            {"label": "Jami o'yinlar", "value": int(u["total_games"] or 0)},
        ],
        "toggles": [
            {
                "key": "maintenance_mode",
                "label": "Texnik ishlar rejimi",
                "desc": "Oddiy foydalanuvchilar uchun botni vaqtincha yopish",
                "value": settings.get("maintenance_mode", "0") in ("1", "true", "True"),
            },
            {
                "key": "double_event",
                "label": "2x Event (Ikki karra bonus)",
                "desc": "O'yin mukofotlarini 2 barobar oshirish",
                "value": settings.get("double_event", "0") in ("1", "true", "True"),
            },
            {
                "key": "olmos_sell_enabled",
                "label": "Olmos sotish yoqilgan",
                "desc": "Do'konda Olmos ayirboshlashga ruxsat",
                "value": settings.get("olmos_sell_enabled", "1") in ("1", "true", "True"),
            },
        ],
        "economy_settings": economy_settings,
        "promos": promos,
        "channels": channels,
        "sub_admins": sub_admins,
        "clans": clans,
        "recent_payments": recent_payments,
        "audit_logs": audit_logs,
    }


async def xon_mafia_search_users(db: Database, query: str, limit: int = 25) -> list[dict[str, Any]]:
    assert db._pool is not None
    q = query.strip()
    async with db._pool.acquire() as conn:
        if q:
            rows = await conn.fetch(
                """
                SELECT user_id, username, full_name, xon_coin, olmos,
                       games_played, wins, kills, daily_streak, is_banned, created_at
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
                       games_played, wins, kills, daily_streak, is_banned, created_at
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
            return {"message": f"{key} yangilandi"}

        if action == "set_setting":
            key = str(payload.get("key", "")).strip()
            allowed_keys = {k for k, _ in XM_EDITABLE_SETTINGS}
            if key not in allowed_keys:
                raise ValueError("Ruxsat etilmagan sozlama kaliti.")
            val = str(payload.get("value", "")).strip()
            await conn.execute(
                """
                INSERT INTO bot_settings (key, value) VALUES ($1, $2)
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
                """,
                key,
                val,
            )
            return {"message": f"{key} = {val} saqlandi"}

        if action == "adjust_balance":
            user_id = int(payload["user_id"])
            mode = str(payload.get("mode", "delta"))
            coin_val = int(payload.get("coin_delta", 0))
            olmos_val = int(payload.get("olmos_delta", 0))
            if mode == "set":
                row = await conn.fetchrow(
                    """
                    UPDATE users
                    SET xon_coin = GREATEST(0, $2),
                        olmos = GREATEST(0, $3)
                    WHERE user_id = $1
                    RETURNING user_id, full_name, xon_coin, olmos, is_banned;
                    """,
                    user_id,
                    coin_val,
                    olmos_val,
                )
            else:
                row = await conn.fetchrow(
                    """
                    UPDATE users
                    SET xon_coin = GREATEST(0, xon_coin + $2),
                        olmos = GREATEST(0, olmos + $3)
                    WHERE user_id = $1
                    RETURNING user_id, full_name, xon_coin, olmos, is_banned;
                    """,
                    user_id,
                    coin_val,
                    olmos_val,
                )
            if not row:
                raise LookupError("O'yinchi topilmadi.")
            return {"message": "Balans saqlandi", "user": _clean_row(row)}

        if action == "toggle_ban":
            user_id = int(payload["user_id"])
            banned = 1 if bool(payload.get("banned")) else 0
            row = await conn.fetchrow(
                "UPDATE users SET is_banned = $2 WHERE user_id = $1 RETURNING user_id, is_banned;",
                user_id,
                banned,
            )
            if not row:
                raise LookupError("O'yinchi topilmadi.")
            return {"message": "Ban qilindi" if banned else "Ban olib tashlandi"}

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

        if action == "add_channel":
            channel_id = str(payload.get("channel_id", "")).strip()
            title = str(payload.get("title", "")).strip() or channel_id
            invite_url = str(payload.get("invite_url", "")).strip()
            if not channel_id or not invite_url:
                raise ValueError("Kanal ID va taklif havolasi (invite_url) majburiy.")
            now_iso = dt.datetime.now(dt.timezone.utc).isoformat()
            await conn.execute(
                """
                INSERT INTO required_channels (channel_id, title, invite_url, created_at)
                VALUES ($1, $2, $3, $4)
                ON CONFLICT (channel_id) DO UPDATE SET
                    title = EXCLUDED.title,
                    invite_url = EXCLUDED.invite_url;
                """,
                channel_id,
                title,
                invite_url,
                now_iso,
            )
            return {"message": f"Kanal qo'shildi: {title}"}

        if action == "delete_channel":
            channel_id = str(payload.get("channel_id", "")).strip()
            await conn.execute("DELETE FROM required_channels WHERE channel_id = $1;", channel_id)
            return {"message": "Kanal o'chirildi"}

        if action == "add_sub_admin":
            uid = int(payload["user_id"])
            added_by = int(payload.get("admin_id") or 0)
            perms = str(payload.get("permissions") or "all").strip()
            now_iso = dt.datetime.now(dt.timezone.utc).isoformat()
            await conn.execute(
                """
                INSERT INTO sub_admins (user_id, added_by, permissions, created_at)
                VALUES ($1, $2, $3, $4)
                ON CONFLICT (user_id) DO UPDATE SET permissions = EXCLUDED.permissions;
                """,
                uid,
                added_by,
                perms,
                now_iso,
            )
            return {"message": f"Sub-admin qo'shildi: {uid}"}

        if action == "delete_sub_admin":
            uid = int(payload["user_id"])
            await conn.execute("DELETE FROM sub_admins WHERE user_id = $1;", uid)
            return {"message": f"Sub-admin o'chirildi: {uid}"}

        if action == "delete_clan":
            clan_id = int(payload["clan_id"])
            await conn.execute("DELETE FROM clans WHERE id = $1;", clan_id)
            return {"message": f"Klan #{clan_id} o'chirildi"}

    raise ValueError(f"Noma'lum amal: {action}")


# ======================================================================
# GIFTILOLISHBOT ADAPTER (Full Control)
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
        blocked_count = int(await conn.fetchval("SELECT COUNT(*)::BIGINT FROM blocked_users;") or 0)
        settings_rows = await conn.fetch("SELECT key, value FROM settings ORDER BY key ASC;")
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
                "SELECT id, code, kind, value, max_uses, used_count, active "
                "FROM promocodes ORDER BY id DESC LIMIT 20;"
            )
        )
        prices = _clean_rows(
            await conn.fetch("SELECT stars, price, active FROM prices ORDER BY stars ASC;")
        )
        cards = _clean_rows(
            await conn.fetch("SELECT id, number, active, created FROM cards ORDER BY id DESC;")
        )
        channels = _clean_rows(
            await conn.fetch(
                "SELECT id, chat_id, title, username, invite_link, active "
                "FROM fsub_channels ORDER BY id DESC;"
            )
        )
        bad_words = _clean_rows(
            await conn.fetch("SELECT id, word FROM bad_words ORDER BY id DESC LIMIT 30;")
        )
        cashback_tiers = _clean_rows(
            await conn.fetch("SELECT id, threshold, percent FROM cashback_tiers ORDER BY threshold ASC;")
        )

    return {
        "kind": "giftolishbot",
        "kpis": [
            {"label": "Foydalanuvchilar", "value": int(u["total_users"] or 0)},
            {"label": "Umumiy balans", "value": int(u["total_balance"] or 0)},
            {"label": "VIP userlar", "value": int(u["vip_users"] or 0), "tone": "accent"},
            {"label": "Pending topup", "value": int(t["pending_topups"] or 0), "tone": "amber"},
            {"label": "Pending buyurtma", "value": int(o["pending_orders"] or 0), "tone": "amber"},
            {"label": "Tushum (so'm)", "value": int(o["revenue"] or 0), "tone": "green"},
            {"label": "Jami buyurtmalar", "value": int(o["total_orders"] or 0)},
            {"label": "Bloklanganlar", "value": blocked_count, "tone": "red"},
        ],
        "toggles": [
            {
                "key": "maintenance",
                "label": "Texnik ishlar (Maintenance)",
                "desc": "Foydalanuvchilarga vaqtincha yopish",
                "value": settings.get("maintenance", "0") == "1",
            },
        ],
        "pending_topups": pending_topups,
        "pending_orders": pending_orders,
        "promos": promos,
        "prices": prices,
        "cards": cards,
        "channels": channels,
        "bad_words": bad_words,
        "cashback_tiers": cashback_tiers,
    }


async def giftbot_search_users(db: Database, query: str, limit: int = 25) -> list[dict[str, Any]]:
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
            return {"message": "Sozlama saqlandi"}

        if action == "adjust_balance":
            tg_id = int(payload["tg_id"])
            delta = int(payload.get("delta", 0))
            discount = payload.get("active_discount")
            if discount is not None and str(discount) != "":
                disc_val = max(0, min(90, int(discount)))
                row = await conn.fetchrow(
                    """
                    UPDATE users
                    SET balance = GREATEST(0, balance + $2),
                        active_discount = $3
                    WHERE tg_id = $1
                    RETURNING tg_id, username, balance, active_discount;
                    """,
                    tg_id,
                    delta,
                    disc_val,
                )
            else:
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
            return {"message": "Balans yangilandi", "user": _clean_row(row)}

        if action == "toggle_vip":
            tg_id = int(payload["tg_id"])
            is_vip = bool(payload.get("is_vip"))
            row = await conn.fetchrow(
                "UPDATE users SET is_vip = $2 WHERE tg_id = $1 RETURNING tg_id, is_vip;",
                tg_id,
                is_vip,
            )
            if not row:
                raise LookupError("Foydalanuvchi topilmadi.")
            return {"message": "VIP yoqildi" if is_vip else "VIP o'chirildi"}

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
                return {"message": f"User {tg_id} bloklandi"}
            await conn.execute("DELETE FROM blocked_users WHERE tg_id = $1;", tg_id)
            return {"message": f"User {tg_id} blokdan chiqarildi"}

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
            return {"message": f"Topup #{topup_id} tasdiqlandi (+{tp['amount']})"}

        if action == "reject_topup":
            topup_id = int(payload["topup_id"])
            res = await conn.execute(
                "UPDATE topups SET status = 'rejected' WHERE id = $1 AND status = 'pending';",
                topup_id,
            )
            if not res.endswith("1"):
                raise ValueError("Kutilayotgan topup topilmadi.")
            return {"message": f"Topup #{topup_id} rad etildi"}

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
            return {"message": f"Buyurtma #{order_id} -> {new_status}"}

        if action == "upsert_price":
            stars = max(1, int(payload["stars"]))
            price = max(1, int(payload["price"]))
            active = bool(payload.get("active", True))
            await conn.execute(
                """
                INSERT INTO prices (stars, price, active) VALUES ($1, $2, $3)
                ON CONFLICT (stars) DO UPDATE SET price = EXCLUDED.price, active = EXCLUDED.active;
                """,
                stars,
                price,
                active,
            )
            return {"message": f"{stars} Stars = {price} so'm saqlandi"}

        if action == "delete_price":
            stars = int(payload["stars"])
            await conn.execute("DELETE FROM prices WHERE stars = $1;", stars)
            return {"message": f"{stars} Stars narxi o'chirildi"}

        if action == "add_card":
            number = str(payload.get("number", "")).strip()
            if not number:
                raise ValueError("Karta raqami bo'sh bo'lmasligi kerak.")
            await conn.execute(
                """
                INSERT INTO cards (number, active, created) VALUES ($1, TRUE, $2)
                ON CONFLICT (number) DO UPDATE SET active = TRUE;
                """,
                number,
                int(time.time()),
            )
            return {"message": "Karta qo'shildi"}

        if action == "toggle_card":
            card_id = int(payload["card_id"])
            active = bool(payload.get("active"))
            await conn.execute("UPDATE cards SET active = $2 WHERE id = $1;", card_id, active)
            return {"message": "Karta holati yangilandi"}

        if action == "delete_card":
            card_id = int(payload["card_id"])
            await conn.execute("DELETE FROM cards WHERE id = $1;", card_id)
            return {"message": "Karta o'chirildi"}

        if action == "add_fsub":
            chat_id = int(payload["chat_id"])
            title = str(payload.get("title", "")).strip() or str(chat_id)
            username = str(payload.get("username", "")).strip().lstrip("@") or None
            invite_link = str(payload.get("invite_link", "")).strip() or None
            await conn.execute(
                """
                INSERT INTO fsub_channels (chat_id, title, username, invite_link, active, created)
                VALUES ($1, $2, $3, $4, TRUE, $5)
                ON CONFLICT (chat_id) DO UPDATE SET
                    title = EXCLUDED.title,
                    username = EXCLUDED.username,
                    invite_link = EXCLUDED.invite_link,
                    active = TRUE;
                """,
                chat_id,
                title,
                username,
                invite_link,
                int(time.time()),
            )
            return {"message": f"Kanal qo'shildi: {title}"}

        if action == "toggle_fsub":
            fsub_id = int(payload["id"])
            active = bool(payload.get("active"))
            await conn.execute("UPDATE fsub_channels SET active = $2 WHERE id = $1;", fsub_id, active)
            return {"message": "Kanal holati yangilandi"}

        if action == "delete_fsub":
            fsub_id = int(payload["id"])
            await conn.execute("DELETE FROM fsub_channels WHERE id = $1;", fsub_id)
            return {"message": "Kanal o'chirildi"}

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
            return {"message": "Promokod o'chirildi"}

        if action == "add_bad_word":
            word = str(payload.get("word", "")).strip().lower()
            if not word:
                raise ValueError("So'z bo'sh bo'lmasligi kerak.")
            await conn.execute(
                "INSERT INTO bad_words (word, created) VALUES ($1, $2) ON CONFLICT (word) DO NOTHING;",
                word,
                int(time.time()),
            )
            return {"message": f"Taqiqlangan so'z qo'shildi: {word}"}

        if action == "delete_bad_word":
            bw_id = int(payload["id"])
            await conn.execute("DELETE FROM bad_words WHERE id = $1;", bw_id)
            return {"message": "So'z o'chirildi"}

    raise ValueError(f"Noma'lum amal: {action}")


# ======================================================================
# DEULXDUELBOT ADAPTER (Full Control)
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
        duels_count = int(await conn.fetchval("SELECT COUNT(*)::BIGINT FROM duel_history;") or 0)
        castles_count = int(await conn.fetchval("SELECT COUNT(*)::BIGINT FROM user_castles;") or 0)
        teams_count = int(await conn.fetchval("SELECT COUNT(*)::BIGINT FROM teams;") or 0)
        fsub_channels = _clean_rows(
            await conn.fetch(
                "SELECT channel_id, title, username, invite_link FROM force_sub_channels ORDER BY added_at DESC;"
            )
        )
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
                SELECT boss_id, boss_key, boss_name, current_hp, max_hp, reward_pool, status, last_hit_name
                FROM world_bosses
                ORDER BY boss_id DESC
                LIMIT 10;
                """
            )
        )
        settings = _clean_rows(
            await conn.fetch("SELECT key, value FROM bot_settings ORDER BY key ASC;")
        )
        top_castles = _clean_rows(
            await conn.fetch(
                """
                SELECT user_id, castle_name, castle_lv, mine_lv, wall_lv, army_lv, raids_won, total_looted
                FROM user_castles
                ORDER BY castle_lv DESC, total_looted DESC
                LIMIT 10;
                """
            )
        )
        top_teams = _clean_rows(
            await conn.fetch(
                "SELECT team_id, name, leader_id, wins, losses, war_points "
                "FROM teams ORDER BY war_points DESC LIMIT 10;"
            )
        )
        recent_payments = _clean_rows(
            await conn.fetch(
                "SELECT id, user_id, full_name, item_key, amount, created_at "
                "FROM star_payments ORDER BY id DESC LIMIT 12;"
            )
        )

    return {
        "kind": "duelbot",
        "kpis": [
            {"label": "Profillar", "value": int(u["total_profiles"] or 0)},
            {"label": "Bot userlari", "value": int(u["started_users"] or 0), "tone": "accent"},
            {"label": "Jami duellar", "value": duels_count},
            {"label": "Qal'alar", "value": castles_count},
            {"label": "Jamoalar", "value": teams_count},
            {"label": "Stars tushum", "value": int(stars_row["total_stars"] or 0), "tone": "green"},
            {"label": "Banlar", "value": int(u["banned_users"] or 0), "tone": "red"},
            {"label": "FSub kanallar", "value": len(fsub_channels)},
        ],
        "bosses": bosses,
        "settings": settings,
        "channels": fsub_channels,
        "top_castles": top_castles,
        "top_teams": top_teams,
        "recent_payments": recent_payments,
    }


async def duelbot_search_users(db: Database, query: str, limit: int = 25) -> list[dict[str, Any]]:
    assert db._pool is not None
    q = query.strip()
    async with db._pool.acquire() as conn:
        if q:
            rows = await conn.fetch(
                """
                SELECT user_id, name, username, avg_score, season_points, rank_title,
                       wins, losses, draws,
                       COALESCE(streak_shields, 0) AS streak_shields,
                       COALESCE(custom_title, '') AS custom_title,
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
                       COALESCE(custom_title, '') AS custom_title,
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
            custom_title = payload.get("custom_title")
            if custom_title is not None:
                row = await conn.fetchrow(
                    """
                    UPDATE user_profiles
                    SET season_points = GREATEST(0, season_points + $2),
                        streak_shields = GREATEST(0, COALESCE(streak_shields, 0) + $3),
                        custom_title = $4
                    WHERE user_id = $1
                    RETURNING user_id, name, season_points, streak_shields, custom_title, is_banned;
                    """,
                    user_id,
                    pts_delta,
                    shields_delta,
                    str(custom_title).strip(),
                )
            else:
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
            return {"message": "O'yinchi yangilandi", "user": _clean_row(row)}

        if action == "toggle_ban":
            user_id = int(payload["user_id"])
            banned = bool(payload.get("banned"))
            row = await conn.fetchrow(
                "UPDATE user_profiles SET is_banned = $2 WHERE user_id = $1 RETURNING user_id, is_banned;",
                user_id,
                banned,
            )
            if not row:
                raise LookupError("O'yinchi topilmadi.")
            return {"message": "Ban qilindi" if banned else "Ban olib tashlandi"}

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
            return {"message": f"{key} = {value} saqlandi"}

        if action == "spawn_boss":
            boss_key = str(payload.get("boss_key") or "cyber_dragon").strip()
            boss_name = str(payload.get("boss_name") or "KIBER AJDAR").strip()
            max_hp = max(100, int(payload.get("max_hp", 12000)))
            reward_pool = max(10, int(payload.get("reward_pool", 300)))
            await conn.execute(
                """
                INSERT INTO world_bosses (boss_key, boss_name, max_hp, current_hp, reward_pool, status, spawned_at)
                VALUES ($1, $2, $3, $3, $4, 'active', $5);
                """,
                boss_key,
                boss_name,
                max_hp,
                reward_pool,
                int(time.time()),
            )
            return {"message": f"World Boss yaratildi: {boss_name}"}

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
            return {"message": f"World Boss #{boss_id} yakunlandi"}

        if action == "add_fsub":
            channel_id = int(payload["channel_id"])
            title = str(payload.get("title") or "Kanal").strip()
            username = str(payload.get("username") or "").strip().lstrip("@")
            invite_link = str(payload.get("invite_link") or "").strip()
            await conn.execute(
                """
                INSERT INTO force_sub_channels (channel_id, title, username, invite_link, added_at)
                VALUES ($1, $2, $3, $4, $5)
                ON CONFLICT (channel_id) DO UPDATE SET
                    title = EXCLUDED.title,
                    username = EXCLUDED.username,
                    invite_link = EXCLUDED.invite_link;
                """,
                channel_id,
                title,
                username,
                invite_link,
                int(time.time()),
            )
            return {"message": f"FSub kanal qo'shildi: {title}"}

        if action == "delete_fsub":
            channel_id = int(payload["channel_id"])
            await conn.execute("DELETE FROM force_sub_channels WHERE channel_id = $1;", channel_id)
            return {"message": "FSub kanal o'chirildi"}

    raise ValueError(f"Noma'lum amal: {action}")


# ======================================================================
# BLOCK GUIDE BOT (5-BOT) ADAPTER
# ======================================================================

async def block_guide_overview(db: Database) -> dict[str, Any]:
    stats = await db.get_block_users_stats()
    ig = int(stats.get("instagram_count", 0))
    tg = int(stats.get("telegram_count", 0))
    return {
        "kind": "block_guide",
        "kpis": [
            {"label": "Jami userlar", "value": int(stats.get("total_users", 0))},
            {"label": "24 soat faol", "value": int(stats.get("active_24h", 0)), "tone": "accent"},
            {"label": "24 soat yangi", "value": int(stats.get("new_24h", 0)), "tone": "green"},
            {"label": "Jami /start", "value": int(stats.get("total_starts", 0))},
            {"label": "Instagram tanlagan", "value": ig},
            {"label": "Telegram tanlagan", "value": tg},
        ],
        "choice_split": {"instagram": ig, "telegram": tg},
    }


async def block_guide_search_users(db: Database, query: str, limit: int = 25) -> list[dict[str, Any]]:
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


async def search_bot_users(kind: str, db: Database, query: str, limit: int = 25) -> list[dict[str, Any]]:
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
        await asyncio.sleep(0.05)

    return {"total": len(recipient_ids), "sent": sent, "failed": failed}
