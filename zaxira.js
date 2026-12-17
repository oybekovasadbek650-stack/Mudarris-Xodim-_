// Har kuni 03:00 dan keyin: baza nusxasi (oxirgi 14 tasi saqlanadi) va eski selfie'larni tozalash.
// Davomat vaqtlari o'chmaydi, faqat PHOTO_DAYS kundan eski Keldim/Ketdim rasmlari. Profil rasmlari qoladi.
const fs = require('fs').promises;
const path = require('path');
const H = require('./hisob');

module.exports = ({ db, dir, photos, days }) => async function kecha(now = Date.now()) {
  const day = H.dayOf(now), zdir = path.join(dir, 'zaxira'), file = path.join(zdir, `xodim-${day}.db`);
  if (H.hm(now) < '03:00' || db.conf('zaxira') === day) return false;
  await fs.mkdir(zdir, { recursive: true });
  await fs.rm(file, { force: true });
  db.backup(file);
  db.set('zaxira', day);
  const old = (await fs.readdir(zdir)).filter(f => /^xodim-\d{4}-\d\d-\d\d\.db$/.test(f)).sort().slice(0, -14);
  for (const f of old) await fs.rm(path.join(zdir, f), { force: true });
  if (days > 0) for (const m of db.all('select id, photo from marks where photo is not null and day<? and photo not in (select photo from employees where photo is not null)', H.addDays(day, -days))) {
    await fs.rm(path.join(photos, m.photo), { force: true });
    db.run('update marks set photo=null where id=?', m.id);
  }
  return true;
};
