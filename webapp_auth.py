from __future__ import annotations

import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from typing import Any, Optional
from urllib.parse import parse_qsl


class WebAppAuthError(Exception):
    """Raised when Telegram Mini App initData is missing, invalid, or unauthorized."""


@dataclass
class VerifiedAdmin:
    user_id: int
    first_name: str
    last_name: str
    username: str
    auth_date: int
    is_dev_bypass: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "user_id": self.user_id,
            "first_name": self.first_name,
            "last_name": self.last_name,
            "username": self.username,
            "auth_date": self.auth_date,
            "is_dev_bypass": self.is_dev_bypass,
        }


def verify_telegram_init_data(
    init_data: str,
    bot_token: str,
    max_age_seconds: int = 86400,
) -> dict[str, Any]:
    """
    Validate Telegram WebApp initData according to official Telegram spec:
    https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
    """
    if not init_data or not init_data.strip():
        raise WebAppAuthError("Telegram initData topilmadi. Mini App'ni Telegram ichidan oching.")

    pairs = parse_qsl(init_data, keep_blank_values=True)
    data_dict = dict(pairs)
    received_hash = data_dict.pop("hash", None)
    if not received_hash:
        raise WebAppAuthError("initData ichida hash mavjud emas.")

    data_check_string = "\n".join(
        f"{key}={value}" for key, value in sorted(data_dict.items(), key=lambda kv: kv[0])
    )

    secret_key = hmac.new(
        key=b"WebAppData",
        msg=bot_token.encode("utf-8"),
        digestmod=hashlib.sha256,
    ).digest()

    calculated_hash = hmac.new(
        key=secret_key,
        msg=data_check_string.encode("utf-8"),
        digestmod=hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(calculated_hash, received_hash):
        raise WebAppAuthError("Telegram initData imzosi noto'g'ri.")

    try:
        auth_date = int(data_dict.get("auth_date", "0"))
    except ValueError as exc:
        raise WebAppAuthError("auth_date noto'g'ri formatda.") from exc

    if max_age_seconds > 0 and (time.time() - auth_date) > max_age_seconds:
        raise WebAppAuthError("Sessiya muddati tugagan. Mini App'ni qayta oching.")

    user_raw = data_dict.get("user")
    if not user_raw:
        raise WebAppAuthError("Foydalanuvchi ma'lumoti topilmadi.")

    try:
        user_obj = json.loads(user_raw)
    except json.JSONDecodeError as exc:
        raise WebAppAuthError("Foydalanuvchi JSON ma'lumoti buzilgan.") from exc

    return {
        "user": user_obj,
        "auth_date": auth_date,
        "raw": data_dict,
    }


def authenticate_admin_request(
    init_data: str,
    bot_token: str,
    admin_ids: set[int],
    dev_token_header: str = "",
    configured_dev_token: str = "",
) -> VerifiedAdmin:
    """
    Authenticate an incoming Admin Mini App API request.
    Requires either:
      - Valid Telegram initData whose user.id is in admin_ids, OR
      - Explicit DEV_ADMIN_TOKEN match (only when configured in env for local preview).
    """
    if configured_dev_token and dev_token_header and hmac.compare_digest(
        dev_token_header, configured_dev_token
    ):
        first_admin_id = next(iter(admin_ids), 0)
        return VerifiedAdmin(
            user_id=first_admin_id,
            first_name="Local",
            last_name="Admin",
            username="dev_admin",
            auth_date=int(time.time()),
            is_dev_bypass=True,
        )

    if not admin_ids:
        raise WebAppAuthError(
            "ADMIN_IDS sozlanmagan. Northflank/env ichida ADMIN_IDS ga Telegram ID'ingizni kiriting."
        )

    verified = verify_telegram_init_data(init_data=init_data, bot_token=bot_token)
    user = verified["user"]
    user_id = int(user.get("id", 0))

    if user_id not in admin_ids:
        raise WebAppAuthError(f"Kirish rad etildi (ID: {user_id}). Siz admin emassiz.")

    return VerifiedAdmin(
        user_id=user_id,
        first_name=str(user.get("first_name") or ""),
        last_name=str(user.get("last_name") or ""),
        username=str(user.get("username") or ""),
        auth_date=int(verified["auth_date"]),
    )
