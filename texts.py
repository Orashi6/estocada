from __future__ import annotations

import html


def welcome_text(first_name: str) -> str:
    safe_name = html.escape(first_name or "Do'stim")
    return (
        f"👋 <b>Assalomu alaykum, {safe_name}!</b>\n\n"
        "Ushbu bot sizga ijtimoiy tarmoqlarda <b>bloklagan odamingizdan to'liq qutulish</b> "
        "va u sizni boshqa akkauntlardan ham qayta topa olmasligi uchun eng samarali "
        "amaliy maslahatlarni beradi.\n\n"
        "👇 <b>Qaysi platforma bo'yicha maslahat kerak?</b>"
    )


INSTAGRAM_GUIDE_TEXT = (
    "📸 <b>Instagram'da bloklangan odamdan to'liq qutulish yo'llari</b>\n\n"
    "1️⃣ <b>Instagram'ning avtomatik bloklash funksiyasidan foydalaning</b> <i>(eng muhim qadam)</i>\n"
    "Foydalanuvchini bloklayotganda oddiy blokni emas, albatta:\n"
    "<code>\"Ushbu akkaunt va u yaratishi mumkin bo'lgan boshqa akkauntlarni bloklash\"</code>\n"
    "<i>(Block [username] and any other accounts they may have or create)</i> "
    "bandini tanlang.\n"
    "➡️ <b>Natija:</b> o'sha odamning <b>qurilmasidagi barcha mavjud akkauntlari</b> "
    "hamda kelajakda <b>yangi ochadigan barcha akkauntlari</b> ham avtomatik ravishda blok oladi.\n\n"
    "2️⃣ <b>Akkauntni yopiq (Private) rejimga o'tkazing</b>\n"
    "<code>Settings → Account privacy → Private account</code> ni yoqing. "
    "Shunda u boshqa birovning telefoni yoki do'stlari akkauntidan kirib "
    "post va story'laringizni ko'ra olmaydi.\n\n"
    "3️⃣ <b>@username va profil ma'lumotlarini yangilang</b>\n"
    "Agar u boshqa qurilmadan qidirishidan xavotirlansangiz, <code>@username</code>, "
    "profil nomi va bio'dagi shaxsiy belgilarni o'zgartiring.\n\n"
    "4️⃣ <b>Shubhali obunachilar, teglar va xabarlarni cheklang</b>\n"
    "• Umumiy tanishlar yoki begona akkauntlarni obunachilar ro'yxatidan olib tashlang "
    "(<i>Remove follower</i>).\n"
    "• <code>Tags and mentions</code> va <code>Messages</code> sozlamalarini faqat "
    "siz kuzatadigan odamlar uchun ochiq qoldiring.\n\n"
    "5️⃣ <b>Kontaktlarni sinxronlashni o'chiring</b>\n"
    "<code>Accounts Center → Your information and permissions → Upload contacts</code> "
    "bo'limidan kontakt sinxronlashni o'chirib qo'ying — shunda telefon raqamingiz "
    "orqali sizning akkauntingiz tavsiya qilinmaydi.\n\n"
    "✅ <i>Ushbu 5 qadamni bajarsangiz, u Instagram'da sizni qayta topishi deyarli imkonsiz bo'ladi.</i>"
)


TELEGRAM_GUIDE_TEXT = (
    "✈️ <b>Telegram'da bloklangan odamdan to'liq qutulish yo'llari</b>\n\n"
    "Telegram'da oddiy bloklashning o'zi yetarli emas — boshqa akkaunt ochib "
    "qayta topmasligi uchun quyidagi ketma-ketlikni bajaring:\n\n"
    "1️⃣ <b>Bloklang va chatni ikkala tomon uchun o'chiring</b>\n"
    "• Avval foydalanuvchini <b>Bloklang (Block User)</b>.\n"
    "• Keyin yozishmani <b>\"Ikkala tomon uchun ham o'chirish\"</b> "
    "(<i>Also delete for [ism]</i>) belgisini qo'yib o'chiring — "
    "shunda uning chatlar ro'yxatida sizning profilingiz va yozishma izi qolmaydi.\n\n"
    "2️⃣ <b>@username ni almashtiring (yoki olib tashlang)</b>\n"
    "Bloklagandan so'ng darhol <code>@username</code> ni butunlay yangisiga almashtiring "
    "yoki vaqtincha olib tashlang. Aks holda u yangi akkaunt ochib eski "
    "<code>@username</code> orqali sizni bir zumda topib oladi.\n\n"
    "3️⃣ <b>Umumiy va ommaviy guruhlardagi izlarni yo'q qiling</b>\n"
    "• U bilan <b>umumiy guruhlaringiz</b> (<i>Groups in common</i>) bo'lsa, "
    "ulardan chiqib keting va u yerda qoldirgan xabarlaringizni o'chiring.\n"
    "• Ommaviy guruhlar hamda kanallar izohlarida (kommentariyalarda) yozgan "
    "xabarlaringiz orqali profilingizga o'tish mumkin — ularni ham tozalang.\n\n"
    "4️⃣ <b>Maxfiylik (Privacy and Security) sozlamalarini kuchaytiring</b>\n"
    "<code>Settings → Privacy and Security</code> bo'limida:\n"
    "• <b>Phone Number (Telefon raqami):</b> <code>Nobody</code> (Hech kim) va "
    "<i>\"Meni raqamim orqali kim topa oladi?\"</i> → <code>My Contacts</code>.\n"
    "• <b>Forwarded Messages (Uzatilgan xabarlar):</b> <code>Nobody</code> — "
    "aks holda eski xabarlaringiz uzatilganda profilingizga havola saqlanib qoladi!\n"
    "• <b>Profile Photos / Last Seen / Calls / Groups:</b> "
    "<code>My Contacts</code> yoki <code>Nobody</code> qilib qo'ying.\n\n"
    "5️⃣ <b>Kontaktlardan o'chirib tashlang</b>\n"
    "O'sha odamning raqamini ham Telegram'dan, ham telefoningiz kontaktlaridan o'chiring. "
    "So'ng <code>Privacy and Security → Delete Synced Contacts</code> tugmasini bosing.\n\n"
    "✅ <i>Shundan keyin u sizni boshqa raqam yoki yangi akkaunt orqali ham topa olmaydi.</i>"
)


UNKNOWN_MESSAGE_TEXT = (
    "👇 Iltimos, quyidagi tugmalardan birini tanlang yoki /start buyrug'ini yuboring."
)
