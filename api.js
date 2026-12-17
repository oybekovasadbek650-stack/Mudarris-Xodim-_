// Mini App va panel so'rovlari. Har javob: [status, obyekt, cookie?]
const { InputFile } = require('grammy');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const H = require('./hisob');
const makePay = require('./oylik');
const { tr } = require('./til');
const { matn, vaqt, sana } = require('./grafik');
const { isMonth, money } = makePay;

const JPEG = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const txt = (s, n = 60) => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, n);
const digits = p => { const d = String(p ?? '').replace(/\D/g, ''); return d.length === 9 ? '998' + d : d; };
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const hashPass = p => { const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + crypto.scryptSync(p, salt, 32).toString('hex'); };
const checkPass = (p, stored) => { try { const [s, h] = String(stored || '').split(':'); if (!h) return false; const a = crypto.scryptSync(p, Buffer.from(s, 'hex'), 32), b = Buffer.from(h, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); } catch { return false; } };
const json = s => { try { return JSON.parse(s); } catch { return null; } };
class Err extends Error { constructor(m, code = 400) { super(m); this.code = code; } }
const need = (x, m, code) => { if (!x) throw new Err(m, code); return x; };

module.exports = function makeApi({ yuz, db, tg, token, photos, docs, botName }) {
  const { admin, emp, grafik } = tg, pay = makePay({ db, rangeRows: tg.rangeRows });
  const openMonth = (...days) => { for (const m of new Set(days.map(d => d.slice(0, 7)))) need(!pay.closed(m), `${m.slice(5)}.${m.slice(0, 4)} oyi oyligi yopilgan. O'zgartirish uchun avval Oylik bo'limida oyni qayta oching`); };

  const openFrom = day => { const c = db.get('select month from closed where month>=? order by month desc limit 1', day.slice(0, 7)); need(!c, `${c?.month.slice(5)}.${c?.month.slice(0, 4)} oyi oyligi yopilgan, shuning uchun undan keyingi sanani tanlang`); };

  // Telegram imzolagan ma'lumot (initData yoki ulashilgan kontakt)
  function signed(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const p = new URLSearchParams(raw), hash = p.get('hash') || '';
    p.delete('hash');
    const s = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
    const key = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
    const a = crypto.createHmac('sha256', key).update(s).digest(), b = Buffer.from(hash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return Date.now() / 1000 - +p.get('auth_date') > 86400 ? null : p;
  }
  const rasm = data => {
    need(typeof data === 'string' && JPEG.test(data), 'Yuzingizni suratga oling');
    const buf = Buffer.from(data.split(',')[1], 'base64');
    need(buf[0] === 0xff && buf[1] === 0xd8, 'Rasm yaroqsiz');
    return buf;
  };
  const savePhoto = async (buf, pre) => {
    const f = `${pre}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.jpg`;
    await fs.promises.writeFile(path.join(photos, f), buf);
    return f;
  };
  const bg = p => p.catch(e => console.error('Telegram:', e.message));

  /* ---------------- XODIM ---------------- */
  // Hozir qaysi kunning smenasi: yarim tundan keyin ham tugamagan smena kechagi kunniki, 00:00 dagi smenaga 2 soat oldin kelsa ertagi kunniki
  function shu(e, now = Date.now()) {
    const t = H.dayOf(now), [y, d, n] = tg.rangeRows(H.addDays(t, -1), H.addDays(t, 1), { emp: e.id, now }).map(x => x.rows[0]), SOAT = 3600e3;
    const yaqin = (x, k) => x.s.from && x.s.from > now - SOAT && x.s.from - now <= k * SOAT;
    if (y.s.to > now && (y.s.open || (y.s.st !== 'leave' && !yaqin(d, 2)))) return y;
    if (y.s.open && y.s.to && now <= y.s.to + H.TAIL && !yaqin(d, 1)) return y;
    if (yaqin(n, 2) && !d.s.open && !(d.s.to > now)) return n;
    return d;
  }
  const kunlik = e => tg.ishlar(e.code).filter(x => !x.same); // alohida Keldim/Ketdim qilinadigan ishlari
  const nom = x => x.position || db.get('select name from branches where id=?', x.branch_id).name;
  // Bir nechta ishi bo'lsa: ochiq turgani, bo'lmasa smenasi davom etayotgani yoki eng yaqini o'zi tanlanadi
  function tanla(e, id, now = Date.now()) {
    const l = kunlik(e).map(x => ({ e: x, r: shu(x, now) })), ball = ({ r: { s, marks } }) => (s.open ? -1 : !s.from || s.st === 'leave' ? 9e15 : now > s.to ? 8e15 : Math.max(0, s.from - now) + (marks.length ? 36e5 : 0));
    const och = l.find(x => x.r.s.open), auto = och || [...l].sort((a, b) => ball(a) - ball(b))[0];
    return { l, och, x: (!och && id && l.find(x => x.e.id === +id)) || auto };
  }
  // Smenasi hali tugamagan kun "kelmadi" deb ko'rsatilmaydi
  const holat = (s, now) => (s.st === 'no' && now < s.to ? 'wait' : s.st);
  function mine(e, id) {
    const { l, och, x } = tanla(e, id), j = x.e, { s, marks } = x.r, o = marks.at(-1);
    return {
      til: tg.til(e.tg_id), org: db.conf('org'), name: e.name, code: e.code, start: s.start, end: s.end, from: s.from, to: s.to, leave: s.st === 'leave',
      ish: j.id, ishlar: l.length > 1 ? l.map(y => ({ id: y.e.id, nom: nom(y.e), vaqt: y.r.s.start ? `${y.r.s.start} – ${y.r.s.end}` : 'bugun dam', yop: !!och && y !== och })) : [],
      today: o ? { in: s.in, late: s.late, grace: s.grace, last: { type: o.type, time: H.hm(o.time) } } : null,
      reqs: db.all('select text note, status from requests where emp_id in (select id from employees where code=?) order by id desc limit 3', e.code)
    };
  }
  // Odam ish joyi yaqinidami. "Hamma filialda" ruxsati bo'lsa eng yaqin filial olinadi
  function masofa(e, b) {
    const l = db.all('select * from branches where lat is not null and (id=? or ?=1)', e.branch_id, e.roam);
    if (!l.length) throw Object.assign(new Err("Ish joyi xaritada belgilanmagan. Rahbaringizga ayting"), { kod: 'joysiz' });
    if (!Number.isFinite(b.lat) || !Number.isFinite(b.lng)) throw Object.assign(new Err('Joylashuv aniqlanmadi. Telefoningizda GPS ni yoqing'), { kod: 'joy' });
    const x = l.map(p => ({ r: p.radius, d: H.dist(b.lat, b.lng, p.lat, p.lng) })).sort((x, y) => (x.d - x.r) - (y.d - y.r))[0];
    if (x.d > x.r) throw Object.assign(new Err(`Ish joyidan ${x.d < 1000 ? x.d + ' metr' : +(x.d / 1000).toFixed(x.d < 10000 ? 1 : 0) + ' km'} uzoqdasiz. ${x.r} metrdan yaqinroq keling`), { kod: 'uzoq' });
    return x.d;
  }
  const me = {
    me: (e, b) => mine(e, b.ish),
    joy: (e, b) => ({ d: masofa(tanla(e, b.ish).x.e, b) }), // ilova har ochilganda so'raydi
    // Xodim faqat o'zining shu va o'tgan oydagi hisobini ko'radi (har ishi alohida)
    oylik(e, b) {
      need(tg.ishlar(e.code).some(y => y.salary > 0), 'Oyligingiz hali yozilmagan');
      const t = H.dayOf(Date.now()), cur = t.slice(0, 7), prev = H.addDays(cur + '-01', -1).slice(0, 7), month = b.month === prev ? prev : cur;
      return { month, cur, prev, closed: !!pay.closed(month), slips: db.all('select id from employees where code=? and same=0 order by ext, id', e.code).flatMap(x => pay.slips(month, { emp: x.id })).filter(x => x.net !== null) };
    },
    // Xodimning keyingi 30 kuni, har kunda ishlari
    grafik(e) {
      const t = H.dayOf(Date.now()), to = H.addDays(t, 29), days = [], l = kunlik(e).map(x => ({ x, n: nom(x), G: grafik.load(t, to, x.id), lv: new Set(db.all('select day from leaves where emp_id=? and day between ? and ?', x.id, t, to).map(y => y.day)) }));
      for (let d = t; d <= to; d = H.addDays(d, 1)) days.push({ day: d, l: l.map(({ x, n, G, lv }) => { const g = G.plan(x, d); return { n: l.length > 1 ? n : '', time: g.plan, own: g.own, leave: lv.has(d), hol: g.hol ? G.hol.get(d) : '' }; }) });
      return { today: t, days };
    },
    // Oxirgi 30 kun: qachon keldi, ketdi, kechikdimi (faqat o'ziniki)
    kunlar(e) {
      const now = Date.now(), t = H.dayOf(now), l = kunlik(e), days = new Map();
      for (const x of l) for (const { day, rows } of tg.rangeRows(H.addDays(t, -29), t, { emp: x.id, now })) for (const { s } of rows) {
        if (s.st === 'none') continue;
        if (!days.has(day)) days.set(day, []);
        days.get(day).push({ n: l.length > 1 ? nom(x) : '', st: holat(s, now), in: s.in, out: s.out, late: s.late, open: s.open, stale: s.stale, kut: s.from > now ? s.start : null });
      }
      return { today: t, days: [...days].sort(([a], [b]) => (a < b ? 1 : -1)).map(([day, l]) => ({ day, l })) };
    },
    async mark(odam, b) {
      const e = tanla(odam, b.ish).x.e; // qaysi ishi uchun
      const type = b.type === 'out' ? 'out' : 'in', now = Date.now(), day = shu(e, now).day, lastMark = () => db.get('select id,type from marks where emp_id=? and day=? order by time desc limit 1', e.id, day), last = lastMark();
      need(!(type === 'in' && last?.type === 'in'), 'Siz hozir ishdasiz. Ketayotganda "Ketdim" ni bosing');
      need(!(type === 'out' && last?.type !== 'in'), 'Avval "Keldim" ni belgilang');
      const d = masofa(e, b);
      const buf = rasm(b.photo), y = await yuz.belgi(odam, buf);
      if (y.xato) throw Object.assign(new Err(y.xato), { yuz: true });
      const f = await savePhoto(buf, 'm' + e.id);
      if (lastMark()?.id !== last?.id) { // tugma ikki marta bosilgan: ikkinchisi yozilmaydi
        await fs.promises.unlink(path.join(photos, f)).catch(() => {});
        throw new Err('Belgingiz allaqachon qabul qilingan');
      }
      const mid = Number(db.run('insert into marks(emp_id,type,time,day,photo,lat,lng,dist,face) values(?,?,?,?,?,?,?,?,?)', e.id, type, now, day, f, b.lat, b.lng, d, y.score ?? null).lastInsertRowid);
      const tekshir = r => { if (r.why) bg(tg.sendCheck(Number(db.run('insert into checks(mark_id,emp_id,photo,why,score,v,at) values(?,?,?,?,?,?,?)', mid, e.id, f, r.why, r.score ?? null, r.v ? Buffer.from(r.v.buffer) : null, Date.now()).lastInsertRowid))); };
      tekshir(y);
      y.keyin?.then(r => { if (r.score != null) db.run('update marks set face=? where id=? and photo=?', r.score, mid, f); tekshir(r); }).catch(x => console.error('yuz:', x.message));
      if (!odam.photo && !y.why) db.run('update employees set photo=? where code=?', f, odam.code); // ro'yxatdan kiritilgan xodimning birinchi rasmi
      const m = mine(odam, e.id);
      const late = type === 'in' && !last ? m.today?.late || 0 : 0;
      return { ...m, time: H.hm(now), kut: !!y.why, late, fine: pay.dayFine(e.id, day, late) };
    },
    request(e, b) {
      const t = need(String(b.note ?? '').trim().slice(0, 500), "So'rovingizni yozing");
      need(db.get("select count(*) n from requests where emp_id=? and status='wait'", e.id).n < 5, "Oldingi so'rovlaringiz hali ko'rilmagan");
      const id = Number(db.run('insert into requests(emp_id,text,at) values(?,?,?)', e.id, t, Date.now()).lastInsertRowid);
      bg(tg.sendReq(id));
      return { ok: true };
    }
  };

  /* ---------------- KAMERA ---------------- */
  // Filialdagi kamera kompyuteri (C:\davomat) xodimni yuzidan taniydi va shu yerga yozadi.
  // Kamera faqat smenaning birinchi "Keldim" ini yozadi. Tanimasa, xodim odatdagidek botdan belgilaydi.
  const FOTO = /^[mr]\d+-\d+-[0-9a-f]{8}\.jpg$/;
  const kam = {
    // Kamera bazasi uchun: faol xodimlar va tasdiqlangan rasmlari (profil + rahbar "O'zi" degan selfilar)
    xodimlar() {
      const l = new Map();
      for (const e of db.all('select code, name from employees where active=1 order by ext, id')) if (!l.has(e.code)) l.set(e.code, { code: e.code, name: e.name, photos: [] });
      const qosh = (code, f) => { const x = l.get(code); if (x && f && FOTO.test(f) && !x.photos.includes(f) && fs.existsSync(path.join(photos, f))) x.photos.push(f); };
      for (const e of db.all('select code, photo from employees where active=1 and photo is not null order by ext, id')) qosh(e.code, e.photo);
      for (const x of db.all('select code, photo from faces where v is not null order by at desc')) qosh(x.code, x.photo);
      return { org: db.conf('org'), xodimlar: [...l.values()] };
    },
    async rasm(c, b) {
      const f = String(b.f || '');
      need(FOTO.test(f) && db.get('select 1 from employees where photo=? and active=1 union select 1 from faces where photo=?', f, f), 'Rasm topilmadi', 404);
      const x = await fs.promises.readFile(path.join(photos, f)).catch(() => null);
      return { src: 'data:image/jpeg;base64,' + need(x, 'Rasm topilmadi', 404).toString('base64') };
    },
    // Kamera tanigan payt. Internet uzilib qolsa kamera keyin yuboradi, shuning uchun vaqt kameradan keladi (1 sutkagacha)
    async qayd(c, b) {
      const now = Date.now(), t = +b.time > 0 ? Math.min(+b.time, now) : now;
      if (now - t > 864e5) return { holat: 'eski' };
      const odam = need(tg.ishlar(+b.code || 0)[0], 'Xodim topilmadi', 404), l = kunlik(odam);
      need(l.length, 'Xodim topilmadi', 404);
      const { x } = tanla(odam, null, t), e = x.e, day = x.r.day;
      if (x.r.marks.length) return { holat: 'bor' }; // bu smenada belgisi bor: xodim o'zi davom ettiradi
      if (pay.closed(day.slice(0, 7))) return { holat: 'yopiq' };
      const f = typeof b.photo === 'string' && JPEG.test(b.photo) ? await savePhoto(Buffer.from(b.photo.split(',')[1], 'base64'), 'm' + e.id) : null;
      const score = Number.isFinite(+b.score) && b.score !== null && b.score !== '' ? Math.round(+b.score * 1000) / 1000 : null;
      const yozildi = db.tx(() => !db.get('select 1 from marks where emp_id=? and day=?', e.id, day) && !!db.run('insert into marks(emp_id,type,time,day,photo,face,cam) values(?,?,?,?,?,?,?)', e.id, 'in', t, day, f, score, txt(b.kamera) || c.name));
      if (!yozildi) { if (f) await fs.promises.unlink(path.join(photos, f)).catch(() => {}); return { holat: 'bor' }; }
      const late = tg.rangeRows(day, day, { emp: e.id, now: Math.max(t, Date.now()) })[0].rows[0]?.s.late || 0;
      const kimga = db.get('select tg_id from employees where code=? and tg_id is not null', odam.code)?.tg_id;
      if (kimga) bg(tg.say(kimga, [`Kamera sizni soat ${H.hm(t)} da ko'rdi, "Keldim" yozildi${l.length > 1 ? ` (${nom(e)})` : ''}.`, late ? `${late} daqiqa kechikdingiz.` : '', 'Ketayotganda "Ketdim" ni bosing.'].filter(Boolean).join('\n'), tg.app('Keldim / Ketdim')));
      return { holat: 'yozildi', name: odam.name, late };
    }
  };

  /* ---------------- PANEL ---------------- */
  const scope = (a, b) => need(!a.branch_id || a.branch_id === b, "Bu filialga ruxsatingiz yo'q", 403);
  const boss = a => need(!a.branch_id, "Buni faqat bosh rahbar o'zgartiradi", 403);
  const empOf = (a, id) => { const e = need(db.get('select * from employees where id=?', +id || 0), 'Xodim topilmadi', 404); scope(a, e.branch_id); return e; };
  const row = (t, id, m) => need(db.get(`select * from ${t} where id=?`, +id || 0), m, 404);
  const branchArg = (a, b) => a.branch_id || +b || null;
  const publicEmp = (e, sid) => ({ id: e.id, name: e.name, phone: e.phone, position: e.position, branch_id: e.branch_id, schedule_id: sid, roam: e.roam, code: e.code, note: e.note, linked: !!e.tg_id, active: e.active, photo: e.photo });
  // Haftalik (7 kun) yoki aylanma (2–31 kun) smena vaqtlari
  function pattern(d, aylana) {
    need(Array.isArray(d) && (aylana ? d.length >= 2 && d.length <= 31 : d.length === 7), aylana ? 'Grafik 2 kundan 31 kungacha takrorlansin' : 'Ish kunlarini belgilang');
    const r = d.map(x => { if (!x) return null; need(H.isTime(x[0]) && H.isTime(x[1]), "Vaqtni 09:00 ko'rinishida yozing"); return [x[0], x[1]]; });
    need(r.some(Boolean), 'Kamida bitta ish kunini belgilang');
    r.forEach((x, i) => { const y = r[(i + 1) % r.length]; need(!x || !y || !H.night(x) || x[1] <= y[0], `${x?.[0]} da boshlangan smena ertasi kuni ${x?.[1]} da tugaydi, keyingi smena esa ${y?.[0]} da boshlanadi. Vaqtlar ustma-ust tushmasin`); });
    return JSON.stringify(r);
  }
  const num = (v, lo, hi, m) => { const n = Number(v); need(v !== '' && v != null && Number.isInteger(n) && n >= lo && n <= hi, m); return n; };
  function place(s) {
    s = String(s ?? '').trim();
    need(s, 'Xaritada ish joyini belgilang');
    const m = /^(-?\d{1,2}\.\d+)\s*[,; ]\s*(-?\d{1,3}\.\d+)$/.exec(s);
    need(m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180, "Joylashuv 41.311081, 69.240562 ko'rinishida bo'lsin");
    return [+m[1], +m[2]];
  }
  const newCode = () => crypto.randomBytes(6).toString('hex');

  /* Oylik: faqat bosh rahbar ko'radi va o'zgartiradi */
  const som = n => String(n).replace(/\B(?=(\d{3})+$)/g, ' ') + " so'm";
  const sum = (v, what) => { const n = money(v); need(n !== null, `${what} raqam bilan yozilsin, masalan 3 000 000`); return n; };
  const setSalary = (a, e, n) => { db.run('update employees set salary=? where id=?', n, e.id); db.audit(a.name, `Oylik o'zgardi: ${e.name}, ${som(e.salary)} edi, ${som(n)} bo'ldi`); };
  const month = b => { need(isMonth(b.month) && b.month <= H.dayOf(Date.now()).slice(0, 7), 'Oyni tanlang'); return b.month; };
  const csv = rows => { const s = v => { v = String(v); if (/^[=+\-@\t]/.test(v) && !/^-\d+$/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; }; return Buffer.from('\uFEFF' + rows.map(r => r.map(s).join(';')).join('\r\n')); };
  async function sendFile(a, rows, name, caption) {
    const t = tg.til(a.tg_id), SOZ = new Set(['dam', 'bayram', "ta'til", 'oylik yozilmagan']); // sarlavha va holat so'zlari; ism va lavozim o'zgarmaydi
    rows = rows.map((r, i) => r.map(x => (!i || SOZ.has(x) ? tr(String(x), t) : x)));
    try { await tg.bot.api.sendDocument(a.tg_id, new InputFile(csv(rows), name), { caption }); }
    catch (e) { console.error('hisobot:', e.message); throw new Err('Fayl yuborilmadi. Botni ochib /start bosing va qayta urining', 502); }
    return {};
  }

  function report(a, month, branch) {
    need(/^\d{4}-(0[1-9]|1[0-2])$/.test(month || ''), 'Oyni tanlang');
    branch = branchArg(a, branch);
    const end = H.dayOf(Date.now()), last = H.addDays(H.addDays(month + '-01', 31).slice(0, 8) + '01', -1), acc = new Map();
    for (const { day: d, rows } of tg.rangeRows(month + '-01', last < end ? last : end, { branch })) for (const { e, s } of rows) {
      if (!acc.has(e.id)) acc.set(e.id, { id: e.id, code: e.code, name: e.name, position: e.position, branch: e.branch, days: 0, work: 0, lates: 0, lateMin: 0, no: 0, leave: 0, open: 0 });
      const r = acc.get(e.id);
      if (s.in) r.days++;
      r.work += s.work;
      if (s.late) { r.lates++; r.lateMin += s.late; }
      if (s.st === 'no') r.no++;
      if (s.st === 'leave') r.leave++;
      if (s.stale) r.open++;
    }
    return [...acc.values()].sort((x, y) => x.name.localeCompare(y.name));
  }

  // Formadagi ish ma'lumoti
  function ishOl(a, b) {
    const br = row('branches', b.branch_id, 'Filialni tanlang'), sc = row('schedules', b.schedule_id, 'Smenani tanlang'); scope(a, br.id);
    return { position: txt(b.position), branch_id: br.id, schedule_id: sc.id, roam: b.roam ? 1 : 0, salary: a.branch_id || b.salary === undefined ? null : sum(b.salary, 'Oylik') };
  }
  function toqnash(code, from, days) {
    const c = tg.clash(code, from, days);
    need(!c, c && `${c.a.name}: ${nom(c.a)} va ${nom(c.b)} ishlarining vaqti ${sana(c.day)} kuni ustma-ust tushyapti. Boshqa smena tanlang yoki qo'shimcha ishida "Asosiy ishi bilan bir vaqtda" ni yoqing`);
  }
  function hujjat(a, id) {
    const d = row('docs', id, 'Hujjat topilmadi'), e = db.all('select * from employees where code=?', d.code).find(x => !a.branch_id || x.branch_id === a.branch_id), p = path.join(docs, d.file);
    need(e, "Bu filialga ruxsatingiz yo'q", 403); need(fs.existsSync(p), 'Hujjat topilmadi', 404);
    return { d, e, p };
  }
  const tgOf = code => db.get('select tg_id from employees where code=? and tg_id is not null', code)?.tg_id;
  // Smena berish: bazaga yozadi va xodimlarga botda xabar yuboradi
  function beri(a, emps, s, from, ichki) {
    const G = grafik.load(from, from), l = emps.filter(e => G.sid(e, from) !== s.id || db.get('select 1 from assigns where emp_id=? and day>?', e.id, from));
    const yoz = () => {
      for (const e of l) grafik.assign(e.id, from, s.id);
      const kop = new Set(db.all('select code from employees where ext=1 and same=0 and active=1').map(x => x.code)); for (const e of l) if (kop.has(e.code)) toqnash(e.code, from);
      if (l.length) db.audit(a.name, `Smena berdi: ${s.name}, ${l.length === 1 ? l[0].name : l.length + ' xodim'}, ${from} dan`);
    };
    ichki ? yoz() : db.tx(yoz);
    const v = db.get('select * from olds where schedule_id=? and until>? order by until limit 1', s.id, from) || s;
    bg(tg.tell(l.map(e => [e.active && tgOf(e.code), `Ish grafigingiz ${sana(from)}dan: ${s.name}\n${matn(grafik.ver(v))}`])));
    return l.length;
  }
  const monday = d => H.addDays(d, -((H.weekday(d) + 6) % 7));
  const yil = d => need(H.isDay(d) && d <= H.addDays(H.dayOf(Date.now()), 366), 'Sanani tanlang');

  const P = {
    boot(a) {
      const org = db.conf('org'), all = !a.branch_id, t = H.dayOf(Date.now());
      return {
        til: tg.til(a.tg_id), org, setup: !org, name: a.name, all, branch: a.branch_id, bot: botName(), today: t, login: a.login || null,
        branches: db.all('select * from branches order by id').filter(b => all || b.id === a.branch_id),
        schedules: db.all('select * from schedules where off=0 order by id').map(s => { const o = db.get('select * from olds where schedule_id=? and until>? order by until limit 1', s.id, t); return { ...s, days: JSON.parse(s.days), hozir: o ? { ...grafik.ver(o), until: o.until } : null }; }),
        holidays: db.all('select * from holidays where day>=? order by day', H.addDays(t, -31)),
        admins: all ? db.all('select * from admins order by name').map(x => ({ ...x, me: x.tg_id === a.tg_id })) : [],
        cams: all ? db.all('select id, name, at, seen from cams order by id') : [],
        conf: Object.fromEntries(['rem_before', 'rem_miss', 'rem_out', 'report', 'fine', 'fine_cap', 'pay_absent', 'pay_leave', 'face'].map(k => [k, db.conf(k)])),
        staff: db.get('select count(distinct code) n, count(tg_id) linked from employees where active=1 and (? is null or branch_id=?)', a.branch_id, a.branch_id),
        yuz: yuz.tayyor(), wait: P.inbox(a).wait
      };
    },
    til(a, b) { tg.tilQoy(a.tg_id, b.til); bg(tg.bosh(a.tg_id)); return {}; },
    men(a) { need(tg.oziHam(a), 'Avval kompaniyani yozing'); bg(tg.royxat.boshla(a.tg_id)); return {}; },
    setup(a, b) {
      boss(a);
      need(!db.conf('org'), 'Kompaniya allaqachon sozlangan');
      const org = need(txt(b.org, 80), 'Kompaniya nomini yozing'), br = need(txt(b.branch, 80), 'Filial yoki ofis nomini yozing'), d = pattern(b.days), [lat, lng] = place(b.place), r = num(b.radius ?? 300, 20, 5000, "Masofa 20 dan 5000 metrgacha bo'lsin");
      db.tx(() => {
        const s = db.run('insert into schedules(name,days,grace) values(?,?,15)', tr('Asosiy', b.til), d).lastInsertRowid;
        db.run('insert into branches(name,lat,lng,radius,schedule_id,code) values(?,?,?,?,?,?)', br, lat, lng, r, s, newCode());
        db.set('org', org);
        db.audit(a.name, `Kompaniya sozlandi: ${org}`);
      });
      bg(tg.bosh(a.tg_id)); bg(tg.tanish());
      return {};
    },
    day(a, b) {
      need(H.isDay(b.day), 'Sanani tanlang');
      return { rows: tg.dayRows(b.day, branchArg(a, b.branch)).map(({ e, s }) => ({ id: e.id, code: e.code, name: e.name, phone: e.phone, position: e.position, branch: e.branch, ...s })) };
    },
    dayone(a, b) {
      const e = empOf(a, b.id);
      need(H.isDay(b.day), 'Sanani tanlang');
      return { photo: e.photo, position: e.position, free: !!db.get('select 1 from excused where emp_id=? and day=?', e.id, b.day), leave: !!db.get('select 1 from leaves where emp_id=? and day=?', e.id, b.day), marks: db.all('select m.type,m.time,m.photo,m.dist,m.manual,m.face,m.cam,c.status tek from marks m left join checks c on c.mark_id=m.id and c.photo=m.photo where m.emp_id=? and m.day=? order by m.time', e.id, b.day).map(m => ({ ...m, time: H.hm(m.time) })) };
    },
    // Birinchi "Keldi" va oxirgi "Ketdi" tuzatiladi; "Keldi" bo'sh bo'lsa kun belgilari o'chadi.
    dayfix(a, b) {
      const e = empOf(a, b.id), day = b.day, now = Date.now(), ti = b.in || '', to = b.out || '';
      need(H.isDay(day) && day <= H.dayOf(now), "Kelajak kunni tuzatib bo'lmaydi");
      openMonth(day);
      need((!ti || H.isTime(ti)) && (!to || H.isTime(to)), "Vaqt noto'g'ri");
      need(!to || ti, 'Avval kelgan vaqtini kiriting');
      db.tx(() => {
        const ms = db.all('select * from marks where emp_id=? and day=? order by time', e.id, day), plan = grafik.load(day, day, e.id).plan(e, day).plan;
        const put = (type, t, old) => {
          if (old && H.hm(old.time) === t) return;
          const x = H.when(day, plan, type, t);
          need(x <= now, 'Bu vaqt hali kelmagan');
          if (old) db.run('update marks set time=?, manual=1 where id=?', x, old.id);
          else db.run('insert into marks(emp_id,type,time,day,manual) values(?,?,?,?,1)', e.id, type, x, day);
        };
        if (!ti) db.run('delete from marks where emp_id=? and day=?', e.id, day);
        else {
          const last = ms.at(-1)?.type === 'out' ? ms.at(-1) : null;
          put('in', ti, ms[0]);
          if (to) put('out', to, last); else if (last) db.run('delete from marks where id=?', last.id);
        }
        const r = db.all('select type,time from marks where emp_id=? and day=? order by time, id', e.id, day);
        need(r.every((m, i) => m.type === (i % 2 ? 'out' : 'in') && (!i || m.time > r[i - 1].time)), "Ketgan vaqti kelganidan keyin bo'lsin");
        db.audit(a.name, `Davomatni tuzatdi: ${e.name}, ${day}, keldi ${ti || 'belgisiz'}, ketdi ${to || 'belgisiz'}`);
      });
      return {};
    },
    leave(a, b) {
      const e = empOf(a, b.id), to = b.to || b.day;
      need(H.isDay(b.day) && H.isDay(to) && to >= b.day, "Ta'til sanalari noto'g'ri");
      need(H.addDays(b.day, 366) > to, "Ta'til bir yildan uzun bo'lmasin");
      const ms = []; for (let d = b.day; d <= to; d = H.addDays(d, 1)) ms.push(d);
      openMonth(...ms);
      db.tx(() => {
        for (let d = b.day; d <= to; d = H.addDays(d, 1)) db.run(b.on ? 'insert or ignore into leaves values(?,?)' : 'delete from leaves where emp_id=? and day=?', e.id, d);
        db.audit(a.name, `Ta'til ${b.on ? "qo'ydi" : 'oldi'}: ${e.name}, ${b.day}${to === b.day ? '' : ' – ' + to}`);
      });
      return {};
    },
    // Har odam bir marta, ichida ishlari
    employees(a, b) {
      const br = branchArg(a, b.branch), t = H.dayOf(Date.now()), G = grafik.load(t, t), all = db.all('select * from employees where active=1 order by ext, id'), by = new Map();
      for (const e of all) { if (!by.has(e.code)) by.set(e.code, []); by.get(e.code).push(e); }
      const l = b.off ? db.all('select * from employees where active=0 and ext=0 order by name').map(e => [e]) : [...by.values()];
      const d = new Map(db.all('select code, count(*) n from docs group by code').map(x => [x.code, x.n]));
      return {
        rows: l.filter(x => !br || x.some(e => e.branch_id === br)).map(x => ({
          ...publicEmp(x[0], G.sid(x[0], t)), docs: d.get(x[0].code) || 0, mine: !a.branch_id || x[0].branch_id === a.branch_id,
          ishlar: x.filter(e => !a.branch_id || e.branch_id === a.branch_id).map(e => ({ id: e.id, position: e.position, branch_id: e.branch_id, schedule_id: G.sid(e, t), roam: e.roam, ext: e.ext, same: e.same, ...(a.branch_id ? {} : { salary: e.salary }) }))
        })).sort((x, y) => x.name.localeCompare(y.name))
      };
    },
    // Shaxsiy ma'lumot; yangi xodim bo'lsa, birinchi ishi ham shu yerda
    async empsave(a, b) {
      const old = b.id ? empOf(a, b.id) : null, name = need(txt(b.name, 80), 'Familiya va ismni kiriting'), phone = digits(b.phone);
      need(phone.length === 12, "Telefon +998 90 123 45 67 ko'rinishida bo'lsin"); need(!old?.ext, 'Xodim topilmadi', 404);
      const band = () => {
        const d = db.get('select id,code,name,active from employees where tel9=?', phone.slice(-9));
        need(!d || d.id === old?.id, `Bu raqam band: ${d?.name}, ID ${d?.code}${d?.active ? ". Ikkinchi ishi bo'lsa, uning kartasida \"Yana ish qo'shish\" ni bosing" : " (bo'shatilganlar ro'yxatida)"}`);
      };
      band();
      const ish = old ? null : ishOl(a, b), buf = b.photo ? rasm(b.photo) : null;
      need(!buf || !await yuz.profil(buf), "Bu rasmda yuz aniq ko'rinmadi. Xodimning o'zi yolg'iz, yuzi to'liq tushgan rasmini tanlang");
      const f = buf ? await savePhoto(buf, 'r0') : null, adash = old ? '' : tg.adash(name).trim();
      band(); // rasm yozilguncha boshqa rahbar shu raqamni kiritgan bo'lishi mumkin
      let code = old?.code, id = old?.id;
      db.tx(() => {
        if (old) {
          db.run('update employees set name=?, phone=?, note=? where code=?', name, phone, txt(b.note ?? old.note, 500), code);
          db.run('update employees set tel9=? where id=?', phone.slice(-9), id);
        } else {
          id = Number(db.run('insert into employees(name,phone,tel9,position,branch_id,schedule_id,roam,salary,note,since) values(?,?,?,?,?,?,?,?,?,?)', name, phone, phone.slice(-9), ish.position, ish.branch_id, ish.schedule_id, ish.roam, ish.salary || 0, txt(b.note, 500), H.dayOf(Date.now())).lastInsertRowid);
          code = id;
        }
        if (f) { db.run('update employees set photo=? where code=?', f, code); yuz.unut(code); } // eski rasmdagi yuz endi namuna emas
        db.audit(a.name, `${old ? "Xodim ma'lumotini o'zgartirdi" : "Xodim qo'shdi"}: ${name}, ID ${code}`);
      });
      return { id, code, adash };
    },
    // Xodimning bitta ishi: lavozim, filial, smena, oylik. id bo'lmasa, odamga yangi ish qo'shiladi
    ishsave(a, b) {
      const t = H.dayOf(Date.now()), old = b.id ? empOf(a, b.id) : null, m = old || empOf(a, b.main);
      need(m.active, "Xodim ishdan bo'shatilgan");
      const v = ishOl(a, b), same = (!old || old.ext) && b.same ? 1 : 0;
      need(v.position, 'Lavozimini yozing');
      let id = old?.id, xabar = null;
      db.tx(() => {
        if (old) {
          db.run('update employees set position=?,branch_id=?,roam=?,same=? where id=?', v.position, v.branch_id, v.roam, same, id);
          if (v.salary !== null && v.salary !== old.salary) setSalary(a, old, v.salary);
          if (!same && grafik.load(t, t, id).sid(old, t) !== v.schedule_id) { openFrom(t); xabar = row('schedules', v.schedule_id); grafik.assign(id, t, xabar.id); }
          db.audit(a.name, `Ishini o'zgartirdi: ${old.name}, ${v.position}`);
        } else {
          id = tg.ishQosh(m.id, { ...v, salary: v.salary || 0, same: !!same });
          db.audit(a.name, `Yana ish qo'shdi: ${m.name}, ${v.position}`);
        }
        toqnash(m.code, t);
      });
      if (xabar) bg(tg.tell([[tgOf(m.code), `Ish grafigingiz bugundan (${v.position}): ${xabar.name}\n${matn(grafik.ver(xabar))}`]]));
      return { id };
    },
    // Odam qoladi, faqat shu ishidan chiqadi
    ishoff(a, b) {
      const e = empOf(a, b.id), t = H.dayOf(Date.now()), boshqa = tg.ishlar(e.code).filter(x => x.id !== e.id);
      need(e.active && boshqa.length, "Bu yagona ishi. Buning uchun \"Ishdan bo'shatish\" ni bosing");
      db.tx(() => {
        db.run('update employees set active=0, until=? where id=?', t, e.id);
        if (!e.ext) { // Telegram va telefon qolgan ishiga o'tadi, ID raqami o'zgarmaydi
          const n = boshqa.find(x => !x.same) || boshqa[0];
          db.run('update employees set tg_id=null, tel9=?, ext=1 where id=?', `${e.tel9}#${e.id}`, e.id);
          db.run('update employees set tg_id=?, tel9=?, ext=0, same=0, note=? where id=?', e.tg_id, e.tel9, e.note, n.id);
        }
        db.audit(a.name, `Bitta ishidan chiqardi: ${e.name}, ${e.position}`);
      });
      return {};
    },
    empoff(a, b) {
      const e = empOf(a, b.id), t = H.dayOf(Date.now()); need(!e.ext, 'Xodim topilmadi', 404);
      if (b.on) db.run('update employees set active=1, until=null, since=? where id=?', t, e.id);
      else {
        if (e.active) db.tx(() => { db.run('update employees set active=0, until=? where code=? and active=1', t, e.code); db.run('update employees set tg_id=null where id=?', e.id); });
        yuz.unut(e.code);
        if (e.tg_id) { db.run('delete from applications where tg_id=?', e.tg_id); bg(tg.menu(e.tg_id)); }
      }
      db.audit(a.name, `${b.on ? 'Ishga qaytardi' : "Ishdan bo'shatdi"}: ${e.name}, ID ${e.code}`);
      return {};
    },
    /* Hujjatlar: rasm (JPEG) yoki PDF, data/docs ichida */
    docs(a, b) {
      const e = empOf(a, b.id);
      return { rows: db.all('select id,name,file,at,who from docs where code=? order by id desc', e.code).map(d => ({ id: d.id, name: d.name, pdf: d.file.endsWith('.pdf'), day: H.dayOf(d.at), who: d.who })) };
    },
    async docadd(a, b) {
      const e = empOf(a, b.id), name = need(txt(b.name, 80), 'Hujjat nomini yozing'), m = /^data:(image\/jpeg|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.file || ''));
      need(m, 'Rasm yoki PDF fayl tanlang');
      const buf = Buffer.from(m[2], 'base64'), pdf = m[1] !== 'image/jpeg';
      need(pdf ? buf.subarray(0, 5).toString() === '%PDF-' : buf[0] === 0xff && buf[1] === 0xd8, 'Fayl yaroqsiz'); need(buf.length <= 10e6, 'Fayl 10 MB dan katta');
      need(db.get('select count(*) n from docs where code=?', e.code).n < 40, "Bitta xodimga 40 tagacha hujjat qo'shiladi");
      const f = `d${e.code}-${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${pdf ? 'pdf' : 'jpg'}`;
      await fs.promises.mkdir(docs, { recursive: true });
      await fs.promises.writeFile(path.join(docs, f), buf);
      db.run('insert into docs(code,name,file,at,who) values(?,?,?,?,?)', e.code, name, f, Date.now(), a.name);
      db.audit(a.name, `Hujjat qo'shdi: ${e.name}, ${name}`);
      return {};
    },
    async doc(a, b) {
      const { d, p } = hujjat(a, b.id), pdf = d.file.endsWith('.pdf');
      if (b.send) {
        try { await tg.bot.api.sendDocument(a.tg_id, new InputFile(p, d.name + (pdf ? '.pdf' : '.jpg'))); } catch (e) { console.error('hujjat:', e.message); throw new Err('Yuborilmadi. Botni ochib /start bosing', 502); }
        return {};
      }
      return { name: d.name, pdf, src: `data:${pdf ? 'application/pdf' : 'image/jpeg'};base64,${(await fs.promises.readFile(p)).toString('base64')}` };
    },
    async docdel(a, b) {
      const { d, e, p } = hujjat(a, b.id);
      db.run('delete from docs where id=?', d.id);
      await fs.promises.unlink(p).catch(() => {});
      db.audit(a.name, `Hujjatni o'chirdi: ${e.name}, ${d.name}`);
      return {};
    },
    // Excel'dan nusxa olingan qatorlar: Familiya Ism | Telefon | Lavozim | Oylik (oylikni faqat bosh rahbar kiritadi)
    import(a, b) {
      const br = row('branches', b.branch_id, 'Filialni tanlang');
      scope(a, br.id);
      const lines = String(b.text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean), bad = [];
      need(lines.length, "Ro'yxatni joylashtiring");
      need(lines.length <= 2000, "Bir martada 2000 qatordan ko'p bo'lmasin");
      let added = 0;
      db.tx(() => {
        lines.forEach((l, i) => {
          const c = l.split(/\t|;/).map(x => txt(x, 80)), p = digits(c[1]), no = why => bad.push({ n: i + 1, text: l.slice(0, 80), why });
          if (!c[0] || p.length !== 12) return no("ism yoki telefon noto'g'ri");
          const dup = db.get('select name from employees where tel9=?', p.slice(-9));
          if (dup) return no(`raqam band: ${dup.name}. Ikkinchi ishi bo'lsa, kartasida qo'shing`);
          const sal = a.branch_id ? 0 : money(c[3]);
          if (sal === null) return no("oylik noto'g'ri yozilgan");
          db.run('insert into employees(name,phone,tel9,position,branch_id,schedule_id,since,salary) values(?,?,?,?,?,?,?,?)', c[0], p, p.slice(-9), txt(c[2]), br.id, br.schedule_id, H.dayOf(Date.now()), sal);
          added++;
        });
        if (added) db.audit(a.name, `Ro'yxatdan ${added} xodim qo'shdi`);
      });
      return { added, bad };
    },
    inbox(a) {
      const f = x => !a.branch_id || x.branch_id === a.branch_id;
      const apps = db.all("select x.tg_id id, x.at, x.name, x.phone, x.position, x.photo, x.ishlar, x.branch_id, b.name branch from applications x join branches b on b.id=x.branch_id where x.status='wait' order by x.at").filter(f);
      const reqs = db.all("select r.id, r.text, r.status, r.at, r.emp_id, e.code, e.name, e.position, e.branch_id from requests r join employees e on e.id=r.emp_id order by r.status='wait' desc, r.id desc limit 200").filter(f).map(r => ({ ...r, at: `${H.dayOf(r.at)} ${H.hm(r.at)}` }));
      // Javob berishga yordam: shu xodim bu oyda necha marta kechikkan va kelmagan
      const now = Date.now(), t = H.dayOf(now);
      for (const r of reqs.filter(x => x.status === 'wait').slice(0, 30)) {
        const l = tg.rangeRows(t.slice(0, 8) + '01', t, { emp: r.emp_id, now }).flatMap(x => x.rows);
        r.oy = { l: l.filter(x => x.s.late).length, k: l.filter(x => x.s.st === 'no' && now >= x.s.to).length };
      }
      const faces = db.all("select c.id, c.why, c.at, c.photo, m.type, m.time, m.day, e.code, e.name, e.position, e.photo profil, e.branch_id from checks c join marks m on m.id=c.mark_id and m.photo=c.photo join employees e on e.id=c.emp_id where c.status='wait' order by c.id desc").filter(f);
      return { faces: faces.slice(0, 100).map(x => ({ ...x, why: yuz.SABAB[x.why], time: H.hm(x.time) })), apps: apps.slice(0, 100).map(x => ({ ...x, ishlar: JSON.parse(x.ishlar).map(i => `${i.position}, ${db.get('select name from branches where id=?', i.branch_id)?.name || ''}`), adash: tg.adash(x.name).trim() })), reqs, wait: faces.length + apps.length + reqs.filter(r => r.status === 'wait').length };
    },
    async app(a, b) { const e = b.ok ? await tg.approve(a, +b.id, +b.at) : await tg.reject(a, +b.id, +b.at, txt(b.reason, 200)); need(!e, e); return {}; },
    async face(a, b) { const e = await tg.checkAns(a, +b.id, !!b.ok); need(!e, e); return {}; },
    async req(a, b) { const e = await tg.answer(a, +b.id, !!b.ok); need(!e, e); return {}; },
    report: (a, b) => ({ rows: report(a, b.month, b.branch) }),
    // Telegram ichida fayl yuklab olinmaydi, shuning uchun fayl botga yuboriladi.
    reportfile: (a, b) => sendFile(a, [['ID', 'Xodim', 'Lavozim', 'Filial', 'Ishlagan kun', 'Ishlagan soat', 'Kechikish (marta)', 'Kechikish (daqiqa)', 'Kelmagan kun', "Ta'til kuni", 'Ketdim belgilanmagan'],
      ...report(a, b.month, b.branch).map(r => [r.code, r.name, r.position, r.branch, r.days, (r.work / 60).toFixed(1).replace('.', ','), r.lates, r.lateMin, r.no, r.leave, r.open])],
    `davomat-${b.month}.csv`, `${db.conf('org')}: ${b.month} oyi hisoboti. Excel'da ochiladi.`),
    pay(a, b) {
      boss(a);
      const m = month(b), c = pay.closed(m);
      return { cur: m === H.dayOf(Date.now()).slice(0, 7), closed: c && { who: c.who, day: H.dayOf(c.at) }, rows: pay.slips(m, { branch: +b.branch || null }).map(({ late, no, adj, ...x }) => ({ ...x, lates: late.filter(l => !l.free).length, nos: no.length })) };
    },
    payone(a, b) { boss(a); const m = month(b), e = empOf(a, b.id); return { slip: need(pay.slips(m, { emp: e.id })[0], "Bu oyda hisob yo'q", 404), own: e.salary, closed: !!pay.closed(m) }; },
    salary(a, b) { boss(a); const e = empOf(a, b.id), n = sum(b.salary, 'Oylik'); if (n !== e.salary) setSalary(a, e, n); return {}; },
    // Excel'dan: har qatorda telefon va oylik (oldidan ism bo'lsa ham bo'ladi)
    salaries(a, b) {
      boss(a);
      const lines = String(b.text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean), bad = [];
      need(lines.length, "Ro'yxatni joylashtiring");
      need(lines.length <= 2000, "Bir martada 2000 qatordan ko'p bo'lmasin");
      let done = 0;
      db.tx(() => {
        lines.forEach((l, i) => {
          const c = l.split(/\t|;/).map(x => x.trim()), no = why => bad.push({ n: i + 1, text: l.slice(0, 120), why }), k = c.findIndex(x => digits(x).length === 12 && digits(x).startsWith('998'));
          if (k < 0) return no("telefon noto'g'ri");
          const e = db.get('select id,name,salary from employees where tel9=?', digits(c[k]).slice(-9)), n = money(c.slice(k + 1).filter(Boolean).at(-1));
          if (!e) return no("bunday raqamli xodim yo'q");
          if (!n) return no("oylik noto'g'ri yozilgan");
          db.run('update employees set salary=? where id=?', n, e.id); done++;
        });
        if (done) db.audit(a.name, `Ro'yxatdan ${done} xodimga oylik yozdi`);
      });
      return { done, bad };
    },
    adjust(a, b) {
      boss(a);
      const m = month(b), e = empOf(a, b.id), n = sum(b.amount, 'Summa'), t = need({ bonus: 'Mukofot', advance: 'Avans' }[b.kind], 'Avans yoki mukofotni tanlang');
      openMonth(m); need(n > 0, 'Summani yozing');
      db.run('insert into adjusts(emp_id,month,kind,amount,note,day) values(?,?,?,?,?,?)', e.id, m, b.kind, n, txt(b.note, 100), H.dayOf(Date.now()));
      db.audit(a.name, `${t}: ${e.name}, ${som(n)}`);
      return {};
    },
    adjustdel(a, b) {
      boss(a);
      const x = row('adjusts', b.id, 'Yozuv topilmadi'), e = empOf(a, x.emp_id);
      openMonth(x.month);
      db.run('delete from adjusts where id=?', x.id);
      db.audit(a.name, `${x.kind === 'bonus' ? 'Mukofot' : 'Avans'} o'chirildi: ${e.name}, ${som(x.amount)}`);
      return {};
    },
    excuse(a, b) {
      boss(a);
      const e = empOf(a, b.id);
      need(H.isDay(b.day), 'Sanani tanlang'); openMonth(b.day);
      db.run(b.on ? 'insert or ignore into excused values(?,?)' : 'delete from excused where emp_id=? and day=?', e.id, b.day);
      db.audit(a.name, `Jarima ${b.on ? 'kechirildi' : 'qaytarildi'}: ${e.name}, ${b.day}`);
      return {};
    },
    payconf(a, b) {
      boss(a);
      const f = sum(b.fine, 'Jarima'), c = num(b.cap === '' ? 0 : b.cap, 0, 100, "Chegara 0 dan 100 foizgacha bo'lsin");
      need(f <= 1e6, "Bir daqiqa jarimasi 1 000 000 so'mdan oshmasin");
      db.tx(() => { db.set('fine', f); db.set('fine_cap', c); db.set('pay_absent', b.absent ? 1 : 0); db.set('pay_leave', b.leave ? 1 : 0); db.audit(a.name, `Oylik qoidasi o'zgardi: 1 daqiqa kechikish ${som(f)}`); });
      return {};
    },
    payclose(a, b) {
      boss(a);
      const m = month(b), is = pay.closed(m);
      if (b.on) {
        need(!is, 'Bu oy allaqachon yopilgan'); need(m < H.dayOf(Date.now()).slice(0, 7), 'Oy tugagandan keyin yopiladi');
        pay.close(m, a.name);
      } else { need(is, 'Bu oy ochiq'); pay.reopen(m); }
      db.audit(a.name, `${m.slice(5)}.${m.slice(0, 4)} oyi oyligi ${b.on ? 'yopildi' : 'qayta ochildi'}`);
      return {};
    },
    payfile(a, b) {
      boss(a);
      const m = month(b);
      return sendFile(a, [['ID', 'Xodim', 'Lavozim', 'Filial', 'Oylik', 'Ish kuni', 'Kelgan kun', 'Kechikish (marta)', 'Jarimaga kirgan daqiqa', 'Jarima', 'Kelmagan kun', 'Kelmagan kun uchun', "Ta'til kuni", "Ta'til uchun", 'Ishda bo\'lmagan davr uchun', 'Mukofot', 'Avans', "Qo'lga beriladi"],
        ...pay.slips(m, { branch: +b.branch || null }).map(r => [r.code, r.name, r.position, r.branch, r.salary, r.plan, r.came, r.late.length, r.lateMin, r.fine, r.no.length, r.noSum, r.leave, r.leaveSum, r.outSum, r.bonus, r.advance, r.net ?? 'oylik yozilmagan'])],
      `oylik-${m}.csv`, `${db.conf('org')}: ${m} oyi oyligi${pay.closed(m) ? '' : ' (oy hali yopilmagan)'}. Excel'da ochiladi.`);
    },
    photo(a, b) {
      const f = String(b.f || '');
      need(/^[mr]\d+-\d+-[0-9a-f]{8}\.jpg$/.test(f), 'Rasm topilmadi', 404);
      const o = [db.all('select branch_id from employees where photo=?', f), db.all('select e.branch_id from marks m join employees e on e.id=m.emp_id where m.photo=?', f), db.all('select branch_id from applications where photo=?', f)].flat();
      need(o.length, 'Rasm topilmadi', 404); need(!a.branch_id || o.some(x => x.branch_id === a.branch_id), "Bu filialga ruxsatingiz yo'q", 403);
      const p = path.join(photos, f);
      need(fs.existsSync(p), 'Rasm topilmadi', 404);
      return fs.promises.readFile(p).then(x => ({ src: 'data:image/jpeg;base64,' + x.toString('base64') }));
    },
    branch(a, b) {
      boss(a);
      const name = need(txt(b.name, 80), 'Filial nomini yozing'), [lat, lng] = place(b.place), r = num(b.radius, 20, 5000, "Masofa 20 dan 5000 metrgacha bo'lsin"), s = row('schedules', b.schedule_id, 'Jadvalni tanlang');
      if (b.id) { row('branches', b.id, 'Filial topilmadi'); db.run('update branches set name=?,lat=?,lng=?,radius=?,schedule_id=? where id=?', name, lat, lng, r, s.id, +b.id); }
      else db.run('insert into branches(name,lat,lng,radius,schedule_id,code) values(?,?,?,?,?,?)', name, lat, lng, r, s.id, newCode());
      db.audit(a.name, `Filial saqlandi: ${name}`);
      return {};
    },
    branchdel(a, b) {
      boss(a);
      const x = row('branches', b.id, 'Filial topilmadi');
      need(db.get('select count(*) n from branches').n > 1, 'Kamida bitta filial qolishi kerak');
      need(!['employees', 'admins', 'applications'].some(t => db.get(`select 1 from ${t} where branch_id=?`, x.id)), "Bu filialda xodim, rahbar yoki ariza bor. Avval ularni boshqa filialga o'tkazing");
      db.run('update visitors set branch_id=null where branch_id=?', x.id);
      db.run('delete from branches where id=?', x.id);
      db.audit(a.name, `Filial o'chirildi: ${x.name}`);
      return {};
    },
    newlink(a, b) {
      const x = row('branches', b.id, 'Filial topilmadi');
      scope(a, x.id);
      db.run('update branches set code=? where id=?', newCode(), x.id);
      db.run('update visitors set branch_id=null where branch_id=?', x.id);
      db.audit(a.name, `Taklif havolasi yangilandi: ${x.name}`);
      return {};
    },
    // Haftalik jadval. Katak: [boshi, oxiri, belgi]; dam bo'lsa boshi 0. belgi: 1 alohida o'zgartirilgan, 2 ta'til, 4 bayram
    grafik(a, b) {
      need(H.isDay(b.day), 'Sanani tanlang');
      const br = branchArg(a, b.branch), w = monday(b.day), days = Array.from({ length: 7 }, (_, i) => H.addDays(w, i)), t = H.dayOf(Date.now());
      const G = grafik.load(w < t ? w : t, days[6] > t ? days[6] : t), lv = new Set(db.all('select emp_id,day from leaves where day between ? and ?', w, days[6]).map(x => x.emp_id + '|' + x.day)), n = {}, names = {};
      const rows = db.all('select * from employees where active=1 and same=0 and (? is null or branch_id=?) order by name, ext', br, br).map(e => {
        const sm = new Set(), k = G.sid(e, t); n[k] = (n[k] || 0) + 1; names[k] = G.name(k);
        const c = days.map(d => { const g = G.plan(e, d); sm.add(g.id); names[g.id] = G.name(g.id); return [g.plan?.[0] || 0, g.plan?.[1] || 0, (g.own ? 1 : 0) + (lv.has(e.id + '|' + d) ? 2 : 0) + (g.hol ? 4 : 0)]; });
        return { id: e.id, name: e.name, position: e.position, branch_id: e.branch_id, code: e.code, sm: [...sm], c };
      });
      return { days, hol: Object.fromEntries(days.filter(d => G.hol.has(d)).map(d => [d, G.hol.get(d)])), n, names, rows };
    },
    grafikfile(a, b) {
      need(isMonth(b.month), 'Oyni tanlang');
      const br = branchArg(a, b.branch), first = b.month + '-01', last = H.addDays(H.addDays(first, 31).slice(0, 8) + '01', -1), days = []; for (let d = first; d <= last; d = H.addDays(d, 1)) days.push(d);
      const G = grafik.load(first, last), lv = new Set(db.all('select emp_id,day from leaves where day between ? and ?', first, last).map(x => x.emp_id + '|' + x.day)), nm = Object.fromEntries(db.all('select id,name from branches').map(x => [x.id, x.name]));
      return sendFile(a, [['ID', 'Xodim', 'Lavozim', 'Filial', 'Smena', ...days.map(d => `${+d.slice(8)}-${['yak', 'du', 'se', 'chor', 'pay', 'ju', 'shan'][H.weekday(d)]}`), 'Ish kuni'],
        ...db.all('select * from employees where active=1 and same=0 and (? is null or branch_id=?) order by name, ext', br, br).map(e => {
          let k = 0; const sm = new Set();
          const c = days.map(d => { const g = G.plan(e, d); sm.add(G.name(g.id)); if (lv.has(e.id + '|' + d)) return "ta'til"; if (g.hol) return 'bayram'; if (!g.plan) return 'dam'; k++; return g.plan.join('–'); });
          return [e.code, e.name, e.position, nm[e.branch_id], [...sm].join(', '), ...c, k];
        })], `grafik-${b.month}.csv`, `${db.conf('org')}: ${b.month} oyi ish grafigi. Excel'da ochiladi.`);
    },
    // Bitta xodimning bitta kuni: boshqa soat, dam yoki smena bo'yicha qaytarish
    shift(a, b) {
      const e = empOf(a, b.id), day = b.day; yil(day); openMonth(day);
      const g0 = grafik.load(day, day, e.id).plan(e, day);
      db.tx(() => {
        if (b.kind === 'reset') db.run('delete from shifts where emp_id=? and day=?', e.id, day);
        else {
          need(b.kind === 'off' || (b.kind === 'work' && H.isTime(b.start) && H.isTime(b.end)), "Vaqtni 09:00 ko'rinishida yozing");
          db.run('insert or replace into shifts values(?,?,?,?)', e.id, day, b.kind === 'off' ? null : b.start, b.kind === 'off' ? null : b.end);
        }
        const k = [-1, 0, 1].map(i => { const d = H.addDays(day, i), x = grafik.load(d, d, e.id).plan(e, d).plan; return x && H.span(d, x); });
        need(!((k[0] && k[1] && k[0][1] > k[1][0]) || (k[1] && k[2] && k[1][1] > k[2][0])), "Bu vaqt qo'shni kundagi tungi smena bilan ustma-ust tushyapti");
        toqnash(e.code, H.addDays(day, -1), 2);
      });
      const g = grafik.load(day, day, e.id).plan(e, day), t = g.plan ? vaqt(g.plan) : 'dam';
      if (String(g.plan) !== String(g0.plan)) {
        db.audit(a.name, `Grafikni o'zgartirdi: ${e.name}, ${day}, ${t}`);
        if (day >= H.dayOf(Date.now())) bg(tg.tell([[tgOf(e.code), `Grafigingiz o'zgardi. ${sana(day)}: ${g.plan ? t + ' ishlaysiz' : 'dam olasiz'}`]]));
      }
      return {};
    },
    assign(a, b) {
      const s = row('schedules', b.schedule_id, 'Smenani tanlang'); need(!s.off, 'Bu smena ishlatilmaydi');
      need(Array.isArray(b.ids) && b.ids.length, 'Xodimlarni belgilang'); need(b.ids.length <= 5000, "Bir martada 5000 xodimdan ko'p bo'lmasin");
      yil(b.from); openFrom(b.from);
      return { n: beri(a, [...new Set(b.ids)].map(id => empOf(a, id)), s, b.from) };
    },
    schedule(a, b) {
      boss(a);
      const t = H.dayOf(Date.now()), name = need(txt(b.name), 'Smena nomini yozing'), g = num(b.grace, 0, 120, "Jarimasiz vaqt 0 dan 120 daqiqagacha bo'lsin"), start = b.start || null;
      need(!start || H.isDay(start), '1-kun sanasini tanlang');
      const d = pattern(b.days, !!start), from = b.from || t;
      if (b.id) {
        const s = row('schedules', b.id, 'Smena topilmadi'), vaqti = s.days !== d || s.start !== start;
        if (vaqti || s.grace !== g) { yil(from); openFrom(from); }
        db.tx(() => { if (vaqti || s.grace !== g) grafik.change(s, from, d, start, g); db.run('update schedules set name=? where id=?', name, s.id); });
        if (vaqti) { const G = grafik.load(from, from); bg(tg.tell(db.all('select e.*, m.tg_id kimga from employees e join employees m on m.code=e.code and m.tg_id is not null where e.active=1 and e.same=0').filter(e => G.sid(e, from) === s.id).map(e => [e.kimga, `Ish vaqtingiz ${sana(from)}dan o'zgaradi: ${name}\n${matn({ days: JSON.parse(d), start })}`]))); }
      } else db.run('insert into schedules(name,days,grace,start) values(?,?,?,?)', name, d, g, start);
      db.audit(a.name, `Smena saqlandi: ${name}`);
      return {};
    },
    scheduledel(a, b) {
      boss(a);
      const x = row('schedules', b.id, 'Smena topilmadi'), t = H.dayOf(Date.now()), G = grafik.load(t, t);
      need(!db.get('select 1 from branches where schedule_id=?', x.id), "Bu smena filialda yangi xodimlarga beriladi. Avval Filiallar bo'limida boshqasini tanlang");
      const n = db.all('select * from employees where active=1 and same=0').filter(e => G.sid(e, t) === x.id || db.get('select 1 from assigns where emp_id=? and schedule_id=? and day>?', e.id, x.id, t)).length;
      need(!n, `Bu smenada ${n} xodim bor. Avval ularga boshqa smena bering`);
      // Ilgari shu smenada ishlaganlar bo'lsa, eski davomat buzilmasligi uchun faqat ro'yxatdan olinadi
      if (db.get('select 1 from employees where schedule_id=? union select 1 from assigns where schedule_id=?', x.id, x.id)) db.run('update schedules set off=1 where id=?', x.id);
      else db.tx(() => { db.run('delete from olds where schedule_id=?', x.id); db.run('delete from schedules where id=?', x.id); });
      db.audit(a.name, `Smena o'chirildi: ${x.name}`);
      return {};
    },
    holiday(a, b) {
      boss(a);
      need(H.isDay(b.day), 'Sanani tanlang');
      if (b.off) db.run('delete from holidays where day=?', b.day);
      else db.run('insert or replace into holidays values(?,?)', b.day, need(txt(b.name), 'Bayram nomini yozing'));
      db.audit(a.name, `Bayram ${b.off ? "o'chirildi" : "qo'shildi"}: ${b.day}`);
      return {};
    },
    conf(a, b) {
      boss(a);
      if (b.key === 'org') db.set('org', need(txt(b.value, 80), 'Kompaniya nomini yozing'));
      else if (b.key === 'report') { need(b.value === '' || H.isTime(b.value), "Vaqt noto'g'ri"); db.set('report', b.value); }
      else { need(['rem_before', 'rem_miss', 'rem_out', 'face'].includes(b.key), "Noma'lum sozlama"); db.set(b.key, b.value ? '1' : '0'); }
      db.audit(a.name, `${{ org: "Kompaniya nomi o'zgardi", report: "Ertalabki xabar o'zgardi", rem_before: "Ishdan oldingi eslatma o'zgardi", rem_miss: "Keldim bosilmagandagi eslatma o'zgardi", rem_out: "Ketdim eslatmasi o'zgardi", face: b.value ? 'Yuz tekshiruvi yoqildi' : "Yuz tekshiruvi o'chirildi" }[b.key] || "Sozlama o'zgardi"}`);
      return {};
    },
    adminlink(a, b) {
      boss(a);
      const br = b.branch ? row('branches', b.branch, 'Filial topilmadi').id : null;
      return { link: `https://t.me/${botName()}?start=r-${tg.token1('rahbar', { branch: br }, 864e5)}` };
    },
    parol(a, b) { // har rahbar o'ziga panelga kirish login+parolini o'rnatadi
      const login = String(b.login || '').trim().toLowerCase();
      need(/^[a-z0-9_.]{3,24}$/.test(login), "Login 3–24 ta kichik harf, raqam yoki _ . belgidan iborat bo'lsin");
      need(!db.get('select 1 from admins where login=? and tg_id!=?', login, a.tg_id), 'Bu login band, boshqasini tanlang');
      const parol = String(b.parol || '');
      need(parol.length >= 5, "Parol kamida 5 ta belgidan iborat bo'lsin");
      db.run('update admins set login=?, pass=? where tg_id=?', login, hashPass(parol), a.tg_id);
      db.audit(a.name, "Panelga kirish login/parolini o'rnatdi");
      return { ok: true, login };
    },
    admindel(a, b) {
      boss(a);
      const x = need(admin(+b.id || 0), 'Rahbar topilmadi', 404);
      need(x.tg_id !== a.tg_id, "O'zingizni o'chira olmaysiz");
      db.run('delete from admins where tg_id=?', x.tg_id);
      db.run("delete from tokens where kind in('sess','kirish') and data=?", JSON.stringify({ id: x.tg_id }));
      db.audit(a.name, `Rahbarlikdan oldi: ${x.name}`);
      bg(tg.menu(x.tg_id));
      return {};
    },
    // Kamera kompyuteri uchun kalit: bir marta ko'rsatiladi, bazada faqat sha256 i turadi
    camadd(a, b) {
      boss(a);
      const name = need(txt(b.name), 'Kamera nomini yozing'), key = crypto.randomBytes(24).toString('base64url');
      db.run('insert into cams(name,key,at) values(?,?,?)', name, sha(key), Date.now());
      db.audit(a.name, `Kamera qo'shildi: ${name}`);
      return { key, url: db.conf('url') };
    },
    camdel(a, b) {
      boss(a);
      const x = row('cams', b.id, 'Kamera topilmadi');
      db.run('delete from cams where id=?', x.id);
      db.audit(a.name, `Kamera o'chirildi: ${x.name}`);
      return {};
    },
    audit(a) {
      boss(a);
      return { rows: db.all('select at,who,what from audit order by id desc limit 100').map(r => ({ ...r, at: `${H.dayOf(r.at)} ${H.hm(r.at)}` })) };
    }
  };

  function session(cookie) {
    const t = /(?:^|;\s*)xp=([0-9a-f]{64})/.exec(cookie || '')?.[1];
    const s = t && db.get("select data from tokens where code=? and kind='sess' and exp>?", sha(t), Date.now());
    return s ? json(s.data).id : null;
  }
  const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : null);
  // Javobdagi server yozgan matnlar; odam yozgani (ism, lavozim, so'rov) o'zgarmaydi
  const MATN = { me: ['vaqt'], mark: ['vaqt'], 'p/inbox': ['why', 'adash'], 'p/empsave': ['adash'], 'p/import': ['why'], 'p/salaries': ['why'], 'p/audit': ['what'] };
  const ogir = (o, k) => { for (const x in o) if (typeof o[x] === 'string') { if (k.includes(x)) o[x] = tr(o[x], 'ru'); } else if (o[x] && typeof o[x] === 'object') ogir(o[x], k); };
  return async function handle(route, body, cookie) {
    const r = await javob(route, body, cookie), k = r[1]?.error ? ['error'] : MATN[route];
    if (body.til === 'ru' && k) ogir(r[1], k);
    return r;
  };
  async function javob(route, body, cookie) {
    try {
      const [g, k] = route.split('/');
      if (route === 'brend') return [200, { org: db.conf('org') || '' }]; // kirish sahifasi uchun kompaniya nomi (ochiq)
      if (route === 'login') { // panelga kirish: login+parol yoki botdan bir martalik havola
        let uid;
        if (body.k) uid = need(tg.useToken('kirish', body.k), 'Havola eskirgan yoki ishlatilgan. Botdan yangisini oling', 401).id;
        else { const lg = String(body.login || '').trim().toLowerCase(); const a = lg && db.get('select * from admins where login=?', lg); need(a && checkPass(String(body.parol || ''), a.pass), 'Login yoki parol xato', 401); uid = a.tg_id; }
        const s = crypto.randomBytes(32).toString('hex');
        db.run('insert into tokens values(?,?,?,?)', sha(s), 'sess', JSON.stringify({ id: uid }), Date.now() + 7 * 864e5);
        return [200, {}, `xp=${s}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800`];
      }
      if (g === 'kamera') { // filialdagi kamera kompyuteri: Telegram emas, kalit bilan kiradi
        const c = need(typeof body.kalit === 'string' && body.kalit && db.get('select * from cams where key=?', sha(body.kalit)), "Kamera kaliti noto'g'ri yoki o'chirilgan. Panelda Umumiy sozlamalar, Kameralar bo'limidan yangisini oling", 401);
        db.run('update cams set seen=? where id=?', Date.now(), c.id);
        return [200, await need(own(kam, k), 'topilmadi', 404)(c, body)];
      }
      let id = json(signed(body.initData)?.get('user') ?? null)?.id;
      if (g === 'p') {
        id ||= session(cookie);
        need(id, 'Panelni botdagi tugma orqali oching', 401);
        const a = need(admin(id), 'Bu sahifa faqat rahbar uchun', 403);
        return [200, await need(own(P, k), 'topilmadi', 404)(a, body)];
      }
      need(id, 'Ilovani bot ichidan oching', 401);
      return [200, await need(own(me, g), 'topilmadi', 404)(emp(id) || (() => { throw Object.assign(new Err("Avval ro'yxatdan o'ting", 403), { kod: 'royxat' }); })(), body)];
    } catch (e) {
      if (e instanceof Err) return [e.code, { error: e.message, ...(e.yuz ? { yuz: true } : {}), ...(e.kod ? { kod: e.kod } : {}) }];
      console.error('api', route, e);
      return [500, { error: 'Server xatosi. Birozdan keyin qayta urining' }];
    }
  }
};
