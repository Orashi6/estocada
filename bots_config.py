from __future__ import annotations

import json
import logging
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

logger = logging.getLogger(__name__)


@dataclass
class EndpointSpec:
    label: str
    path: str
    method: str = "GET"
    description: str = ""

    def to_dict(self) -> dict[str, str]:
        return {
            "label": self.label,
            "path": self.path,
            "method": self.method.upper(),
            "description": self.description,
        }


@dataclass
class ManagedBot:
    id: str
    slot: int
    name: str
    icon: str = "🤖"
    description: str = ""
    admin_url: str = ""
    api_url: str = ""
    api_key: str = ""
    api_auth_header: str = "Authorization"
    api_auth_prefix: str = "Bearer"
    health_url: str = ""
    database_url: str = ""
    use_main_db: bool = False
    tables: list[str] = field(default_factory=list)
    endpoints: list[EndpointSpec] = field(default_factory=list)

    @property
    def has_db(self) -> bool:
        return bool(self.use_main_db or self.database_url)

    @property
    def has_api(self) -> bool:
        return bool(self.api_url)

    @property
    def has_admin_url(self) -> bool:
        return bool(self.admin_url)

    @property
    def is_configured(self) -> bool:
        return self.has_db or self.has_api or self.has_admin_url

    def to_public_dict(self) -> dict[str, Any]:
        """Serialize bot metadata without exposing secret tokens or DB passwords."""
        return {
            "id": self.id,
            "slot": self.slot,
            "name": self.name,
            "icon": self.icon,
            "description": self.description,
            "admin_url": self.admin_url,
            "api_url": self.api_url,
            "has_api_key": bool(self.api_key),
            "has_db": self.has_db,
            "use_main_db": self.use_main_db,
            "has_api": self.has_api,
            "has_admin_url": self.has_admin_url,
            "has_health_url": bool(self.health_url or self.api_url or self.admin_url or self.has_db),
            "is_configured": self.is_configured,
            "tables": self.tables,
            "endpoints": [ep.to_dict() for ep in self.endpoints],
            "env_prefix": f"BOT{self.slot}_",
        }


def parse_admin_ids(raw: str) -> set[int]:
    result: set[int] = set()
    for part in raw.split(","):
        cleaned = part.strip()
        if not cleaned:
            continue
        try:
            result.add(int(cleaned))
        except ValueError:
            logger.warning("Ignoring invalid ADMIN_IDS entry: %r", cleaned)
    return result


def _parse_csv_list(raw: str) -> list[str]:
    return [item.strip() for item in raw.split(",") if item.strip()]


def _parse_endpoints_env(raw: str) -> list[EndpointSpec]:
    """
    Parse endpoints from env string.
    Supports either:
      1) JSON array: [{"label": "Users", "path": "/api/users", "method": "GET"}]
      2) Shorthand CSV: "Users:/api/users,Orders:/api/orders,Stats:/api/stats"
         or "POST:Broadcast:/api/broadcast"
    """
    text = raw.strip()
    if not text:
        return []

    if text.startswith("["):
        try:
            items = json.loads(text)
            specs: list[EndpointSpec] = []
            for item in items:
                if not isinstance(item, dict) or not item.get("path"):
                    continue
                specs.append(
                    EndpointSpec(
                        label=str(item.get("label") or item["path"]),
                        path=str(item["path"]),
                        method=str(item.get("method") or "GET").upper(),
                        description=str(item.get("description") or ""),
                    )
                )
            return specs
        except json.JSONDecodeError:
            logger.warning("Invalid JSON in BOT*_ENDPOINTS: %s", text[:100])
            return []

    specs = []
    for entry in text.split(","):
        entry = entry.strip()
        if not entry:
            continue
        parts = entry.split(":")
        if len(parts) == 1:
            path = parts[0].strip()
            specs.append(EndpointSpec(label=path.strip("/") or "Root", path=path))
        elif len(parts) == 2:
            label, path = parts[0].strip(), parts[1].strip()
            specs.append(EndpointSpec(label=label, path=path))
        else:
            method, label = parts[0].strip().upper(), parts[1].strip()
            path = ":".join(parts[2:]).strip()
            specs.append(EndpointSpec(label=label, path=path, method=method))
    return specs


def _default_endpoints_if_api(api_url: str, existing: list[EndpointSpec]) -> list[EndpointSpec]:
    if existing or not api_url:
        return existing
    return [
        EndpointSpec(label="Statistika", path="/api/stats", method="GET"),
        EndpointSpec(label="Foydalanuvchilar", path="/api/users", method="GET"),
        EndpointSpec(label="Jadvallar", path="/api/tables", method="GET"),
    ]


def _load_json_overrides() -> dict[str, dict[str, Any]]:
    raw_json = os.getenv("BOTS_CONFIG_JSON", "").strip()
    data: Any = None

    if raw_json:
        try:
            data = json.loads(raw_json)
        except json.JSONDecodeError:
            logger.exception("Failed to parse BOTS_CONFIG_JSON environment variable.")
    else:
        config_path = Path(os.getenv("BOTS_CONFIG_FILE", "bots.json"))
        if config_path.is_file():
            try:
                data = json.loads(config_path.read_text(encoding="utf-8"))
                logger.info("Loaded bot overrides from %s", config_path)
            except Exception:
                logger.exception("Failed to read %s", config_path)

    overrides: dict[str, dict[str, Any]] = {}
    if isinstance(data, list):
        for item in data:
            if isinstance(item, dict) and item.get("id"):
                overrides[str(item["id"])] = item
    elif isinstance(data, dict):
        bots_list = data.get("bots")
        if isinstance(bots_list, list):
            for item in bots_list:
                if isinstance(item, dict) and item.get("id"):
                    overrides[str(item["id"])] = item
    return overrides


DEFAULT_SLOT_META: dict[int, tuple[str, str, str]] = {
    1: ("1-Bot", "⚡", "1-bot admin paneli va API ma'lumotlari"),
    2: ("2-Bot", "🚀", "2-bot admin paneli va API ma'lumotlari"),
    3: ("3-Bot", "💎", "3-bot admin paneli va API ma'lumotlari"),
    4: ("4-Bot", "🔥", "4-bot admin paneli va API ma'lumotlari"),
    5: (
        "Block Guide Bot (5-Bot)",
        "🛡",
        "Instagram & Telegram blok maslahat boti (Neon block_users)",
    ),
}


def load_managed_bots() -> list[ManagedBot]:
    """
    Build the 5-bot registry from environment variables (BOT1_* .. BOT5_*)
    with optional overrides/additions from bots.json or BOTS_CONFIG_JSON.
    """
    overrides = _load_json_overrides()
    bots: list[ManagedBot] = []
    seen_ids: set[str] = set()

    for slot in range(1, 6):
        bot_id = f"bot{slot}"
        prefix = f"BOT{slot}_"
        ov = overrides.get(bot_id, {})

        default_name, default_icon, default_desc = DEFAULT_SLOT_META[slot]

        name = os.getenv(f"{prefix}NAME", "").strip() or str(ov.get("name") or default_name)
        icon = os.getenv(f"{prefix}ICON", "").strip() or str(ov.get("icon") or default_icon)
        description = (
            os.getenv(f"{prefix}DESCRIPTION", "").strip()
            or str(ov.get("description") or default_desc)
        )
        admin_url = (
            os.getenv(f"{prefix}ADMIN_URL", "").strip()
            or str(ov.get("admin_url") or "")
        ).rstrip("/")
        api_url = (
            os.getenv(f"{prefix}API_URL", "").strip()
            or str(ov.get("api_url") or "")
        ).rstrip("/")
        api_key = os.getenv(f"{prefix}API_KEY", "").strip() or str(ov.get("api_key") or "")
        api_auth_header = (
            os.getenv(f"{prefix}API_AUTH_HEADER", "").strip()
            or str(ov.get("api_auth_header") or "Authorization")
        )
        api_auth_prefix = (
            os.getenv(f"{prefix}API_AUTH_PREFIX", "").strip()
            if os.getenv(f"{prefix}API_AUTH_PREFIX") is not None
            else str(ov.get("api_auth_prefix", "Bearer"))
        )
        health_url = (
            os.getenv(f"{prefix}HEALTH_URL", "").strip()
            or str(ov.get("health_url") or "")
        )
        database_url = (
            os.getenv(f"{prefix}DATABASE_URL", "").strip()
            or str(ov.get("database_url") or "")
        )
        use_main_db = slot == 5 or bool(ov.get("use_main_db", False))

        tables_env = os.getenv(f"{prefix}TABLES", "").strip()
        if tables_env:
            tables = _parse_csv_list(tables_env)
        elif isinstance(ov.get("tables"), list):
            tables = [str(t).strip() for t in ov["tables"] if str(t).strip()]
        else:
            tables = []

        endpoints_env = os.getenv(f"{prefix}ENDPOINTS", "").strip()
        if endpoints_env:
            endpoints = _parse_endpoints_env(endpoints_env)
        elif isinstance(ov.get("endpoints"), list):
            endpoints = [
                EndpointSpec(
                    label=str(ep.get("label") or ep.get("path", "")),
                    path=str(ep.get("path", "")),
                    method=str(ep.get("method") or "GET").upper(),
                    description=str(ep.get("description") or ""),
                )
                for ep in ov["endpoints"]
                if isinstance(ep, dict) and ep.get("path")
            ]
        else:
            endpoints = []

        endpoints = _default_endpoints_if_api(api_url, endpoints)

        bots.append(
            ManagedBot(
                id=bot_id,
                slot=slot,
                name=name,
                icon=icon,
                description=description,
                admin_url=admin_url,
                api_url=api_url,
                api_key=api_key,
                api_auth_header=api_auth_header,
                api_auth_prefix=api_auth_prefix,
                health_url=health_url,
                database_url=database_url,
                use_main_db=use_main_db,
                tables=tables,
                endpoints=endpoints,
            )
        )
        seen_ids.add(bot_id)

    # Support extra bots defined only in bots.json / BOTS_CONFIG_JSON
    next_slot = 6
    for extra_id, ov in overrides.items():
        if extra_id in seen_ids:
            continue
        api_url = str(ov.get("api_url") or "").rstrip("/")
        endpoints = [
            EndpointSpec(
                label=str(ep.get("label") or ep.get("path", "")),
                path=str(ep.get("path", "")),
                method=str(ep.get("method") or "GET").upper(),
                description=str(ep.get("description") or ""),
            )
            for ep in (ov.get("endpoints") or [])
            if isinstance(ep, dict) and ep.get("path")
        ]
        bots.append(
            ManagedBot(
                id=extra_id,
                slot=next_slot,
                name=str(ov.get("name") or extra_id),
                icon=str(ov.get("icon") or "🤖"),
                description=str(ov.get("description") or ""),
                admin_url=str(ov.get("admin_url") or "").rstrip("/"),
                api_url=api_url,
                api_key=str(ov.get("api_key") or ""),
                api_auth_header=str(ov.get("api_auth_header") or "Authorization"),
                api_auth_prefix=str(ov.get("api_auth_prefix", "Bearer")),
                health_url=str(ov.get("health_url") or ""),
                database_url=str(ov.get("database_url") or ""),
                use_main_db=bool(ov.get("use_main_db", False)),
                tables=[str(t) for t in (ov.get("tables") or [])],
                endpoints=_default_endpoints_if_api(api_url, endpoints),
            )
        )
        next_slot += 1

    return bots
