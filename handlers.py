from __future__ import annotations

import html
import logging

from aiogram import Bot, F, Router
from aiogram.exceptions import TelegramBadRequest
from aiogram.filters import Command, CommandStart
from aiogram.types import (
    CallbackQuery,
    InlineQuery,
    InlineQueryResultArticle,
    InputTextMessageContent,
    Message,
)

from bot_adapters import format_inline_user_card, inline_lookup_across_bots
from bots_config import ManagedBot
from db import Database, DatabaseManager
from keyboards import (
    admin_panel_keyboard,
    after_instagram_keyboard,
    after_telegram_keyboard,
    inline_user_dropdown_keyboard,
    main_menu_keyboard,
)
from texts import (
    INSTAGRAM_GUIDE_TEXT,
    TELEGRAM_GUIDE_TEXT,
    UNKNOWN_MESSAGE_TEXT,
    welcome_text,
)

logger = logging.getLogger(__name__)
router = Router()


@router.message(CommandStart())
async def cmd_start(
    message: Message,
    db: Database,
    admin_ids: set[int],
    mini_app_url: str,
) -> None:
    user = message.from_user
    if user is not None:
        try:
            await db.log_user_start(
                telegram_id=user.id,
                username=user.username,
                first_name=user.first_name,
                last_name=user.last_name,
                full_name=user.full_name,
                language_code=user.language_code,
            )
        except Exception:
            logger.exception("Failed to log /start for user_id=%s", user.id)

    is_admin = bool(user and user.id in admin_ids)
    first_name = user.first_name if user else "Do'stim"
    await message.answer(
        text=welcome_text(first_name),
        reply_markup=main_menu_keyboard(is_admin=is_admin, mini_app_url=mini_app_url),
    )


@router.message(Command("admin"))
async def cmd_admin(
    message: Message,
    admin_ids: set[int],
    mini_app_url: str,
) -> None:
    user = message.from_user
    if user is None:
        return

    if not admin_ids:
        await message.answer(
            "⚙️ <b>ADMIN_IDS sozlanmagan.</b>\n\n"
            f"Sizning Telegram ID'ingiz: <code>{user.id}</code>\n"
            "Northflank / <code>.env</code> ichida <code>ADMIN_IDS</code> ga shu ID ni kiriting."
        )
        return

    if user.id not in admin_ids:
        await message.answer("🔒 Bu bo'lim faqat bot adminlari uchun.")
        return

    if not mini_app_url.startswith("https://"):
        await message.answer(
            "⚙️ <b>MINI_APP_URL sozlanmagan.</b>\n\n"
            "Telegram Mini App ishlashi uchun HTTPS manzil kerak.\n"
            "Northflank Environment Variables bo'limida quyidagini kiriting:\n"
            "<code>MINI_APP_URL=https://sizning-servis.northflank.app/admin</code>"
        )
        return

    await message.answer(
        "🛡 <b>Yagona Bot Admin Paneli</b>\n\n"
        "Quyidagi tugma orqali barcha <b>5 ta botning</b> admin panellari, "
        "HTTP API ma'lumotlari va Neon jadvallarini bitta Mini App ichidan boshqaring:",
        reply_markup=admin_panel_keyboard(mini_app_url),
    )


@router.callback_query(F.data == "platform:instagram")
async def cb_instagram(callback: CallbackQuery, db: Database) -> None:
    if callback.from_user is not None:
        try:
            await db.update_user_choice(callback.from_user.id, "instagram")
        except Exception:
            logger.exception(
                "Failed to update last_choice='instagram' for user_id=%s",
                callback.from_user.id,
            )

    if callback.message is not None:
        try:
            await callback.message.edit_text(
                text=INSTAGRAM_GUIDE_TEXT,
                reply_markup=after_instagram_keyboard(),
            )
        except TelegramBadRequest as exc:
            if "message is not modified" not in str(exc).lower():
                raise
    await callback.answer()


@router.callback_query(F.data == "platform:telegram")
async def cb_telegram(callback: CallbackQuery, db: Database) -> None:
    if callback.from_user is not None:
        try:
            await db.update_user_choice(callback.from_user.id, "telegram")
        except Exception:
            logger.exception(
                "Failed to update last_choice='telegram' for user_id=%s",
                callback.from_user.id,
            )

    if callback.message is not None:
        try:
            await callback.message.edit_text(
                text=TELEGRAM_GUIDE_TEXT,
                reply_markup=after_telegram_keyboard(),
            )
        except TelegramBadRequest as exc:
            if "message is not modified" not in str(exc).lower():
                raise
    await callback.answer()


@router.callback_query(F.data == "menu:main")
async def cb_main_menu(
    callback: CallbackQuery,
    admin_ids: set[int],
    mini_app_url: str,
) -> None:
    user = callback.from_user
    first_name = user.first_name if user else "Do'stim"
    is_admin = bool(user and user.id in admin_ids)
    if callback.message is not None:
        try:
            await callback.message.edit_text(
                text=welcome_text(first_name),
                reply_markup=main_menu_keyboard(is_admin=is_admin, mini_app_url=mini_app_url),
            )
        except TelegramBadRequest as exc:
            if "message is not modified" not in str(exc).lower():
                raise
    await callback.answer()


@router.message()
async def fallback_message(
    message: Message,
    admin_ids: set[int],
    mini_app_url: str,
) -> None:
    text_lower = (message.text or "").strip().lower()
    if "insta" in text_lower:
        await message.answer(
            text=INSTAGRAM_GUIDE_TEXT,
            reply_markup=after_instagram_keyboard(),
        )
        return
    if "tele" in text_lower or "tg" == text_lower:
        await message.answer(
            text=TELEGRAM_GUIDE_TEXT,
            reply_markup=after_telegram_keyboard(),
        )
        return

    is_admin = bool(message.from_user and message.from_user.id in admin_ids)
    await message.answer(
        text=UNKNOWN_MESSAGE_TEXT,
        reply_markup=main_menu_keyboard(is_admin=is_admin, mini_app_url=mini_app_url),
    )


@router.inline_query()
async def admin_inline_lookup(
    inline_query: InlineQuery,
    admin_ids: set[int],
    db_manager: DatabaseManager,
    managed_bots: list[ManagedBot],
) -> None:
    user = inline_query.from_user
    if user is None or user.id not in admin_ids:
        await inline_query.answer(results=[], cache_time=5, is_personal=True)
        return

    query = (inline_query.query or "").strip()
    if len(query.lstrip("@")) < 2:
        hint = InlineQueryResultArticle(
            id="admin_hint",
            title="Admin qidiruv (o'z botlaringiz bo'yicha)",
            description="User ID, @username yoki ism kiriting (kamida 2 ta belgi)",
            input_message_content=InputTextMessageContent(
                message_text=(
                    "🔎 <b>Admin Inline Qidiruv</b>\n"
                    "Bot username'idan keyin <code>ID</code>, <code>@username</code> "
                    "yoki ism yozing."
                ),
                parse_mode="HTML",
            ),
        )
        await inline_query.answer(results=[hint], cache_time=5, is_personal=True)
        return

    try:
        matches = await inline_lookup_across_bots(
            bots=managed_bots,
            db_manager=db_manager,
            query=query,
            max_results=10,
        )
    except Exception:
        logger.exception("Inline lookup failed for query=%r", query)
        await inline_query.answer(results=[], cache_time=2, is_personal=True)
        return

    if not matches:
        empty = InlineQueryResultArticle(
            id="not_found",
            title="Topilmadi",
            description=f"«{query}» bo'yicha botlaringiz bazasida ma'lumot yo'q",
            input_message_content=InputTextMessageContent(
                message_text=f"🤷‍♂️ <code>{html.escape(query)}</code> bo'yicha ma'lumot topilmadi.",
                parse_mode="HTML",
            ),
        )
        await inline_query.answer(results=[empty], cache_time=5, is_personal=True)
        return

    articles: list[InlineQueryResultArticle] = []
    for entry in matches:
        title, description, html_text = format_inline_user_card(entry, open_bot_id=None)
        articles.append(
            InlineQueryResultArticle(
                id=f"u_{entry['user_id']}",
                title=title[:64],
                description=description[:120],
                input_message_content=InputTextMessageContent(
                    message_text=html_text,
                    parse_mode="HTML",
                ),
                reply_markup=inline_user_dropdown_keyboard(entry, open_bot_id=None),
            )
        )

    await inline_query.answer(results=articles, cache_time=5, is_personal=True)


@router.callback_query(F.data.startswith("il:"))
async def cb_inline_user_dropdown(
    callback: CallbackQuery,
    bot: Bot,
    admin_ids: set[int],
    db_manager: DatabaseManager,
    managed_bots: list[ManagedBot],
) -> None:
    user = callback.from_user
    if user is None or user.id not in admin_ids:
        await callback.answer("🔒 Faqat adminlar uchun", show_alert=False)
        return

    parts = (callback.data or "").split(":")
    if len(parts) != 3:
        await callback.answer()
        return

    try:
        target_uid = int(parts[1])
    except ValueError:
        await callback.answer()
        return

    raw_target = parts[2]
    open_bot_id = None if raw_target == "none" else raw_target

    matches = await inline_lookup_across_bots(
        bots=managed_bots,
        db_manager=db_manager,
        query="",
        max_results=1,
        exact_user_id=target_uid,
    )
    if not matches:
        await callback.answer("Ma'lumot topilmadi", show_alert=False)
        return

    entry = matches[0]
    _title, _desc, html_text = format_inline_user_card(entry, open_bot_id=open_bot_id)
    markup = inline_user_dropdown_keyboard(entry, open_bot_id=open_bot_id)

    try:
        if callback.inline_message_id:
            await bot.edit_message_text(
                inline_message_id=callback.inline_message_id,
                text=html_text,
                reply_markup=markup,
                parse_mode="HTML",
            )
        elif callback.message is not None:
            await callback.message.edit_text(
                text=html_text,
                reply_markup=markup,
            )
    except TelegramBadRequest as exc:
        if "message is not modified" not in str(exc).lower():
            logger.warning("Inline dropdown edit failed: %s", exc)

    await callback.answer()
