// Oylik hisobi: oylik - kelmagan kunlar - kechikish jarimasi + mukofot - avans.
// Ochiq oy har safar davomatdan qayta hisoblanadi; yopilgan oy payslips jadvalida o'zgarmay turadi.
const H = require('./hisob');
const makeGrafik = require('./grafik');

const isMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '');
const lastDay = m => H.addDays(H.addDays(m + '-01', 31).slice(0, 8) + '01', -1);
// "3 000 000", "3,000,000.00", "3000000 so'm" -> 3000000; tushunarsiz bo'lsa null
function money(v) {
  const s = String(v ?? '').replace(/so['ʻ’`]?m|uzs/gi, '').replace(/[\s ]/g, '').replace(/[.,]\d{1,2}$/, '');
  if (s === '') return 0;
  if (!/^\d+$|^\d{1,3}([.,]\d{3})+$/.test(s)) return null;
  const n = +s.replace(/\D/g, '');
  return n <= 1e9 ? n : null;
}

module.exports = function makePay({ db, rangeRows }) {
  const grafik = makeGrafik({ db });
  const closed = month => db.get('select * from closed where month=?', month) || null;
  const cfg = () => ({ fine: +db.conf('fine') || 0, absent: db.conf('pay_absent') === '1', leave: db.conf('pay_leave') === '1', cap: +db.conf('fine_cap') || 0 });

  function live(month, { branch = null, emp = null, now = Date.now() } = {}) {
    const c = cfg(), first = month + '-01', last = lastDay(month), today = H.dayOf(now), end = last < today ? last : today, acc = new Map(), k = (e, d) => e + '|' + d;
    const G = grafik.load(first, last, emp), oy = []; for (let d = first; d <= last; d = H.addDays(d, 1)) oy.push(d);
    const free = new Set(db.all('select emp_id,day from excused where day between ? and ?', first, last).map(x => k(x.emp_id, x.day))), adj = new Map();
    for (const x of db.all('select id,emp_id,kind,amount,note,day from adjusts where month=? order by id', month)) { if (!adj.has(x.emp_id)) adj.set(x.emp_id, []); adj.get(x.emp_id).push(x); }
    for (const { day, rows } of rangeRows(first, end, { branch, emp, now })) for (const { e, s } of rows) {
      let a = acc.get(e.id);
      if (!a) acc.set(e.id, a = { e, came: 0, late: [], no: [], leave: 0, out: 0, tail: 0 });
      const gone = !e.active && day >= (e.until || '');
      if (s.in) {
        if (s.start) { a.came++; if (gone) a.tail++; }
        if (s.late) { const f = free.has(k(e.id, day)); a.late.push({ day, late: s.late, grace: s.grace, sum: f ? 0 : s.late * c.fine, free: f }); }
      } else if (s.start && day < e.since) a.out++; // hali ishga kirmagan kunlar
      else if (s.st === 'leave') { if (s.start) a.leave++; } else if (s.st === 'no' && now >= s.to) a.no.push(day); // smena tugamaguncha kelmagan deb pul ayrilmaydi
    }
    // "Bir vaqtda" qilinadigan qo'shimcha ishlar: alohida davomati yo'q, oyligi asosiy ishga qo'shiladi
    const yon = new Map();
    for (const x of db.all('select code,position,salary,since,active,until from employees where same=1 and salary>0 and (active=1 or until>?)', first)) { if (!yon.has(x.code)) yon.set(x.code, []); yon.get(x.code).push(x); }
    const res = [];
    for (const a of acc.values()) {
      const { e } = a, days = oy.filter(d => G.plan(e, d).plan), qosh = (e.ext ? [] : yon.get(e.code) || []).map(x => ({ position: x.position, salary: days.length ? Math.round(x.salary * days.filter(d => d >= x.since && (x.active || d < x.until)).length / days.length) : x.salary })).filter(x => x.salary),
        jami = e.salary + qosh.reduce((t, x) => t + x.salary, 0), day1 = days.length ? jami / days.length : 0, ad = adj.get(e.id) || [];
      if (!e.active) a.out += days.filter(d => d >= (e.until || '')).length - a.tail; // bo'shatilgandan keyingi kunlar
      if (a.out >= days.length && !a.came && !ad.length) continue;
      const sum = kind => ad.filter(x => x.kind === kind).reduce((t, x) => t + x.amount, 0), cut = n => Math.round(day1 * n);
      const noSum = c.absent ? cut(a.no.length) : 0, leaveSum = c.leave ? 0 : cut(a.leave), outSum = days.length ? Math.round(e.salary / days.length * a.out) : 0;
      const all = a.late.reduce((t, x) => t + x.sum, 0), fine = c.cap && jami ? Math.min(all, Math.round(jami * c.cap / 100)) : all;
      const base = Math.max(0, jami - noSum - leaveSum - outSum), bonus = sum('bonus'), advance = sum('advance');
      res.push({
        id: e.id, name: e.name, position: e.position, branch: e.branch, branch_id: e.branch_id, code: e.code, ext: e.ext, salary: jami, qosh, rate: c.fine, plan: days.length, came: a.came,
        late: a.late, lateMin: a.late.reduce((t, x) => t + (x.free ? 0 : x.late), 0), fine, capped: fine < all ? c.cap : 0,
        no: a.no, noSum, leave: a.leave, leaveSum, out: a.out, outSum, bonus, advance, adj: ad.map(({ emp_id, ...x }) => x),
        net: jami ? Math.max(0, base - fine) + bonus - advance : null // jarima xodimni qarzdor qilmaydi
      });
    }
    return res.sort((x, y) => x.name.localeCompare(y.name));
  }
  function slips(month, o = {}) {
    if (!closed(month)) return live(month, o);
    return (o.emp ? db.all('select data from payslips where month=? and emp_id=?', month, o.emp) : db.all('select data from payslips where month=?', month)).map(x => JSON.parse(x.data))
      .filter(x => !o.branch || x.branch_id === o.branch).sort((x, y) => x.name.localeCompare(y.name));
  }
  function close(month, who, now = Date.now()) {
    const l = live(month, { now });
    db.tx(() => {
      db.run('insert into closed values(?,?,?)', month, now, who);
      for (const x of l) db.run('insert into payslips values(?,?,?)', month, x.id, JSON.stringify(x));
    });
    return l.length;
  }
  const reopen = month => db.tx(() => { db.run('delete from payslips where month=?', month); db.run('delete from closed where month=?', month); });
  // Shu kunning jarimasi (kechirilgan bo'lsa 0)
  const dayFine = (emp, day, late) => (late && !db.get('select 1 from excused where emp_id=? and day=?', emp, day) ? late * cfg().fine : 0);
  return { closed, cfg, live, slips, close, reopen, dayFine };
};
Object.assign(module.exports, { isMonth, money });
