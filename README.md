# Social Block Guide Bot (5-Bot) + Yagona 5-Bot Admin Mini App

Bloklangan foydalanuvchidan **Instagram** va **Telegram** tarmoqlarida to'liq qutulish bo'yicha amaliy maslahat beruvchi Telegram bot + **barcha 5 ta botni yagona Telegram Mini App orqali boshqaruvchi Admin Panel** (`aiogram 3` + `asyncpg` + **Neon PostgreSQL** + **Northflank**).

## Imkoniyatlari

### 1. Foydalanuvchilar uchun (5-Bot)
- `/start` bosilganda 2 ta tugma chiqadi: **📸 Instagram** va **✈️ Telegram**.
- **Neon PostgreSQL (`block_users` jadvali)** — kim qachon `/start` bosgani va qaysi tugmani tanlagani avtomatik saqlanadi.

### 2. Adminlar uchun — Yagona Telegram Mini App (`/admin`)
- Faqat `ADMIN_IDS` ro'yxatidagi adminlargagina **`🛡 Admin Panel (5 Bot)`** tugmasi ko'rinadi.
- Har bir `/api/*` so'rov Telegram WebApp **`initData` HMAC-SHA256** imzosi bilan serverda tekshiriladi.
- **5 ta bot uchun tayyor shablon (`BOT1_*` .. `BOT5_*` yoki `bots.json`):**
  - **🔌 HTTP API Proxy & Jadval boshqaruvi:** boshqa botlarning HTTP API endpointlariga server orqali xavfsiz ulanadi (API kalitlar brauzerga chiqmaydi, CORS muammosi yo'q), JSON ro'yxatlarni avtomatik qidiriladigan jadval ko'rinishida chiqaradi va `GET / POST / PUT / PATCH / DELETE` so'rovlarini yubora oladi.
  - **🖥 Tashqi Admin Panel Linklari (`BOTx_ADMIN_URL`):** qolgan botlarning tayyor web admin panellarini Mini App ichida (yoki bir bosishda tashqi brauzerda) ochadi.
  - **🗄 Neon / PostgreSQL Jadval Menejeri:** 5-botning `block_users` jadvali (va boshqa botlarda `BOTx_DATABASE_URL` ulangan bo'lsa, ularning barcha jadvallari) bo'yicha qidiruv, saralash, tahrirlash, qo'shish, o'chirish va CSV eksport.
  - **🟢 Jonli holat (Health Check):** barcha 5 ta botning Online/Offline holati va ping vaqtini bir joyda tekshiradi.

## Northflank'da deploy qilish

1. Loyihani GitHub repository'ga yuklang.
2. Northflank'da **Combined Service** yarating va **Dockerfile** orqali build qiling.
3. **Networking / Ports:** `8080` portni **HTTP (Public)** qilib oching. Northflank sizga HTTPS manzil beradi, masalan: `https://p01--estocada--xxxx.code.run`
4. **Environment Variables** bo'limiga qo'shing:
   - `BOT_TOKEN` — `@BotFather` bergan 5-bot tokeni
   - `DATABASE_URL` — Neon PostgreSQL connection string
   - `ADMIN_IDS` — o'zingizning Telegram ID'ingiz (masalan `123456789`)
   - `MINI_APP_URL` — `https://<northflank-domeningiz>/admin`
   - `PORT` — `8080`
   - Qolgan 4 ta bot uchun `.env.example` dagi `BOT1_*` .. `BOT4_*` o'zgaruvchilarini to'ldiring (yoki `bots.json` yarating).
5. Botga `/admin` (yoki `/start`) yuboring va **`🛡 Admin Panel (5 Bot)`** tugmasini bosing!

## Lokal test qilish

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python bot.py
```

Agar lokal brauzerda (Telegram'siz) UI'ni ko'rmoqchi bo'lsangiz, `.env` ga vaqtincha `DEV_ADMIN_TOKEN=test123` qo'shing va brauzerda oching:
`http://localhost:8080/admin?dev_token=test123`
*(Production'da `DEV_ADMIN_TOKEN` ni hech qachon yoqmang!)*
