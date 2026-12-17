// Telegram chat: kirish, taklif havolalari, tasdiqlash tugmalari, eslatmalar, ertalabki hisobot.
const { Bot, InlineKeyboard, InputFile } = require('grammy');
const crypto = require('crypto');
const path = require('path');
const H = require('./hisob');
const { tr } = require('./til');
const makeGrafik = require('./grafik');
const makeRoyxat = require('./royxat');

module.exports = function makeBot({ yuz, db, token, photos, appUrl, tgApi }) {
  const bot = new Bot(token, tgApi ? { client: { apiRoot: tgApi } } : undefined);
  // Telegram "sekinroq" desa (429), aytilgan vaqtcha kutib qayta yuboriladi: ko'p xodimga eslatma yo'qolmaydi.
  bot.api.config.use(async (prev, method, payload, signal) => {
    for (let i = 0; ; i++) {
      const r = await prev(method, payload, signal);
      if (r.ok || r.error_code !== 429 || i >= 4) return r;
      await new Promise(ok => setTimeout(ok, (r.parameters?.retry_after || 1) * 1000));
    }
  });
  // Til: har kim o'zi tanlaydi. Hamma xabar shu yerda, yuborilishidan oldin o'sha odamning tiliga o'giriladi
  const til = id => db.get('select til from langs where tg_id=?', +id)?.til || '';
  const tilQoy = (id, t) => db.run('insert into langs values(?,?) on conflict(tg_id) do update set til=excluded.til', id, t === 'ru' ? 'ru' : 'uz');
  bot.api.config.use((prev, method, p, signal) => {
    if (!p?.chat_id) return prev(method, p, signal);
    const l = til(p.chat_id), q = { ...p }, f = x => tr(x, l), web = x => (x.web_app ? { ...x, text: f(x.text), web_app: { url: x.web_app.url + (x.web_app.url.includes('?') ? '&' : '?') + 'til=' + (l || 'uz') } } : { ...x, text: f(x.text) });
    if (q.text) q.text = tr(q.text, l, q.parse_mode === 'HTML');
    if (q.caption) q.caption = f(q.caption);
    if (q.reply_markup?.inline_keyboard) q.reply_markup = { inline_keyboard: q.reply_markup.inline_keyboard.map(r => r.map(web)) };
    if (q.reply_markup?.keyboard) q.reply_markup = { ...q.reply_markup, keyboard: q.reply_markup.keyboard.map(r => r.map(x => ({ ...x, text: f(x.text) }))) };
    if (q.menu_button?.text) q.menu_button = web(q.menu_button);
    return prev(method, q, signal);
  });
  const grafik = makeGrafik({ db });
  const app = (text, p = '/') => new InlineKeyboard().webApp(text, appUrl() + p);
  const log = t => e => console.error(t + ':', e.message);
  const org = () => db.conf('org') || 'Xodim+';
  const admin = id => db.get('select * from admins where tg_id=?', id);
  const emp = id => db.get('select * from employees where tg_id=? and active=1', id), ishlar = code => db.all('select * from employees where code=? and active=1 order by ext, id', code);
  const adminsOf = b => db.all('select * from admins where branch_id is null or branch_id=?', b);
  const say = (id, text, kb) => bot.api.sendMessage(id, text, kb ? { reply_markup: kb } : undefined).catch(log('xabar'));
  const token1 = (kind, data, ms) => {
    const code = crypto.randomBytes(16).toString('hex');
    db.run('delete from tokens where exp<?', Date.now());
    db.run('insert into tokens values(?,?,?,?)', code, kind, JSON.stringify(data), Date.now() + ms);
    return code;
  };
  const useToken = (kind, code) => {
    const t = db.get('delete from tokens where code=? and kind=? returning *', String(code), kind);
    return t && t.exp > Date.now() ? JSON.parse(t.data) : null;
  };

  async function menu(id) {
    const a = admin(id), e = emp(id);
    const button = a ? { type: 'web_app', text: 'Panel', web_app: { url: appUrl() + '/panel' } } : e ? { type: 'web_app', text: 'Ilova', web_app: { url: appUrl() + '/' } } : { type: 'default' };
    await bot.api.setChatMenuButton({ chat_id: id, menu_button: button }).catch(log('menyu'));
  }

  /* ---- Chat: odam nima yozsa ham, hozir nima qilishi kerakligini aytadigan bitta xabar chiqadi ---- */
  const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])), b = t => `<b>${esc(t)}</b>`;
  const taklifUrl = x => `https://t.me/${bot.isInited() ? bot.botInfo.username : ''}?start=f-${x.code}`;
  const QADAM = '1. Pastdagi tugmani bosing\n2. Yuzingizni suratga oling\n3. Tayyor, vaqt yozildi';
  function xabar(id) {
    const a = admin(id), e = emp(id);
    if (a && !db.conf('org')) return { text: `${b('Xodim+ ga xush kelibsiz')}\n\nXodimlar ishga kelgani va ketganini shu botda belgilaydi, siz esa kim kelgan, kim kechikkanini ko'rasiz.\n\nSiz rahbarsiz. Avval kompaniyangizni yozing: nomi, ish joyi va ish vaqti. Bir daqiqa oladi.`, kb: app('Kompaniyani yozish', '/panel') };
    if (a) {
      const br = a.branch_id ? ' and branch_id=' + a.branch_id : '', n = db.get('select count(distinct code) n from employees where active=1' + br).n, kb = app('Panelni ochish', '/panel');
      kb.row().text("Xodim qo'shish", 'tak').text('Kompyuterda ochish', 'web');
      if (e) kb.row().webApp('Keldim / Ketdim', appUrl() + '/'); else kb.row().text("O'zim ham xodimman", 'men');
      if (!n) return { text: `${b(org() + ' tayyor')}\n\nEndi xodimlarni qo'shing. "Xodim qo'shish" ni bossangiz, tayyor xabar chiqadi, uni xodimlar guruhiga yuborasiz.\n\nO'zingiz ham "Keldim" bosmoqchi bo'lsangiz, "O'zim ham xodimman" ni bosing.`, kb };
      const r = dayRows(H.dayOf(Date.now()), a.branch_id).filter(x => x.e.active && (x.s.in || (x.s.start && !['none', 'leave'].includes(x.s.st)))), odam = l => new Set(l.map(x => x.e.code)).size, keldi = r.filter(x => x.s.in), kech = r.filter(x => x.s.late), no = r.filter(x => x.s.st === 'no');
      const q = a.branch_id ? ' and e.branch_id=' + a.branch_id : '', kut = db.get("select count(*) n from applications e where e.status='wait'" + q).n + db.get("select count(*) n from requests r join employees e on e.id=r.emp_id where r.status='wait'" + q).n + db.get("select count(*) n from checks c join marks m on m.id=c.mark_id and m.photo=c.photo join employees e on e.id=c.emp_id where c.status='wait'" + q).n;
      return { text: `${b(org())}\n\n${r.length ? `Bugun ${odam(r)} xodimdan ${odam(keldi)} nafari keldi.${kech.length ? ` Kechikdi: ${odam(kech)}.` : ''}${no.length ? ` Kelmadi: ${odam(no)}.` : ''}` : `Bugun hech kimning ish kuni emas. Ro'yxatda ${n} xodim bor.`}\n${kut ? `\nSizdan ${kut} ta javob kutilmoqda, panelda "So'rovlar" ni oching.` : ''}`.trim(), kb };
    }
    if (e) {
      const x = rangeRows(H.dayOf(Date.now()), H.dayOf(Date.now()), { emp: e.id })[0].rows[0]?.s, l = x?.in ? (x.open ? `Bugun ${x.in} da keldingiz. Ketayotganda ham tugmani bosing.` : `Bugun ${x.in} da keldingiz, ${x.out} da ketdingiz.`) : x?.start && x.st !== 'leave' ? `Bugun ish vaqtingiz ${x.start} – ${x.end}.` : 'Bugun dam olish kuningiz.';
      return { text: `${b(e.name)}\n${l}\n\nIshga kelganda va ketganda:\n${QADAM}`, kb: app('Keldim / Ketdim') };
    }
  }
  // Chatda faqat oxirgi menyu turadi: eskisining tugmasi ishlamay qolgan bo'lishi mumkin
  const TILLAR = () => new InlineKeyboard().text("O'zbekcha", 'til:uz').text('Русский', 'til:ru');
  async function bosh(id) {
    const t = til(id), k = 'menyu' + id, eski = +db.conf(k);
    if (t && !emp(id) && (!admin(id) || royxat.boryapti(id))) { // hali xodim emas: chatda savollar
      if (eski) { db.set(k, 0); await bot.api.deleteMessage(id, eski).catch(() => {}); }
      return royxat.sora(id);
    }
    const { text, kb } = t ? xabar(id) : { text: 'Tilni tanlang\nВыберите язык', kb: TILLAR() };
    if (admin(id) || emp(id)) await menu(id);
    const tugma = kb ? (t ? kb.row() : kb) : new InlineKeyboard();
    if (t) tugma.text(t === 'ru' ? "O'zbekcha" : 'Русский', 'til:' + (t === 'ru' ? 'uz' : 'ru'));
    const m = await bot.api.sendMessage(id, text, { parse_mode: 'HTML', reply_markup: tugma }).catch(log('menyu xabari'));
    if (!m) return;
    db.set(k, m.message_id);
    if (eski) await bot.api.deleteMessage(id, eski).catch(() => {}); // 48 soatdan eskisini Telegram o'chirtirmaydi
  }
  const guide = ctx => bosh(ctx.from.id);
  // Xodimlar guruhiga yuboriladigan tayyor xabar
  async function taklif(a) {
    const l = db.all('select * from branches where ? is null or id=? order by id', a.branch_id, a.branch_id).slice(0, 20);
    await say(a.tg_id, l.length > 1 ? 'Har filialning o\'z xabari bor. Keraklisini xodimlar guruhiga yuboring (Forward):' : 'Pastdagi xabarni xodimlar guruhiga yuboring (Forward). Kim ro\'yxatdan o\'tsa, sizga tasdiqlash uchun keladi.');
    for (const x of l) await bot.api.sendMessage(a.tg_id, `${b(`${org()}, ${x.name}`)}\n\nIshga kelgan va ketgan vaqt endi Telegram botda belgilanadi. Ro'yxatdan o'ting:\n\n1. Havolani bosing\n2. START ni bosing\n3. Bot bergan 4 ta savolga javob bering\n\n${taklifUrl(x)}`, { parse_mode: 'HTML', link_preview_options: { is_disabled: true } }).catch(log('taklif'));
  }
  // Rahbar o'zi ham xodim bo'lishi mumkin: ro'yxatdan o'tadi va kutmasdan tasdiqlanadi
  const oziHam = a => { const x = a.branch_id || db.get('select id from branches order by id limit 1')?.id; if (x) db.run('insert into visitors(tg_id,branch_id) values(?,?) on conflict(tg_id) do update set branch_id=excluded.branch_id', a.tg_id, x); return !!x; };
  // Bo'sh chatda va profilida ko'rinadigan yozuvlar
  async function tanish() {
    for (const t of ['uz', 'ru']) { // Telegrami ruscha bo'lganlarga ruschasi ko'rinadi
      const x = t === 'ru' ? { language_code: 'ru' } : {};
      await bot.api.setMyCommands([{ command: 'start', description: tr('Bosh menyu', t) }, { command: 'til', description: 'Til / Язык' }], x).catch(log('buyruqlar'));
      await bot.api.setMyDescription(tr(`${org()}: ishga kelgan va ketgan vaqt shu botda belgilanadi.\n\nXodim bitta tugmani bosib, yuzini suratga oladi. Rahbar kim kelgani va kechikkanini ko'radi.\n\nBoshlash uchun START ni bosing.`, t), x).catch(log('tavsif'));
    }
  }
  const chat = bot.chatType('private');
  chat.command('start', async ctx => {
    const m = /^([fr])-([0-9a-f]+)$/.exec(ctx.match || ''), id = ctx.from.id;
    if (m?.[1] === 'r') {
      // Bosh rahbar filial havolasini sinab bossa, filial rahbariga tushib qolmasin; havola egasi uchun qoladi
      if (admin(id) && !admin(id).branch_id) { await ctx.reply("Siz bosh rahbarsiz, bu havola boshqa rahbar uchun. Uni o'sha odamga yuboring."); return guide(ctx); }
      const t = useToken('rahbar', m[2]);
      if (!t) { if (!admin(id)) return ctx.reply("Bu havola eskirgan yoki ishlatilgan. Yangisini so'rang."); }
      else {
        const name = [ctx.from.last_name, ctx.from.first_name].filter(Boolean).join(' ');
        db.run('insert into admins(tg_id,name,branch_id) values(?,?,?) on conflict(tg_id) do update set branch_id=excluded.branch_id', id, emp(id)?.name || name, t.branch);
        db.audit(name, "Rahbar bo'ldi (havola orqali)");
      }
    } else if (m) {
      const b = db.get('select id from branches where code=?', m[2]);
      if (!b && !emp(id) && !admin(id)) return ctx.reply("Bu taklif havolasi eskirgan. Rahbaringizdan yangisini so'rang.");
      if (b) db.run('insert into visitors(tg_id,branch_id) values(?,?) on conflict(tg_id) do update set branch_id=excluded.branch_id', id, b.id);
    }
    if (admin(id)) royxat.tozala(id); // rahbar ro'yxatdan o'tishni yarmida tashlasa, /start menyuga qaytaradi
    return guide(ctx);
  });
  chat.command('til', ctx => ctx.reply('Tilni tanlang\nВыберите язык', { reply_markup: TILLAR() }));
  chat.on('message:contact', ctx => (emp(ctx.from.id) || !til(ctx.from.id) ? guide(ctx) : royxat.raqam(ctx)));
  chat.on('message', ctx => { const id = ctx.from.id; return !til(id) || emp(id) || (admin(id) && !royxat.boryapti(id)) ? bosh(id) : royxat.xabar(ctx); });

  bot.on('callback_query:data', async ctx => {
    const [act, key, at] = ctx.callbackQuery.data.split(':'), a = admin(ctx.from.id), no = t => ctx.answerCallbackQuery(t && tr(t, til(ctx.from.id)));
    if (act === 'til') { await no(); tilQoy(ctx.from.id, key); return bosh(ctx.from.id); }
    if (act === 'reg') { await no(); await ctx.editMessageReplyMarkup().catch(() => {}); return royxat.tugma(ctx.from.id, key); }
    if (!a) return no('Faqat rahbar uchun');
    if (act === 'tak') { await no(); return taklif(a); }
    if (act === 'men') { await no(); return oziHam(a) ? royxat.boshla(a.tg_id) : bosh(a.tg_id); }
    if (act === 'web') {
      await no();
      return ctx.reply('Kompyuterda panelga kirish. Havola 10 daqiqa va faqat bir marta ishlaydi, hech kimga bermang.', { reply_markup: new InlineKeyboard().url('Panelni brauzerda ochish', `${appUrl()}/kirish?k=${token1('kirish', { id: a.tg_id }, 600e3)}`) });
    }
    const r = act === 'aok' ? await approve(a, +key, +at) : act === 'ano' ? await reject(a, +key, +at) : act === 'yok' || act === 'yno' ? await checkAns(a, +key, act === 'yok') : act === 'rok' || act === 'rno' ? await answer(a, +key, act === 'rok') : "Noma'lum tugma";
    return no(r || undefined);
  });

  /* ---- Yangi xodim arizasi ---- */
  // Ismi bir xil xodim bo'lsa, rahbar adashmasligi uchun ID raqami bilan aytamiz
  const adash = name => { const l = db.all('select e.code, e.position, b.name branch from employees e join branches b on b.id=e.branch_id where e.active=1 and e.ext=0 and e.name=? collate nocase', name); return l.length ? `\n\nDiqqat, shu ismli xodim bor: ${l.slice(0, 5).map(e => `ID ${e.code}, ${e.position || e.branch}`).join('; ')}` : ''; };
  const appText = x => `${x.tries > 1 ? `Qayta yubordi (${x.tries}-marta)` : "Yangi xodim ro'yxatdan o'tmoqchi"}\n\n${x.name}\n+${x.phone}\nLavozim: ${x.position}\nFilial: ${db.get('select name from branches where id=?', x.branch_id).name}${JSON.parse(x.ishlar).map(i => `\nYana bir ishi: ${i.position}, ${db.get('select name from branches where id=?', i.branch_id)?.name || ''}`).join('')}${x.status === 'wait' ? adash(x.name) : ''}`;
  async function sendApp(id) {
    const x = db.get('select * from applications where tg_id=?', id), msgs = [];
    for (const a of adminsOf(x.branch_id)) {
      try {
        const m = await bot.api.sendPhoto(a.tg_id, new InputFile(path.join(photos, x.photo)), { caption: appText(x), reply_markup: new InlineKeyboard().text("Ishga qo'shish", `aok:${id}:${x.at}`).text('Rad etish', `ano:${id}:${x.at}`) });
        msgs.push([a.tg_id, m.message_id]);
      } catch (e) { log('ariza')(e); }
    }
    db.run('update applications set msgs=? where tg_id=? and at=?', JSON.stringify(msgs), id, x.at);
  }
  async function closeApp(x, tail) {
    for (const [c, m] of JSON.parse(db.get('select msgs from applications where tg_id=?', x.tg_id).msgs)) await bot.api.editMessageCaption(c, m, { caption: `${appText(x)}\n\n${tail}` }).catch(log('ariza xabari'));
  }
  function appFor(a, id, at) {
    const x = db.get('select * from applications where tg_id=?', id);
    if (!x || (a.branch_id && a.branch_id !== x.branch_id)) return 'Ariza topilmadi';
    if (x.at !== at) return 'Xodim qayta yuborgan. Oxirgi xabarni oching';
    if (x.status !== 'wait') return 'Allaqachon hal qilingan';
    return x;
  }
  // Odamning ikki ishi vaqti ustma-ust tushsa, qaysilari ekani qaytadi
  function clash(code, from, days = 35) {
    const l = ishlar(code).filter(e => !e.same); if (l.length < 2) return null;
    const to = H.addDays(from, days), sp = [];
    for (const e of l) { const G = grafik.load(from, to, e.id); for (let d = from; d <= to; d = H.addDays(d, 1)) { const p = G.plan(e, d).plan; if (p) sp.push([...H.span(d, p), e, d]); } }
    sp.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < sp.length; i++) if (sp[i][0] < sp[i - 1][1] && sp[i][2].id !== sp[i - 1][2].id) return { a: sp[i - 1][2], b: sp[i][2], day: sp[i][3] };
    return null;
  }
  // Qo'shimcha ish. same berilmasa: vaqti boshqa ishi bilan ustma-ust tushsa, "bir vaqtda" deb olinadi
  function ishQosh(id, { position, branch_id, schedule_id, salary = 0, roam = 0, same }) {
    const m = db.get('select * from employees where id=?', id), t = H.dayOf(Date.now()), tel = db.get('select phone,tel9 from employees where code=? and ext=0', m.code);
    const n = Number(db.run('insert into employees(name,phone,tel9,position,branch_id,schedule_id,photo,since,salary,roam,code,ext,same) values(?,?,?,?,?,?,?,?,?,?,?,1,?)', m.name, tel.phone, `${tel.tel9}#${crypto.randomBytes(4).toString('hex')}`, position, branch_id, schedule_id, m.photo, t, salary, roam, m.code, same ? 1 : 0).lastInsertRowid);
    if (same === undefined && clash(m.code, t)) db.run('update employees set same=1 where id=?', n);
    return n;
  }
  // Xato bo'lsa matn qaytadi, bo'lmasa null.
  async function approve(a, id, at) {
    const x = appFor(a, id, at); if (typeof x === 'string') return x;
    const tel9 = x.phone.slice(-9), b = db.get('select * from branches where id=?', x.branch_id);
    if (db.get('select 1 from employees where tel9=?', tel9)) return "Bu raqam xodimlar ro'yxatida bor";
    db.tx(() => {
      const e = Number(db.run('insert into employees(name,phone,tel9,position,branch_id,schedule_id,tg_id,photo,since) values(?,?,?,?,?,?,?,?,?)', x.name, x.phone, tel9, x.position, b.id, b.schedule_id, id, x.photo, H.dayOf(Date.now())).lastInsertRowid);
      for (const i of JSON.parse(x.ishlar)) { const br = db.get('select * from branches where id=?', i.branch_id); if (br) ishQosh(e, { position: i.position, branch_id: br.id, schedule_id: br.schedule_id }); }
      db.run("update applications set status='ok' where tg_id=?", id);
      db.audit(a.name, `Yangi xodimni tasdiqladi: ${x.name}`);
    });
    await menu(id);
    await say(id, `Ishga qo'shildingiz, ${x.name}.\nID raqamingiz: ${emp(id).code}\n\nIshga kelganda va ketganda:\n${QADAM}`, app('Keldim / Ketdim'));
    await closeApp(x, `Ishga qo'shdi: ${a.name}`);
    return null;
  }
  async function reject(a, id, at, reason = '') {
    const x = appFor(a, id, at); if (typeof x === 'string') return x;
    db.run("update applications set status='no', reason=? where tg_id=?", reason, id);
    db.audit(a.name, `Arizani rad etdi: ${x.name}`);
    await say(id, `Ma'lumotingiz tasdiqlanmadi.\n${reason ? 'Sababi: ' + reason : "Ism-familiyangiz to'liq va rasmda yuzingiz aniq bo'lsin."}`, new InlineKeyboard().text("Qaytadan to'ldirish", 'reg:yangi'));
    await closeApp(x, `Rad etdi: ${a.name}${reason ? '\nSababi: ' + reason : ''}`);
    return null;
  }

  /* ---- Xodim so'rovi ---- */
  const reqOf = id => db.get('select r.*, e.name, e.tg_id, e.branch_id from requests r join employees e on e.id=r.emp_id where r.id=?', id);
  async function sendReq(id) {
    const r = reqOf(id), msgs = [];
    for (const a of adminsOf(r.branch_id)) {
      const m = await say(a.tg_id, `So'rov: ${r.name}\n\n${r.text}`, new InlineKeyboard().text('Ruxsat berish', `rok:${id}`).text('Rad etish', `rno:${id}`));
      if (m) msgs.push([a.tg_id, m.message_id]);
    }
    db.run('update requests set msgs=? where id=?', JSON.stringify(msgs), id);
  }
  async function answer(a, id, ok) {
    const r = reqOf(id);
    if (!r || (a.branch_id && a.branch_id !== r.branch_id)) return "So'rov topilmadi";
    if (r.status !== 'wait') return 'Allaqachon hal qilingan';
    const t = ok ? 'tasdiqlandi' : 'rad etildi';
    db.run('update requests set status=? where id=?', ok ? 'ok' : 'no', id);
    db.audit(a.name, `So'rov ${t}: ${r.name}`);
    if (r.tg_id) await say(r.tg_id, `${ok ? "So'rovingizga ruxsat berildi" : "So'rovingiz rad etildi"}:\n${r.text}`);
    for (const [c, m] of JSON.parse(r.msgs)) await bot.api.editMessageText(c, m, `So'rov: ${r.name}\n\n${r.text}\n\n${ok ? 'Ruxsat berdi' : 'Rad etdi'}: ${a.name}`).catch(log("so'rov xabari"));
    return null;
  }

  /* ---- Yuzi tanilmagan belgi: rahbar "O'zi" yoki "Boshqa odam" deydi ---- */
  const checkOf = id => db.get('select c.*, m.type, m.time, m.day, e.name, e.code, e.branch_id, e.position, e.photo profil from checks c join marks m on m.id=c.mark_id and m.photo=c.photo join employees e on e.id=c.emp_id where c.id=?', id);
  const checkText = c => `${yuz.SABAB[c.why]}\n\n${c.name}, ID ${c.code}${c.position ? '\n' + c.position : ''}\n${c.type === 'in' ? 'Keldim' : 'Ketdim'}: ${c.day.split('-').reverse().join('.')}, soat ${H.hm(c.time)}`;
  async function sendCheck(id) {
    const c = checkOf(id), msgs = [];
    if (!c) return;
    for (const a of adminsOf(c.branch_id)) {
      try {
        const m = await bot.api.sendPhoto(a.tg_id, new InputFile(path.join(photos, c.photo)), { caption: checkText(c) + "\n\nBu shu xodimning o'zimi?", reply_markup: new InlineKeyboard().text("O'zi", `yok:${id}`).text('Boshqa odam', `yno:${id}`).row().webApp('Profil rasmi bilan solishtirish', appUrl() + '/panel') });
        msgs.push([a.tg_id, m.message_id]);
      } catch (e) { log('yuz xabari')(e); }
    }
    db.run('update checks set msgs=? where id=?', JSON.stringify(msgs), id);
  }
  async function checkAns(a, id, ok) {
    const c = checkOf(id);
    if (!c || (a.branch_id && a.branch_id !== c.branch_id)) return "Bu belgi topilmadi, davomat tuzatilgan bo'lishi mumkin";
    if (c.status !== 'wait') return 'Allaqachon hal qilingan';
    if (!ok && db.get('select 1 from closed where month=?', c.day.slice(0, 7))) return "Bu oyning oyligi yopilgan. Avval Oylik bo'limida oyni qayta oching";
    const t = `${c.type === 'in' ? 'Keldim' : 'Ketdim'}, ${c.day}, ${H.hm(c.time)}`;
    db.tx(() => {
      db.run('update checks set status=?, v=null where id=?', ok ? 'ok' : 'no', id);
      if (ok && c.v) { // keyingi safar shu ko'rinishini ham taniydi
        if (!db.get('select 1 from faces where code=? and v is not null', c.code)) db.run('update employees set photo=? where code=?', c.photo, c.code);
        yuz.yoz(c.code, c.photo, new Uint8Array(c.v));
      }
      if (!ok) { // belgi o'chadi, qolganlari yana Keldi-Ketdi tartibida turadi
        db.run('delete from marks where id=?', c.mark_id);
        let k = 'in';
        for (const m of db.all('select id,type from marks where emp_id=? and day=? order by time, id', c.emp_id, c.day)) if (m.type === k) k = k === 'in' ? 'out' : 'in'; else db.run('delete from marks where id=?', m.id);
      }
      db.audit(a.name, `${ok ? 'Yuzini tasdiqladi' : "Boshqa odam deb belgini o'chirdi"}: ${c.name}, ${t}`);
    });
    const tgId = db.get('select tg_id from employees where code=? and tg_id is not null', c.code)?.tg_id;
    if (!ok && tgId) await say(tgId, `${H.hm(c.time)} dagi "${c.type === 'in' ? 'Keldim' : 'Ketdim'}" bekor qilindi: rahbar rasmda siz emassiz dedi.\nIshda bo'lsangiz, qayta belgilang. Xato deb o'ylasangiz, rahbaringizga ayting.`, app('Keldim / Ketdim'));
    for (const [x, m] of JSON.parse(c.msgs)) await bot.api.editMessageCaption(x, m, { caption: `${checkText(c)}\n\n${ok ? "O'zi ekanini tasdiqladi" : "Boshqa odam dedi, belgi o'chirildi"}: ${a.name}` }).catch(log('yuz xabari'));
    return null;
  }

  /* ---- Kunlik holat (panel, hisobot va eslatmalar bitta hisobdan foydalanadi) ---- */
  // from..to oralig'i, har kun uchun qatorlar. Hammasi 4 ta so'rovda olinadi, xodim soniga qarab so'rov ko'paymaydi.
  function rangeRows(from, to, { branch = null, emp: one = null, now = Date.now() } = {}) {
    const G = grafik.load(from, to, one);
    const marks = new Map(), leaves = new Set(), key = (e, d) => e + '|' + d;
    for (const x of one ? db.all('select * from leaves where emp_id=? and day between ? and ?', one, from, to) : db.all('select * from leaves where day between ? and ?', from, to)) leaves.add(key(x.emp_id, x.day));
    for (const m of one ? db.all('select * from marks where emp_id=? and day between ? and ? order by time', one, from, to) : db.all('select * from marks where day between ? and ? order by time', from, to)) {
      const k = key(m.emp_id, m.day), l = marks.get(k);
      if (l) l.push(m); else marks.set(k, [m]);
    }
    const emps = one ? db.all('select e.*, b.name branch from employees e join branches b on b.id=e.branch_id where e.id=? and e.same=0', one) : db.all('select e.*, b.name branch from employees e join branches b on b.id=e.branch_id where e.same=0 and (? is null or e.branch_id=?) order by e.name, e.ext', branch, branch), res = [];
    for (let day = from; day <= to; day = H.addDays(day, 1)) {
      const rows = [];
      for (const e of emps) {
        const m = marks.get(key(e.id, day));
        if (!e.active && !m && !(e.until && day < e.until)) continue; // bo'shatilgan xodim o'sha kungacha ko'rinadi
        const g = G.plan(e, day);
        rows.push({ e, day, marks: m || [], s: H.stat({ day, marks: m, plan: g.plan, grace: g.grace, leave: leaves.has(key(e.id, day)), since: e.since, now }) });
      }
      res.push({ day, rows });
    }
    return res;
  }
  const dayRows = (day, branch, now) => rangeRows(day, day, { branch, now })[0].rows;
  const once = key => db.run('insert or ignore into sent values(?,?)', key, Date.now()).changes > 0;
  async function tick(now = Date.now()) {
    const day = H.dayOf(now), due = t => now >= t && now < t + 5 * 60e3, on = k => db.conf(k) === '1';
    db.run('delete from sent where at<?', now - 3 * 864e5);
    const tgOf = new Map(db.all('select code,tg_id from employees where tg_id is not null').map(x => [x.code, x.tg_id])), kop = new Set(db.all('select code from employees where ext=1 and same=0 and active=1').map(x => x.code));
    // Tungi smena kecha boshlangan, 00:00 dagi smena eslatmasi esa bir kun oldin ketadi
    const [kecha, { rows }, erta] = rangeRows(H.addDays(day, -1), H.addDays(day, 1), { now });
    for (const { e, s, day } of [...kecha.rows, ...rows, ...erta.rows]) {
      const to = tgOf.get(e.code), ish = kop.has(e.code) ? ` (${e.position || e.branch})` : '';
      if (!to || !e.active || !s.start || s.st === 'leave' || s.st === 'none') continue;
      const g = s.grace, st = s.from, en = s.to;
      if (!s.in && on('rem_before') && due(st - 15 * 60e3) && once(`b${e.id}${day}`)) await say(to, `Ish${ish} ${s.start} da boshlanadi. Kelganda "Keldim" ni bosing.`, app('Keldim / Ketdim'));
      if (!s.in && on('rem_miss') && due(st + Math.max(5, g - 5) * 60e3) && once(`m${e.id}${day}`)) await say(to, `Siz hali "Keldim" ni belgilamadingiz${ish}.`, app('Keldim / Ketdim'));
      if (s.open && on('rem_out') && due(en) && once(`o${e.id}${day}`)) await say(to, `Ish vaqti tugadi${ish}: ${s.end}. Ketayotganda "Ketdim" ni bosing.`, app('Keldim / Ketdim'));
    }
    const rep = db.conf('report');
    if (rep && due(H.at(day, rep))) for (const a of db.all('select * from admins')) {
      const r = rows.filter(x => (!a.branch_id || x.e.branch_id === a.branch_id) && x.e.active && x.s.start && !['none', 'wait'].includes(x.s.st)), tun = kecha.rows.filter(x => (!a.branch_id || x.e.branch_id === a.branch_id) && x.e.active && x.s.st === 'no' && H.night([x.s.start, x.s.end]));
      if (!(r.length + tun.length) || !once(`r${a.tg_id}${day}`)) continue;
      const g = k => r.filter(x => x.s.st === k), list = (t, k, f) => { const l = Array.isArray(k) ? k : g(k); return l.length ? `\n\n${t}:\n${l.slice(0, 40).map(f).join('\n')}${l.length > 40 ? `\nva yana ${l.length - 40} kishi` : ''}` : ''; };
      await say(a.tg_id, `Bugun, ${rep} holatiga\nKeldi: ${g('ok').length + g('late').length} / ${r.length}. Kechikdi: ${g('late').length}. Kelmadi: ${g('no').length}.${list('Kelmadi', 'no', x => x.e.name)}${list('Kechikdi', 'late', x => `${x.e.name}, ${x.s.late} daqiqa`)}${list('Tungi smenaga kelmadi', tun, x => x.e.name)}`, app('Panelni ochish', '/panel'));
    }
  }
  // Grafik o'zgarganda xodimlarga birin-ketin xabar
  const tell = async list => { for (const [id, text] of list) if (id) await say(id, text); };
  const royxat = makeRoyxat({ db, yuz, photos, bot, token, tgApi, org, admin, emp, menyu: bosh, tasdiqla: approve, rahbarga: sendApp });
  bot.catch(e => console.error('Bot xatosi:', e.message));
  return { app, royxat, til, tilQoy, bosh, tanish, taklif, oziHam, bot, grafik, tell, ishlar, clash, ishQosh, adash, menu, say, sendApp, approve, reject, sendReq, answer, sendCheck, checkAns, dayRows, rangeRows, tick, token1, useToken, admin, emp };
};
