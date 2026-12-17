// Vaqt va davomat hisobi. Toshkent vaqti doim UTC+5 (yozgi vaqt yo'q).
const OFF = 5 * 3600e3;
const iso = ms => new Date(ms + OFF).toISOString();
const dayOf = ms => iso(ms).slice(0, 10);
const hm = ms => iso(ms).slice(11, 16);
const at = (day, t) => Date.parse(`${day}T${t}:00+05:00`);
const mins = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const weekday = day => new Date(day + 'T00:00:00Z').getUTCDay(); // 0 = yakshanba
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const isDay = s => /^\d{4}-\d\d-\d\d$/.test(s || '') && !isNaN(Date.parse(s + 'T00:00:00Z')) && addDays(s, 0) === s;
const isTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');

// Ish vaqti [boshi, oxiri]; oxiri boshidan kichik yoki teng bo'lsa, smena ertasi kuni tugaydi (tungi, sutkalik)
const TAIL = 6 * 3600e3; // smena tugagach shuncha vaqt ichida bosilgan Ketdim shu smenaniki
const night = p => p[1] <= p[0];
const span = (day, p) => [at(day, p[0]), at(night(p) ? addDays(day, 1) : day, p[1])];
// Rahbar yozgan soat qaysi sanaga tegishli: tungi smenada 06:00 ertasi kunniki
function when(day, plan, type, t) {
  const x = at(day, t), c = [x], D = 864e5;
  if (!plan) return x;
  const [a, b] = span(day, plan), to = type === 'in' ? a : b;
  if (type === 'in') { if (night(plan) && x + D < b) c.push(x + D); if (plan[0] < '03:00') c.push(x - D); } else if (x + D <= b + TAIL) c.push(x + D);
  return c.sort((p, q) => Math.abs(p - to) - Math.abs(q - to))[0];
}

function dist(a, b, c, d) {
  const r = x => x * Math.PI / 180;
  const x = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(x)));
}

// Bir xodimning bir kuni. marks — shu kunning vaqt bo'yicha saralangan belgilari.
// st: ok | late | no (kelmadi) | wait (ish hali boshlanmagan) | off (dam) | leave (ta'til) | none (hali ishlamagan davr, ro'yxatga olingan kunning o'zi ham)
function stat({ day, marks = [], plan, grace = 0, holiday, leave, since, now }) {
  const today = dayOf(now), work = holiday ? null : plan;
  const first = marks.find(m => m.type === 'in'), last = marks.at(-1);
  const r = { st: 'off', late: 0, in: first ? hm(first.time) : null, out: last?.type === 'out' ? hm(last.time) : null, work: 0, open: last?.type === 'in', n: marks.length, start: work?.[0] || null, end: work?.[1] || null, from: null, to: null, stale: false, grace };
  if (work) [r.from, r.to] = span(day, work);
  r.stale = r.open && (work ? now > r.to + TAIL : day < today); // "Ketdim" bosish esdan chiqqan
  let t = null;
  for (const m of marks) { if (m.type === 'in') t = m.time; else if (t) { r.work += m.time - t; t = null; } }
  r.work = Math.round(r.work / 60e3);
  if (first) {
    if (work && !leave) r.late = Math.max(0, Math.floor((first.time - r.from) / 60e3) - grace); // imtiyoz daqiqalari kechikishga kirmaydi
    r.st = r.late ? 'late' : 'ok';
  } else if (leave) r.st = 'leave';
  else if (since && day <= since) r.st = 'none';
  else if (!work) r.st = 'off';
  else if (now <= r.from + grace * 60e3) r.st = 'wait';
  else r.st = 'no';
  return r;
}
module.exports = { dayOf, hm, at, mins, weekday, addDays, isDay, isTime, dist, night, span, when, TAIL, stat };
