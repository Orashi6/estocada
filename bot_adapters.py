from __future__ import annotations

import asyncio
import datetime as dt
import json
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
            is_maint = str(maint or "0") in ("1", "true", "True")
            return {
                "users": users,
                "alerts": 1 if is_maint else 0,
                "alert_label": "Texnik ishlar" if is_maint else "",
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

    return {"users": 0, "alerts": 0, "subtitle_metric": ""}


# ======================================================================
# XON MAFIA ADAPTER (Full Admin Panel Parity)
# ======================================================================

XM_EDITABLE_SETTINGS = [
    ("welcome_coin", "Welcome Coin bonusi"),
    ("welcome_olmos", "Welcome Olmos bonusi"),
    ("exchange_buy_coin", "Olmos sotib olish kursi (Coin)"),
    ("exchange_sell_coin", "Olmos sotish kursi (Coin)"),
    ("exchange_daily_limit_olmos", "Kunlik almashish limiti (Olmos)"),
    ("transfer_limit_coin", "Kunlik o'tkazma limiti (Coin)"),
    ("transfer_limit_olmos", "Kunlik o'tkazma limiti (Olmos)"),
    ("vip_price_olmos", "VIP narxi (Olmos)"),
    ("admin_log_chat", "Admin log chat ID"),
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
                "FROM promo_codes ORDER BY created_at DESC LIMIT 25;"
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
            await conn.fetch("SELECT id, name, tag FROM clans ORDER BY id DESC LIMIT 20;")
        )
        recent_payments = _clean_rows(
            await conn.fetch(
                "SELECT id, user_id, olmos, stars, created_at "
                "FROM star_payments ORDER BY id DESC LIMIT 15;"
            )
        )
        audit_logs = _clean_rows(
            await conn.fetch(
                "SELECT id, admin_id, action, target, details, created_at "
                "FROM admin_audit_logs ORDER BY id DESC LIMIT 15;"
            )
        )

    star_packages: list[dict[str, Any]] = []
    raw_sp = settings.get("star_packages", "")
    if raw_sp:
        try:
            parsed_sp = json.loads(raw_sp)
            if isinstance(parsed_sp, list):
                star_packages = parsed_sp
        except json.JSONDecodeError:
            pass

    custom_prices: dict[str, Any] = {}
    raw_cp = settings.get("custom_prices", "")
    if raw_cp:
        try:
            parsed_cp = json.loads(raw_cp)
            if isinstance(parsed_cp, dict):
                custom_prices = parsed_cp
        except json.JSONDecodeError:
            pass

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
        "star_packages": star_packages,
        "custom_prices": custom_prices,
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
                SELECT user_id, username, full_name, xon_coin, olmos, active_hero_id,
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
                SELECT user_id, username, full_name, xon_coin, olmos, active_hero_id,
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

        if action == "upsert_star_package":
            olmos = max(1, int(payload["olmos"]))
            stars = max(1, int(payload["stars"]))
            raw = await conn.fetchval(
                "SELECT value FROM bot_settings WHERE key = 'star_packages';"
            )
            pkgs: list[dict[str, int]] = []
            if raw:
                try:
                    loaded = json.loads(raw)
                    if isinstance(loaded, list):
                        pkgs = [p for p in loaded if isinstance(p, dict)]
                except json.JSONDecodeError:
                    pkgs = []
            pkgs = [p for p in pkgs if int(p.get("olmos", 0)) != olmos]
            pkgs.append({"olmos": olmos, "stars": stars})
            pkgs.sort(key=lambda p: int(p.get("olmos", 0)))
            await conn.execute(
                """
                INSERT INTO bot_settings (key, value) VALUES ('star_packages', $1)
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
                """,
                json.dumps(pkgs),
            )
            return {"message": f"{olmos} Olmos = {stars} Stars saqlandi"}

        if action == "delete_star_package":
            olmos = int(payload["olmos"])
            raw = await conn.fetchval(
                "SELECT value FROM bot_settings WHERE key = 'star_packages';"
            )
            pkgs = []
            if raw:
                try:
                    loaded = json.loads(raw)
                    if isinstance(loaded, list):
                        pkgs = [p for p in loaded if int(p.get("olmos", 0)) != olmos]
                except json.JSONDecodeError:
                    pkgs = []
            await conn.execute(
                """
                INSERT INTO bot_settings (key, value) VALUES ('star_packages', $1)
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
                """,
                json.dumps(pkgs),
            )
            return {"message": f"{olmos} Olmos paketi o'chirildi"}

        if action == "reset_custom_prices":
            await conn.execute("DELETE FROM bot_settings WHERE key = 'custom_prices';")
            return {"message": "Barcha maxsus narxlar standart holatga qaytarildi"}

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

        if action == "give_hero":
            user_id = int(payload["user_id"])
            hero_id = str(payload.get("hero_id", "")).strip()
            if not hero_id:
                raise ValueError("Hero ID bo'sh bo'lmasligi kerak.")
            now_iso = dt.datetime.now(dt.timezone.utc).isoformat()
            await conn.execute(
                """
                INSERT INTO user_heroes (user_id, hero_id, level, xp, acquired_at)
                VALUES ($1, $2, 1, 0, $3)
                ON CONFLICT (user_id, hero_id) DO NOTHING;
                """,
                user_id,
                hero_id,
                now_iso,
            )
            await conn.execute(
                "UPDATE users SET active_hero_id = $2 WHERE user_id = $1;",
                user_id,
                hero_id,
            )
            return {"message": f"Geroy berildi: {hero_id}"}

        if action == "reset_user_stats":
            user_id = int(payload["user_id"])
            row = await conn.fetchrow(
                """
                UPDATE users
                SET games_played = 0, wins = 0, kills = 0,
                    total_damage_dealt = 0, total_damage_blocked = 0, daily_streak = 0
                WHERE user_id = $1
                RETURNING user_id;
                """,
                user_id,
            )
            if not row:
                raise LookupError("O'yinchi topilmadi.")
            return {"message": "O'yinchi statistikasi nolga tushirildi"}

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
# GIFTILOLISHBOT ADAPTER (Full Admin Panel Parity)
# ======================================================================

GB_TOGGLES = [
    ("maintenance", "Texnik ishlar (Maintenance)", "Foydalanuvchilarga vaqtincha yopish", "0"),
    ("fsub_bot", "Botda majburiy obuna", "Start bosganda kanallarni tekshirish", "1"),
    ("fsub_ref", "Referalda majburiy obuna", "Referal bonusidan oldin obuna tekshiruvi", "1"),
    ("cashback_on", "Cashback tizimi", "Buyurtmalardan cashback hisoblash", "1"),
    ("auto_report_on", "Kunlik avto-hisobot", "Adminlarga avtomatik hisobot yuborish", "1"),
    ("auto_top_ch_on", "Avto top kanal", "Kanalga reyting postlarini chiqarish", "0"),
    ("ch_comment", "Buyurtma izohi (kanal)", "Buyurtma kanalida izohni ko'rsatish", "1"),
    ("ch_mask", "Foydalanuvchi maskalash", "Kanalda username/ismni yashirish", "1"),
    ("contest_public", "Ommaviy konkurslar", "Konkurslarni hamma uchun ochiq qilish", "1"),
    ("contest_purge", "Eski konkurs tozalash", "Tugagan konkurslarni avtomatik tozalash", "0"),
]

GB_VALUE_SETTINGS = [
    ("topup_min", "Minimal to'ldirish (so'm)"),
    ("ref_bonus", "Referal bonusi (so'm)"),
    ("low_stars_warn", "Kam Stars ogohlantirishi"),
    ("vip_daily_stars_limit", "VIP kunlik Stars limiti"),
    ("cashback_mode", "Cashback rejimi (tier/fixed)"),
    ("support_username", "Support @username"),
    ("order_channel", "Buyurtma kanali ID"),
]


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
                "FROM promocodes ORDER BY id DESC LIMIT 25;"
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
            await conn.fetch("SELECT id, word FROM bad_words ORDER BY id DESC LIMIT 35;")
        )
        cashback_tiers = _clean_rows(
            await conn.fetch(
                "SELECT id, threshold, percent FROM cashback_tiers ORDER BY threshold ASC;"
            )
        )
        # Never select userbots.session (contains private Telethon session string!)
        userbots = _clean_rows(
            await conn.fetch(
                "SELECT id, name, username, active FROM userbots ORDER BY id ASC;"
            )
        )
        contests = _clean_rows(
            await conn.fetch(
                "SELECT id, chat_title, winners, start_ts FROM contests ORDER BY id DESC LIMIT 12;"
            )
        )
        admin_logs = _clean_rows(
            await conn.fetch(
                "SELECT id, admin_id, action, target, details, created "
                "FROM admin_logs ORDER BY id DESC LIMIT 15;"
            )
        )

    toggles = [
        {
            "key": k,
            "label": lbl,
            "desc": desc,
            "value": settings.get(k, default) == "1",
        }
        for k, lbl, desc, default in GB_TOGGLES
    ]
    value_settings = [
        {"key": k, "label": lbl, "value": settings.get(k, "")}
        for k, lbl in GB_VALUE_SETTINGS
    ]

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
        "toggles": toggles,
        "value_settings": value_settings,
        "pending_topups": pending_topups,
        "pending_orders": pending_orders,
        "promos": promos,
        "prices": prices,
        "cards": cards,
        "channels": channels,
        "bad_words": bad_words,
        "cashback_tiers": cashback_tiers,
        "userbots": userbots,
        "contests": contests,
        "admin_logs": admin_logs,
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
            allowed_toggles = {k for k, _, _, _ in GB_TOGGLES}
            if key not in allowed_toggles:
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
            return {"message": f"{key} yangilandi"}

        if action == "set_setting":
            key = str(payload.get("key", "")).strip()
            allowed_vals = {k for k, _ in GB_VALUE_SETTINGS}
            if key not in allowed_vals:
                raise ValueError("Ruxsat etilmagan sozlama kaliti.")
            val = str(payload.get("value", "")).strip()
            await conn.execute(
                """
                INSERT INTO settings (key, value) VALUES ($1, $2)
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
                """,
                key,
                val,
            )
            return {"message": f"{key} = {val} saqlandi"}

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

        if action == "upsert_cashback_tier":
            threshold = max(1, int(payload["threshold"]))
            percent = max(1, min(50, int(payload["percent"])))
            await conn.execute(
                """
                INSERT INTO cashback_tiers (threshold, percent, created) VALUES ($1, $2, $3)
                ON CONFLICT (threshold) DO UPDATE SET percent = EXCLUDED.percent;
                """,
                threshold,
                percent,
                int(time.time()),
            )
            return {"message": f"Cashback tier saqlandi: {threshold} -> {percent}%"}

        if action == "delete_cashback_tier":
            tier_id = int(payload["id"])
            await conn.execute("DELETE FROM cashback_tiers WHERE id = $1;", tier_id)
            return {"message": "Cashback darajasi o'chirildi"}

        if action == "toggle_userbot":
            ub_id = int(payload["id"])
            active = bool(payload.get("active"))
            await conn.execute("UPDATE userbots SET active = $2 WHERE id = $1;", ub_id, active)
            return {"message": "Userbot holati yangilandi"}

        if action == "delete_contest":
            cid = int(payload["id"])
            await conn.execute("DELETE FROM contests WHERE id = $1;", cid)
            return {"message": f"Konkurs #{cid} o'chirildi"}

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
            kind = str(payload.get("kind", "money")).strip().lower()
            if kind not in ("money", "discount", "balance"):
                kind = "money"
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

        if action == "toggle_promo":
            promo_id = int(payload["promo_id"])
            active = bool(payload.get("active"))
            await conn.execute("UPDATE promocodes SET active = $2 WHERE id = $1;", promo_id, active)
            return {"message": "Promokod holati yangilandi"}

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
# DEULXDUELBOT ADAPTER (Full Admin Panel Parity)
# ======================================================================

DB_TOGGLE_KEYS = [
    ("maintenance_mode", "Texnik ishlar (Maintenance)", "Botni vaqtincha yopish"),
    ("miniapp_enabled", "Mini App yoqilgan", "DuelBot ichki web ilovasi"),
    ("force_sub_enabled", "Majburiy obuna (FSub)", "Kanallarga obunani tekshirish"),
    ("boss_enabled", "World Boss rejimi", "Global bosslarga hujum qilish"),
    ("qala_enabled", "Qal'a (Castle) rejimi", "Qal'a qurish va reydlar"),
    ("rob_enabled", "O'g'irlik (Rob) rejimi", "O'yinchilardan coin o'g'irlash"),
]


async def duelbot_overview(db: Database) -> dict[str, Any]:
    assert db._pool is not None
    async with db._pool.acquire() as conn:
        u = await conn.fetchrow(
            """
            SELECT
                COUNT(*)::BIGINT AS total_profiles,
                COUNT(*) FILTER (WHERE COALESCE(started_bot, FALSE) = TRUE)::BIGINT AS started_users,
                COUNT(*) FILTER (WHERE COALESCE(is_banned, FALSE) = TRUE)::BIGINT AS banned_users,
                COALESCE(SUM(coins), 0)::BIGINT AS total_coins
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
        settings_rows = await conn.fetch("SELECT key, value FROM bot_settings ORDER BY key ASC;")
        settings_map = {str(r["key"]): int(r["value"]) for r in settings_rows}
        settings_list = _clean_rows(settings_rows)

        kv_rows = _clean_rows(await conn.fetch("SELECT key, val FROM bot_kv ORDER BY key ASC;"))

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
                "FROM star_payments ORDER BY id DESC LIMIT 15;"
            )
        )

    toggle_key_set = {k for k, _, _ in DB_TOGGLE_KEYS}
    toggles = [
        {
            "key": k,
            "label": lbl,
            "desc": desc,
            "value": bool(settings_map.get(k, 0)),
        }
        for k, lbl, desc in DB_TOGGLE_KEYS
    ]
    numeric_settings = [s for s in settings_list if s["key"] not in toggle_key_set]

    return {
        "kind": "duelbot",
        "kpis": [
            {"label": "Profillar", "value": int(u["total_profiles"] or 0)},
            {"label": "Bot userlari", "value": int(u["started_users"] or 0), "tone": "accent"},
            {"label": "Jami Coinlar", "value": int(u["total_coins"] or 0)},
            {"label": "Jami duellar", "value": duels_count},
            {"label": "Qal'alar", "value": castles_count},
            {"label": "Jamoalar", "value": teams_count},
            {"label": "Stars tushum", "value": int(stars_row["total_stars"] or 0), "tone": "green"},
            {"label": "Banlar", "value": int(u["banned_users"] or 0), "tone": "red"},
        ],
        "toggles": toggles,
        "bosses": bosses,
        "settings": numeric_settings,
        "kv_settings": kv_rows,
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
                       COALESCE(coins, 0) AS coins,
                       wins, losses, draws,
                       COALESCE(streak_shields, 0) AS streak_shields,
                       COALESCE(custom_title, '') AS custom_title,
                       COALESCE(vip_boost_until, 0) AS vip_boost_until,
                       COALESCE(mega_boost_until, 0) AS mega_boost_until,
                       COALESCE(gold_until, 0) AS gold_until,
                       COALESCE(season_x2_until, 0) AS season_x2_until,
                       COALESCE(is_banned, FALSE) AS is_banned
                FROM user_profiles
                WHERE CAST(user_id AS TEXT) ILIKE $1
                   OR COALESCE(username, '') ILIKE $1
                   OR COALESCE(name, '') ILIKE $1
                ORDER BY season_points DESC, coins DESC
                LIMIT $2;
                """,
                f"%{q}%",
                limit,
            )
        else:
            rows = await conn.fetch(
                """
                SELECT user_id, name, username, avg_score, season_points, rank_title,
                       COALESCE(coins, 0) AS coins,
                       wins, losses, draws,
                       COALESCE(streak_shields, 0) AS streak_shields,
                       COALESCE(custom_title, '') AS custom_title,
                       COALESCE(vip_boost_until, 0) AS vip_boost_until,
                       COALESCE(mega_boost_until, 0) AS mega_boost_until,
                       COALESCE(gold_until, 0) AS gold_until,
                       COALESCE(season_x2_until, 0) AS season_x2_until,
                       COALESCE(is_banned, FALSE) AS is_banned
                FROM user_profiles
                ORDER BY season_points DESC, coins DESC
                LIMIT $1;
                """,
                limit,
            )
    return _clean_rows(rows)


async def duelbot_action(db: Database, action: str, payload: dict[str, Any]) -> dict[str, Any]:
    assert db._pool is not None
    async with db._pool.acquire() as conn:
        if action == "toggle_setting":
            key = str(payload.get("key", "")).strip()
            allowed = {k for k, _, _ in DB_TOGGLE_KEYS}
            if key not in allowed:
                raise ValueError("Ruxsat etilmagan sozlama kaliti.")
            val = 1 if bool(payload.get("value")) else 0
            await conn.execute(
                """
                INSERT INTO bot_settings (key, value) VALUES ($1, $2)
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
                """,
                key,
                val,
            )
            return {"message": f"{key} yangilandi"}

        if action == "adjust_player":
            user_id = int(payload["user_id"])
            coins_delta = int(payload.get("coins_delta", 0))
            pts_delta = float(payload.get("season_points_delta", 0))
            shields_delta = int(payload.get("shields_delta", 0))
            custom_title = payload.get("custom_title")
            if custom_title is not None:
                row = await conn.fetchrow(
                    """
                    UPDATE user_profiles
                    SET coins = GREATEST(0, COALESCE(coins, 0) + $2),
                        season_points = GREATEST(0, season_points + $3),
                        streak_shields = GREATEST(0, COALESCE(streak_shields, 0) + $4),
                        custom_title = $5
                    WHERE user_id = $1
                    RETURNING user_id, name, coins, season_points, streak_shields, custom_title;
                    """,
                    user_id,
                    coins_delta,
                    pts_delta,
                    shields_delta,
                    str(custom_title).strip(),
                )
            else:
                row = await conn.fetchrow(
                    """
                    UPDATE user_profiles
                    SET coins = GREATEST(0, COALESCE(coins, 0) + $2),
                        season_points = GREATEST(0, season_points + $3),
                        streak_shields = GREATEST(0, COALESCE(streak_shields, 0) + $4)
                    WHERE user_id = $1
                    RETURNING user_id, name, coins, season_points, streak_shields;
                    """,
                    user_id,
                    coins_delta,
                    pts_delta,
                    shields_delta,
                )
            if not row:
                raise LookupError("O'yinchi topilmadi.")
            return {"message": "O'yinchi yangilandi", "user": _clean_row(row)}

        if action == "gift_perk":
            user_id = int(payload["user_id"])
            perk = str(payload.get("perk", "")).strip()
            days = max(1, min(365, int(payload.get("days", 7))))
            col_map = {
                "vip_boost": "vip_boost_until",
                "mega_boost": "mega_boost_until",
                "gold": "gold_until",
                "season_x2": "season_x2_until",
            }
            col = col_map.get(perk)
            if not col:
                raise ValueError("Noto'g'ri sovg'a turi.")
            now_ts = int(time.time())
            add_sec = days * 86400
            row = await conn.fetchrow(
                f"""
                UPDATE user_profiles
                SET {col} = GREATEST(COALESCE({col}, 0), $2) + $3
                WHERE user_id = $1
                RETURNING user_id, name;
                """,
                user_id,
                now_ts,
                add_sec,
            )
            if not row:
                raise LookupError("O'yinchi topilmadi.")
            return {"message": f"{perk} +{days} kun berildi"}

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

        if action == "set_kv":
            key = str(payload.get("key", "")).strip()
            if not key:
                raise ValueError("KV key bo'sh bo'lmasligi kerak.")
            val = str(payload.get("val", "")).strip()
            await conn.execute(
                """
                INSERT INTO bot_kv (key, val) VALUES ($1, $2)
                ON CONFLICT (key) DO UPDATE SET val = EXCLUDED.val;
                """,
                key,
                val,
            )
            return {"message": f"{key} saqlandi"}

        if action == "season_reset":
            await conn.execute("UPDATE user_profiles SET season_points = 0.00;")
            return {"message": "Mavsum ballari barcha o'yinchilarda 0 ga tushirildi"}

        if action == "gift_all_24h":
            now_ts = int(time.time())
            add_sec = 86400
            await conn.execute(
                """
                UPDATE user_profiles
                SET season_x2_until = GREATEST(COALESCE(season_x2_until, 0), $1) + $2
                WHERE COALESCE(is_banned, FALSE) = FALSE;
                """,
                now_ts,
                add_sec,
            )
            return {"message": "Barcha faol o'yinchilarga 24 soatlik 2x mavsum bonusi berildi"}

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


async def block_guide_action(db: Database, action: str, payload: dict[str, Any]) -> dict[str, Any]:
    assert db._pool is not None
    async with db._pool.acquire() as conn:
        if action == "delete_user":
            tg_id = int(payload["telegram_id"])
            await conn.execute("DELETE FROM block_users WHERE telegram_id = $1;", tg_id)
            return {"message": f"User {tg_id} o'chirildi"}
    raise ValueError(f"Noma'lum amal: {action}")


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
    if kind == "block_guide":
        return await block_guide_action(db, action, payload)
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


# ======================================================================
# ADMIN-ONLY INLINE LOOKUP ACROSS OWN BOTS (Join Dates + True Dropdowns)
# ======================================================================

# Verified Telegram numeric user_id -> (year, month) milestones for ≈ estimation
_TG_ID_ANCHORS: list[tuple[int, int, int]] = [
    (1_000_000, 2013, 8),
    (27_684_099, 2013, 10),
    (76_796_100, 2014, 5),
    (150_000_000, 2015, 8),
    (250_000_000, 2016, 7),
    (350_000_000, 2017, 3),
    (470_000_000, 2017, 10),
    (600_000_000, 2018, 6),
    (780_000_000, 2019, 2),
    (1_000_000_000, 2019, 11),
    (1_300_000_000, 2020, 7),
    (1_650_000_000, 2021, 2),
    (2_050_000_000, 2021, 10),
    (5_050_000_000, 2021, 12),
    (5_400_000_000, 2022, 6),
    (5_800_000_000, 2022, 12),
    (6_200_000_000, 2023, 6),
    (6_700_000_000, 2023, 12),
    (7_150_000_000, 2024, 5),
    (7_755_842_746, 2024, 11),
    (8_050_000_000, 2025, 5),
    (8_450_000_000, 2025, 12),
    (8_850_000_000, 2026, 6),
    (9_200_000_000, 2026, 12),
]


def estimate_telegram_reg_date(user_id: int) -> str:
    """
    Estimate Telegram account creation month/year from numeric user_id.
    Always prefixed with '≈' because Telegram Bot API does not expose official reg dates.
    """
    uid = int(user_id)
    if uid <= _TG_ID_ANCHORS[0][0]:
        return "≈ 08.2013"

    for idx in range(len(_TG_ID_ANCHORS) - 1):
        id1, y1, m1 = _TG_ID_ANCHORS[idx]
        id2, y2, m2 = _TG_ID_ANCHORS[idx + 1]
        if id1 <= uid <= id2:
            ratio = (uid - id1) / max(1, (id2 - id1))
            m_total_1 = y1 * 12 + (m1 - 1)
            m_total_2 = y2 * 12 + (m2 - 1)
            est_total = round(m_total_1 + ratio * (m_total_2 - m_total_1))
            year, zero_month = divmod(est_total, 12)
            return f"≈ {zero_month + 1:02d}.{year}"

    return "≈ 2026+"


def _fmt_date(val: Any) -> str:
    """Format ISO timestamp or Unix epoch seconds into compact DD.MM.YYYY."""
    if val is None or val == "":
        return "—"
    if isinstance(val, (int, float)):
        ts = int(val)
        if ts <= 0:
            return "—"
        try:
            d = dt.datetime.fromtimestamp(ts, tz=dt.timezone.utc)
            return d.strftime("%d.%m.%Y")
        except (OSError, OverflowError, ValueError):
            return "—"
    text = str(val).strip()
    if text.isdigit():
        return _fmt_date(int(text))
    try:
        cleaned = text[:-1] + "+00:00" if text.endswith("Z") else text
        d = dt.datetime.fromisoformat(cleaned)
        return d.strftime("%d.%m.%Y")
    except ValueError:
        return text[:10]


def _fmt_num(val: Any) -> str:
    try:
        n = int(val)
        return f"{n:,}".replace(",", " ")
    except (ValueError, TypeError):
        return str(val or "0")


async def _search_single_bot_for_inline(
    bot_id: str,
    bot_name: str,
    kind: str,
    db: Database,
    raw_query: str,
    limit: int = 8,
    exact_user_id: int | None = None,
) -> list[dict[str, Any]]:
    if not db.is_connected or db._pool is None:
        return []

    exact = str(exact_user_id) if exact_user_id is not None else raw_query.strip().lstrip("@")
    like = f"%{exact}%"

    async with db._pool.acquire() as conn:
        if kind == "xon_mafia":
            if exact_user_id is not None:
                rows = await conn.fetch(
                    """
                    SELECT user_id, username, full_name, xon_coin, olmos,
                           games_played, wins, is_banned, created_at
                    FROM users WHERE user_id = $1 LIMIT 1;
                    """,
                    exact_user_id,
                )
            else:
                rows = await conn.fetch(
                    """
                    SELECT user_id, username, full_name, xon_coin, olmos,
                           games_played, wins, is_banned, created_at
                    FROM users
                    WHERE CAST(user_id AS TEXT) = $1
                       OR CAST(user_id AS TEXT) ILIKE $2
                       OR COALESCE(username, '') ILIKE $2
                       OR COALESCE(full_name, '') ILIKE $2
                    ORDER BY (CAST(user_id AS TEXT) = $1) DESC, olmos DESC
                    LIMIT $3;
                    """,
                    exact,
                    like,
                    limit,
                )
            return [
                {
                    "user_id": int(r["user_id"]),
                    "username": r["username"] or "",
                    "full_name": r["full_name"] or "",
                    "bot_id": bot_id,
                    "bot_name": bot_name,
                    "kind": kind,
                    "data": _clean_row(r),
                }
                for r in rows
            ]

        if kind == "giftolishbot":
            if exact_user_id is not None:
                rows = await conn.fetch(
                    """
                    SELECT u.tg_id AS user_id, u.username, u.balance, u.created,
                           COALESCE(u.is_vip, FALSE) AS is_vip,
                           (b.tg_id IS NOT NULL) AS is_blocked,
                           (SELECT COUNT(*)::BIGINT FROM orders o WHERE o.tg_id = u.tg_id) AS orders_count
                    FROM users u
                    LEFT JOIN blocked_users b ON b.tg_id = u.tg_id
                    WHERE u.tg_id = $1 LIMIT 1;
                    """,
                    exact_user_id,
                )
            else:
                rows = await conn.fetch(
                    """
                    SELECT u.tg_id AS user_id, u.username, u.balance, u.created,
                           COALESCE(u.is_vip, FALSE) AS is_vip,
                           (b.tg_id IS NOT NULL) AS is_blocked,
                           (SELECT COUNT(*)::BIGINT FROM orders o WHERE o.tg_id = u.tg_id) AS orders_count
                    FROM users u
                    LEFT JOIN blocked_users b ON b.tg_id = u.tg_id
                    WHERE CAST(u.tg_id AS TEXT) = $1
                       OR CAST(u.tg_id AS TEXT) ILIKE $2
                       OR COALESCE(u.username, '') ILIKE $2
                    ORDER BY (CAST(u.tg_id AS TEXT) = $1) DESC, u.balance DESC
                    LIMIT $3;
                    """,
                    exact,
                    like,
                    limit,
                )
            return [
                {
                    "user_id": int(r["user_id"]),
                    "username": r["username"] or "",
                    "full_name": "",
                    "bot_id": bot_id,
                    "bot_name": bot_name,
                    "kind": kind,
                    "data": _clean_row(r),
                }
                for r in rows
            ]

        if kind == "duelbot":
            if exact_user_id is not None:
                rows = await conn.fetch(
                    """
                    SELECT u.user_id, u.name AS full_name, u.username,
                           u.avg_score, u.season_points, COALESCE(u.coins, 0) AS coins,
                           u.wins, u.losses, COALESCE(u.is_banned, FALSE) AS is_banned,
                           u.cached_at,
                           COALESCE(c.castle_lv, 0) AS castle_lv
                    FROM user_profiles u
                    LEFT JOIN user_castles c ON c.user_id = u.user_id
                    WHERE u.user_id = $1 LIMIT 1;
                    """,
                    exact_user_id,
                )
            else:
                rows = await conn.fetch(
                    """
                    SELECT u.user_id, u.name AS full_name, u.username,
                           u.avg_score, u.season_points, COALESCE(u.coins, 0) AS coins,
                           u.wins, u.losses, COALESCE(u.is_banned, FALSE) AS is_banned,
                           u.cached_at,
                           COALESCE(c.castle_lv, 0) AS castle_lv
                    FROM user_profiles u
                    LEFT JOIN user_castles c ON c.user_id = u.user_id
                    WHERE CAST(u.user_id AS TEXT) = $1
                       OR CAST(u.user_id AS TEXT) ILIKE $2
                       OR COALESCE(u.username, '') ILIKE $2
                       OR COALESCE(u.name, '') ILIKE $2
                    ORDER BY (CAST(u.user_id AS TEXT) = $1) DESC, u.season_points DESC
                    LIMIT $3;
                    """,
                    exact,
                    like,
                    limit,
                )
            return [
                {
                    "user_id": int(r["user_id"]),
                    "username": r["username"] or "",
                    "full_name": r["full_name"] or "",
                    "bot_id": bot_id,
                    "bot_name": bot_name,
                    "kind": kind,
                    "data": _clean_row(r),
                }
                for r in rows
            ]

        if kind == "block_guide":
            if exact_user_id is not None:
                rows = await conn.fetch(
                    """
                    SELECT telegram_id AS user_id, username, full_name,
                           start_count, last_choice, first_started_at, last_started_at
                    FROM block_users WHERE telegram_id = $1 LIMIT 1;
                    """,
                    exact_user_id,
                )
            else:
                rows = await conn.fetch(
                    """
                    SELECT telegram_id AS user_id, username, full_name,
                           start_count, last_choice, first_started_at, last_started_at
                    FROM block_users
                    WHERE CAST(telegram_id AS TEXT) = $1
                       OR CAST(telegram_id AS TEXT) ILIKE $2
                       OR COALESCE(username, '') ILIKE $2
                       OR COALESCE(full_name, '') ILIKE $2
                    ORDER BY (CAST(telegram_id AS TEXT) = $1) DESC, last_started_at DESC
                    LIMIT $3;
                    """,
                    exact,
                    like,
                    limit,
                )
            return [
                {
                    "user_id": int(r["user_id"]),
                    "username": r["username"] or "",
                    "full_name": r["full_name"] or "",
                    "bot_id": bot_id,
                    "bot_name": bot_name,
                    "kind": kind,
                    "data": _clean_row(r),
                }
                for r in rows
            ]

    return []


async def inline_lookup_across_bots(
    bots: list[Any],
    db_manager: Any,
    query: str,
    max_results: int = 10,
    exact_user_id: int | None = None,
) -> list[dict[str, Any]]:
    """
    Search user across all configured own bots in parallel and merge results by user_id.
    Only bots where the user actually exists are included in each merged entry.
    """
    clean_q = str(exact_user_id) if exact_user_id is not None else query.strip().lstrip("@")
    if exact_user_id is None and len(clean_q) < 2:
        return []

    async def _query_one(bot: Any) -> list[dict[str, Any]]:
        if not bot.has_adapter:
            return []
        try:
            db = await asyncio.wait_for(
                db_manager.get_for_bot(bot.id, bot.database_url, bot.use_main_db),
                timeout=3.5,
            )
            return await asyncio.wait_for(
                _search_single_bot_for_inline(
                    bot_id=bot.id,
                    bot_name=bot.name,
                    kind=bot.kind,
                    db=db,
                    raw_query=clean_q,
                    limit=max_results,
                    exact_user_id=exact_user_id,
                ),
                timeout=3.5,
            )
        except Exception as exc:
            logger.debug("Inline lookup skipped for %s: %s", bot.id, exc)
            return []

    per_bot_lists = await asyncio.gather(*(_query_one(b) for b in bots))

    merged: dict[int, dict[str, Any]] = {}
    for items in per_bot_lists:
        for item in items:
            uid = item["user_id"]
            if uid not in merged:
                merged[uid] = {
                    "user_id": uid,
                    "username": item["username"],
                    "full_name": item["full_name"],
                    "bots": [],
                }
            else:
                if not merged[uid]["username"] and item["username"]:
                    merged[uid]["username"] = item["username"]
                if not merged[uid]["full_name"] and item["full_name"]:
                    merged[uid]["full_name"] = item["full_name"]
            merged[uid]["bots"].append(
                {
                    "bot_id": item["bot_id"],
                    "bot_name": item["bot_name"],
                    "kind": item["kind"],
                    "data": item["data"],
                }
            )

    q_lower = clean_q.lower()
    results = list(merged.values())
    results.sort(
        key=lambda u: (
            0 if str(u["user_id"]) == clean_q or (u["username"] or "").lower() == q_lower else 1,
            -len(u["bots"]),
            u["user_id"],
        )
    )
    return results[:max_results]


def _format_bot_detail_section(b: dict[str, Any]) -> str:
    """Clean, compact non-quote detail section for one expanded bot dropdown."""
    import html as html_mod

    kind = b["kind"]
    d = b["data"]
    safe_bname = html_mod.escape(b["bot_name"])

    if kind == "xon_mafia":
        status = "🚫 Ban" if d.get("is_banned") else "✅ Faol"
        joined = _fmt_date(d.get("created_at"))
        return (
            f"▾ <b>{safe_bname}</b>\n"
            f"   Coin: <b>{_fmt_num(d.get('xon_coin', 0))}</b> · Olmos: <b>{_fmt_num(d.get('olmos', 0))}</b>\n"
            f"   O'yin: <b>{d.get('games_played', 0)}</b> ({d.get('wins', 0)}W) · {status}\n"
            f"   📅 Qo'shilgan: <code>{joined}</code>"
        )
    if kind == "giftolishbot":
        status = "🚫 Blok" if d.get("is_blocked") else "✅ Faol"
        vip = "⭐ VIP" if d.get("is_vip") else "Oddiy"
        joined = _fmt_date(d.get("created"))
        return (
            f"▾ <b>{safe_bname}</b>\n"
            f"   Balans: <b>{_fmt_num(d.get('balance', 0))} so'm</b> · {vip}\n"
            f"   Buyurtma: <b>{d.get('orders_count', 0)}</b> · {status}\n"
            f"   📅 Qo'shilgan: <code>{joined}</code>"
        )
    if kind == "duelbot":
        status = "🚫 Ban" if d.get("is_banned") else "✅ Faol"
        castle = f" · Qal'a Lv.{d.get('castle_lv')}" if d.get("castle_lv") else ""
        joined = _fmt_date(d.get("cached_at"))
        return (
            f"▾ <b>{safe_bname}</b>\n"
            f"   Avg: <b>{d.get('avg_score', 0)}</b> · Pts: <b>{d.get('season_points', 0)}</b> · Coin: <b>{_fmt_num(d.get('coins', 0))}</b>\n"
            f"   Duel: <b>{d.get('wins', 0)}W/{d.get('losses', 0)}L</b>{castle} · {status}\n"
            f"   📅 Qo'shilgan: <code>{joined}</code>"
        )
    if kind == "block_guide":
        choice = html_mod.escape(str(d.get("last_choice") or "—"))
        joined = _fmt_date(d.get("first_started_at"))
        last_dt = _fmt_date(d.get("last_started_at"))
        return (
            f"▾ <b>{safe_bname}</b>\n"
            f"   /start: <b>{d.get('start_count', 0)}x</b> · Tanlov: <b>{choice}</b>\n"
            f"   📅 Qo'shilgan: <code>{joined}</code> · Oxirgi: <code>{last_dt}</code>"
        )
    return f"▾ <b>{safe_bname}</b>"


def format_inline_user_card(
    entry: dict[str, Any],
    open_bot_id: str | None = None,
) -> tuple[str, str, str]:
    """
    Build compact Telegram HTML message WITHOUT <blockquote> quotes.
    Bot sections are expanded/collapsed via interactive inline dropdown buttons.
    open_bot_id: None (all collapsed), specific bot_id (e.g. 'bot1'), or 'all'.
    Returns: (title, description, html_text)
    """
    import html as html_mod

    uid = entry["user_id"]
    username = (entry.get("username") or "").lstrip("@")
    full_name = (entry.get("full_name") or "").strip()

    display_name = full_name or (f"@{username}" if username else f"User {uid}")
    title = f"{display_name}" + (f" (@{username})" if username and full_name else "")
    tg_reg = estimate_telegram_reg_date(uid)
    bot_names = ", ".join(b["bot_name"] for b in entry["bots"])
    description = f"ID: {uid} · TG {tg_reg} · {bot_names}"

    safe_name = html_mod.escape(display_name)
    user_tag = f" (@{html_mod.escape(username)})" if username and full_name else ""

    lines = [
        f"👤 <b>{safe_name}</b>{user_tag}",
        f"🆔 <code>{uid}</code> · 📅 TG: <b>{tg_reg}</b>",
        f"🤖 Topildi: <b>{len(entry['bots'])} ta botda</b>",
    ]

    if open_bot_id == "all":
        lines.append("")
        lines.extend(_format_bot_detail_section(b) for b in entry["bots"])
    elif open_bot_id:
        for b in entry["bots"]:
            if b["bot_id"] == open_bot_id:
                lines.append("")
                lines.append(_format_bot_detail_section(b))
                break
    else:
        lines.append("<i>Batafsil ko'rish uchun pastdan botni tanlang ↓</i>")

    return title, description, "\n".join(lines)
