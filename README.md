# Social Block Guide Bot (Instagram & Telegram)

Bloklangan foydalanuvchidan **Instagram** va **Telegram** tarmoqlarida to'liq qutulish bo'yicha amaliy maslahat beruvchi Telegram bot (`aiogram 3` + `asyncpg` + **Neon PostgreSQL** + **Northflank**).

## Imkoniyatlari

- `/start` bosilganda 2 ta tugma chiqadi: **📸 Instagram** va **✈️ Telegram**
- **Instagram** — qurilmadagi barcha mavjud va yangi ochiladigan akkauntlarni avtomatik bloklash funksiyasi hamda qo'shimcha maxfiylik qadamlari
- **Telegram** — bloklash, ikki tomonlama o'chirish, `@username` almashtirish, umumiy/ommaviy guruhlardagi izlarni yo'q qilish va maxfiylik sozlamalari
- **Neon PostgreSQL (`block_users` jadvali)** — bot ishga tushishi bilan `block_users` jadvali avtomatik yaratiladi va kim qachon `/start` bosgani saqlanib boradi:
  - `telegram_id`, `username`, `first_name`, `last_name`, `full_name`, `language_code`
  - `first_started_at` (birinchi marta `/start` bosgan vaqti)
  - `last_started_at` (oxirgi marta `/start` bosgan vaqti)
  - `start_count` (necha marta `/start` bosgani)
  - `last_choice` (oxirgi tanlagan tugmasi: `instagram` yoki `telegram`)

## Lokal ishga tushirish

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# .env ichiga BOT_TOKEN va DATABASE_URL kiriting
python bot.py
```

## Northflank'da deploy qilish

1. Loyihani GitHub repository'ga yuklang.
2. Northflank'da **New Service** (Combined Service) yarating va repository'ni ulang.
3. **Build options**: `Dockerfile` ni tanlang.
4. **Environment variables** bo'limiga quyidagilarni qo'shing:
   - `BOT_TOKEN` — `@BotFather` bergan token
   - `DATABASE_URL` — Neon Console'dan olingan PostgreSQL connection string
   - `PORT` — `8080`
5. **Networking / Ports**: `8080` portni (HTTP) ulang (yoki Health Check path sifatida `/health` ko'rsating).
6. Deploy tugagach, Neon Console → **Tables → `block_users`** bo'limida kim qachon `/start` bosgani avtomatik ko'rinib turadi.
