// Ko'rib chiqish uchun: npm run namuna -> http://localhost:8091
// Haqiqiy dastur, lekin Telegram soxta va ma'lumot to'qilgan. Haqiqiy botga va data/ ga tegmaydi.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');
const H = require('./hisob');
const VIEW = 8091, APP = 8092, TG = 8093, TOKEN = '1:namuna', BOSS = 100, EMP = 1001;
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'xodim-namuna-')), PH = path.join(DIR, 'photos'), db = require('./db')(DIR), wait = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(PH);

const sign = o => {
  const s = Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n'), k = crypto.createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  return new URLSearchParams({ ...o, hash: crypto.createHmac('sha256', k).update(s).digest('hex') }).toString();
};
const frame = (p, id) => `http://localhost:${APP}${p}#tgWebAppData=${encodeURIComponent(sign({ auth_date: Math.floor(Date.now() / 1000), user: JSON.stringify({ id, first_name: 'Namuna' }) }))}&tgWebAppVersion=6.0&tgWebAppPlatform=web`;

let np = 0;
const photo = pre => { const f = `${pre}-${++np}-aaaaaaaa.jpg`; fs.copyFileSync(path.join(__dirname, 'namuna.jpg'), path.join(PH, f)); return f; };
db.tx(() => {
  const now = Date.now(), today = H.dayOf(now), from = H.addDays(today, -45), week = [null, ...Array(5).fill(['09:00', '18:00']), ['09:00', '14:00']];
  for (const [k, v] of Object.entries({ org: 'Namuna Savdo', url: 'https://namuna.test', rem_before: 1, rem_miss: 1, rem_out: 1 })) db.set(k, v);
  db.run('insert into schedules(name,days,grace) values(?,?,15)', 'Asosiy', JSON.stringify(week));
  db.run("insert into branches(name,lat,lng,schedule_id,code) values('Bosh ofis',41.311081,69.240562,1,'a1b2c3')");
  db.run("insert into branches(name,lat,lng,schedule_id,code) values('Ombor',41.28,69.2,1,'d4e5f6')");
  db.run("insert into admins(tg_id,name,branch_id) values(?,'Rahimov Anvar',null)", BOSS);
  const N = ['Aliyeva Dilnoza', 'Karimov Jasur', 'Rahimova Malika', 'Toshmatov Bekzod', 'Yusupova Nilufar', 'Ergashev Sardor', 'Nazarova Gulnora', 'Qodirov Otabek', 'Saidova Kamola', 'Mirzayev Aziz'], L = ['Sotuvchi', 'Kassir', 'Haydovchi', 'Menejer'];
  // Katta kompaniya: 850 xodim
  const FM = ['Aliyev', 'Karimov', 'Rahimov', 'Toshmatov', 'Yusupov', 'Ergashev', 'Nazarov', 'Qodirov', 'Saidov', 'Mirzayev', 'Abdullayev', 'Hasanov', 'Sobirov', 'Umarov', 'Ismoilov', 'Jo\'rayev', 'Xolmatov', 'Normatov', 'Usmonov', 'Valiyev', 'Tursunov'], IM = ['Jasur', 'Bekzod', 'Sardor', 'Otabek', 'Aziz', 'Rustam', 'Dilshod', 'Sherzod', 'Ulug\'bek', 'Nodir', 'Farhod', 'Shuhrat', 'Ilhom', 'Anvar', 'Botir', 'Dilnoza', 'Malika', 'Nilufar', 'Gulnora', 'Kamola', 'Zarina', 'Madina', 'Sevara', 'Feruza', 'Nargiza', 'Lola', 'Shahnoza', 'Mohira', 'Barno', 'Umida', 'Ziyoda', 'Iroda', 'Davron', 'Jamshid', 'Alisher', 'Temur', 'Kamron', 'Doston', 'Islom', 'Murod'];
  for (let i = 0; N.length < 850; i++) { const n = FM[i % 21] + (i % 40 > 14 && i % 40 < 32 ? 'a ' : ' ') + IM[i % 40]; if (!N.includes(n)) N.push(n); if (i > 5000) break; }
  N.forEach((n, i) => {
    db.run('insert into employees(name,phone,tel9,position,branch_id,schedule_id,tg_id,photo,since) values(?,?,?,?,?,1,?,?,?)', n, String(998900000000 + i), String(900000000 + i), L[i % 4], i % 3 ? 2 : 1, i % 5 === 4 ? null : 1001 + i, photo('r' + i), from);
    for (let d = from; d <= today; d = H.addDays(d, 1)) {
      const x = i * 7 + +d.slice(8), plan = week[H.weekday(d)];
      if (!plan || x % 11 === 0 || (d === today && i === 0)) continue; // birinchi xodim bugun hali kelmagan: Keldim ni siz bosasiz
      const t = H.at(d, x % 6 ? H.hm(H.at(d, '09:00') - (1 + (i * 37 % 45) * (i * 13 % 10) / 10 | 0) * 60e3) : H.hm(H.at(d, '09:06') + ((i * 7 % 60) * (i % 5) / 4 | 0) * 60e3)), o = H.at(d, plan[1]) + (x % 20) * 60e3;
      if (t < now) db.run("insert into marks(emp_id,type,time,day,photo) values(?,'in',?,?,?)", i + 1, t, d, d === today ? photo('m' + i) : null);
      if (o < now) db.run("insert into marks(emp_id,type,time,day) values(?,'out',?,?)", i + 1, o, d);
    }
  });
  ['3500000', '3000000', '4200000', '6000000'].forEach((x, i) => db.run('update employees set salary=? where position=? and id%40<>7', +x, L[i]));
  for (const m of [today.slice(0, 7), H.addDays(today.slice(0, 8) + '01', -1).slice(0, 7)]) for (let i = 1; i <= N.length; i += i % 3 + 1) db.run('insert into adjusts(emp_id,month,kind,amount,note,day) values(?,?,?,?,?,?)', i, m, i % 5 === 4 ? 'bonus' : 'advance', i % 5 === 4 ? 300000 : 1000000, '', m + '-15' > today ? today : m + '-15');
  db.run("insert into applications(tg_id,at,name,phone,position,branch_id,photo,ishlar,status) values(77,1,'Sobirova Aziza','998901112233','Kassir',1,?,?,'wait')", photo('r77'), JSON.stringify([{ position: 'Farrosh', branch_id: 2 }]));
  // Smenalar: navbat bilan, tungi, sutkalik. Bugundan 10 kun oldin berilgan
  const D = ['08:00', '20:00'], T = ['20:00', '08:00'], S24 = ['08:00', '08:00'], sm = (n, days, start) => Number(db.run('insert into schedules(name,days,grace,start) values(?,?,15,?)', n, JSON.stringify(days), start).lastInsertRowid), f10 = H.addDays(today, -10);
  const ids = [sm('1-brigada, kunduz va tun', [D, T, null, null], today), sm('2-brigada, kunduz va tun', [D, T, null, null], H.addDays(today, 1)), sm('Sutkalik qorovul', [S24, null, null], today)], G = require('./grafik')({ db });
  const beri = (emp, s) => {
    G.assign(emp, f10, s); db.run('delete from marks where emp_id=? and day>=?', emp, f10);
    for (let d = f10; d <= today; d = H.addDays(d, 1)) {
      const p = G.load(d, d, emp).plan({ id: emp, schedule_id: 1 }, d).plan; if (!p || (emp * 3 + +d.slice(8)) % 13 === 0) continue;
      const [a, b] = H.span(d, p), t = a + ((emp + +d.slice(8)) % 7 ? -(emp % 25) : 12) * 60e3, o = b + (emp % 9) * 60e3;
      if (t < now) db.run("insert into marks(emp_id,type,time,day) values(?,'in',?,?)", emp, t, d); if (o < now) db.run("insert into marks(emp_id,type,time,day) values(?,'out',?,?)", emp, o, d);
    }
  };
  for (let i = 12; i <= N.length; i += 9) beri(i, ids[((i - 12) / 9) % 3]);
  // Birinchi xodimning ikkinchi ishi bor, o'ninchisi ikki ishni bir vaqtda qiladi; ikki xodimning ismi bir xil
  const ish = (e, position, branch, schedule, salary, same) => Number(db.run('insert into employees(name,phone,tel9,position,branch_id,schedule_id,photo,since,salary,code,ext,same) select name,phone,tel9||?,?,?,?,photo,since,?,code,1,? from employees where id=?', '#2', position, branch, schedule, salary, same, e).lastInsertRowid);
  const kech = sm('Kechki qorovul', [null, ...Array(5).fill(['19:00', '23:00']), null], null); ish(1, 'Qorovul', 1, kech, 1500000, 0); ish(10, 'Omborchi', 2, 1, 1000000, 1);
  db.run('update employees set name=(select name from employees where id=1) where id=20');
  for (const [e, n, t] of [[1, 2, ['10:00', '16:00']], [1, 4, null], [5, 1, ['12:00', '21:00']], [12, 2, null]]) db.run('insert or replace into shifts values(?,?,?,?)', e, H.addDays(today, n), t?.[0] ?? null, t?.[1] ?? null);
  // Birinchi xodimda profil rasmi yo'q: birinchi selfingiz namuna bo'ladi, keyingisi shunga solishtiriladi
  db.run('update employees set photo=null where code=1');
  const tm = db.get("select id,emp_id,photo,time from marks where day=? and type='in' and photo is not null and emp_id=8", today);
  if (tm) db.run("insert into checks(mark_id,emp_id,photo,why,score,at) values(?,?,?,'boshqa',0.12,?)", tm.id, tm.emp_id, tm.photo, tm.time);
  for (const [t, k] of [["Smena saqlandi: Asosiy", 170], ["Oylik qoidasi o'zgardi: 1 daqiqa kechikish 1 000 so'm", 120], ["Filial saqlandi: Ombor", 96], ['Taklif havolasi yangilandi: Bosh ofis', 51], ["Bayram qo'shildi: Yangi yil", 27], ["Ishdan bo'shatdi: Qodirov Sherzod", 5]]) db.run('insert into audit(at,who,what) values(?,?,?)', now - k * 3600e3, 'Rahimov Anvar', t);
});
db.close();

http.createServer((q, s) => {
  q.resume(); q.on('end', async () => {
    const m = q.url.split('/').pop();
    if (m === 'getUpdates') await wait(800);
    s.setHeader('content-type', 'application/json');
    s.end(JSON.stringify({ ok: true, result: m === 'getMe' ? { id: 1, is_bot: true, first_name: 'Xodim+', username: 'namuna_bot' } : m === 'getUpdates' ? [] : /^send/.test(m) ? { message_id: 1, date: 1, chat: { id: 1, type: 'private' } } : true }));
  });
}).listen(TG, 'localhost');
// "/" — sayt (faqat rahbar paneli), "/bot" — xodim bot ichida ko'radigan ekran
http.createServer((q, s) => {
  const to = { '/': () => frame('/panel', BOSS), '/bot': () => frame('/', EMP) }[q.url];
  s.writeHead(to ? 302 : 404, { 'cache-control': 'no-store', ...(to ? { location: to() } : {}) });
  s.end();
}).listen(VIEW, 'localhost');

const app = spawn(process.execPath, ['index.js'], { cwd: __dirname, stdio: 'inherit', env: { ...process.env, BOT_TOKEN: TOKEN, APP_URL: 'https://namuna.test', PORT: APP, DATA_DIR: DIR, TG_API: `http://localhost:${TG}`, ADMIN_ID: '' } });
const end = () => { app.kill(); setTimeout(() => { fs.rmSync(DIR, { recursive: true, force: true }); process.exit(); }, 500); };
app.on('exit', end); process.on('SIGINT', end); process.on('SIGTERM', end);
console.log(`Sayt (rahbar paneli): http://localhost:${VIEW}  |  Bot ichidagi xodim ekrani: http://localhost:${VIEW}/bot`);
