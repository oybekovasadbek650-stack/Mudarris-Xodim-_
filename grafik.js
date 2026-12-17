// Ish grafigi: xodim qaysi kuni, soat nechadan nechagacha ishlaydi.
// Ustunlik tartibi: bir kunlik o'zgarish (shifts) > bayram > xodimga berilgan smena (assigns) > birinchi smenasi (employees.schedule_id).
// Smena haftalik (days[0] = yakshanba) yoki aylanma (start = 1-kun sanasi, days takrorlanadi).
// Smena vaqti o'zgarsa, eskisi olds da qoladi: o'tgan kunlarning kechikishi va oyligi buzilmaydi.
const H = require('./hisob');
const HK = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'], OY = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const diff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 864e5);
const vaqt = p => `${p[0]} dan ${H.night(p) ? 'ertasi kuni ' : ''}${p[1]} gacha`;
const sana = d => `${+d.slice(8)}-${OY[+d.slice(5, 7) - 1]}`;
// "Dushanba – juma: 09:00 dan 18:00 gacha"
function matn({ days, start }) {
  const g = [], ix = start ? days.map((_, i) => i) : [1, 2, 3, 4, 5, 6, 0];
  for (const i of ix) { const t = days[i] ? vaqt(days[i]) : '', l = g.at(-1); if (l && l.t === t) l.b = i; else g.push({ a: i, b: i, t }); }
  return g.filter(x => start || x.t).map(x => `${start ? `${x.a + 1}${x.a === x.b ? '' : '–' + (x.b + 1)}-kun` : HK[x.a] + (x.a === x.b ? '' : ' – ' + HK[x.b].toLowerCase())}: ${x.t || 'dam'}`).join('\n');
}

module.exports = function makeGrafik({ db }) {
  const ver = s => ({ days: JSON.parse(s.days), start: s.start, grace: s.grace });
  // from..to oralig'i uchun hammasi bir marta o'qiladi; plan(e, day) tez ishlaydi
  function load(from, to, one = null) {
    const sch = new Map(db.all('select * from schedules').map(s => [s.id, { name: s.name, v: [{ ...ver(s), until: '9999' }], memo: new Map() }]));
    for (const o of db.all('select * from olds order by until desc')) sch.get(o.schedule_id).v.unshift({ ...ver(o), until: o.until });
    const ass = new Map(), own = new Map(), hol = new Map(db.all('select * from holidays where day between ? and ?', from, to).map(h => [h.day, h.name]));
    for (const a of db.all('select * from assigns where day<=? and (? is null or emp_id=?) order by day', to, one, one)) { const l = ass.get(a.emp_id); if (l) l.push(a); else ass.set(a.emp_id, [a]); }
    for (const x of db.all('select * from shifts where day between ? and ? and (? is null or emp_id=?)', from, to, one, one)) own.set(x.emp_id + '|' + x.day, x.a ? [x.a, x.b] : null);
    const sid = (e, day) => ass.get(e.id)?.findLast(a => a.day <= day)?.schedule_id ?? e.schedule_id;
    function base(id, day) {
      const s = sch.get(id); let r = s.memo.get(day);
      if (!r) { const v = s.v.find(x => day < x.until), n = v.days.length; s.memo.set(day, r = { plan: v.days[v.start ? ((diff(day, v.start) % n) + n) % n : H.weekday(day)], grace: v.grace }); }
      return r;
    }
    return {
      hol, sid, name: id => sch.get(id)?.name,
      plan(e, day) {
        const id = sid(e, day), b = base(id, day), k = e.id + '|' + day, is = own.has(k);
        return { id, grace: b.grace, smena: b.plan, own: is, hol: !is && hol.has(day), plan: is ? own.get(k) : hol.has(day) ? null : b.plan };
      }
    };
  }
  // Shu kundan boshlab boshqa smena; undan keyingi eski tayinlovlar bekor bo'ladi
  function assign(emp, from, id) {
    db.run('delete from assigns where emp_id=? and day>=?', emp, from);
    db.run('insert into assigns values(?,?,?)', emp, from, id);
  }
  // Smena vaqti shu kundan o'zgaradi, undan oldingi kunlar eski vaqtida qoladi
  function change(s, from, days, start, grace) {
    const old = db.get('select * from olds where schedule_id=? and until>=? order by until limit 1', s.id, from) || s;
    db.run('delete from olds where schedule_id=? and until>=?', s.id, from);
    db.run('insert into olds values(?,?,?,?,?)', s.id, from, old.days, old.start, old.grace);
    db.run('update schedules set days=?,start=?,grace=? where id=?', days, start, grace, s.id);
  }
  return { load, assign, change, ver };
};
Object.assign(module.exports, { matn, vaqt, sana });
