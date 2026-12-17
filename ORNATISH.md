# Xodim+ ni serverga o'rnatish

Serverni boshqaradigan odam uchun. Dastur bitta kompaniyaga xizmat qiladi.

## Kerak bo'ladi
- Linux server (Ubuntu 22.04 yoki yangiroq), Docker va Docker Compose o'rnatilgan. 2 GB xotira yetadi.
- Disk: 800 xodim kuniga 2 ta rasm yuborsa, 60 kunlik rasmlar taxminan 5–10 GB. 30 GB bo'sh joy tavsiya etiladi.
- Domen (masalan `davomat.kompaniya.uz`), A yozuvi shu serverga qaragan. 80 va 443 portlar ochiq va bo'sh.
- Kompaniya nomiga ochilgan Telegram bot tokeni (@BotFather → /newbot). Token parol kabi: chatga yozmang, hech kimga bermang.

## O'rnatish
1. Papkani serverga ko'chiring va ichiga kiring.
2. `.env` faylini yarating:
   ```
   BOT_TOKEN=BotFather bergan token
   DOMAIN=davomat.kompaniya.uz
   ```
3. `chmod 600 .env && docker compose up -d --build`
4. `docker compose logs xodim` ni oching. U yerda **birinchi rahbar havolasi** bor: bir marta va 24 soat ishlaydi. Uni faqat kompaniya rahbariga bering.
5. Rahbar havolani bosadi, botda "Panelni ochish" ni tanlaydi va kompaniya nomi, filial, ish vaqtini kiritadi.

80/443 portlarda boshqa sayt (nginx) tursa: compose fayldan `caddy` bo'limini olib tashlang, `xodim` ga `ports: ["127.0.0.1:8080:8080"]` qo'shing va nginx'dan shu manzilga HTTPS bilan yo'naltiring (`client_max_body_size 5m`).

## Xodimlarni qo'shish (ko'p bo'lsa)
Asosiy yo'l: Panel → Xodimlar → Xodim qo'shish → "Xodimning o'zi botda ro'yxatdan o'tadi". Havolani yuborasiz, xodim ismi, rasmi va ishini yozadi, rahbar tasdiqlaydi. Botda qila olmaganlarni shu oynadan rahbar o'zi kiritadi.

Ko'p xodim bo'lsa: "Ko'p xodimni Excel'dan ko'chiraman". Excel'dan ism, telefon, lavozim ustunlarini nusxalab joylang. Bu xodimlar botga o'z raqami bilan kirganda tasdiqsiz ulanadi. Taklif havolasi bilan kirganlarning har birini rahbar tasdiqlaydi.

## Yangilash
Yangi fayllarni ustiga ko'chiring va `docker compose up -d --build`. Ma'lumot saqlanib qoladi.
`docker compose down -v` ni **ishlatmang**: `-v` bazani o'chiradi.

## Zaxira nusxa
Xodim hujjatlari (pasport, shartnoma) `data/docs`, rasmlar `data/photos` ichida turadi. Ular kechki nusxaga KIRMAYDI, shu ikki papkani ham alohida nusxalang.

Har kecha 03:00 da baza nusxasi `data/zaxira` ga yoziladi, oxirgi 14 tasi turadi. U shu serverning o'zida, shuning uchun haftada bir marta boshqa joyga ham oling:
```
docker compose cp xodim:/app/data/zaxira ./zaxira
```
Tiklash (`SANA` o'rniga kerakli kun):
```
docker compose stop xodim
docker compose run --rm xodim sh -c "rm -f data/xodim.db-wal data/xodim.db-shm && cp data/zaxira/xodim-SANA.db data/xodim.db"
docker compose start xodim
```

## Bilib qo'ying
- Bitta bot tokeni bilan faqat bitta nusxa ishlasin, aks holda ikkalasi ham xabarlarni yo'qotadi.
- 60 kundan eski Keldim/Ketdim rasmlari o'chadi (`.env` da `PHOTO_DAYS`, 0 = o'chmasin). Davomat vaqtlari hech qachon o'chmaydi.
- Yuz tekshiruvi shu serverning o'zida ishlaydi (`model/` papkasi), rasmlar tashqariga yuborilmaydi. Bitta tekshiruv ~0,07 soniya. Ko'p yadroli serverda `.env` ga `YUZ_OQIM=4` yozib tezlatish mumkin (har oqim ~200 MB xotira oladi). O'chirish: Panel → Umumiy sozlamalar → Yuzni tekshirish.
- Yuz tekshiruvi telefondan ko'rsatilgan boshqa odamning rasmini tirik odamdan ajratmaydi. Shubhali belgini rahbar panelda rasmidan ko'radi.
- Yuz ma'lumoti shaxsiy ma'lumot. Xodimlardan yozma rozilik olish kerakligini kompaniya yuristidan so'rang.
