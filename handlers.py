from __future__ import annotations

import logging

from aiogram import F, Router
from aiogram.exceptions import TelegramBadRequest
from aiogram.filters import CommandStart
from aiogram.types import CallbackQuery, Message

from db import Database
from keyboards import (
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
async def cmd_start(message: Message, db: Database) -> None:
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

    first_name = user.first_name if user else "Do'stim"
    await message.answer(
        text=welcome_text(first_name),
        reply_markup=main_menu_keyboard(),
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
async def cb_main_menu(callback: CallbackQuery) -> None:
    first_name = callback.from_user.first_name if callback.from_user else "Do'stim"
    if callback.message is not None:
        try:
            await callback.message.edit_text(
                text=welcome_text(first_name),
                reply_markup=main_menu_keyboard(),
            )
        except TelegramBadRequest as exc:
            if "message is not modified" not in str(exc).lower():
                raise
    await callback.answer()


@router.message()
async def fallback_message(message: Message) -> None:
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

    await message.answer(
        text=UNKNOWN_MESSAGE_TEXT,
        reply_markup=main_menu_keyboard(),
    )
