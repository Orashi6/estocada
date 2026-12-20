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


_BOT_KIND_ICONS = {
    "xon_mafia": "🕵️",
    "giftolishbot": "🎁",
    "duelbot": "⚔️",
    "block_guide": "🛡",
}


def inline_user_dropdown_keyboard(
    entry: dict,
    open_bot_id: str | None = None,
) -> InlineKeyboardMarkup:
    """
    Interactive Telegram inline dropdown/accordion buttons — only for bots where the user exists.
    Tapping a closed bot expands it; tapping an open bot collapses it.
    """
    uid = entry["user_id"]
    bots = entry.get("bots") or []
    rows: list[list[InlineKeyboardButton]] = []

    current_row: list[InlineKeyboardButton] = []
    for b in bots:
        bid = b["bot_id"]
        icon = _BOT_KIND_ICONS.get(b.get("kind", ""), "🤖")
        is_open = open_bot_id == bid or open_bot_id == "all"
        arrow = "▾" if is_open else "▸"
        next_target = "none" if open_bot_id == bid else bid
        current_row.append(
            InlineKeyboardButton(
                text=f"{arrow} {icon} {b['bot_name']}",
                callback_data=f"il:{uid}:{next_target}",
            )
        )
        if len(current_row) == 2:
            rows.append(current_row)
            current_row = []
    if current_row:
        rows.append(current_row)

    if len(bots) >= 2:
        if open_bot_id == "all":
            rows.append(
                [
                    InlineKeyboardButton(
                        text="▴ Yopish",
                        callback_data=f"il:{uid}:none",
                    )
                ]
            )
        else:
            rows.append(
                [
                    InlineKeyboardButton(
                        text="▾ Barchasini ochish",
                        callback_data=f"il:{uid}:all",
                    )
                ]
            )

    return InlineKeyboardMarkup(inline_keyboard=rows)
