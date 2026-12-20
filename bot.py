from __future__ import annotations

import asyncio
import logging
import os
from typing import Optional

from aiohttp import web
from aiogram import Bot, Dispatcher
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from dotenv import load_dotenv

from admin_api import AdminAPI
from bots_config import load_managed_bots, parse_admin_ids
from db import Database, DatabaseManager
from handlers import router

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger(__name__)


async def _health_handler(_request: web.Request) -> web.Response:
    return web.json_response({"status": "ok", "service": "block-guide-bot"})


async def start_web_server(port: int, admin_api: AdminAPI) -> web.AppRunner:
    @web.middleware
    async def metrics_middleware(request: web.Request, handler):
        if not request.path.startswith("/api/"):
            return await handler(request)
        start = asyncio.get_running_loop().time()
        try:
            resp = await handler(request)
            elapsed_ms = (asyncio.get_running_loop().time() - start) * 1000.0
            admin_api.monitor.record_api_call(resp.status, elapsed_ms)
            return resp
        except web.HTTPException as exc:
            elapsed_ms = (asyncio.get_running_loop().time() - start) * 1000.0
            admin_api.monitor.record_api_call(exc.status, elapsed_ms)
            raise
        except Exception:
            elapsed_ms = (asyncio.get_running_loop().time() - start) * 1000.0
            admin_api.monitor.record_api_call(500, elapsed_ms)
            raise

    app = web.Application(middlewares=[metrics_middleware])
    app.router.add_get("/", _health_handler)
    app.router.add_get("/health", _health_handler)
    admin_api.register_routes(app)

    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, host="0.0.0.0", port=port)
    await site.start()
    logger.info("Web & Admin Mini App server listening on 0.0.0.0:%s", port)
    return runner


async def main() -> None:
    load_dotenv()

    bot_token = os.getenv("BOT_TOKEN", "").strip()
    database_url = os.getenv("DATABASE_URL", "").strip()
    admin_ids = parse_admin_ids(os.getenv("ADMIN_IDS", ""))
    mini_app_url = os.getenv("MINI_APP_URL", "").strip()
    dev_admin_token = os.getenv("DEV_ADMIN_TOKEN", "").strip()

    if not bot_token:
        raise RuntimeError("BOT_TOKEN environment variable is required.")
    if not database_url:
        raise RuntimeError("DATABASE_URL environment variable is required.")

    db = Database(database_url, init_block_users=True)
    try:
        await db.connect()
    except Exception as exc:
        logger.error(
            "Asosiy Neon DB ga ulanib bo'lmadi (bot va qolgan botlar Mini App'i ishlashda davom etadi): %s",
            exc,
        )
    db_manager = DatabaseManager(db)

    managed_bots = load_managed_bots()
    logger.info(
        "Loaded %d managed bots (%d configured), %d admin IDs.",
        len(managed_bots),
        sum(1 for b in managed_bots if b.is_configured),
        len(admin_ids),
    )

    admin_api = AdminAPI(
        bot_token=bot_token,
        admin_ids=admin_ids,
        bots=managed_bots,
        db_manager=db_manager,
        dev_admin_token=dev_admin_token,
    )

    bot = Bot(
        token=bot_token,
        default=DefaultBotProperties(parse_mode=ParseMode.HTML),
    )
    dp = Dispatcher()
    dp["db"] = db
    dp["db_manager"] = db_manager
    dp["managed_bots"] = managed_bots
    dp["admin_ids"] = admin_ids
    dp["mini_app_url"] = mini_app_url
    dp.include_router(router)

    web_runner: Optional[web.AppRunner] = None
    if os.getenv("DISABLE_WEB_SERVER", "").strip().lower() not in ("1", "true", "yes"):
        port = int(os.getenv("PORT", "8080"))
        web_runner = await start_web_server(port, admin_api)

    try:
        await bot.delete_webhook(drop_pending_updates=True)
        logger.info("Bot polling started...")
        await dp.start_polling(bot, allowed_updates=dp.resolve_used_update_types())
    finally:
        logger.info("Shutting down bot...")
        if web_runner is not None:
            await web_runner.cleanup()
        await admin_api.close()
        await bot.session.close()
        await db_manager.close_extra()
        await db.close()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except (KeyboardInterrupt, SystemExit):
        logger.info("Bot stopped.")
