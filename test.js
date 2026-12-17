// To'liq oqim soxta Telegram serveri bilan: node --test test.js  (haqiqiy botga tegmaydi)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');
const H = require('./hisob');

const TOKEN = '1:test', BOSS = 100, ALI = 200, VALI = 300, BEGONA = 400, FB = 500;
const JPG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'xodim-test-'));
let tgs, app, sent = [], queue = [], mid = 1, uid = 1, port, appPort, out = '';
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, t = 5000) => { for (const e = Date.now() + t; Date.now() < e; await wait(20)) { const r = f(); if (r) return r; } throw new Error('kutilgan narsa kelmadi: ' + f + '\n' + out); };

const sign = o => {
  const s = Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const k = crypto.createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  return new URLSearchParams({ ...o, hash: crypto.createHmac('sha256', k).update(s).digest('hex') }).toString();
};
const now = () => Math.floor(Date.now() / 1000);
const init = id => sign({ auth_date: now(), user: JSON.stringify({ id, first_name: 'T' + id }) });
const JOY = { lat: 41.3111, lng: 69.2406 }, XARITA = '41.311081, 69.240562';
const api = async (r, id, b = {}, h = {}) => {
  const x = await fetch(`http://localhost:${appPort}/api/${r}`, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify({ initData: id ? init(id) : '', ...b }) });
  const j = await x.json(); return { cookie: x.headers.get("set-cookie"), ...j, id_code: j.code, code: x.status };
};
const from = id => ({ id, is_bot: false, first_name: 'Ism' + id, last_name: 'Fam' });
const write = (id, text) => queue.push({ update_id: uid++, message: { message_id: mid++, date: now(), chat: { id, type: 'private' }, from: from(id), text, ...(text.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] } : {}) } });
const xat = (id, o) => queue.push({ update_id: uid++, message: { message_id: mid++, date: now(), chat: { id, type: 'private' }, from: from(id), ...o } });
const raqam = (id, phone, kim = id) => xat(id, { contact: { user_id: kim, phone_number: phone, first_name: 'x' } });
const surat = (id, file = 'x.jpg') => xat(id, { photo: [{ file_id: 'kichik', file_unique_id: 'a', width: 90, height: 90 }, { file_id: file, file_unique_id: 'b', width: 800, height: 800 }, { file_id: 'katta', file_unique_id: 'c', width: 2560, height: 2560 }] });
// Nimadir yuboriladi va shundan KEYIN kelgan javob kutiladi
const javob = async (id, f, re) => { const n = sent.length; f(); return until(() => sent.slice(n).find(m => +m.chat_id === id && re.test(m.text || m.caption || ''))); };
const royxat = async (id, ism, ish) => { // raqamdan keyingi savollar
  await javob(id, () => write(id, ism), /Qaysi ishda ishlaysiz/); await javob(id, () => write(id, ish), /Yuzingizni suratga olib/);
  const m = await javob(id, () => surat(id), /Hammasi to'g'rimi/); assert.equal(m.m, 'sendPhoto'); return m;
};
const press = (id, data) => queue.push({ update_id: uid++, callback_query: { id: String(uid), from: from(id), chat_instance: '1', data, message: { message_id: 1, date: now(), chat: { id, type: 'private' }, text: 'x' } } });
const lastTo = (id, re) => sent.findLast(m => +m.chat_id === id && re.test(m.text || m.caption || ''));
const start = () => new Promise(ok => {
  app = spawn(process.execPath, ['index.js'], { cwd: __dirname, env: { ...process.env, BOT_TOKEN: TOKEN, APP_URL: 'https://x.test', PORT: appPort, DATA_DIR: DIR, TG_API: `http://localhost:${port}`, ADMIN_ID: '' } });
  const f = d => { out += d; if (/ishlayapti/.test(out)) ok(); };
  app.stdout.on('data', f); app.stderr.on('data', f);
});

before(async () => {
  tgs = http.createServer((q, s) => {
    const c = []; q.on('data', d => c.push(d)); q.on('end', async () => {
      const m = q.url.split('/').pop().split('?')[0], raw = Buffer.concat(c).toString('latin1'), ok = r => { s.setHeader('content-type', 'application/json'); s.end(JSON.stringify({ ok: true, result: r })); };
      if (q.url.startsWith('/file/')) return s.end(m === 'x.jpg' ? Buffer.from([0xff, 0xd8, 0xff, 0xd9]) : Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from(m)]));
      let b = {};
      if (/json/.test(q.headers['content-type'] || '')) b = JSON.parse(Buffer.concat(c).toString());
      else for (const x of raw.matchAll(/name="(\w+)"\r\n(?:[^\r]+\r\n)*\r\n([\s\S]*?)\r\n--/g)) b[x[1]] = Buffer.from(x[2], 'latin1').toString();
      if (m === 'getMe') return ok({ id: 1, is_bot: true, first_name: 'X', username: 'sinov_bot' });
      if (m === 'getFile') return ok({ file_id: b.file_id, file_unique_id: 'z', file_path: b.file_id });
      if (m === 'getUpdates') { for (let i = 0; i < 20 && !queue.length; i++) await wait(20); return ok(queue.splice(0)); }
      sent.push({ m, ...b }); ok(/^send/.test(m) ? { message_id: mid++, date: 1, chat: { id: +b.chat_id, type: 'private' } } : true);
    });
  });
  await new Promise(r => tgs.listen(0, r)); port = tgs.address().port;
  const t = http.createServer(); await new Promise(r => t.listen(0, r)); appPort = t.address().port; await new Promise(r => t.close(r));
  { const d = require('./db')(DIR); for (let id = 100; id <= 900; id++) d.run("insert or ignore into langs values(?,'uz')", id); d.close(); } // til tanlash oynasi alohida sinaladi
  await start();
});
after(() => { app.kill(); tgs.closeAllConnections(); tgs.close(); setTimeout(() => fs.rmSync(DIR, { recursive: true, force: true }), 300); });

test('kechikish va holat hisobi', () => {
  const day = '2026-12-16', m = (type, t) => ({ type, time: H.at(day, t) }), base = { day, plan: ['09:00', '18:00'], grace: 5, now: H.at(day, '20:00') };
  assert.equal(H.hm(H.at(day, '00:05')), '00:05'); assert.equal(H.dayOf(H.at(day, '00:05')), day);
  assert.equal(H.stat({ ...base, marks: [m('in', '09:05')] }).st, 'ok');
  const r = H.stat({ ...base, marks: [m('in', '09:20'), m('out', '13:00'), m('in', '14:00'), m('out', '18:00')] });
  assert.deepEqual([r.st, r.late, r.work, r.in, r.out], ['late', 15, 460, '09:20', '18:00']);
  assert.equal(H.stat(base).st, 'no');
  const j = t => { const x = H.stat({ ...base, grace: 15, marks: [m('in', t)] }); return [x.st, x.late]; }; // birinchi 15 daqiqa jarimasiz
  assert.deepEqual([j('09:15'), j('09:16'), j('09:20')], [['ok', 0], ['late', 1], ['late', 5]]);
  assert.equal(H.stat({ ...base, now: H.at(day, '09:03') }).st, 'wait');
  assert.equal(H.stat({ ...base, holiday: true }).st, 'off');
  assert.equal(H.stat({ ...base, leave: true }).st, 'leave');
  assert.equal(H.stat({ ...base, since: '2026-12-17' }).st, 'none');
});

test("to'liq oqim", async () => {
  // Birinchi rahbar: bir martalik havola
  const code = /start=(r-[0-9a-f]+)/.exec(out)[1];
  write(BOSS, '/start ' + code); await until(() => lastTo(BOSS, /Siz rahbarsiz. Avval/));
  write(BEGONA, '/start ' + code); await until(() => lastTo(BEGONA, /eskirgan yoki ishlatilgan/));
  assert.equal((await api('p/boot', BEGONA)).code, 403);
  assert.equal((await api('p/boot', 0)).code, 401);

  // Sozlash: hamma kun 00:00–23:59, sinov istalgan soatda o'tadi
  assert.equal((await api('p/boot', BOSS)).setup, true);
  assert.equal((await api('p/setup', BOSS, { org: 'Demo', branch: 'Ofis', days: Array(7).fill(['25:00', '09:00']) })).code, 400);
  assert.match((await api('p/setup', BOSS, { org: 'Demo', branch: 'Ofis', days: Array(7).fill(['00:00', '23:59']) })).error, /ish joyini belgilang/);
  assert.equal((await api('p/setup', BOSS, { org: 'Demo', branch: 'Ofis', place: '41.311081, 69.240562', days: Array(7).fill(['00:00', '23:59']) })).code, 200);
  assert.equal((await api('p/conf', BOSS, { key: 'face', value: false })).code, 200); // soxta rasmlarda yuz yo'q; yuz alohida sinaladi
  let B = await api('p/boot', BOSS); assert.equal(B.org, 'Demo'); assert.deepEqual([B.branches[0].lat, B.branches[0].radius], [41.311081, 300]);

  // Havolasiz begona o'tolmaydi
  const tel = await javob(BEGONA, () => write(BEGONA, 'salom'), /Xush kelibsiz/); assert.match(JSON.stringify(tel.reply_markup), /request_contact/);
  await javob(BEGONA, () => raqam(BEGONA, '998900000200', ALI), /boshqa odamning raqami/);
  await javob(BEGONA, () => raqam(BEGONA, '998900000400'), /ro'yxatda yo'q/); await javob(BEGONA, () => write(BEGONA, 'Begona Odam'), /ro'yxatda yo'q/);

  // Taklif havolasi -> chatda savollar -> ariza -> rad -> qayta -> tasdiq
  await javob(ALI, () => write(ALI, '/start f-' + B.branches[0].code), /Demo, Ofis[\s\S]*1\/4/);
  await javob(ALI, () => write(ALI, '998900000200'), /1\/4/); // qo'lda yozilgan raqam olinmaydi
  await javob(ALI, () => raqam(ALI, '+998900000200'), /2\/4/);
  await javob(ALI, () => write(ALI, 'ali'), /birga yozing[\s\S]*2\/4/); await javob(ALI, () => surat(ALI), /2\/4/);
  await javob(ALI, () => write(ALI, 'aliyev ali'), /3\/4/); await javob(ALI, () => write(ALI, '123'), /3\/4/);
  await javob(ALI, () => write(ALI, 'sotuvchi'), /4\/4/); await javob(ALI, () => write(ALI, 'mana'), /Endi rasm kerak/);
  await javob(ALI, () => xat(ALI, { document: { file_id: 'd', file_unique_id: 'd' } }), /oddiy rasm qilib/);
  await javob(ALI, () => surat(ALI), /Aliyev Ali\n\+998900000200\nLavozim: Sotuvchi\nFilial: Ofis/);
  assert.equal((await api('me', ALI)).kod, 'royxat');
  await javob(ALI, () => press(ALI, 'reg:ok'), /Ma'lumotingiz rahbarda/); press(ALI, 'reg:ok'); press(ALI, 'reg:yangi'); await wait(150);
  const kb = async re => JSON.parse((await until(() => { const m = lastTo(BOSS, re); return m?.m === 'sendPhoto' && m; })).reply_markup).inline_keyboard[0];
  const k1 = await kb(/Aliyev Ali/); assert.equal(sent.filter(m => +m.chat_id === BOSS && m.m === 'sendPhoto').length, 1, 'ikki marta bosilsa bitta ariza');
  press(BEGONA, k1[0].callback_data); await wait(150); assert.equal((await api('me', ALI)).code, 403, 'begona tasdiqlay olmaydi');
  press(BOSS, k1[1].callback_data); await until(() => lastTo(ALI, /tasdiqlanmadi/));
  await javob(ALI, () => write(ALI, 'nega?'), /tasdiqlanmadi/); await javob(ALI, () => press(ALI, 'reg:yangi'), /2\/4/); await royxat(ALI, 'Aliyev Ali', 'Sotuvchi'); press(ALI, 'reg:ok');
  const k2 = await kb(/Qayta yubordi \(2/);
  press(BOSS, k1[0].callback_data); await wait(150); assert.equal((await api('me', ALI)).code, 403, 'eski tugma ishlamaydi');
  press(BOSS, k2[0].callback_data); await until(() => lastTo(ALI, /Ishga qo'shildingiz/));

  // Rahbar o'zi ham xodim: tasdiq kutmaydi. Taklif xabari tayyor matn bo'lib chiqadi
  const R = 101; assert.equal((await api('p/men', BEGONA)).code, 403);
  write(R, '/start ' + (await api('p/adminlink', BOSS, {})).link.split('start=')[1]); await until(() => lastTo(R, /Demo/)); press(R, 'tak'); await until(() => lastTo(R, /START ni bosing[\s\S]*sinov_bot\?start=f-/));
  await javob(R, () => press(R, 'men'), /1\/4/); await javob(R, () => write(R, '/start'), /Demo/); await javob(R, () => write(R, 'salom'), /hali hech kim kelmadi|Demo/); // /start menyuga qaytaradi
  await javob(R, () => press(R, 'men'), /1\/4/); await javob(R, () => raqam(R, '998900000101'), /2\/4/);
  await royxat(R, 'Bosh Rahbar', 'Direktor'); await javob(R, () => press(R, 'reg:ok'), /Ishga qo'shildingiz, Bosh Rahbar/); assert.equal((await api('me', R)).code, 200);
  write(R, 'salom'); await until(() => /Keldim/.test(lastTo(R, /<b>Demo/)?.reply_markup && JSON.stringify(lastTo(R, /<b>Demo/).reply_markup)));
  const rid = (await api('me', R)).ish; await api('p/empoff', BOSS, { id: rid }); const rr = new (require('node:sqlite').DatabaseSync)(path.join(DIR, 'xodim.db')); rr.prepare('delete from employees where id=?').run(rid); rr.prepare('delete from admins where tg_id=?').run(R); rr.close();

  // Keldim/Ketdim: joylashuv va tartib
  const near = { ...JOY, photo: JPG };
  assert.equal((await api('joy', ALI)).kod, 'joy'); assert.equal((await api('joy', ALI, { lat: 41.32, lng: 69.2406 })).kod, 'uzoq');
  assert.equal((await api('joy', ALI, { lat: 41.3135, lng: 69.2406 })).code, 200, '270 metr'); assert.equal((await api('joy', ALI, { lat: 41.3141, lng: 69.2406 })).kod, 'uzoq', '340 metr');
  assert.equal((await api('mark', ALI, { ...near, lat: 41.3141, type: 'in' })).kod, 'uzoq', 'server ham tekshiradi');
  assert.match((await api('mark', ALI, { type: 'in', photo: JPG })).error, /Joylashuv aniqlanmadi/);
  assert.match((await api('mark', ALI, { ...near, lat: 41.32, type: 'in' })).error, /uzoqdasiz/);
  assert.match((await api('mark', ALI, { ...near, type: 'out' })).error, /Avval/);
  assert.match((await api('mark', ALI, { ...near, type: 'in', photo: 'data:image/jpeg;base64,AAAA' })).error, /yaroqsiz/);
  assert.equal((await api('mark', ALI, { ...near, type: 'in' })).code, 200);
  assert.match((await api('mark', ALI, { ...near, type: 'in' })).error, /hozir ishdasiz/);
  const day = B.today, d = (await api('p/day', BOSS, { day })).rows;
  assert.equal(d.length, 1); assert.ok(d[0].in && d[0].open);
  const one = await api('p/dayone', BOSS, { id: d[0].id, day });
  assert.match((await api('p/photo', BOSS, { f: one.marks[0].photo })).src, /^data:image/);
  assert.equal((await api('p/photo', BOSS, { f: '../xodim.db' })).code, 404);

  // Kechagi kunni qo'lda tuzatish, ta'til, hisobot
  const y = H.addDays(day, -1);
  assert.equal((await api('p/dayfix', BOSS, { id: d[0].id, day: y, in: '10:00', out: '09:00' })).code, 400);
  assert.equal((await api('p/dayone', BOSS, { id: d[0].id, day: y })).marks.length, 0, "xato bo'lsa hech narsa yozilmaydi");
  assert.equal((await api('p/dayfix', BOSS, { id: d[0].id, day: y, in: '10:00', out: '12:30' })).code, 200);
  const rep = (await api('p/report', BOSS, { month: y.slice(0, 7) })).rows[0];
  assert.ok(rep.work >= 150 && rep.lates >= 1);
  assert.equal((await api('p/reportfile', BOSS, { month: y.slice(0, 7) })).code, 200); assert.ok(sent.some(m => m.m === 'sendDocument'));
  assert.equal((await api('p/leave', BOSS, { id: d[0].id, day: H.addDays(day, 1), to: H.addDays(day, 3), on: 1 })).code, 200);
  assert.equal((await api('p/day', BOSS, { day: H.addDays(day, 2) })).rows[0].st, 'leave');

  // Oylik: faqat bosh rahbar, yopilgan oyda davomat ham qulflanadi
  const mon = day.slice(0, 7), eid = d[0].id, prevM = H.addDays(mon + '-01', -1).slice(0, 7), prevD = prevM + '-10';
  assert.equal((await api('oylik', ALI)).code, 400);
  assert.equal((await api('p/salary', BOSS, { id: eid, salary: 'abc' })).code, 400);
  assert.equal((await api('p/salary', BOSS, { id: eid, salary: '3 100 000' })).code, 200);
  assert.equal((await api('p/adjust', BOSS, { id: eid, month: mon, kind: 'advance', amount: '100 000', note: 'naqd' })).code, 200);
  const sl = (await api('p/payone', BOSS, { id: eid, month: mon })).slip; assert.equal(sl.advance, 1e5); assert.equal(sl.salary, 31e5);
  assert.equal((await api('oylik', ALI)).slips[0].net, sl.net);
  if (sl.late.length) { assert.equal((await api('p/excuse', BOSS, { id: eid, day: sl.late[0].day, on: 1 })).code, 200); assert.ok((await api('p/payone', BOSS, { id: eid, month: mon })).slip.fine < sl.fine); }
  assert.equal((await api('p/adjustdel', BOSS, { id: sl.adj[0].id })).code, 200);
  const bulk = await api('p/salaries', BOSS, { text: 'Ali\t90 000 02 00\t4 000 000\n901112233;5000000\n900000200;xato' }); assert.deepEqual([bulk.done, bulk.bad.length], [1, 2]);
  assert.equal((await api('p/payclose', BOSS, { month: mon, on: 1 })).code, 400, 'tugamagan oy yopilmaydi');
  assert.equal((await api('p/payclose', BOSS, { month: prevM, on: 1 })).code, 200);
  assert.match((await api('p/dayfix', BOSS, { id: eid, day: prevD, in: '10:00' })).error, /yopilgan/); assert.match((await api('p/leave', BOSS, { id: eid, day: prevD, on: 1 })).error, /yopilgan/);
  assert.equal((await api('p/payclose', BOSS, { month: prevM, on: 0 })).code, 200);
  assert.equal((await api('p/payconf', BOSS, { fine: '1 000', cap: '', absent: true, leave: true })).code, 200);
  assert.equal((await api('p/payfile', BOSS, { month: mon })).code, 200);

  // So'rov
  assert.equal((await api('request', ALI, { note: 'Ertaga kech kelaman' })).code, 200);
  const rq = await until(() => lastTo(BOSS, /Ertaga kech kelaman/));
  press(BOSS, (typeof rq.reply_markup === 'string' ? JSON.parse(rq.reply_markup) : rq.reply_markup).inline_keyboard[0][0].callback_data);
  await until(() => lastTo(ALI, /So'rovingizga ruxsat berildi/)); assert.equal((await api('me', ALI)).reqs[0].status, 'ok');

  // Ro'yxatdan qo'shish -> raqam bilan tasdiqsiz ulanish
  const im = await api('p/import', BOSS, { branch_id: 1, text: 'Valiyev Vali\t90 000 03 00\tHaydovchi\nXato qator\nTakror; 900000200; x' });
  assert.equal(im.added, 1); assert.equal(im.bad.length, 2);
  await javob(VALI, () => write(VALI, '/start'), /Telefon raqamingizni tekshiramiz/); await javob(VALI, () => raqam(VALI, '998900000300'), /Xush kelibsiz, Valiyev Vali/); await until(() => /Keldim/.test(JSON.stringify(lastTo(VALI, /Valiyev Vali/).reply_markup || ''))); assert.equal((await api('me', VALI)).name, 'Valiyev Vali');

  // Filial rahbari faqat o'z filialini ko'radi
  assert.equal((await api('p/branch', BOSS, { name: 'Filial 2', place: XARITA, radius: 100, schedule_id: 1 })).code, 200);
  const link = (await api('p/adminlink', BOSS, { branch: 2 })).link;
  // Bosh rahbar havolani o'zi sinab bossa, bosh rahbarligicha qoladi va havola egasiga ishlaydi
  await javob(BOSS, () => write(BOSS, '/start ' + link.split('start=')[1]), /Siz bosh rahbarsiz/);
  assert.equal((await api('p/conf', BOSS, { key: 'org', value: 'Demo' })).code, 200);
  write(FB, '/start ' + link.split('start=')[1]); await until(() => lastTo(FB, /<b>Demo/));
  assert.equal((await api('p/day', FB, { day, branch: 1 })).rows.length, 0);
  assert.equal((await api('p/dayfix', FB, { id: d[0].id, day: y, in: '08:00' })).code, 403);
  assert.equal((await api('p/photo', FB, { f: one.marks[0].photo })).code, 403);
  assert.equal((await api('p/conf', FB, { key: 'org', value: 'X' })).code, 403);
  assert.equal((await api('p/adminlink', FB, {})).code, 403);
  for (const [r, b] of [['pay', { month: mon }], ['payone', { id: eid, month: mon }], ['salary', { id: eid, salary: 1 }], ['excuse', { id: eid, day }], ['payfile', { month: mon }]]) assert.equal((await api('p/' + r, FB, b)).code, 403, r);
  assert.ok(!('salary' in ((await api('p/employees', FB)).rows[0] || {})));

  // Brauzerdan kirish: havola bir marta ishlaydi
  press(BOSS, 'web'); const w = await until(() => lastTo(BOSS, /Kompyuterda panelga/)), k = /k=([0-9a-f]+)/.exec(JSON.stringify(w.reply_markup))[1];
  const l = await api('login', 0, { k }); assert.equal(l.code, 200); assert.match(l.cookie, /HttpOnly; Secure; SameSite=Strict/);
  assert.equal((await api('login', 0, { k })).code, 401);
  assert.equal((await api('p/boot', 0, {}, { cookie: l.cookie.split(';')[0] })).org, 'Demo');
  // Login + parol bilan kirish (foydalanuvchi talabi)
  assert.equal((await api('p/parol', BOSS, { login: 'ab', parol: 'uzunparol' })).code, 400);
  assert.equal((await api('p/parol', BOSS, { login: 'rahbar', parol: '123' })).code, 400);
  assert.equal((await api('p/parol', BOSS, { login: 'Rahbar', parol: 'sinov123' })).ok, true);
  assert.equal((await api('p/boot', BOSS)).login, 'rahbar');
  const pl = await api('login', 0, { login: 'rahbar', parol: 'sinov123' }); assert.equal(pl.code, 200); assert.match(pl.cookie, /HttpOnly; Secure/);
  assert.equal((await api('p/boot', 0, {}, { cookie: pl.cookie.split(';')[0] })).org, 'Demo');
  assert.equal((await api('login', 0, { login: 'rahbar', parol: 'xato' })).code, 401);
  assert.equal((await api('login', 0, { login: 'yoq', parol: 'sinov123' })).code, 401);

  // Bo'shatilgan xodim kira olmaydi
  assert.equal((await api('p/empoff', BOSS, { id: d[0].id })).code, 200);
  assert.equal((await api('me', ALI)).code, 403); await javob(ALI, () => write(ALI, 'salom'), /Hisobingiz yopilgan/);
  assert.equal((await api('p/__proto__', BOSS)).code, 404); assert.equal((await api('constructor', VALI)).code, 404);
  assert.doesNotMatch(out, /Bot xatosi|Server xatosi|^api /m);
});

test("eslatma va ertalabki hisobot bir marta ketadi", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xodim-tick-')), db = require('./db')(dir);
  const tg = require('./bot')({ db, token: TOKEN, photos: dir, appUrl: () => 'https://x.test', tgApi: `http://localhost:${port}` }), day = '2026-12-16';
  db.run('insert into schedules(name,days) values(?,?)', 'A', JSON.stringify(Array(7).fill(['09:00', '18:00'])));
  db.run("insert into branches(name,schedule_id,code) values('F',1,'a')"); db.run("insert into admins(tg_id,name,branch_id) values(900,'R',null)");
  db.run("insert into employees(name,phone,tel9,branch_id,schedule_id,tg_id,since) values('Eslat','998900000901','900000901',1,1,901,'2026-12-01')");
  const n = re => sent.filter(m => [900, 901].includes(+m.chat_id) && re.test(m.text || '')).length;
  for (const t of ['08:45', '08:46', '09:10', '09:11', '09:30', '09:31']) await tg.tick(H.at(day, t));
  assert.deepEqual([n(/Ish 09:00 da boshlanadi/), n(/hali "Keldim"/), n(/Kelmadi: 1/)], [1, 1, 1]);
  db.run('insert into holidays values(?,?)', '2026-12-17', 'Bayram'); await tg.tick(H.at('2026-12-17', '09:10')); assert.equal(n(/hali "Keldim"/), 1);
  db.close(); fs.rmSync(dir, { recursive: true, force: true });
});

test("ikki marta bosilsa bitta belgi yoziladi", async () => {
  const b = { type: 'in', photo: JPG, lat: 41.3111, lng: 69.2406 }, r = await Promise.all([api('mark', VALI, b), api('mark', VALI, b), api('mark', VALI, b)]);
  assert.deepEqual(r.map(x => x.code).sort(), [200, 400, 400]);
});

test('kamera: kalit, avtomatik Keldim va xodimga xabar', async () => {
  const KAM = 610;
  assert.equal((await api('p/import', BOSS, { branch_id: 1, text: 'Kamerov Karim\t90 000 06 10\tQorovul' })).added, 1);
  await javob(KAM, () => write(KAM, '/start'), /Telefon raqamingizni/); await javob(KAM, () => raqam(KAM, '998900000610'), /Xush kelibsiz, Kamerov Karim/);
  const code = (await api('me', KAM)).id_code, day = (await api('p/boot', BOSS)).today;
  assert.equal((await api('p/camadd', FB, { name: 'X' })).code, 403, 'filial rahbari kamera qosha olmaydi');
  const { key, url } = await api('p/camadd', BOSS, { name: 'Kirish eshigi' }); assert.ok(key && url);
  const k = (r, b) => api('kamera/' + r, 0, { kalit: key, ...b });
  assert.equal((await api('kamera/xodimlar', 0, { kalit: 'xato' })).code, 401); assert.equal((await api('kamera/xodimlar', 0, {})).code, 401);
  assert.ok((await k('xodimlar')).xodimlar.some(e => e.code === code && e.name === 'Kamerov Karim'));
  assert.equal((await k('rasm', { f: '../xodim.db' })).code, 404); assert.equal((await k('__proto__')).code, 404);
  assert.equal((await k('qayd', { code: 99999 })).code, 404);
  const r = await Promise.all([1, 2, 3].map(() => k('qayd', { code, time: Date.now() - 60e3, score: 0.61, photo: JPG, kamera: 'Kirish (58-kamera)' })));
  assert.deepEqual(r.map(x => x.holat).sort(), ['bor', 'bor', 'yozildi'], 'bir vaqtda kelsa ham bitta belgi');
  await until(() => lastTo(KAM, /^Kamera sizni soat \d\d:\d\d da ko'rdi, "Keldim" yozildi\.[\s\S]*"Ketdim" ni bosing/));
  assert.equal(sent.filter(m => +m.chat_id === KAM && /Kamera sizni/.test(m.text || '')).length, 1);
  assert.equal((await k('qayd', { code })).holat, 'bor', 'bir smenada kamera bitta yozadi');
  assert.equal((await k('qayd', { code, time: Date.now() - 2 * 864e5 })).holat, 'eski');
  const me = await api('me', KAM); assert.equal(me.today.last.type, 'in', 'xodim ilovasida endi Ketdim');
  const m = (await api('p/dayone', BOSS, { id: me.ish, day })).marks; assert.deepEqual([m.length, m[0].cam, m[0].face], [1, 'Kirish (58-kamera)', 0.61]);
  assert.match((await api('p/photo', BOSS, { f: m[0].photo })).src, /^data:image/);
  assert.equal((await api('mark', KAM, { type: 'out', photo: JPG, ...JOY })).code, 200, 'ketishni xodim botdan belgilaydi');
  const c = (await api('p/boot', BOSS)).cams; assert.deepEqual([c.length, c[0].name, !!c[0].seen], [1, 'Kirish eshigi', true]);
  assert.equal((await api('p/camdel', BOSS, { id: c[0].id })).code, 200); assert.equal((await k('xodimlar')).code, 401, "o'chirilgan kalit ishlamaydi");
  assert.equal((await api('p/empoff', BOSS, { id: me.ish })).code, 200); // keyingi sinovlar ro'yxatdagi birinchi xodimni oladi
});

test('oylik va jarima hisobi', () => {
  const { money } = require('./oylik');
  assert.deepEqual(["3 000 000", "3,000,000.00", "3.000.000 so'm", '2500000', '', 'uch million', '12a'].map(money), [3e6, 3e6, 3e6, 25e5, 0, null, null]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xodim-oylik-')), db = require('./db')(dir), tg = require('./bot')({ db, token: TOKEN, photos: dir, appUrl: () => 'https://x.test', tgApi: `http://localhost:${port}` }), pay = require('./oylik')({ db, rangeRows: tg.rangeRows });
  // 2026-noyabr: dushanba-juma 21 kun, 1 kun bayram = 20 ish kuni; kunlik 100 000
  db.run('insert into schedules(name,days,grace) values(?,?,5)', 'A', JSON.stringify([null, ...Array(5).fill(['09:00', '18:00']), null])); db.run("insert into branches(name,schedule_id,code) values('F',1,'a')"); db.run("insert into holidays values('2026-11-30','Bayram')");
  const emp = (n, since, salary = 2e6) => Number(db.run('insert into employees(name,phone,tel9,branch_id,schedule_id,since,salary) values(?,?,?,1,1,?,?)', n, n, n, since, salary).lastInsertRowid);
  const days = []; for (let d = '2026-11-01'; d < '2026-11-30'; d = H.addDays(d, 1)) if (H.weekday(d) % 6) days.push(d); assert.equal(days.length, 20);
  const come = (e, d, t = '09:00') => db.run("insert into marks(emp_id,type,time,day) values(?,'in',?,?)", e, H.at(d, t), d), now = H.at('2026-12-02', '12:00'), one = (e, m = '2026-11', n = now) => pay.live(m, { emp: e, now: n })[0];
  const a = emp('A', '2026-10-01'), b = emp('B', '2026-11-16'), c = emp('C', '2026-10-01'), z = emp('D', '2026-10-01', 0);
  days.forEach((d, i) => { if (i !== 4) come(a, d, i === 0 ? '09:20' : i === 1 ? '09:35' : '09:05'); if (d >= '2026-11-16') come(b, d); if (d < '2026-11-16') come(c, d); come(z, d, '09:15'); });
  let r = one(a); assert.deepEqual([r.plan, r.came, r.lateMin, r.fine, r.no.length, r.noSum, r.net], [20, 19, 45, 45000, 1, 1e5, 1855000]);
  db.run('insert into excused values(?,?)', a, days[1]); db.run("insert into adjusts(emp_id,month,kind,amount,day) values(?,'2026-11','advance',500000,'2026-11-15'),(?,'2026-11','bonus',200000,'2026-11-15')", a, a);
  r = one(a); assert.deepEqual([r.fine, r.late[1].free, r.net], [15000, true, 1585000]);
  assert.equal(one(b).net, 1e6, 'oy ortasida kirgan: faqat ishlagan davri');
  db.run("update employees set active=0, until='2026-11-16' where id=?", c); assert.deepEqual([one(c).no.length, one(c).net], [0, 1e6], "bo'shatilgan kungacha");
  assert.deepEqual([one(z).net, one(z).fine], [null, 2e5], 'oylik yozilmagan');
  db.run('insert into leaves values(?,?)', a, days[4]); assert.equal(one(a).noSum, 0); db.set('pay_leave', 0); assert.equal(one(a).leaveSum, 1e5); db.set('pay_leave', 1); db.run('delete from leaves');
  db.set('fine_cap', 1); db.run('delete from excused'); assert.deepEqual([one(a).fine, one(a).capped], [20000, 1]); db.set('fine_cap', 0);
  db.set('fine', 100000); assert.equal(one(a).net, -3e5, 'jarima oylikdan oshmaydi, avans esa qarz boladi'); db.set('fine', 1000);
  assert.equal(one(b, '2026-11', H.at('2026-11-17', '12:00')).net, 1e6, 'tugamagan oy: qolgan kunlar keladi deb olinadi');
  // Yopilgan oy keyingi o'zgarishlardan qimirlamaydi
  const eski = one(a).net; assert.equal(pay.close('2026-11', 'R', now), 4); db.set('fine', 5000); db.run('update employees set salary=9000000'); assert.equal(pay.slips('2026-11', { emp: a })[0].net, eski); pay.reopen('2026-11'); assert.notEqual(pay.slips('2026-11', { emp: a })[0].net, eski);
  db.close(); fs.rmSync(dir, { recursive: true, force: true });
});

test("zaxira nusxa, eski rasmlarni tozalash va Telegram cheklovi", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xodim-zaxira-')), db = require('./db')(dir), now = H.at('2026-12-16', '03:01');
  db.run("insert into schedules(name,days) values('A','[null,null,null,null,null,null,null]')"); db.run("insert into branches(name,schedule_id,code) values('F',1,'a')");
  db.run("insert into employees(name,phone,tel9,branch_id,schedule_id,since,photo) values('X','998900000001','900000001',1,1,'2026-01-01','m1-1-a.jpg')");
  for (const [f, d] of [['m1-1-a.jpg', '2026-01-05'], ['m1-2-b.jpg', '2026-01-06'], ['m1-3-c.jpg', '2026-12-15']]) { fs.writeFileSync(path.join(dir, f), 'x'); db.run("insert into marks(emp_id,type,time,day,photo) values(1,'in',?,?,?)", H.at(d, '09:00'), d, f); }
  const z = require('./zaxira')({ db, dir, photos: dir, days: 60 });
  assert.equal(await z(H.at('2026-12-16', '02:59')), false); assert.equal(await z(now), true); assert.equal(await z(now), false);
  assert.deepEqual(['m1-1-a.jpg', 'm1-2-b.jpg', 'm1-3-c.jpg'].map(f => fs.existsSync(path.join(dir, f))), [true, false, true]);
  assert.equal(db.get('select count(*) n from marks').n, 3, 'davomat vaqti saqlanadi');
  const { DatabaseSync } = require('node:sqlite'), c = new DatabaseSync(path.join(dir, 'zaxira', 'xodim-2026-12-16.db')); assert.equal(c.prepare('select count(*) n from marks').get().n, 3); c.close();
  let n = 0; const s = http.createServer((q, r) => { q.resume(); q.on('end', () => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(n++ ? { ok: true, result: { message_id: 5 } } : { ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 1 } })); }); });
  await new Promise(r => s.listen(0, r));
  const tg = require('./bot')({ db, token: TOKEN, photos: dir, appUrl: () => 'https://x.test', tgApi: `http://localhost:${s.address().port}` });
  assert.equal((await tg.say(1, 'salom')).message_id, 5); assert.equal(n, 2);
  s.closeAllConnections(); s.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true });
});

test('ish grafigi: aylanma, tungi smena, bir kunlik ozgarish', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xodim-grafik-')), db = require('./db')(dir), tg = require('./bot')({ db, token: TOKEN, photos: dir, appUrl: () => 'https://x.test', tgApi: `http://localhost:${port}` }), G = tg.grafik, { matn } = require('./grafik'), pay = require('./oylik')({ db, rangeRows: tg.rangeRows });
  const W = JSON.stringify([null, ...Array(5).fill(['09:00', '18:00']), null]), C = JSON.stringify([['08:00', '20:00'], ['20:00', '08:00'], null, null]);
  db.run("insert into schedules(name,days,grace) values('Asosiy',?,5)", W); db.run("insert into schedules(name,days,grace,start) values('Aylanma',?,5,'2026-12-01')", C);
  db.run("insert into branches(name,schedule_id,code) values('F',1,'a')");
  db.run("insert into employees(name,phone,tel9,branch_id,schedule_id,since,salary) values('A','1','1',1,1,'2026-10-01',3000000)");
  const e = db.get('select * from employees'), plan = d => G.load(d, d, 1).plan(e, d).plan, day = (d, now) => tg.rangeRows(d, d, { emp: 1, now })[0].rows[0].s, mark = (d, type, day2, t) => db.run('insert into marks(emp_id,type,time,day) values(1,?,?,?)', type, H.at(day2, t), d);
  assert.equal(matn({ days: JSON.parse(W) }), 'Dushanba – juma: 09:00 dan 18:00 gacha'); assert.match(matn({ days: JSON.parse(C), start: 'x' }), /2-kun: 20:00 dan ertasi kuni 08:00 gacha\n3–4-kun: dam/);
  G.assign(1, '2026-12-14', 2);
  assert.deepEqual(['2026-12-11', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-17', '2026-12-18'].map(d => plan(d)?.[0] || 0), ['09:00', 0, '20:00', 0, '08:00', '20:00'], 'shu kundan almashadi, aylanma togri takrorlanadi');
  // Tungi smena: 20:20 da keldi, ertasi 08:05 da ketdi
  assert.equal(day('2026-12-14', H.at('2026-12-14', '19:00')).st, 'wait'); assert.equal(day('2026-12-14', H.at('2026-12-15', '01:00')).st, 'no');
  mark('2026-12-14', 'in', '2026-12-14', '20:20'); let s = day('2026-12-14', H.at('2026-12-15', '09:00')); assert.deepEqual([s.late, s.open, s.stale], [15, true, false]); assert.equal(day('2026-12-14', H.at('2026-12-15', '15:00')).stale, true);
  mark('2026-12-14', 'out', '2026-12-15', '08:05'); s = day('2026-12-14', H.at('2026-12-15', '09:00')); assert.deepEqual([s.work, s.out, s.open], [705, '08:05', false]);
  mark('2026-12-18', 'in', '2026-12-19', '00:30'); assert.equal(day('2026-12-18', H.at('2026-12-19', '09:00')).late, 265, 'yarim tundan keyin kelgan');
  const n = ['20:00', '08:00'], k = ['09:00', '18:00'], f = x => H.dayOf(x) + ' ' + H.hm(x);
  assert.deepEqual([[n, 'in', '19:50'], [n, 'in', '00:30'], [n, 'out', '08:05'], [n, 'out', '23:00'], [k, 'in', '21:00'], [k, 'out', '17:00'], [['14:00', '23:00'], 'out', '00:15'], [['00:00', '08:00'], 'in', '23:50'], [['08:00', '08:00'], 'out', '08:05']].map(([p, t, h]) => f(H.when('2026-12-14', p, t, h)).slice(8)), ['14 19:50', '15 00:30', '15 08:05', '14 23:00', '14 21:00', '14 17:00', '15 00:15', '13 23:50', '15 08:05']);
  // Bir kunlik ozgarish bayramdan ham ustun
  db.run("insert into holidays values('2026-12-17','B')"); assert.equal(plan('2026-12-17'), null); db.run("insert into shifts values(1,'2026-12-17','10:00','15:00')"); assert.equal(plan('2026-12-17')[0], '10:00'); db.run("insert into shifts values(1,'2026-12-22',null,null)"); assert.equal(plan('2026-12-22'), null);
  // Smena vaqti ozgarsa, oldingi kunlar ozgarmaydi; ustma-ust ozgarishlar ham togri
  const ch = (from, t) => G.change(db.get('select * from schedules where id=1'), from, JSON.stringify(Array(7).fill([t, '18:00'])), null, 0), q = () => ['2026-12-02', '2026-12-07', '2026-12-10'].map(d => plan(d)[0]);
  ch('2026-12-10', '10:00'); assert.deepEqual(q(), ['09:00', '09:00', '10:00']); ch('2026-12-05', '07:00'); assert.deepEqual(q(), ['09:00', '07:00', '07:00']); ch('2026-12-09', '06:00'); assert.deepEqual(q(), ['09:00', '07:00', '06:00']);
  // Oylik: ish kunlari haqiqiy grafikdan sanaladi
  const kn = []; for (let d = '2026-12-01'; d <= '2026-12-31'; d = H.addDays(d, 1)) if (plan(d)) kn.push(d);
  assert.equal(pay.live('2026-12', { emp: 1, now: H.at('2026-12-20', '23:00') })[0].plan, kn.length);
  db.close(); fs.rmSync(dir, { recursive: true, force: true });
});

test('ish grafigi panelda va botda', async () => {
  const t = H.dayOf(Date.now()), b = await api('p/boot', BOSS), e = (await api('p/employees', BOSS, {})).rows.find(x => x.linked), tgId = [ALI, VALI].find(x => x), H24 = [['08:00', '08:00'], null, null];
  assert.match((await api('p/schedule', BOSS, { name: 'Xato', start: t, days: [['08:00', '08:00'], ['07:00', '15:00']], grace: 5 })).error, /ustma-ust/);
  assert.equal((await api('p/schedule', BOSS, { name: 'Sutkalik', start: t, days: H24, grace: 5 })).code, 200);
  const s = (await api('p/boot', BOSS)).schedules.find(x => x.name === 'Sutkalik'); assert.equal(s.start, t);
  assert.deepEqual([(await api('p/assign', BOSS, { ids: [e.id], schedule_id: s.id, from: t })).n, (await api('p/assign', BOSS, { ids: [e.id], schedule_id: s.id, from: t })).n], [1, 0]);
  await until(() => sent.find(m => /Ish grafigingiz .*Sutkalik/.test(m.text || '')));
  const g = await api('p/grafik', BOSS, { day: t }), r = g.rows.find(x => x.id === e.id), i = g.days.indexOf(t); assert.equal(g.days.length, 7); assert.deepEqual(r.c[i], ['08:00', '08:00', 0]); assert.equal(g.n[s.id], 1);
  assert.match((await api('p/scheduledel', BOSS, { id: s.id })).error, /1 xodim bor/);
  const x = H.addDays(t, 1); assert.match((await api('p/shift', BOSS, { id: e.id, day: x, kind: 'work', start: '07:00', end: '12:00' })).error, /ustma-ust/);
  assert.equal((await api('p/shift', BOSS, { id: e.id, day: x, kind: 'work', start: '10:00', end: '16:00' })).code, 200); await until(() => sent.find(m => /Grafigingiz o'zgardi.*10:00 dan 16:00/.test(m.text || '')));
  const me = (await Promise.all([ALI, VALI].map(u => api('grafik', u)))).find(m => m.days?.[1].l[0].own); assert.deepEqual([me.days.length, me.days[0].l[0].time, me.days[1].l[0].time], [30, ['08:00', '08:00'], ['10:00', '16:00']]);
  assert.equal((await api('p/shift', BOSS, { id: e.id, day: x, kind: 'reset' })).code, 200);
  assert.equal((await api('p/assign', BOSS, { ids: [e.id], schedule_id: b.schedules[0].id, from: t })).n, 1); assert.equal((await api('p/scheduledel', BOSS, { id: s.id })).code, 200);
  assert.equal((await api('p/grafikfile', BOSS, { month: t.slice(0, 7) })).code, 200); await until(() => sent.find(m => m.m === 'sendDocument' && /ish grafigi/.test(m.caption || '')));
  assert.equal((await api('p/grafik', ALI, { day: t })).code, 403); assert.doesNotMatch(out, /Bot xatosi|Server xatosi|^api /m);
});

test("bir odam, ikki ish, bitta ID va hujjatlar", async () => {
  const t = H.dayOf(Date.now()), B = await api('p/boot', BOSS), hour = +H.hm(Date.now()).slice(0, 2), pad = n => String(((n % 24) + 24) % 24).padStart(2, '0') + ':00';
  // Birinchi ish hozir ketyapti, ikkinchisi undan 6 soat keyin boshlanadi
  const A = Array(7).fill([pad(hour - 1), pad(hour + 2)]), C = Array(7).fill([pad(hour + 8), pad(hour + 10)]), start = H.addDays(t, -7);
  for (const [name, days] of [['Hozirgi', A], ['Keyingi', C]]) assert.equal((await api('p/schedule', BOSS, { name, days, start, grace: 5 })).code, 200);
  const sc = (await api('p/boot', BOSS)).schedules, s1 = sc.find(x => x.name === 'Hozirgi').id, s2 = sc.find(x => x.name === 'Keyingi').id, U = 600;
  assert.equal((await api('p/branch', BOSS, { name: 'Filial 3', place: XARITA, radius: 100, schedule_id: s2 })).code, 200); const b3 = (await api('p/boot', BOSS)).branches.find(x => x.name === 'Filial 3');
  const yangi = { name: 'Karimov Jasur', phone: '900000600', position: 'Sotuvchi', branch_id: b3.id, schedule_id: s1, salary: '2 000 000', photo: JPG, note: 'Yangi' };
  const e = await api('p/empsave', BOSS, yangi); assert.deepEqual([e.code > 0, e.adash], [true, '']);
  const adash = await api('p/empsave', BOSS, { ...yangi, phone: '900000601' }); assert.match(adash.adash, /shu ismli xodim bor: ID \d+, Sotuvchi/); assert.notEqual(adash.id, e.id);
  assert.match((await api('p/empsave', BOSS, yangi)).error, /Yana ish qo'shish/);
  // Ikkinchi ish: vaqti to'g'ri kelmasa rad, keyin alohida va "bir vaqtda"
  const ish = { main: e.id, position: 'Qorovul', branch_id: b3.id, salary: '1 000 000' };
  assert.match((await api('p/ishsave', BOSS, { ...ish, schedule_id: s1 })).error, /Sotuvchi va Qorovul ishlarining vaqti .* ustma-ust|Qorovul va Sotuvchi ishlarining vaqti .* ustma-ust/);
  const q = await api('p/ishsave', BOSS, { ...ish, schedule_id: s2 }); assert.equal(typeof q.id, 'number');
  assert.equal((await api('p/ishsave', BOSS, { ...ish, position: 'Kassir', schedule_id: s1, same: 1, salary: '500 000' })).error, undefined);
  const odam = async () => (await api('p/employees', BOSS, {})).rows.find(x => x.name === 'Karimov Jasur' && x.phone === '998900000600');
  let o = await odam(); assert.deepEqual(o.ishlar.map(i => [i.position, i.same]), [['Sotuvchi', 0], ['Qorovul', 0], ['Kassir', 1]]); const ID = o.code;
  assert.match((await api('p/assign', BOSS, { ids: [q.id], schedule_id: s1, from: t })).error, /ustma-ust/);
  // Botda: o'sha raqam bilan ulanadi, hozirgi ish o'zi tanlanadi
  await javob(U, () => write(U, '/start'), /tekshiramiz/); await javob(U, () => raqam(U, '998900000600'), /Xush kelibsiz, Karimov Jasur/);
  let m = await api('me', U); assert.deepEqual([m.ishlar.length, m.ish, m.code], [2, e.id, 200]);
  m = await api('mark', U, { ...JOY, type: 'in', photo: JPG }); assert.equal(m.code, 200); m = await api('me', U, { ish: q.id }); assert.deepEqual([m.ish, m.ishlar.map(i => i.yop)], [e.id, [false, true]], 'ishdaligida boshqasi yopiq');
  assert.equal((await api('mark', U, { ...JOY, type: 'out', photo: JPG })).code, 200); assert.equal((await api('mark', U, { ...JOY, type: 'in', photo: JPG, ish: q.id })).ish, q.id); assert.equal((await api('mark', U, { ...JOY, type: 'out', photo: JPG })).ish, q.id);
  const d = (await api('p/day', BOSS, { day: t })).rows.filter(r => r.code === ID); assert.deepEqual(d.map(r => [r.position, !!r.in]).sort(), [['Qorovul', true], ['Sotuvchi', true]]);
  const sl = (await api('oylik', U)).slips; assert.deepEqual(sl.map(x => [x.position, x.qosh.length]), [['Sotuvchi', 1], ['Qorovul', 0]]); assert.equal((await api('grafik', U)).days[0].l.length, 2);
  // Hujjatlar
  assert.match((await api('p/docadd', BOSS, { id: e.id, name: 'X', file: 'data:text/html;base64,AAAA' })).error, /Rasm yoki PDF/); assert.equal((await api('p/docadd', BOSS, { id: e.id, name: 'Pasport', file: JPG })).code, 200);
  const doc = (await api('p/docs', BOSS, { id: q.id })).rows[0]; assert.equal(doc.name, 'Pasport'); assert.match((await api('p/doc', BOSS, { id: doc.id })).src, /^data:image\/jpeg/); assert.equal((await api('p/doc', FB, { id: doc.id })).code, 403); assert.equal((await api('p/docdel', BOSS, { id: doc.id })).code, 200);
  // Asosiy ishidan chiqsa ham odam, Telegrami va ID raqami qoladi
  assert.equal((await api('p/ishoff', BOSS, { id: e.id })).code, 200); o = await odam(); assert.deepEqual([o.code, o.linked, o.ishlar.map(i => i.position)], [ID, true, ['Qorovul', 'Kassir']]); assert.equal((await api('me', U)).ish, q.id);
  // Ismi bir xil yangi xodim: rahbar ogohlantiriladi
  const K = 700; await javob(K, () => write(K, '/start f-' + b3.code), /Filial 3[\s\S]*1\/4/); await javob(K, () => raqam(K, '998900000700'), /2\/4/); await royxat(K, 'Karimov Jasur', 'Oshpaz'); press(K, 'reg:ok');
  const a = await until(() => lastTo(BOSS, /Lavozim: Oshpaz[\s\S]*shu ismli xodim bor/)); press(BOSS, JSON.parse(a.reply_markup).inline_keyboard[0][0].callback_data); await until(() => lastTo(K, /ID raqamingiz: \d+/));
  o = (await api('p/employees', BOSS, {})).rows.find(x => x.phone === '998900000700'); assert.equal(o.name, 'Karimov Jasur');
  assert.equal((await api('p/empoff', BOSS, { id: o.id })).code, 200); assert.equal((await api('p/employees', BOSS, {})).rows.some(x => x.code === o.code && x.phone === o.phone), false);
  assert.doesNotMatch(out, /Bot xatosi|Server xatosi|^api /m);
});

test('yuz tekshiruvi: qayta olish, rahbarga yuborish, javob', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xodim-yuz-')), db = require('./db')(dir), U = 900, day = H.dayOf(Date.now());
  const V = k => { const v = new Float32Array(128); v[k] = 1; return v; }, yuzlar = { A: { n: 1, px: 200, v: V(0) }, A2: { n: 1, px: 200, v: V(1) }, B: { n: 1, px: 200, v: V(2) }, Y: { n: 0 }, K: { n: 2, px: 200, v: V(0) } };
  let ishlaydi = true;
  const mashina = { tayyor: () => true, yop: async () => {}, qara: async b => (ishlaydi ? yuzlar[Buffer.from(b).subarray(2).toString()] : null) };
  const yuz = require('./yuz')({ db, photos: dir, mashina }), tg = require('./bot')({ yuz, db, token: TOKEN, photos: dir, appUrl: () => 'https://x.test', tgApi: `http://localhost:${port}` });
  const call = require('./api')({ yuz, db, tg, token: TOKEN, photos: dir, docs: dir, botName: () => 'x' }), rasm = k => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from(k)]).toString('base64');
  const q = async (r, id, b = {}) => { const [code, o] = await call(r, { initData: init(id), ...b }); return { ...o, http: code }; }, mark = (type, k) => q('mark', U, { ...JOY, type, photo: rasm(k) });
  db.run("insert into schedules(name,days) values('A',?)", JSON.stringify(Array(7).fill(['00:00', '23:59']))); db.run("insert into branches(name,lat,lng,schedule_id,code) values('B',41.311081,69.240562,1,'ab')"); db.run("insert into admins(tg_id,name,branch_id) values(?,'Boshliq',null)", BOSS);
  db.run("insert into employees(name,phone,tel9,branch_id,schedule_id,tg_id,since) values('Yuz Egasi','998900000901','900000901',1,1,?,?)", U, day);
  const n = () => db.get('select count(*) n from marks').n, kut = async () => (await q('p/inbox', BOSS)).faces;

  // Profil rasmi yo'q: yuzsiz rasm o'tmaydi, birinchi aniq rasm profil bo'ladi
  let r = await mark('in', 'Y'); assert.equal(r.http, 400); assert.ok(r.yuz); assert.match(r.error, /ko'rinmadi/); assert.equal(n(), 0);
  r = await mark('in', 'A'); assert.equal(r.http, 200); assert.equal(r.kut, false); assert.ok(db.get('select photo from employees').photo);
  // O'sha yuz tanildi, begona ikki marta qaytarildi, uchinchisi rahbarga ketdi
  r = await mark('out', 'A'); assert.equal(r.http, 200); assert.equal(db.get('select face from marks order by id desc').face, 1);
  assert.match((await mark('in', 'B')).error, /o'xshamadi/); assert.match((await mark('in', 'K')).error, /bir necha kishi.*rahbaringiz/); assert.equal(n(), 2);
  r = await mark('in', 'B'); assert.equal(r.http, 200); assert.equal(r.kut, true);
  let [c] = await kut(); assert.equal(c.name, 'Yuz Egasi'); assert.ok(c.profil && c.photo !== c.profil);
  const x = await until(() => lastTo(BOSS, /o'xshamadi[\s\S]*Yuz Egasi/)); assert.equal(x.m, 'sendPhoto');
  // Boshqa odam: belgi o'chadi, xodimga xabar boradi
  assert.equal((await q('p/face', VALI, { id: c.id, ok: 1 })).http, 403); assert.equal((await q('p/face', BOSS, { id: c.id })).http, 200);
  assert.equal(n(), 2); assert.ok(await until(() => lastTo(U, /bekor qilindi/))); assert.equal((await q('p/face', BOSS, { id: c.id, ok: 1 })).http, 400);
  // O'zi: belgi qoladi va keyingi safar shu ko'rinishini ham taniydi
  await mark('in', 'A2'); await mark('in', 'A2'); r = await mark('in', 'A2'); assert.equal(r.kut, true); [c] = await kut(); assert.equal((await q('p/face', BOSS, { id: c.id, ok: 1 })).http, 200); assert.equal((await kut()).length, 0);
  r = await mark('out', 'A2'); assert.equal(r.http, 200); assert.equal(r.kut, false);
  // Kun o'rtasidagi "Keldi" o'chsa, undan keyingi "Ketdi" ham o'chadi
  await mark('in', 'B'); await mark('in', 'B'); await mark('in', 'B'); assert.equal((await mark('out', 'A')).http, 200); const oldin = n(); [c] = await kut(); await q('p/face', BOSS, { id: c.id }); assert.equal(n(), oldin - 2);
  // Tekshiruv ishlamasa yoki o'chirilsa, davomat to'xtamaydi
  ishlaydi = false; assert.equal((await mark('in', 'B')).http, 200); ishlaydi = true;
  await q('p/conf', BOSS, { key: 'face', value: false }); assert.equal((await mark('out', 'B')).http, 200); await q('p/conf', BOSS, { key: 'face', value: true });
  // Panelda yuzsiz rasm qo'yib bo'lmaydi; yangi rasm eskilarini almashtiradi
  // Chatda ro'yxatdan o'tish: yuzsiz rasm qaytariladi, aniq rasm o'tadi
  db.set('org', 'Yuz'); db.run("insert into visitors(tg_id,phone,branch_id) values(800,'998900000800',1)"); db.run('insert into drafts values(800,?)', JSON.stringify({ name: 'Yangi Odam', position: 'Kassir' }));
  const yubor = f => javob(800, () => tg.royxat.xabar({ from: { id: 800 }, message: { photo: [{ file_id: f, width: 800, height: 800 }] } }), /./);
  assert.match((await yubor('Y')).text, /ko'rinmadi[\s\S]*4\/4/); assert.match((await yubor('K')).text, /4\/4/); assert.match((await yubor('A')).caption, /Yangi Odam/);
  const e = { id: 1, name: 'Yuz Egasi', phone: '900000901' };
  assert.match((await q('p/empsave', BOSS, { ...e, photo: rasm('Y') })).error, /aniq ko'rinmadi/); assert.equal((await q('p/empsave', BOSS, { ...e, photo: rasm('B') })).http, 200);
  assert.equal((await mark('in', 'A')).http, 400); assert.equal((await mark('in', 'B')).http, 200);
  assert.equal((await q('p/empoff', BOSS, { id: 1 })).http, 200); assert.equal(db.get('select count(*) n from faces').n, 0, "bo'shatilganning yuz ma'lumoti o'chadi");
  db.close(); fs.rmSync(dir, { recursive: true, force: true });
});

test('ruscha: hamma matn tarjima qilingan va sahifalar buzilmagan', () => {
  const T = require('./til'), acorn = require('acorn');
  const KOD = /^(POST|Enter|Asia\/Tashkent|en-[A-Z]+|T00:00:00Z|nav p|noSum|O'zbekcha|sha512-.*|https?:.*|&text=|ID \{0\}.*|\{0\}, ID .*|img\[.*|\[.*|\.\w.*|#\w.*|div \[.*|class=.*|Yuz|Xodim\+.*)$/;
  for (const f of ['ilova', 'panel']) {
    const yoq = [];
    T.sahifa(fs.readFileSync(path.join(__dirname, 'web', f + '.html'), 'utf8'), x => { const { k } = T.kalit(x); if (!T.SAHIFA.has(k) && !KOD.test(k) && (/[A-Z]/.test(k) || / /.test(k) || /['’]/.test(k))) yoq.push(k); return x; });
    assert.deepEqual(yoq, [], `${f}.html: ru.txt da yo'q`);
    const h = T.page(f + '.html', 'ru').toString();
    assert.match(h, /return tilga\(/, f + ': saqlangan til tekshirilmayapti');
    for (const m of h.matchAll(/<script>([\s\S]*?)<\/script>/g)) acorn.parse(m[1], { ecmaVersion: 'latest' });
    assert.ok(!h.includes('\u0000') && !/\$\{RUS\([^)]*\}\}/.test(h));
  }
  // Server matnlari: har bo'lagi lug'atdagi biror iborada uchraydi
  const bor = [...T.XABAR.keys(), ...fs.readFileSync(path.join(__dirname, 'ru-bot.txt'), 'utf8').split(/\r?\n/).map(l => l.split(' => ')[0])].join('\n').replace(/\{\d+\}/g, ''), yoq = new Set();
  for (const f of ['api.js', 'bot.js', 'royxat.js', 'yuz.js']) {
    const y = n => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(y);
      if (n.type === 'CallExpression' && /^(console|log|run|get|all|exec|require)$/.test(n.callee.object?.name || n.callee.name || (n.callee.object?.name === 'db' && n.callee.property.name) || '')) return;
      const t = n.type === 'Literal' && typeof n.value === 'string' ? n.value : n.type === 'TemplateElement' ? n.value.cooked : '';
      for (let x of t.replace(/<\/?b>/g, '').split('\n')) { x = x.trim(); if (/[a-z]{3,}/i.test(x) && (/ /.test(x) || /^[A-Z]/.test(x)) && !bor.includes(x) && !bor.includes(x.replace(/^[.,:;\s(]+|[.,:;\s()]+$/g, ''))) yoq.add(x); }
      for (const k in n) if (k !== 'type') y(n[k]);
    };
    y(acorn.parse(fs.readFileSync(path.join(__dirname, f), 'utf8'), { ecmaVersion: 'latest' }));
  }
  const JS = /^(select|insert|update|delete|on conflict|from |and |where |begin|WebApp|;? ?Path=|HTML|Secure|xp=|data:|Telegram:?$|Xodim\+$|Til \/|Tilni|O'zbekcha|application|image|bearer)/i;
  assert.deepEqual([...yoq].filter(x => !JS.test(x)), [], "ru-bot.txt da yo'q");
  const t = x => T.tr(x, 'ru');
  assert.equal(t('Ish grafigingiz 16-dekabrdan: Tungi\nDushanba – juma: 22:00 dan ertasi kuni 06:00 gacha\nShanba: dam'), 'Ваш график с 16 декабря: Tungi\nПонедельник – пятница: с 22:00 до 06:00 следующего дня\nСуббота: выходной');
  assert.equal(t('Bugun 812 xodimdan 730 nafari keldi. Kechikdi: 12. Kelmadi: 3.'), 'Сегодня пришли 730 из 812. Опоздали: 12. Не пришли: 3.');
  assert.deepEqual([1, 2, 5, 11, 21, 22, 112].map(n => T.pl(n, 'день', 'дня', 'дней').split('\u00a0')[1]), ['день', 'дня', 'дней', 'дней', 'день', 'дня', 'дней']);
  assert.equal(t('Karimova Dilnoza'), 'Karimova Dilnoza');
});

test("har kim o'z tilida", async () => {
  const YANGI = 901;
  write(YANGI, '/start');
  const m = await until(() => lastTo(YANGI, /Выберите язык/)); assert.match(JSON.stringify(m.reply_markup), /til:uz.*til:ru/);
  press(YANGI, 'til:ru');
  const r = await until(() => lastTo(YANGI, /Этот бот только для сотрудников/)), k = JSON.stringify(r.reply_markup);
  assert.match(k, /Отправить номер/); assert.match(k, /request_contact/);
  assert.equal((await api('me', YANGI, { til: 'ru' })).error, 'Сначала зарегистрируйтесь');
  // Rahbar panelda almashtiradi: bot ham, sahifa ham shu tilda
  await api('p/til', BOSS, { til: 'ru' });
  await until(() => lastTo(BOSS, /Сегодня/)); assert.equal((await api('p/boot', BOSS)).til, 'ru');
  assert.ok((await api('p/audit', BOSS, { til: 'ru' })).rows.some(x => /^Принят новый сотрудник: /.test(x.what)));
  const s = await fetch(`http://localhost:${appPort}/panel?til=ru`); assert.match(s.headers.get('set-cookie'), /til=ru/); assert.match(await s.text(), /<html lang="ru"/);
  await javob(YANGI, () => raqam(YANGI, '998900000909'), /Вашего номера нет в списке/); await javob(YANGI, () => write(YANGI, '/start f-' + lastTo(101, /start=f-/).text.match(/f-([0-9a-f]+)/)[1]), /2\/4\. Ваши фамилия и имя/);
  press(YANGI, 'til:uz'); await until(() => lastTo(YANGI, /2\/4. Familiya/) && 1);
});
