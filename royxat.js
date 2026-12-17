// Ro'yxatdan o'tish to'liq chatda: telefon, ism, lavozim, rasm, tekshirish. Bot har safar bitta savol beradi.
// Javoblar drafts jadvalida turadi: bot o'chib yonsa ham odam qolgan joyidan davom etadi.
const { InlineKeyboard, InputFile } = require('grammy');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const toza = (s, n = 60) => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, n);
const bosh1 = s => s && s[0].toUpperCase() + s.slice(1);
const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

module.exports = function royxat({ db, yuz, photos, bot, token, tgApi, org, admin, emp, menyu, tasdiqla, rahbarga }) {
  const QUR = { keyboard: [[{ text: 'Raqamni yuborish', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true }, YIG = { remove_keyboard: true };
  const yoz = (id, text, kb) => bot.api.sendMessage(id, text, { parse_mode: 'HTML', ...(kb ? { reply_markup: kb } : {}) }).catch(e => console.error("ro'yxat xabari:", e.message));
  const javob = id => JSON.parse(db.get('select data from drafts where tg_id=?', id)?.data || '{}');
  const saqla = (id, d) => db.run('insert into drafts values(?,?) on conflict(tg_id) do update set data=excluded.data', id, JSON.stringify(d));
  const tozala = id => db.run('delete from drafts where tg_id=?', id);
  const boryapti = id => !!db.get('select 1 from drafts where tg_id=?', id);

  // Odam hozir qaysi bosqichda
  function holat(id) {
    if (emp(id)) return { st: 'ok' };
    const v = db.get('select * from visitors where tg_id=?', id) || {}, a = db.get('select * from applications where tg_id=?', id), tel = v.phone?.slice(-9);
    const x = tel && db.get('select * from employees where tel9=?', tel);
    if (x && !x.active) return { st: 'yopiq' };
    if (x) { // rahbar oldindan kiritgan xodim: raqamni Telegram tasdiqlagan, rahbar kutilmaydi
      db.run('update employees set tg_id=? where id=?', id, x.id);
      db.audit(x.name, 'Telegramga ulandi');
      return { st: 'ok', ulandi: x.name };
    }
    if (a?.status === 'wait') return { st: 'kut' };
    const f = v.branch_id && db.get('select id,name from branches where id=?', v.branch_id), d = javob(id);
    if (!tel) return { st: 'tel', f, v };
    if (!f) return { st: 'begona' };
    if (a?.status === 'no' && !boryapti(id)) return { st: 'rad', sabab: a.reason };
    return { st: !d.name ? 'ism' : !d.position ? 'ish' : !d.photo ? 'rasm' : 'tekshir', f, v, d };
  }
  // Navbatdagi savol. xato = oldingi javob nega o'tmagani
  async function sora(id, xato = '') {
    const h = holat(id), x = xato ? xato + '\n\n' : '';
    if (h.st === 'ok') { tozala(id); await yoz(id, h.ulandi ? `Raqamingiz ro'yxatda bor. Xush kelibsiz, ${esc(h.ulandi)}.` : "Siz ro'yxatdan o'tgansiz.", YIG); return menyu(id); }
    if (h.st === 'yopiq') return yoz(id, "Hisobingiz yopilgan. Bu xato bo'lsa, rahbaringizga murojaat qiling.", YIG);
    if (h.st === 'kut') return yoz(id, "<b>Ma'lumotingiz rahbarda</b>\n\nRahbar tasdiqlagach, shu yerga xabar keladi. Hozir hech narsa qilish shart emas.", YIG);
    if (h.st === 'begona') return yoz(id, "Raqamingiz ro'yxatda yo'q.\nRahbaringizdan taklif havolasini so'rang va o'sha havola orqali kiring.", YIG);
    if (h.st === 'rad') return yoz(id, `<b>Ma'lumotingiz tasdiqlanmadi</b>\n${h.sabab ? 'Sababi: ' + esc(h.sabab) : "Ism-familiyangiz to'liq va rasmda yuzingiz aniq bo'lsin."}`, new InlineKeyboard().text("Qaytadan to'ldirish", 'reg:yangi'));
    if (h.st === 'tel') return yoz(id, `${x}${h.f ? `<b>${esc(`${org()}, ${h.f.name}`)}</b>\n\nXush kelibsiz. Ro'yxatdan o'tish uchun 4 ta savolga javob bering.\n\n<b>1/4. Telefon raqamingiz</b>` : `<b>${esc(org())}</b>\n\nXush kelibsiz. Bu bot faqat kompaniya xodimlari uchun.\n\n<b>Telefon raqamingizni tekshiramiz</b>`}\nPastdagi "Raqamni yuborish" tugmasini bosing.`, QUR);
    if (h.st === 'ism') return yoz(id, `${x}<b>2/4. Familiya va ismingiz</b>\nHujjatdagidek yozing. Masalan: Karimova Dilnoza`, YIG);
    if (h.st === 'ish') return yoz(id, `${x}<b>3/4. Qaysi ishda ishlaysiz?</b>\nMasalan: sotuvchi`);
    if (h.st === 'rasm') return yoz(id, `${x}<b>4/4. Yuzingizni suratga olib yuboring</b>\nYorug' joyda, ko'zoynak va niqobsiz. Keldim bosganingizda sizni shu rasmdan taniymiz.`);
    return bot.api.sendPhoto(id, new InputFile(path.join(photos, h.d.photo)), { caption: `${xato ? xato + '\n\n' : ''}Hammasi to'g'rimi?\n\n${h.d.name}\n+${h.v.phone}\nLavozim: ${h.d.position}\nFilial: ${h.f.name}`, reply_markup: new InlineKeyboard().text("To'g'ri, yuborish", 'reg:ok').row().text('Qaytadan yozish', 'reg:yangi') }).catch(e => console.error("ro'yxat rasmi:", e.message));
  }
  // Rasm Telegramdan olinadi, yuzi ko'rinishi tekshiriladi
  async function rasm(id, sizes) {
    const p = sizes.filter(x => x.width <= 1280 && x.height <= 1280).at(-1) || sizes[0], f = await bot.api.getFile(p.file_id);
    const r = await fetch(`${tgApi || 'https://api.telegram.org'}/file/bot${token}/${f.file_path}`); if (!r.ok) throw new Error('rasm ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf[0] !== 0xff || buf[1] !== 0xd8) return sora(id, 'Rasm yaroqsiz');
    const xato = await yuz.profil(buf); if (xato) return sora(id, xato);
    if (holat(id).st !== 'rasm') return;
    const n = `r${id}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.jpg`;
    await fs.promises.writeFile(path.join(photos, n), buf);
    saqla(id, { ...javob(id), photo: n });
    return sora(id);
  }
  // Odam yozgan xabar: savolga javob bo'lsa olinadi
  function xabar(ctx) {
    const id = ctx.from.id, m = ctx.message, h = holat(id), t = toza(m.text);
    if (h.st === 'ism' && t) {
      const s = t.split(' ').map(bosh1);
      if (s.length < 2 || s.some(w => !/^[\p{L}'’‘ʻʼ`.-]+$/u.test(w))) return sora(id, 'Familiya va ismni birga yozing.');
      saqla(id, { ...javob(id), name: s.join(' ') });
    } else if (h.st === 'ish' && t) {
      if (t.length < 2 || !/\p{L}/u.test(t)) return sora(id, 'Qaysi ishda ishlashingizni yozing');
      saqla(id, { ...javob(id), position: bosh1(t) });
    } else if (h.st === 'rasm') {
      if (!m.photo) return sora(id, m.document ? 'Fayl emas, oddiy rasm qilib yuboring.' : 'Endi rasm kerak.');
      rasm(id, m.photo).catch(e => { console.error("ro'yxat rasmi:", e.message); return sora(id, 'Rasm olinmadi, qayta yuboring.'); }); // kutilmaydi: boshqa odamlarning xabari to'xtab qolmasin
      return;
    }
    return sora(id);
  }
  function raqam(ctx) {
    const c = ctx.message.contact, id = ctx.from.id;
    if (c.user_id !== id) return sora(id, "Bu boshqa odamning raqami. O'z raqamingizni tugma orqali yuboring.");
    db.run('insert into visitors(tg_id,phone) values(?,?) on conflict(tg_id) do update set phone=excluded.phone', id, c.phone_number.replace(/\D/g, ''));
    return sora(id);
  }
  async function tugma(id, act) {
    const h = holat(id);
    if (act === 'yangi') { if (['rad', 'ism', 'ish', 'rasm', 'tekshir'].includes(h.st)) saqla(id, {}); return sora(id); }
    if (act !== 'ok' || h.st !== 'tekshir') return sora(id);
    db.run(`insert into applications(tg_id,at,name,phone,position,branch_id,photo,status) values(?,?,?,?,?,?,?,'wait')
      on conflict(tg_id) do update set at=excluded.at,name=excluded.name,phone=excluded.phone,position=excluded.position,branch_id=excluded.branch_id,photo=excluded.photo,ishlar='[]',status='wait',reason='',msgs='[]',tries=tries+1`,
    id, Date.now(), h.d.name, h.v.phone, h.d.position, h.f.id, h.d.photo);
    tozala(id);
    const a = admin(id); // rahbarning o'zi: tasdiq kutmaydi
    if (a && (!a.branch_id || a.branch_id === h.f.id)) { const x = await tasdiqla(a, id, db.get('select at from applications where tg_id=?', id).at); return x ? yoz(id, x) : undefined; }
    await sora(id);
    return rahbarga(id);
  }
  // Rahbar "O'zim ham xodimman" dedi: savollar shu yerda boshlanadi
  const boshla = id => { saqla(id, {}); return sora(id); };
  return { sora, xabar, raqam, tugma, boshla, boryapti, tozala };
};
