// Ikki til: o'zbekcha matn kodning o'zida turadi, ruschasi lug'atlarda.
// Sahifa: brauzerga berishdan oldin HTML va ichidagi JS matnlari lug'at bo'yicha almashtiriladi (page).
// Server va bot xabarlari: chiqish joyida qatorma-qator almashtiriladi (tr). Lug'atda yo'q matn o'zbekcha qoladi, test.js buni ushlaydi.
// Lug'atlar: ru.txt (sahifalar) va ru-bot.txt (bot, server). Yozilishi fayl boshida tushuntirilgan.
const acorn = require('acorn');
const fs = require('fs');
const path = require('path');

const PL = '(n,a,b,c)=>{const x=Math.abs(n)%100,y=x%10;return n+"\\u00a0"+(x>10&&x<20||y>4||!y||n%1?c:y>1?b:a)}';
const pl = eval(PL);
const TAG = /<(?:[^<>"'\u0000]|"[^"]*"|'[^']*'|\u0000\d+\u0000)*>/g, ATTR = /((?:placeholder|aria-label|title|alt|data-t)=")([^"]*)(")/g;

// Matnni (ichida \\0n\\0 = o'zgaruvchi) teglarga bo'lib, odam o'qiydigan bo'laklarini f dan o'tkazadi
function bolak(s, f) {
  const one = x => { const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(x); return m[2] && /[A-Za-z]/.test(m[2].replace(/\u0000\d+\u0000|&\w+;/g, '')) ? m[1] + f(m[2]) + m[3] : x; };
  let out = '', i = 0;
  for (const m of s.matchAll(TAG)) { out += one(s.slice(i, m.index)) + m[0].replace(ATTR, (_, a, b, c) => a + one(b) + c); i = m.index + m[0].length; }
  const q = s.slice(i), k = q.search(/<[a-z/!][^>]*$/); // tugallanmagan teg
  return out + (k < 0 ? one(q) : one(q.slice(0, k)) + q.slice(k).replace(ATTR, (_, a, b, c) => a + one(b) + c));
}
// JS kodidagi matnlarni topib, almashtirilgan kodni qaytaradi
function kod(src, f) {
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script' }), l = [];
  (function yur(n, ota) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(x => yur(x, ota));
    if (typeof n.type !== 'string') return;
    if (n.type === 'Literal' && typeof n.value === 'string' && !(ota.type === 'Property' && ota.key === n && !ota.computed)) l.push(n);
    if (n.type === 'TemplateLiteral') l.push(n);
    for (const k in n) if (k !== 'type' && n[k] && typeof n[k] === 'object') yur(n[k], n);
  })(ast, {});
  l.sort((a, b) => a.start - b.start);
  const yoz = (a, b) => { // src[a..b) ichidagi eng tashqi matnlar; ichkilari o'zgaruvchi ichida qayta chaqiriladi
    let out = '', i = a;
    for (const n of l) {
      if (n.start < i || n.end > b) continue;
      out += src.slice(i, n.start) + matn(n); i = n.end;
    }
    return out + src.slice(i, b);
  };
  const matn = n => {
    if (n.type === 'Literal') { const r = bolak(n.value, x => f(x, [])); return r === n.value ? src.slice(n.start, n.end) : JSON.stringify(r).replace(/<\//g, '<\\/'); }
    const e = n.expressions.map(x => yoz(x.start, x.end));
    const s = n.quasis.map((q, i) => q.value.raw + (i < e.length ? `\u0000${i}\u0000` : '')).join('');
    return '`' + bolak(s, x => f(x, e)).replace(/\u0000(\d+)\u0000/g, (_, i) => '${' + e[i] + '}') + '`';
  };
  return yoz(0, src.length);
}
// Bo'lak -> lug'at kaliti ("{0} marta") va undagi o'zgaruvchilar tartibi
const kalit = x => { const t = []; return { k: x.replace(/\u0000(\d+)\u0000/g, (_, i) => (t.push(i), `{${t.length - 1}}`)).replace(/\\(['"`])/g, '$1').replace(/\s+/g, ' '), t }; };
function sahifa(html, f) {
  let out = '', i = 0;
  for (const m of html.matchAll(/(<script>)([\s\S]*?)(<\/script>)|<style>[\s\S]*?<\/style>/g)) {
    out += bolak(html.slice(i, m.index), x => f(x, [])) + (m[1] ? m[1] + kod(m[2], f) + m[3] : m[0]);
    i = m.index + m[0].length;
  }
  return out + bolak(html.slice(i), x => f(x, []));
}
/* ---- Lug'atlar ---- */
const oqi = f => fs.readFileSync(path.join(__dirname, f), 'utf8').split(/\r?\n/).filter(l => l[0] !== '#' && l.includes(' => ')).map(l => { const i = l.indexOf(' => '); return [l.slice(0, i).trim(), l.slice(i + 4).trim().replace(/^_/, ' ')]; });
const SAHIFA = new Map(oqi('ru.txt')), XABAR = new Map(), QOLIP = [];
const JOY = /\{(\d+)(~?)(?:\|([^|}]*)\|([^|}]*)\|([^}]*))?\}/g;
for (const [uz, ru] of oqi('ru-bot.txt')) {
  if (!/\{\d/.test(uz)) { XABAR.set(uz, ru); continue; }
  const t = [], q = uz.split(/\{(\d+)\}/).map((x, i) => (i % 2 ? (t.push(+x), '(.+?)') : x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
  QOLIP.push({ re: new RegExp(`^${q}$`), t, ru, n: uz.replace(/\{\d+\}/g, '').length });
}
QOLIP.sort((a, b) => b.n - a.n); // eng aniq qolip birinchi sinaladi
function qator(x) {
  const t = x.trim(); if (!t) return x;
  let ru = XABAR.get(t);
  if (ru === undefined) for (const q of QOLIP) {
    const m = q.re.exec(t); if (!m) continue;
    const v = []; q.t.forEach((k, i) => { v[k] = m[i + 1]; });
    ru = q.ru.replace(JOY, (_, k, ich, a, b, c) => (a !== undefined ? pl(v[k], a, b, c) : ich ? qator(v[k]) : v[k]));
    break;
  }
  return ru === undefined ? x : x.replace(t, () => ru);
}
// Bot xabari yoki server javobi. html = <b> bo'lgan xabar
const tr = (text, til, html) => (til !== 'ru' || !text ? text : String(text).split('\n').map(l => (html ? bolak(l, qator) : qator(l))).join('\n'));

const almash = (x, e) => {
  const { k, t } = kalit(x), ru = SAHIFA.get(k);
  return ru === undefined ? x : ru.replace(JOY, (_, n, ich, a, b, c) => (a !== undefined ? '${RUS(' + e[t[n]] + ',' + [a, b, c].map(y => JSON.stringify(y)).join(',') + ')}' : `\u0000${t[n]}\u0000`));
};
const YORDAM = `<script>const TIL=document.documentElement.lang,RUS=${PL},tilga=t=>{const u=new URL(location.href);u.searchParams.set('til',t);location.replace(u)}</script>\n`;
const xotira = new Map();
function page(fayl, til) {
  const p = path.join(__dirname, 'web', fayl), v = fs.statSync(p).mtimeMs, k = fayl + til, c = xotira.get(k);
  if (c?.v === v) return c.b;
  let h = fs.readFileSync(p, 'utf8');
  if (til === 'ru') { // Bricolage va tugma shriftida kirill harflari yo'q: hammasi Onest bo'ladi
    h = sahifa(h, almash).replace('<html lang="uz"', '<html lang="ru"').replace('family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700&', '').replace('Onest:wght@400;500;600&', 'Onest:wght@400;500;600;700&').replace("--h:'Bricolage Grotesque'", '--h:Onest').replaceAll("'Tugma',system-ui", 'Onest,system-ui');
  }
  const b = Buffer.from(h.replace('<script>\n{', () => YORDAM + '<script>\n{'));
  xotira.set(k, { v, b });
  return b;
}
module.exports = { sahifa, kalit, pl, page, tr, SAHIFA, XABAR, QOLIP };
