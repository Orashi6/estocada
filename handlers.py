from __future__ import annotations

import logging

from aiogram import F, Router
from aiogram.exceptions import TelegramBadRequest
from aiogram.filters import Command, CommandStart
from aiogram.types import CallbackQuery, Message

from db import Database
from keyboards import (
    admin_panel_keyboard,
    after_instagram_keyboard,
    after_telegram_keyboard,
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
