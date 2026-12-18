# Social Block Guide Bot (5-Bot) + Yagona Admin Mini App (Xon Mafia · GiftilOlishBot · DeulxDuelBot · 5-Bot)

Bloklangan odamdan **Instagram** va **Telegram** tarmoqlarida to'liq qutulish bo'yicha maslahat beruvchi 5-bot + **barcha botlarni bitta Telegram Mini App orqali boshqaradigan Yagona Admin Panel** (`aiogram 3` + `asyncpg` + **Neon PostgreSQL** + **Northflank**).

## Ulangan botlar va ularning maxsus Admin imkoniyatlari

| Slot | Bot | Maxsus Admin Panel imkoniyatlari (`📊 Boshqaruv`) | Neon Jadvallar (`🗄 Jadvallar`) |
| --- | --- | --- | --- |
| `bot1` | **🕵️ Xon Mafia** | Statistika (o'yinchilar, Coin/Olmos, klanlar, Stars), **Maintenance / 2x Event / Olmos Sell** tugmalari, o'yinchi qidirish + **± Coin / ± Olmos / Ban-Unban**, promokod yaratish/o'chirish, majburiy kanallar, **Broadcast** | Barcha 30 ta jadval (`users`, `bot_settings`, `promo_codes`, `clans`, `star_payments`, ...) |
| `bot2` | **🎁 GiftilOlishBot** | Statistika (userlar, balans, VIP, pending topup/buyurtmalar), **Maintenance** tugmasi, **Pending Topup'larni 1 bosishda tasdiqlash (+Balans)** / rad etish, **Pending Buyurtmalar** statusini yangilash, user qidirish + **± Balans / VIP / Bloklash**, promokod yaratish, **Broadcast** | Barcha 23 ta jadval (`users`, `topups`, `orders`, `settings`, `promocodes`, `prices`, `cards`, `blocked_users`, ...) |
| `bot3` | **⚔️ DeulxDuelBot** | Statistika (profillar, duellar, qal'alar, jamoalar, Stars), **World Bosslar**ni yakunlash, `bot_settings` qiymatlarini 1 bosishda tahrirlash, o'yinchi qidirish + **± Season Points / ± Streak Shields / Ban-Unban**, **Broadcast** | Barcha 19 ta jadval (`user_profiles`, `duel_history`, `user_castles`, `world_bosses`, `bot_settings`, `teams`, ...) |
| `bot4` | **🔥 4-Bot** | Zaxira slot (Neon DB, HTTP API Proxy yoki tashqi Admin Link) | Avtomatik aniqlanadi |
| `bot5` | **🛡 Block Guide Bot** | `block_users` statistikasi (jami, 24 soat faol/yangi, Instagram vs Telegram), userlar qidiruvi, **Broadcast** | `block_users` (+ CSV eksport) |

## Northflank'da ishga tushirish

1. Loyihani GitHub repository'ga yuklang.
2. Northflank'da **Combined Service** yarating va **Dockerfile** orqali build qiling.
3. **Networking / Ports:** `8080` portni **HTTP (Public)** qilib oching va HTTPS domenni oling (masalan `https://p01--estocada--xxxx.code.run`).
4. **Environment Variables** bo'limiga quyidagilarni kiriting (to'liq namuna `.env.example` da):
   - `BOT_TOKEN` — 5-bot tokeni
   - `DATABASE_URL` — 5-botning Neon PostgreSQL linki
   - `ADMIN_IDS` — o'zingizning Telegram ID'ingiz
   - `MINI_APP_URL` — `https://<northflank-domeningiz>/admin`
   - `PORT` — `8080`
   - **Xon Mafia:** `BOT1_DATABASE_URL` (+ ixtiyoriy `BOT1_TOKEN`, `BOT1_HEALTH_URL`)
   - **GiftilOlishBot:** `BOT2_DATABASE_URL` (+ ixtiyoriy `BOT2_TOKEN`, `BOT2_HEALTH_URL`)
   - **DeulxDuelBot:** `BOT3_DATABASE_URL` (+ ixtiyoriy `BOT3_TOKEN`, `BOT3_HEALTH_URL`)
   *(Agar biror bot 5-bot bilan aynan bitta Neon bazada bo'lsa, `BOTx_USE_MAIN_DB=true` qo'yishingiz kifoya.)*
5. Botga `/admin` (yoki `/start`) yuboring va **`🛡 Admin Panel (5 Bot)`** tugmasini bosing!

## Xavfsizlik
- Oddiy foydalanuvchilar `/start` da faqat **📸 Instagram** va **✈️ Telegram** tugmalarini ko'radi.
- Barcha `/api/*` endpointlar Telegram WebApp **`initData` HMAC-SHA256** imzosi bilan tekshiriladi va faqat `ADMIN_IDS` ga ruxsat beradi.
- Barcha `DATABASE_URL` va `BOTx_TOKEN` kalitlari faqat serverda saqlanadi, Mini App brauzeriga hech qachon chiqmaydi.
