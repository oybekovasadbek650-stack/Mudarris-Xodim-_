const { DatabaseSync } = require('node:sqlite');
const path = require('path');

module.exports = function open(dir) {
  const d = new DatabaseSync(path.join(dir, 'xodim.db'));
  d.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
  create table if not exists settings(key text primary key, value text not null);
  create table if not exists schedules(id integer primary key, name text not null, days text not null, grace integer not null default 15);
  create table if not exists branches(id integer primary key, name text not null, lat real, lng real, radius integer not null default 300, schedule_id integer not null references schedules(id), code text not null unique);
  create table if not exists employees(id integer primary key, name text not null, phone text not null, tel9 text not null unique, position text not null default '', branch_id integer not null references branches(id), schedule_id integer not null references schedules(id), roam integer not null default 0, tg_id integer unique, photo text, active integer not null default 1, since text not null);
  create table if not exists marks(id integer primary key, emp_id integer not null references employees(id), type text not null check(type in('in','out')), time integer not null, day text not null, photo text, lat real, lng real, dist integer, manual integer not null default 0);
  create index if not exists marks_day on marks(day, emp_id, time);
  create index if not exists marks_emp on marks(emp_id, day);
  create table if not exists leaves(emp_id integer not null references employees(id), day text not null, primary key(emp_id, day));
  create table if not exists holidays(day text primary key, name text not null);
  create table if not exists visitors(tg_id integer primary key, phone text, branch_id integer references branches(id));
  create table if not exists applications(tg_id integer primary key, at integer not null, name text not null, phone text not null, position text not null, branch_id integer not null references branches(id), photo text not null, status text not null, reason text not null default '', tries integer not null default 1, msgs text not null default '[]');
  create table if not exists requests(id integer primary key, emp_id integer not null references employees(id), text text not null, status text not null default 'wait', at integer not null, msgs text not null default '[]');
  create table if not exists admins(tg_id integer primary key, name text not null, branch_id integer references branches(id));
  create table if not exists tokens(code text primary key, kind text not null, data text not null, exp integer not null);
  create table if not exists sent(key text primary key, at integer not null);
  create table if not exists audit(id integer primary key, at integer not null, who text not null, what text not null);
  create table if not exists excused(emp_id integer not null references employees(id), day text not null, primary key(emp_id, day));
  create table if not exists adjusts(id integer primary key, emp_id integer not null references employees(id), month text not null, kind text not null check(kind in('bonus','advance')), amount integer not null, note text not null default '', day text not null);
  create index if not exists adjusts_month on adjusts(month, emp_id);
  create table if not exists closed(month text primary key, at integer not null, who text not null);
  create table if not exists payslips(month text not null, emp_id integer not null references employees(id), data text not null, primary key(month, emp_id));`);
  d.exec(`create table if not exists olds(schedule_id integer not null references schedules(id), until text not null, days text not null, start text, grace integer not null, primary key(schedule_id, until));
  create table if not exists assigns(emp_id integer not null references employees(id), day text not null, schedule_id integer not null references schedules(id), primary key(emp_id, day));
  create table if not exists shifts(emp_id integer not null references employees(id), day text not null, a text, b text, primary key(emp_id, day));
  create index if not exists shifts_day on shifts(day);`);
  // Oldingi bazaga yangi ustunlar
  const cols = new Set(d.prepare('pragma table_info(employees)').all().map(c => c.name));
  // Bitta odamning bir nechta ishi: har ish alohida qator (o'z lavozimi, filiali, smenasi, oyligi), code = odamning o'zgarmas ID raqami.
  // ext=1 qo'shimcha ish (tel9 "901234567#ab12", tg_id bo'sh). same=1: asosiy ish bilan bir vaqtda, alohida Keldim yo'q, faqat oyligi qo'shiladi.
  for (const [k, t] of [['code', 'integer'], ['ext', 'integer not null default 0'], ['same', 'integer not null default 0'], ['note', "text not null default ''"]]) if (!cols.has(k)) d.exec(`alter table employees add column ${k} ${t}`);
  if (!d.prepare('pragma table_info(applications)').all().some(c => c.name === 'ishlar')) d.exec("alter table applications add column ishlar text not null default '[]'");
  d.exec(`update employees set code=id where code is null;
  create trigger if not exists emp_code after insert on employees when new.code is null begin update employees set code=new.id where id=new.id; end;
  create index if not exists emp_odam on employees(code);
  create table if not exists docs(id integer primary key, code integer not null, name text not null, file text not null, at integer not null, who text not null);
  create index if not exists docs_odam on docs(code);
  create table if not exists faces(code integer not null, photo text not null, v blob, at integer not null, primary key(code, photo));
  create table if not exists checks(id integer primary key, mark_id integer not null, emp_id integer not null references employees(id), photo text not null, why text not null, score real, v blob, status text not null default 'wait', at integer not null, msgs text not null default '[]');
  create index if not exists checks_mark on checks(mark_id);
  create index if not exists checks_wait on checks(status);
  create table if not exists drafts(tg_id integer primary key, data text not null);
  create table if not exists langs(tg_id integer primary key, til text not null);`);
  const mc = new Set(d.prepare('pragma table_info(marks)').all().map(c => c.name));
  if (!mc.has('face')) d.exec('alter table marks add column face real'); // yuz o'xshashligi; null = tekshirilmagan
  if (!mc.has('cam')) d.exec('alter table marks add column cam text'); // kamera yozgan belgi: kamera nomi
  // Filialdagi kamera kompyuterlari: kalit faqat sha256 ko'rinishida saqlanadi
  d.exec('create table if not exists cams(id integer primary key, name text not null, key text not null unique, at integer not null, seen integer)');
  const sc = new Set(d.prepare('pragma table_info(schedules)').all().map(c => c.name));
  if (!sc.has('start')) d.exec('alter table schedules add column start text');
  if (!sc.has('off')) d.exec('alter table schedules add column off integer not null default 0');
  if (!cols.has('salary')) d.exec('alter table employees add column salary integer not null default 0');
  if (!cols.has('until')) d.exec('alter table employees add column until text');
  const ac = new Set(d.prepare('pragma table_info(admins)').all().map(c => c.name)); // panelga login+parol bilan kirish
  if (!ac.has('login')) d.exec('alter table admins add column login text');
  if (!ac.has('pass')) d.exec('alter table admins add column pass text');
  d.exec('create unique index if not exists admin_login on admins(login) where login is not null');
  const cache = new Map();
  const st = s => { let x = cache.get(s); if (!x) cache.set(s, x = d.prepare(s)); return x; };
  const db = {
    all: (s, ...p) => st(s).all(...p), get: (s, ...p) => st(s).get(...p), run: (s, ...p) => st(s).run(...p),
    tx(fn) { d.exec('begin immediate'); try { const r = fn(); d.exec('commit'); return r; } catch (e) { d.exec('rollback'); throw e; } },
    conf: k => st('select value v from settings where key=?').get(k)?.v ?? '',
    set: (k, v) => st('insert into settings values(?,?) on conflict(key) do update set value=excluded.value').run(k, String(v)),
    audit: (who, what) => st('insert into audit(at,who,what) values(?,?,?)').run(Date.now(), who, what),
    backup: file => d.prepare('vacuum into ?').run(file),
    close: () => d.close()
  };
  // Boshlang'ich sozlamalar. Kompaniya nomi bo'sh: panel birinchi ochilganda so'raydi.
  for (const [k, v] of Object.entries({ org: '', rem_before: '1', rem_miss: '1', rem_out: '1', report: '09:30', fine: '1000', fine_cap: '0', pay_absent: '1', pay_leave: '1', face: '1' }))
    st('insert or ignore into settings values(?,?)').run(k, v);
  return db;
};
