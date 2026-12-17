// Xodim+ — bir nusxa = bitta kompaniya. Ishga tushirish: npm start (sozlama .env da)
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');

const TOKEN = process.env.BOT_TOKEN;
if (!TOKEN) { console.error(".env faylida BOT_TOKEN yo'q"); process.exit(1); }
const PORT = +(process.env.PORT || 8080), DATA = path.resolve(__dirname, process.env.DATA_DIR || 'data'), PH = path.join(DATA, 'photos'), DOCS = path.join(DATA, 'docs');
fs.mkdirSync(PH, { recursive: true });
let url = (process.env.APP_URL || '').replace(/\/$/, ''), eski = '', name = '', tunnel = null, stopping = false;

const db = require('./db')(DATA);
const yuz = require('./yuz')({ db, photos: PH });
const tg = require('./bot')({ yuz, db, token: TOKEN, photos: PH, appUrl: () => url || eski, tgApi: process.env.TG_API });
const til = require('./til');
const api = require('./api')({ yuz, db, tg, token: TOKEN, photos: PH, docs: DOCS, botName: () => name });

// Katta ro'yxatlar siqib yuboriladi (800 xodimda ~10 barobar kichik): mobil internetda tez ochiladi.
function send(req, res, code, headers, body) {
  if (body.length < 1400 || !/\bgzip\b/.test(req.headers['accept-encoding'] || '')) { res.writeHead(code, headers); return res.end(body); }
  zlib.gzip(body, (e, z) => { res.writeHead(code, e ? headers : { ...headers, 'content-encoding': 'gzip' }); res.end(e ? body : z); });
}
const PAGES = { '/': 'ilova.html', '/royxat': 'ilova.html', '/panel': 'panel.html', '/kirish': 'panel.html' };
const TGJS = fs.readFileSync(path.join(__dirname, 'web', 'tg.js')); // telegram.org dagi kutubxona nusxasi: ochilishda boshqa saytni kutmaymiz
const server = http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (req.method === 'GET' && Object.hasOwn(PAGES, p)) {
    // Til: havoladagi ?til=, bo'lmasa oldingi tanlov. Bazadagi tanlov boshqa bo'lsa, sahifaning o'zi almashtiradi
    const q = /[?&]til=(uz|ru)\b/.exec(req.url)?.[1], t = q || /(?:^|;\s*)til=(uz|ru)\b/.exec(req.headers.cookie || '')?.[1] || 'uz';
    return send(req, res, 200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', ...(q ? { 'set-cookie': `til=${q}; Path=/; Secure; SameSite=None; Max-Age=31536000` } : {}) }, til.page(PAGES[p], t));
  }
  if (req.method === 'GET' && p === '/tg.js') return send(req, res, 200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=604800' }, TGJS);
  if (req.method === 'POST' && p.startsWith('/api/') && /^application\/json/.test(req.headers['content-type'] || '')) {
    const chunks = [], chek = p === '/api/p/docadd' ? 14e6 : 4e6; // hujjat 10 MB gacha
    let n = 0;
    req.on('data', c => { n += c.length; if (n > chek) req.destroy(); else chunks.push(c); });
    req.on('end', async () => {
      let b = null;
      try { b = JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch {}
      const [code, out, cookie] = b && typeof b === 'object' ? await api(p.slice(5), b, req.headers.cookie) : [400, { error: "So'rov noto'g'ri" }];
      send(req, res, code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(cookie ? { 'set-cookie': cookie } : {}) }, Buffer.from(JSON.stringify(out)));
    });
    return;
  }
  res.writeHead(404);
  res.end();
});

// Doimiy manzil bo'lmasa, vaqtinchalik HTTPS manzil ochiladi (har ishga tushganda o'zgaradi).
const openTunnel = () => new Promise((ok, no) => {
  const c = tunnel = spawn('cloudflared', ['tunnel', '--url', `http://localhost:${PORT}`], { windowsHide: true });
  const t = setTimeout(() => no(new Error('cloudflared manzil bermadi')), 60e3);
  c.stderr.on('data', d => {
    const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(d);
    if (m && m[0] !== 'https://api.trycloudflare.com') { clearTimeout(t); ok(m[0]); }
  });
  c.on('error', no);
  c.on('exit', k => { if (!stopping && c === tunnel) { console.error("cloudflared to'xtadi:", k); stop(1); } });
});
// Yangi manzil DNS'da bir necha daqiqada paydo bo'ladi. Erta so'ralsa, oddiy DNS "yo'q" javobini eslab qoladi,
// shuning uchun to'g'ridan-to'g'ri Cloudflare'ning o'z serveridan so'raymiz va 10 daqiqagacha kutamiz.
async function dnsReady(u) {
  const dns = require('dns').promises, d = new dns.Resolver({ timeout: 3000, tries: 1 }), host = new URL(u).hostname;
  try { d.setServers((await Promise.all((await dns.resolveNs('trycloudflare.com')).map(n => dns.resolve4(n)))).flat()); } catch { d.setServers(['1.1.1.1', '8.8.8.8']); }
  for (const oxir = Date.now() + 600e3; Date.now() < oxir && !stopping;) {
    try { await d.resolve4(host); return true; } catch { await new Promise(r => setTimeout(r, 5000)); }
  }
  return false;
}
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  tunnel?.kill();
  server.close();
  await tg.bot.stop().catch(() => {});
  await yuz.yop();
  db.close();
  process.exit(code);
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());

(async () => {
  await new Promise((ok, no) => server.once('error', no).listen({ port: PORT, backlog: 4096 }, ok));
  await tg.bot.init();
  name = tg.bot.botInfo.username;
  if (process.env.ADMIN_ID && !db.get('select 1 from admins')) db.run('insert into admins(tg_id,name,branch_id) values(?,?,null)', +process.env.ADMIN_ID, 'Bosh rahbar');
  // Manzil kutilayotganda ham chat ishlaydi (ro'yxatdan o'tish chatda). Ilova tugmasi manzil tayyor bo'lgach ochiladi
  let ish = null;
  if (!url && (eski = db.conf('url'))) { ish = tg.bot.start(); ish.catch(e => { console.error('Bot:', e.message); stop(1); }); console.log('Chat ishlayapti, ilova manzili kutilmoqda'); }
  for (let i = 0; !url; i++) { // ba'zan cloudflared bergan manzil ochilmaydi: xodimlarga yuborishdan oldin tekshiramiz va yangisini olamiz
    const u = await openTunnel();
    if (await dnsReady(u)) { url = u; break; }
    console.error('Manzil ochilmadi, yangisi olinadi:', u);
    const c = tunnel; tunnel = null; c.kill();
    if (i >= 4) await new Promise(r => setTimeout(r, 120e3)); // Cloudflare'da nosozlik: o'chib qolmay, sekinroq urinaveradi
  }
  if (!db.get('select 1 from admins')) console.log(`Birinchi rahbar havolasi (bir martalik, 24 soat): https://t.me/${name}?start=r-${tg.token1('rahbar', { branch: null }, 864e5)}`);
  const oldin = db.conf('url');
  if (oldin !== url) { // manzil o'zgargan: hammaning menyu tugmasi yangilanadi
    for (const { id } of db.all('select tg_id id from admins union select tg_id from employees where tg_id is not null and active=1')) await tg.menu(id);
    db.set('url', url);
    if (oldin) for (const a of db.all('select tg_id from admins')) await tg.bosh(a.tg_id); // eski manzildagi tugma ochilmaydi, yangisi yuboriladi
  }
  tg.tanish();
  const kecha = require('./zaxira')({ db, dir: DATA, photos: PH, days: +(process.env.PHOTO_DAYS || 60) });
  const loop = async () => { await kecha().catch(e => console.error('zaxira:', e.message)); await tg.tick().catch(e => console.error('eslatma:', e.message)); setTimeout(loop, 60e3).unref(); };
  loop();
  console.log(`Xodim+ ishlayapti: @${name} | ${url} | http://localhost:${PORT}`);
  await (ish || tg.bot.start());
})().catch(e => { console.error('Ishga tushmadi:', e.message); stop(1); });
