// Yuz tekshiruvi: selfie xodimning tasdiqlangan rasmlari bilan solishtiriladi. Hisob yuz-ishchi.js da, alohida oqimlarda.
// Yuzni tanib bo'lmasa xodim jazolanmaydi: uchinchi urinishda belgi yoziladi va rahbarga "O'zi / Boshqa odam" deb boradi.
const { Worker } = require('worker_threads');
const fs = require('fs');
const os = require('os');
const path = require('path');

// CHEK: LFW (6000 juft) da begonani o'tkazish 0,03%, o'zini tanimaslik 2,1%. Pasaytirilsa begona ko'proq o'tadi.
const CHEK = 0.363, KICHIK = 70, URINISH = 3, KUTISH = 15e3, ESDA = 10 * 60e3, NAMUNA = 5;
const GAP = {
  yoq: "Rasmda yuzingiz ko'rinmadi. Yorug'roq joyda, yuzingizni to'liq qilib oling",
  kop: "Rasmda bir necha kishi bor. Faqat o'zingiz tushing",
  uzoq: 'Yuzingiz juda kichik tushgan. Telefonni yaqinroq tuting',
  boshqa: "Yuzingiz profil rasmingizga o'xshamadi. Yorug' joyda, ko'zoynak va niqobsiz qayta oling"
};
const SABAB = { yoq: "Rasmda yuz ko'rinmadi", kop: 'Rasmda bir necha kishi bor', uzoq: 'Yuz juda kichik tushgan', boshqa: "Yuz profil rasmiga o'xshamadi", profil: "Profil rasmida yuz ko'rinmaydi, solishtirib bo'lmadi" };

// Oqimlar: har biri ~70 ms da bitta rasm, ~200 MB xotira. Oqim qulasa qayta ochiladi, o'sha rasm tekshirilmay o'tadi.
function oqimlar(dir = path.join(__dirname, 'model'), soni = (+process.env.YUZ_OQIM || Math.min(2, Math.max(1, os.cpus().length - 1)))) {
  const l = [], kutmoqda = new Map();
  let id = 0, yopiq = false;
  const och = (xato = 0) => {
    const w = new Worker(path.join(__dirname, 'yuz-ishchi.js'), { workerData: { dir } }), x = { w, n: 0, tayyor: false };
    l.push(x);
    w.on('message', m => {
      if (m.tayyor) { x.tayyor = true; xato = 0; return; }
      const k = kutmoqda.get(m.id); kutmoqda.delete(m.id); x.n--;
      if (m.e) console.error('yuz:', m.e);
      k?.ok(m.e ? null : m.r);
    });
    w.on('error', e => console.error('yuz oqimi:', e.message));
    w.on('exit', () => {
      l.splice(l.indexOf(x), 1);
      for (const [i, k] of kutmoqda) if (k.x === x) { kutmoqda.delete(i); k.ok(null); }
      if (!yopiq) setTimeout(() => { if (!yopiq) och(xato + 1); }, Math.min(60e3, 1000 * 2 ** xato)).unref();
    });
    w.unref();
  };
  if (fs.existsSync(path.join(dir, 'yuz-tanish.onnx'))) for (let i = 0; i < soni; i++) och(); else console.error("yuz: model fayllari yo'q, tekshiruv ishlamaydi");
  return {
    tayyor: () => l.some(x => x.tayyor),
    // { n: yuzlar soni, px: yuz eni, v: 128 ta son } yoki null (tekshirib bo'lmadi)
    qara: buf => new Promise(ok => {
      const x = l.filter(y => y.tayyor).sort((a, b) => a.n - b.n)[0];
      if (!x) return ok(null);
      x.n++; kutmoqda.set(++id, { ok, x }); x.w.postMessage({ id, buf });
    }),
    yop: () => { yopiq = true; return Promise.all(l.map(x => x.w.terminate())); }
  };
}

const blob = v => v && Buffer.from(v.buffer, v.byteOffset, v.byteLength);
const son = b => { const u = new Uint8Array(b); return new Float32Array(u.buffer, 0, u.length / 4); };
const oxshash = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const nuqson = r => (!r.n ? 'yoq' : r.n > 1 ? 'kop' : r.px < KICHIK ? 'uzoq' : null);

module.exports = function makeYuz({ db, photos, mashina = oqimlar() }) {
  const urinish = new Map(); // ID -> { n, at }
  const yoniq = () => db.conf('face') === '1' && mashina.tayyor();
  const yoz = (code, photo, v) => {
    db.run('insert or ignore into faces(code,photo,v,at) values(?,?,?,?)', code, photo, blob(v), Date.now());
    db.run('delete from faces where code=? and photo not in (select photo from employees where code=? and photo is not null) and photo not in (select photo from faces where code=? order by at desc limit ?)', code, code, code, NAMUNA);
  };
  // Xodimning tasdiqlangan yuzlari: profil rasmi va rahbar "O'zi" degan selfilar
  async function namunalar(e) {
    if (e.photo && !db.get('select 1 from faces where code=? and photo=?', e.code, e.photo)) {
      const buf = await fs.promises.readFile(path.join(photos, e.photo)).catch(() => null), r = buf && await mashina.qara(buf);
      if (buf && !r) return null;
      yoz(e.code, e.photo, r?.n ? r.v : null);
    }
    return db.all('select v from faces where code=? and v is not null', e.code).map(x => son(x.v));
  }
  async function solishtir(e, buf) {
    const r = await mashina.qara(buf);
    if (!r) return {};
    const why = nuqson(r), l = await namunalar(e);
    if (!l) return {};
    if (why) return { why, v: null };
    if (!l.length) return e.photo ? { why: 'profil', v: r.v } : { v: r.v, yangi: true };
    const score = Math.max(...l.map(x => oxshash(x, r.v)));
    return { score, v: r.v, why: score < CHEK ? 'boshqa' : undefined };
  }
  return {
    CHEK, SABAB, yoniq, yoz, yop: mashina.yop, tayyor: mashina.tayyor,
    unut: code => db.run('delete from faces where code=?', code),
    // Profil uchun rasm: yuz aniq bo'lmasa xato matni qaytadi
    async profil(buf) { if (!yoniq()) return null; const r = await mashina.qara(buf), w = r && nuqson(r); return w ? GAP[w] : null; },
    // Keldim/Ketdim rasmi. { xato } = qayta oling; aks holda belgi yoziladi: why bo'lsa rahbar tekshiradi
    // Navbat uzun bo'lsa xodim kutmaydi: belgi yoziladi, natija `keyin` orqali keladi
    async belgi(e, buf) {
      if (!yoniq()) return {};
      const p = solishtir(e, buf).catch(x => { console.error('yuz:', x.message); return {}; });
      let t; const kech = new Promise(ok => { t = setTimeout(ok, KUTISH, { keyin: p }); }), r = await Promise.race([p, kech]);
      clearTimeout(t);
      if (r.keyin || !r.why) { urinish.delete(e.code); return r; }
      const u = urinish.get(e.code), n = (u && Date.now() - u.at < ESDA ? u.n : 0) + 1;
      if (r.why === 'profil' || n >= URINISH) { urinish.delete(e.code); return r; }
      urinish.set(e.code, { n, at: Date.now() });
      if (urinish.size > 5000) for (const [k, x] of urinish) if (Date.now() - x.at > ESDA) urinish.delete(k);
      return { xato: GAP[r.why] + (n === URINISH - 1 ? ". Bu safar ham tanilmasa, rasmni rahbaringiz ko'radi" : '') };
    }
  };
};
