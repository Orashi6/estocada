from __future__ import annotations

import asyncio
import json
import logging
import time
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlencode

import aiohttp
from aiohttp import web

from bot_adapters import (
    execute_bot_action,
    get_bot_overview,
    get_broadcast_recipient_ids,
    get_hub_bot_metrics,
    search_bot_users,
    send_bot_broadcast,
)
from bots_config import ManagedBot
from db import DatabaseManager
from monitoring import ServerMonitor
from webapp_auth import VerifiedAdmin, WebAppAuthError, authenticate_admin_request

logger = logging.getLogger(__name__)

WEBAPP_DIR = Path(__file__).resolve().parent / "webapp"
ALLOWED_PROXY_METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE"}

PRIORITY_TABLES: dict[str, list[str]] = {
    "xon_mafia": [
        "users",
        "bot_settings",
        "promo_codes",
        "clans",
        "star_payments",
        "required_channels",
        "transactions",
        "admin_audit_logs",
    ],
    "giftolishbot": [
        "users",
        "topups",
        "orders",
        "settings",
        "promocodes",
        "prices",
        "cards",
        "blocked_users",
        "fsub_channels",
    ],
    "duelbot": [
        "user_profiles",
        "duel_history",
        "user_castles",
        "world_bosses",
        "bot_settings",
        "star_payments",
        "teams",
        "force_sub_channels",
    ],
    "block_guide": ["block_users"],
}


class AdminAPI:
    def __init__(
        self,
        bot_token: str,
        admin_ids: set[int],
        bots: list[ManagedBot],
        db_manager: DatabaseManager,
        dev_admin_token: str = "",
    ) -> None:
        self._bot_token = bot_token
        self._admin_ids = admin_ids
        self._bots = bots
        self._bots_by_id: dict[str, ManagedBot] = {b.id: b for b in bots}
        self._db_manager = db_manager
        self._dev_admin_token = dev_admin_token
        self._http_session: Optional[aiohttp.ClientSession] = None
        self.monitor = ServerMonitor()

    async def _get_session(self) -> aiohttp.ClientSession:
        if self._http_session is None or self._http_session.closed:
            timeout = aiohttp.ClientTimeout(total=20, connect=8)
            self._http_session = aiohttp.ClientSession(timeout=timeout)
        return self._http_session

    async def close(self) -> None:
        if self._http_session is not None and not self._http_session.closed:
            await self._http_session.close()
            self._http_session = None

    def register_routes(self, app: web.Application) -> None:
        # Static Mini App UI
        app.router.add_get("/admin", self.serve_index)
        app.router.add_get("/admin/", self.serve_index)
        app.router.add_get("/admin/static/{filename}", self.serve_static)

        # Authenticated Admin APIs
        app.router.add_get("/api/me", self.api_me)
        app.router.add_get("/api/bots", self.api_list_bots)
        app.router.add_get("/api/bots/health", self.api_bots_health)
        app.router.add_get("/api/monitoring", self.api_monitoring)

        # Dedicated Bot Admin Panel endpoints (Xon Mafia, GiftilOlishBot, DeulxDuelBot, Block Guide)
        app.router.add_get("/api/bots/{bot_id}/overview", self.api_bot_overview)
        app.router.add_get("/api/bots/{bot_id}/users", self.api_bot_users)
        app.router.add_post("/api/bots/{bot_id}/action", self.api_bot_action)
        app.router.add_post("/api/bots/{bot_id}/broadcast", self.api_bot_broadcast)

        # Generic PostgreSQL / Neon table management per bot
        app.router.add_get("/api/bots/{bot_id}/tables", self.api_list_tables)
        app.router.add_get("/api/bots/{bot_id}/tables/{table}/rows", self.api_get_rows)
        app.router.add_post("/api/bots/{bot_id}/tables/{table}/rows", self.api_insert_row)
        app.router.add_patch("/api/bots/{bot_id}/tables/{table}/rows/{pk}", self.api_update_row)
        app.router.add_delete("/api/bots/{bot_id}/tables/{table}/rows/{pk}", self.api_delete_row)

        # Server-side HTTP API Proxy per bot (optional external HTTP APIs)
        app.router.add_post("/api/bots/{bot_id}/proxy", self.api_proxy_request)

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def _require_admin(self, request: web.Request) -> VerifiedAdmin:
        init_data = request.headers.get("X-Telegram-Init-Data", "")
        dev_token = request.headers.get("X-Dev-Admin-Token", "")
        return authenticate_admin_request(
            init_data=init_data,
            bot_token=self._bot_token,
            admin_ids=self._admin_ids,
            dev_token_header=dev_token,
            configured_dev_token=self._dev_admin_token,
        )

    def _get_bot(self, request: web.Request) -> ManagedBot:
        bot_id = request.match_info["bot_id"]
        bot = self._bots_by_id.get(bot_id)
        if bot is None:
            raise web.HTTPNotFound(
                text=json.dumps({"error": f"Bot topilmadi: {bot_id}"}),
                content_type="application/json",
            )
        return bot

    @staticmethod
    def _json_error(message: str, status: int = 400) -> web.Response:
        return web.json_response({"ok": False, "error": message}, status=status)

    @staticmethod
    def _build_auth_headers(bot: ManagedBot) -> dict[str, str]:
        headers: dict[str, str] = {"Accept": "application/json"}
        if bot.api_key:
            prefix = bot.api_auth_prefix.strip()
            value = f"{prefix} {bot.api_key}" if prefix else bot.api_key
            headers[bot.api_auth_header or "Authorization"] = value
        return headers

    # ------------------------------------------------------------------
    # Static Frontend Handlers
    # ------------------------------------------------------------------

    async def serve_index(self, _request: web.Request) -> web.StreamResponse:
        index_file = WEBAPP_DIR / "index.html"
        if not index_file.is_file():
            return web.Response(text="Mini App frontend topilmadi.", status=404)
        return web.FileResponse(
            path=index_file,
            headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
        )

    async def serve_static(self, request: web.Request) -> web.StreamResponse:
        filename = request.match_info["filename"]
        if "/" in filename or "\\" in filename or ".." in filename:
            return web.Response(text="Forbidden", status=403)
        target = (WEBAPP_DIR / filename).resolve()
        if not target.is_file() or target.parent != WEBAPP_DIR.resolve():
            return web.Response(text="Not found", status=404)
        return web.FileResponse(
            path=target,
            headers={"Cache-Control": "no-cache"},
        )

    # ------------------------------------------------------------------
    # Core API Endpoints
    # ------------------------------------------------------------------

    async def api_me(self, request: web.Request) -> web.Response:
        try:
            admin = self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        stats: dict[str, Any] = {}
        try:
            stats = await self._db_manager.main_db.get_block_users_stats()
        except Exception:
            logger.exception("Failed fetching block_users stats")

        configured_count = sum(1 for b in self._bots if b.is_configured)
        return web.json_response(
            {
                "ok": True,
                "admin": admin.to_dict(),
                "summary": {
                    "total_bots": len(self._bots),
                    "configured_bots": configured_count,
                    "block_users": stats,
                },
            }
        )

    async def api_list_bots(self, request: web.Request) -> web.Response:
        try:
            self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        return web.json_response(
            {
                "ok": True,
                "bots": [b.to_public_dict() for b in self._bots],
            }
        )

    async def _check_single_bot_health(self, bot: ManagedBot) -> dict[str, Any]:
        if not bot.is_configured:
            return {
                "bot_id": bot.id,
                "status": "unconfigured",
                "latency_ms": None,
                "detail": "Env sozlanmagan",
            }

        start = time.perf_counter()

        if bot.health_url or bot.api_url or (bot.admin_url and not bot.has_db):
            probe_url = bot.health_url or bot.api_url or bot.admin_url
            try:
                session = await self._get_session()
                headers = self._build_auth_headers(bot) if bot.api_url else {}
                async with session.get(probe_url, headers=headers, allow_redirects=True) as resp:
                    latency = round((time.perf_counter() - start) * 1000)
                    is_up = resp.status < 500
                    metrics: dict[str, Any] = {}
                    if bot.has_db and bot.has_adapter:
                        try:
                            db = await self._db_manager.get_for_bot(
                                bot.id, bot.database_url, bot.use_main_db
                            )
                            metrics = await get_hub_bot_metrics(bot.kind, db)
                        except Exception:
                            logger.exception("Hub metrics failed for %s", bot.id)
                    return {
                        "bot_id": bot.id,
                        "status": "online" if is_up else "offline",
                        "http_status": resp.status,
                        "latency_ms": latency,
                        "detail": f"HTTP {resp.status}",
                        "metrics": metrics,
                    }
            except Exception as exc:
                latency = round((time.perf_counter() - start) * 1000)
                return {
                    "bot_id": bot.id,
                    "status": "offline",
                    "latency_ms": latency,
                    "detail": str(exc)[:120],
                    "metrics": {},
                }

        if bot.has_db:
            try:
                db = await self._db_manager.get_for_bot(bot.id, bot.database_url, bot.use_main_db)
                ok = await db.ping()
                latency = round((time.perf_counter() - start) * 1000)
                metrics: dict[str, Any] = {}
                if ok and bot.has_adapter:
                    try:
                        metrics = await get_hub_bot_metrics(bot.kind, db)
                    except Exception:
                        logger.exception("Hub metrics failed for %s", bot.id)
                return {
                    "bot_id": bot.id,
                    "status": "online" if ok else "offline",
                    "latency_ms": latency,
                    "detail": "Neon DB OK" if ok else "DB ping failed",
                    "metrics": metrics,
                }
            except Exception as exc:
                latency = round((time.perf_counter() - start) * 1000)
                return {
                    "bot_id": bot.id,
                    "status": "offline",
                    "latency_ms": latency,
                    "detail": str(exc)[:120],
                    "metrics": {},
                }

        return {
            "bot_id": bot.id,
            "status": "unconfigured",
            "latency_ms": None,
            "detail": "Manzil kiritilmagan",
            "metrics": {},
        }

    async def api_bots_health(self, request: web.Request) -> web.Response:
        try:
            self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        results = await asyncio.gather(
            *(self._check_single_bot_health(bot) for bot in self._bots)
        )
        health_map = {item["bot_id"]: item for item in results}
        online_count = sum(1 for item in results if item.get("status") == "online")
        total_users = sum(
            int((item.get("metrics") or {}).get("users", 0)) for item in results
        )
        total_alerts = sum(
            int((item.get("metrics") or {}).get("alerts", 0)) for item in results
        )
        return web.json_response(
            {
                "ok": True,
                "health": health_map,
                "totals": {
                    "total_bots": len(self._bots),
                    "configured_bots": sum(1 for b in self._bots if b.is_configured),
                    "online_bots": online_count,
                    "total_users": total_users,
                    "total_alerts": total_alerts,
                },
            }
        )

    async def api_monitoring(self, request: web.Request) -> web.Response:
        try:
            self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        session = await self._get_session()
        report = await self.monitor.collect_full_report(
            bots=self._bots,
            db_manager=self._db_manager,
            session=session,
        )
        return web.json_response({"ok": True, **report})

    # ------------------------------------------------------------------
    # Dedicated Bot Admin Endpoints (Xon Mafia, GiftilOlishBot, DeulxDuelBot, Block Guide)
    # ------------------------------------------------------------------

    async def api_bot_overview(self, request: web.Request) -> web.Response:
        try:
            self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        bot = self._get_bot(request)
        if not bot.has_adapter:
            return self._json_error("Ushbu botga Neon bazasi ulanmagan.", status=400)

        try:
            db = await self._db_manager.get_for_bot(bot.id, bot.database_url, bot.use_main_db)
            overview = await get_bot_overview(bot.kind, db)
            return web.json_response({"ok": True, **overview})
        except Exception as exc:
            logger.exception("Overview failed for %s (%s)", bot.id, bot.kind)
            return self._json_error(f"Statistikani yuklashda xatolik: {exc}", status=500)

    async def api_bot_users(self, request: web.Request) -> web.Response:
        try:
            self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        bot = self._get_bot(request)
        if not bot.has_adapter:
            return self._json_error("Ushbu botga Neon bazasi ulanmagan.", status=400)

        query = request.query.get("q", "")
        try:
            limit = max(1, min(int(request.query.get("limit", "20")), 50))
        except ValueError:
            limit = 20

        try:
            db = await self._db_manager.get_for_bot(bot.id, bot.database_url, bot.use_main_db)
            users = await search_bot_users(bot.kind, db, query=query, limit=limit)
            return web.json_response({"ok": True, "kind": bot.kind, "users": users})
        except Exception as exc:
            logger.exception("User search failed for %s", bot.id)
            return self._json_error(f"Foydalanuvchilarni qidirishda xatolik: {exc}", status=500)

    async def api_bot_action(self, request: web.Request) -> web.Response:
        try:
            admin = self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        bot = self._get_bot(request)
        if not bot.has_adapter:
            return self._json_error("Ushbu botga Neon bazasi ulanmagan.", status=400)

        try:
            data = await request.json()
            if not isinstance(data, dict):
                return self._json_error("JSON obyekt kerak.", status=400)
        except Exception:
            return self._json_error("Noto'g'ri JSON so'rov.", status=400)

        action = str(data.get("action") or "").strip()
        payload = data.get("payload")
        if not isinstance(payload, dict):
            payload = {}
        payload.setdefault("admin_id", admin.user_id)

        try:
            db = await self._db_manager.get_for_bot(bot.id, bot.database_url, bot.use_main_db)
            result = await execute_bot_action(bot.kind, db, action, payload)
            return web.json_response({"ok": True, **result})
        except LookupError as exc:
            return self._json_error(str(exc), status=404)
        except ValueError as exc:
            return self._json_error(str(exc), status=400)
        except Exception as exc:
            logger.exception("Action %s failed for %s", action, bot.id)
            return self._json_error(f"Amalni bajarishda xatolik: {exc}", status=500)

    async def api_bot_broadcast(self, request: web.Request) -> web.Response:
        try:
            self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        bot = self._get_bot(request)
        if not bot.has_adapter:
            return self._json_error("Ushbu botga Neon bazasi ulanmagan.", status=400)

        try:
            data = await request.json()
            if not isinstance(data, dict):
                return self._json_error("JSON obyekt kerak.", status=400)
        except Exception:
            return self._json_error("Noto'g'ri JSON so'rov.", status=400)

        dry_run = bool(data.get("dry_run", False))
        text = str(data.get("text") or "").strip()

        try:
            db = await self._db_manager.get_for_bot(bot.id, bot.database_url, bot.use_main_db)
            recipient_ids = await get_broadcast_recipient_ids(bot.kind, db)
        except Exception as exc:
            logger.exception("Failed fetching broadcast recipients for %s", bot.id)
            return self._json_error(f"Qabul qiluvchilarni olishda xatolik: {exc}", status=500)

        if dry_run:
            return web.json_response(
                {
                    "ok": True,
                    "dry_run": True,
                    "recipients": len(recipient_ids),
                    "has_token": bool(bot.bot_token),
                }
            )

        if not bot.bot_token:
            return self._json_error(
                f"Broadcast uchun {bot.id.upper()}_TOKEN ni Northflank env ga kiriting.",
                status=400,
            )
        if not text:
            return self._json_error("Xabar matni bo'sh bo'lmasligi kerak.", status=400)

        session = await self._get_session()
        report = await send_bot_broadcast(
            bot_token=bot.bot_token,
            recipient_ids=recipient_ids,
            text=text,
            session=session,
        )
        return web.json_response({"ok": True, **report})

    # ------------------------------------------------------------------
    # PostgreSQL / Neon Generic Table Management Endpoints
    # ------------------------------------------------------------------

    async def api_list_tables(self, request: web.Request) -> web.Response:
        try:
            self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        bot = self._get_bot(request)
        if not bot.has_db:
            return self._json_error("Ushbu botga PostgreSQL/Neon bazasi ulanmagan.", status=400)

        try:
            db = await self._db_manager.get_for_bot(bot.id, bot.database_url, bot.use_main_db)
            tables = await db.list_tables(allowed_tables=bot.tables or None)
            prio = PRIORITY_TABLES.get(bot.kind, [])
            prio_idx = {name: idx for idx, name in enumerate(prio)}
            tables.sort(key=lambda t: (prio_idx.get(t["name"], 999), t["name"]))
            return web.json_response({"ok": True, "tables": tables})
        except Exception as exc:
            logger.exception("Error listing tables for %s", bot.id)
            return self._json_error(f"Jadvallarni yuklashda xatolik: {exc}", status=500)

    async def api_get_rows(self, request: web.Request) -> web.Response:
        try:
            self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        bot = self._get_bot(request)
        if not bot.has_db:
            return self._json_error("Ushbu botga baza ulanmagan.", status=400)

        table = request.match_info["table"]
        try:
            limit = int(request.query.get("limit", "25"))
            offset = int(request.query.get("offset", "0"))
        except ValueError:
            return self._json_error("limit va offset son bo'lishi kerak.", status=400)

        search = request.query.get("search", "")
        sort_by = request.query.get("sort_by", "")
        sort_dir = request.query.get("sort_dir", "desc")

        try:
            db = await self._db_manager.get_for_bot(bot.id, bot.database_url, bot.use_main_db)
            result = await db.fetch_table_rows(
                table_name=table,
                limit=limit,
                offset=offset,
                search=search,
                sort_by=sort_by,
                sort_dir=sort_dir,
                allowed_tables=bot.tables or None,
            )
            return web.json_response({"ok": True, **result})
        except ValueError as exc:
            return self._json_error(str(exc), status=400)
        except Exception as exc:
            logger.exception("Error fetching rows for %s.%s", bot.id, table)
            return self._json_error(f"Ma'lumotlarni olishda xatolik: {exc}", status=500)

    async def api_insert_row(self, request: web.Request) -> web.Response:
        try:
            self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        bot = self._get_bot(request)
        if not bot.has_db:
            return self._json_error("Ushbu botga baza ulanmagan.", status=400)

        table = request.match_info["table"]
        try:
            payload = await request.json()
            if not isinstance(payload, dict):
                return self._json_error("JSON obyekt yuborilishi kerak.", status=400)
        except Exception:
            return self._json_error("Noto'g'ri JSON so'rov.", status=400)

        try:
            db = await self._db_manager.get_for_bot(bot.id, bot.database_url, bot.use_main_db)
            created = await db.insert_table_row(
                table_name=table,
                payload=payload,
                allowed_tables=bot.tables or None,
            )
            return web.json_response({"ok": True, "row": created}, status=201)
        except ValueError as exc:
            return self._json_error(str(exc), status=400)
        except Exception as exc:
            logger.exception("Error inserting row into %s.%s", bot.id, table)
            return self._json_error(f"Qator qo'shishda xatolik: {exc}", status=400)

    async def api_update_row(self, request: web.Request) -> web.Response:
        try:
            self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        bot = self._get_bot(request)
        if not bot.has_db:
            return self._json_error("Ushbu botga baza ulanmagan.", status=400)

        table = request.match_info["table"]
        pk_value = request.match_info["pk"]
        try:
            payload = await request.json()
            if not isinstance(payload, dict):
                return self._json_error("JSON obyekt yuborilishi kerak.", status=400)
        except Exception:
            return self._json_error("Noto'g'ri JSON so'rov.", status=400)

        try:
            db = await self._db_manager.get_for_bot(bot.id, bot.database_url, bot.use_main_db)
            updated = await db.update_table_row(
                table_name=table,
                pk_value=pk_value,
                payload=payload,
                allowed_tables=bot.tables or None,
            )
            return web.json_response({"ok": True, "row": updated})
        except LookupError as exc:
            return self._json_error(str(exc), status=404)
        except ValueError as exc:
            return self._json_error(str(exc), status=400)
        except Exception as exc:
            logger.exception("Error updating row %s in %s.%s", pk_value, bot.id, table)
            return self._json_error(f"Qatorni yangilashda xatolik: {exc}", status=400)

    async def api_delete_row(self, request: web.Request) -> web.Response:
        try:
            self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        bot = self._get_bot(request)
        if not bot.has_db:
            return self._json_error("Ushbu botga baza ulanmagan.", status=400)

        table = request.match_info["table"]
        pk_value = request.match_info["pk"]
        try:
            db = await self._db_manager.get_for_bot(bot.id, bot.database_url, bot.use_main_db)
            deleted = await db.delete_table_row(
                table_name=table,
                pk_value=pk_value,
                allowed_tables=bot.tables or None,
            )
            if not deleted:
                return self._json_error("Qator topilmadi.", status=404)
            return web.json_response({"ok": True, "deleted": True})
        except ValueError as exc:
            return self._json_error(str(exc), status=400)
        except Exception as exc:
            logger.exception("Error deleting row %s in %s.%s", pk_value, bot.id, table)
            return self._json_error(f"Qatorni o'chirishda xatolik: {exc}", status=400)

    # ------------------------------------------------------------------
    # Server-Side Remote Bot HTTP API Proxy
    # ------------------------------------------------------------------

    async def api_proxy_request(self, request: web.Request) -> web.Response:
        try:
            self._require_admin(request)
        except WebAppAuthError as exc:
            return self._json_error(str(exc), status=403)

        bot = self._get_bot(request)
        if not bot.has_api:
            return self._json_error(
                f"{bot.name} uchun HTTP API URL ({bot.id.upper()}_API_URL) sozlanmagan.",
                status=400,
            )

        try:
            req_data = await request.json()
            if not isinstance(req_data, dict):
                return self._json_error("JSON obyekt kerak.", status=400)
        except Exception:
            return self._json_error("Noto'g'ri JSON so'rov.", status=400)

        method = str(req_data.get("method") or "GET").upper()
        if method not in ALLOWED_PROXY_METHODS:
            return self._json_error(f"Ruxsat etilmagan metod: {method}", status=400)

        path = str(req_data.get("path") or "/").strip()
        if not path.startswith("/") or path.startswith("//") or "://" in path:
            return self._json_error("Path '/' bilan boshlanishi shart.", status=400)

        query = req_data.get("query")
        query_str = ""
        if isinstance(query, dict) and query:
            clean_query = {str(k): str(v) for k, v in query.items() if v is not None and v != ""}
            if clean_query:
                query_str = ("&" if "?" in path else "?") + urlencode(clean_query)

        target_url = f"{bot.api_url.rstrip('/')}{path}{query_str}"
        headers = self._build_auth_headers(bot)
        body = req_data.get("body")

        start = time.perf_counter()
        try:
            session = await self._get_session()
            kwargs: dict[str, Any] = {"headers": headers}
            if method in ("POST", "PUT", "PATCH", "DELETE") and body is not None:
                kwargs["json"] = body

            async with session.request(method, target_url, **kwargs) as resp:
                latency_ms = round((time.perf_counter() - start) * 1000)
                content_type = resp.headers.get("Content-Type", "")
                raw_text = await resp.text()

                parsed_data: Any = raw_text
                if "application/json" in content_type.lower() or raw_text.lstrip().startswith(("{", "[")):
                    try:
                        parsed_data = json.loads(raw_text)
                    except json.JSONDecodeError:
                        parsed_data = raw_text

                return web.json_response(
                    {
                        "ok": 200 <= resp.status < 300,
                        "status": resp.status,
                        "latency_ms": latency_ms,
                        "content_type": content_type,
                        "path": path,
                        "method": method,
                        "data": parsed_data,
                    }
                )
        except Exception as exc:
            latency_ms = round((time.perf_counter() - start) * 1000)
            logger.exception("Proxy request failed for %s -> %s", bot.id, path)
            return web.json_response(
                {
                    "ok": False,
                    "status": 502,
                    "latency_ms": latency_ms,
                    "path": path,
                    "method": method,
                    "error": f"Bot API ga ulanib bo'lmadi: {exc}",
                },
                status=502,
            )
