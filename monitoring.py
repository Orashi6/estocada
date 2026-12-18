from __future__ import annotations

import asyncio
from collections import deque
import logging
import os
import platform
import resource
import shutil
import time
from typing import Any, Optional

import aiohttp

from bot_adapters import get_hub_bot_metrics
from bots_config import ManagedBot
from db import DatabaseManager

logger = logging.getLogger(__name__)


def _read_cgroup_int(path: str) -> Optional[int]:
    try:
        with open(path, "r", encoding="utf-8") as f:
            raw = f.read().strip()
        if not raw or raw == "max":
            return None
        val = int(raw)
        # Ignore unrealistically huge kernel defaults (> 1 TB)
        if val <= 0 or val > (1024 ** 4):
            return None
        return val
    except OSError:
        return None
    except ValueError:
        return None


def _get_memory_metrics() -> dict[str, Any]:
    """Read container memory (cgroup v2/v1 on Northflank Linux) or fallback to RSS."""
    used_bytes = (
        _read_cgroup_int("/sys/fs/cgroup/memory.current")
        or _read_cgroup_int("/sys/fs/cgroup/memory/memory.usage_in_bytes")
    )
    limit_bytes = (
        _read_cgroup_int("/sys/fs/cgroup/memory.max")
        or _read_cgroup_int("/sys/fs/cgroup/memory/memory.limit_in_bytes")
    )

    if used_bytes is None:
        # Fallback: process RSS (macOS returns bytes, Linux returns KiB)
        rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        used_bytes = rss if platform.system() == "Darwin" else rss * 1024

    used_mb = round(used_bytes / (1024 * 1024), 1)
    limit_mb = round(limit_bytes / (1024 * 1024), 1) if limit_bytes else None
    pct = round((used_mb / limit_mb) * 100, 1) if (limit_mb and limit_mb > 0) else None
    return {
        "used_mb": used_mb,
        "limit_mb": limit_mb,
        "percent": pct,
    }


def _get_disk_metrics() -> dict[str, Any]:
    try:
        usage = shutil.disk_usage("/")
        total_gb = round(usage.total / (1024 ** 3), 2)
        used_gb = round(usage.used / (1024 ** 3), 2)
        pct = round((usage.used / usage.total) * 100, 1) if usage.total else 0.0
        return {"used_gb": used_gb, "total_gb": total_gb, "percent": pct}
    except Exception:
        return {"used_gb": 0.0, "total_gb": 0.0, "percent": 0.0}


def _format_uptime(seconds: int) -> str:
    days, rem = divmod(max(0, seconds), 86400)
    hours, rem = divmod(rem, 3600)
    mins, secs = divmod(rem, 60)
    if days > 0:
        return f"{days}k {hours}s {mins}d"
    if hours > 0:
        return f"{hours}s {mins}d"
    return f"{mins}d {secs}s"


class ServerMonitor:
    """Tracks Northflank container health, API metrics, and per-bot deep telemetry."""

    def __init__(self) -> None:
        self.started_at: float = time.time()
        self.api_requests_total: int = 0
        self.api_errors_total: int = 0
        self._recent_api_ms: deque[float] = deque(maxlen=100)
        self._bot_latency_history: dict[str, deque[int]] = {}
        self._incidents: deque[dict[str, Any]] = deque(maxlen=20)

    def record_api_call(self, status: int, latency_ms: float) -> None:
        self.api_requests_total += 1
        if status >= 500:
            self.api_errors_total += 1
        self._recent_api_ms.append(latency_ms)

    def _record_bot_latency(self, bot_id: str, latency_ms: Optional[int]) -> list[int]:
        hist = self._bot_latency_history.setdefault(bot_id, deque(maxlen=16))
        if latency_ms is not None:
            hist.append(int(latency_ms))
        return list(hist)

    def _record_incident(self, bot_name: str, source: str, message: str) -> None:
        now = int(time.time())
        # Avoid duplicate spam if identical incident was recorded within 60s
        if self._incidents:
            last = self._incidents[0]
            if (
                last["bot_name"] == bot_name
                and last["source"] == source
                and last["message"] == message
                and (now - last["ts"]) < 60
            ):
                return
        self._incidents.appendleft(
            {
                "ts": now,
                "bot_name": bot_name,
                "source": source,
                "message": message[:180],
            }
        )

    def get_server_snapshot(self, active_db_pools: int) -> dict[str, Any]:
        uptime_sec = int(time.time() - self.started_at)
        try:
            load_1, load_5, load_15 = os.getloadavg()
            load_avg = [round(load_1, 2), round(load_5, 2), round(load_15, 2)]
        except OSError:
            load_avg = [0.0, 0.0, 0.0]

        avg_api_ms = (
            round(sum(self._recent_api_ms) / len(self._recent_api_ms), 1)
            if self._recent_api_ms
            else 0.0
        )

        try:
            tasks_count = len(asyncio.all_tasks())
        except RuntimeError:
            tasks_count = 0

        return {
            "uptime_seconds": uptime_sec,
            "uptime_human": _format_uptime(uptime_sec),
            "memory": _get_memory_metrics(),
            "disk": _get_disk_metrics(),
            "cpu_count": os.cpu_count() or 1,
            "load_avg": load_avg,
            "python_version": platform.python_version(),
            "platform": f"{platform.system()} {platform.machine()}",
            "async_tasks": tasks_count,
            "active_db_pools": active_db_pools,
            "api_requests": self.api_requests_total,
            "api_errors": self.api_errors_total,
            "avg_api_ms": avg_api_ms,
        }

    async def _probe_neon_db(
        self, bot: ManagedBot, db_manager: DatabaseManager
    ) -> dict[str, Any]:
        if not bot.has_db:
            return {"configured": False, "status": "none"}

        start = time.perf_counter()
        try:
            db = await db_manager.get_for_bot(bot.id, bot.database_url, bot.use_main_db)
            assert db._pool is not None
            async with db._pool.acquire() as conn:
                db_stats = await conn.fetchrow(
                    """
                    SELECT
                        pg_database_size(current_database())::BIGINT AS db_bytes,
                        (SELECT COUNT(*)::BIGINT FROM pg_stat_activity WHERE datname = current_database()) AS connections,
                        (SELECT COUNT(*)::BIGINT FROM information_schema.tables
                         WHERE table_schema = 'public' AND table_type = 'BASE TABLE') AS table_count,
                        (SELECT COALESCE(SUM(n_live_tup), 0)::BIGINT FROM pg_stat_user_tables) AS approx_rows,
                        (SELECT CASE
                            WHEN (blks_hit + blks_read) > 0
                            THEN ROUND((blks_hit::NUMERIC * 100.0) / (blks_hit + blks_read), 1)
                            ELSE 100.0
                         END
                         FROM pg_stat_database WHERE datname = current_database()) AS cache_hit_pct;
                    """
                )
            latency_ms = round((time.perf_counter() - start) * 1000)

            hub_metrics: dict[str, Any] = {}
            if bot.has_adapter:
                try:
                    hub_metrics = await get_hub_bot_metrics(bot.kind, db)
                except Exception:
                    pass

            db_bytes = int(db_stats["db_bytes"] or 0) if db_stats else 0
            db_mb = round(db_bytes / (1024 * 1024), 2)
            # Neon Free Tier storage benchmark: 512 MB
            storage_pct = round(min(100.0, (db_mb / 512.0) * 100.0), 1)

            return {
                "configured": True,
                "status": "online",
                "latency_ms": latency_ms,
                "db_size_mb": db_mb,
                "storage_limit_mb": 512,
                "storage_percent": storage_pct,
                "connections": int(db_stats["connections"] or 0) if db_stats else 0,
                "table_count": int(db_stats["table_count"] or 0) if db_stats else 0,
                "approx_rows": int(db_stats["approx_rows"] or 0) if db_stats else 0,
                "cache_hit_pct": float(db_stats["cache_hit_pct"] or 100.0) if db_stats else 100.0,
                "users": int(hub_metrics.get("users", 0)),
                "alerts": int(hub_metrics.get("alerts", 0)),
                "alert_label": str(hub_metrics.get("alert_label", "")),
            }
        except Exception as exc:
            latency_ms = round((time.perf_counter() - start) * 1000)
            msg = str(exc)
            self._record_incident(bot.name, "Neon DB", msg)
            return {
                "configured": True,
                "status": "offline",
                "latency_ms": latency_ms,
                "error": msg[:160],
            }

    async def _probe_http(
        self, bot: ManagedBot, session: aiohttp.ClientSession
    ) -> dict[str, Any]:
        probe_url = bot.health_url or bot.api_url or bot.admin_url
        if not probe_url:
            return {"configured": False, "status": "none"}

        start = time.perf_counter()
        try:
            async with session.get(probe_url, allow_redirects=True) as resp:
                latency_ms = round((time.perf_counter() - start) * 1000)
                ok = resp.status < 500
                if not ok:
                    self._record_incident(bot.name, "HTTP", f"HTTP {resp.status} ({probe_url})")
                return {
                    "configured": True,
                    "status": "online" if ok else "offline",
                    "http_status": resp.status,
                    "latency_ms": latency_ms,
                }
        except Exception as exc:
            latency_ms = round((time.perf_counter() - start) * 1000)
            self._record_incident(bot.name, "HTTP", str(exc))
            return {
                "configured": True,
                "status": "offline",
                "latency_ms": latency_ms,
                "error": str(exc)[:140],
            }

    async def _probe_telegram(
        self, bot: ManagedBot, session: aiohttp.ClientSession
    ) -> dict[str, Any]:
        if not bot.bot_token:
            return {"configured": False, "status": "none"}

        start = time.perf_counter()
        url = f"https://api.telegram.org/bot{bot.bot_token}/getMe"
        try:
            async with session.get(url) as resp:
                latency_ms = round((time.perf_counter() - start) * 1000)
                data = await resp.json()
                if resp.status == 200 and data.get("ok"):
                    res = data.get("result") or {}
                    return {
                        "configured": True,
                        "status": "online",
                        "latency_ms": latency_ms,
                        "username": str(res.get("username") or ""),
                        "bot_id": res.get("id"),
                    }
                err_msg = str(data.get("description") or f"HTTP {resp.status}")
                self._record_incident(bot.name, "Telegram API", err_msg)
                return {
                    "configured": True,
                    "status": "offline",
                    "latency_ms": latency_ms,
                    "error": err_msg[:140],
                }
        except Exception as exc:
            latency_ms = round((time.perf_counter() - start) * 1000)
            self._record_incident(bot.name, "Telegram API", str(exc))
            return {
                "configured": True,
                "status": "offline",
                "latency_ms": latency_ms,
                "error": str(exc)[:140],
            }

    async def probe_bot(
        self,
        bot: ManagedBot,
        db_manager: DatabaseManager,
        session: aiohttp.ClientSession,
    ) -> dict[str, Any]:
        if not bot.is_configured:
            return {
                "bot_id": bot.id,
                "name": bot.name,
                "kind": bot.kind,
                "overall": "unconfigured",
                "db": {"configured": False, "status": "none"},
                "http": {"configured": False, "status": "none"},
                "telegram": {"configured": False, "status": "none"},
                "latency_history": [],
            }

        db_res, http_res, tg_res = await asyncio.gather(
            self._probe_neon_db(bot, db_manager),
            self._probe_http(bot, session),
            self._probe_telegram(bot, session),
        )

        statuses = [
            probe["status"]
            for probe in (db_res, http_res, tg_res)
            if probe.get("configured")
        ]
        if not statuses:
            overall = "unconfigured"
        elif all(s == "online" for s in statuses):
            overall = "online"
        elif any(s == "online" for s in statuses):
            overall = "degraded"
        else:
            overall = "offline"

        primary_latency = (
            db_res.get("latency_ms")
            if db_res.get("configured")
            else http_res.get("latency_ms") or tg_res.get("latency_ms")
        )
        history = self._record_bot_latency(bot.id, primary_latency)

        return {
            "bot_id": bot.id,
            "name": bot.name,
            "kind": bot.kind,
            "overall": overall,
            "primary_latency_ms": primary_latency,
            "latency_history": history,
            "db": db_res,
            "http": http_res,
            "telegram": tg_res,
        }

    async def collect_full_report(
        self,
        bots: list[ManagedBot],
        db_manager: DatabaseManager,
        session: aiohttp.ClientSession,
    ) -> dict[str, Any]:
        bot_reports = await asyncio.gather(
            *(self.probe_bot(bot, db_manager, session) for bot in bots)
        )

        active_pools = (1 if db_manager.main_db.is_connected else 0) + len(
            db_manager._extra_dbs
        )
        server = self.get_server_snapshot(active_db_pools=active_pools)

        online = sum(1 for r in bot_reports if r["overall"] == "online")
        degraded = sum(1 for r in bot_reports if r["overall"] == "degraded")
        offline = sum(1 for r in bot_reports if r["overall"] == "offline")
        total_db_mb = round(
            sum(float(r["db"].get("db_size_mb", 0.0)) for r in bot_reports if r["db"].get("status") == "online"),
            2,
        )

        return {
            "timestamp": int(time.time()),
            "server": server,
            "summary": {
                "total": len(bot_reports),
                "online": online,
                "degraded": degraded,
                "offline": offline,
                "total_db_mb": total_db_mb,
            },
            "bots": bot_reports,
            "incidents": list(self._incidents),
        }
