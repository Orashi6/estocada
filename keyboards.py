from __future__ import annotations

from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup


def main_menu_keyboard() -> InlineKeyboardMarkup:
    """Main keyboard with exactly 2 buttons: Instagram and Telegram."""
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="📸 Instagram",
                    callback_data="platform:instagram",
                ),
                InlineKeyboardButton(
                    text="✈️ Telegram",
                    callback_data="platform:telegram",
                ),
            ]
        ]
    )


def after_instagram_keyboard() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="✈️ Telegram bo'yicha maslahat",
                    callback_data="platform:telegram",
                )
            ],
            [
                InlineKeyboardButton(
                    text="⬅️ Asosiy menyu",
                    callback_data="menu:main",
                )
            ],
        ]
    )


def after_telegram_keyboard() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="📸 Instagram bo'yicha maslahat",
                    callback_data="platform:instagram",
                )
            ],
            [
                InlineKeyboardButton(
                    text="⬅️ Asosiy menyu",
                    callback_data="menu:main",
                )
            ],
        ]
    )
