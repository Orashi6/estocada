from __future__ import annotations

from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo


def main_menu_keyboard(
    is_admin: bool = False,
    mini_app_url: str = "",
) -> InlineKeyboardMarkup:
    """
    Main keyboard with 2 user buttons: Instagram and Telegram.
    Admins with MINI_APP_URL configured also see the unified Admin Mini App button.
    """
    rows: list[list[InlineKeyboardButton]] = [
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

    if is_admin and mini_app_url.startswith("https://"):
        rows.append(
            [
                InlineKeyboardButton(
                    text="🛡 Admin Panel (5 Bot)",
                    web_app=WebAppInfo(url=mini_app_url),
                )
            ]
        )

    return InlineKeyboardMarkup(inline_keyboard=rows)


def admin_panel_keyboard(mini_app_url: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="🛡 Yagona Admin Panelni ochish",
                    web_app=WebAppInfo(url=mini_app_url),
                )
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
