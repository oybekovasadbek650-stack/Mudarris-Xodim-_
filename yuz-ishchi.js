// Yuzni topish (YuNet) va raqamga aylantirish (SFace). Alohida oqimda ishlaydi: hisob paytida server to'xtab qolmaydi.
// Hammasi shu serverda, rasm tashqariga yuborilmaydi. Modellar: model/ ichida (YuNet MIT, SFace Apache 2.0).
const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const jpeg = require('jpeg-js');
const ort = require('onnxruntime-web');
ort.env.wasm.numThreads = 1;
ort.env.logLevel = 'error';

const N = 640, MIN = 0.7; // aniqlash maydoni va "bu yuz" deyish chegarasi
// SFace kutadigan joylashuv: ko'zlar, burun, og'iz burchaklari (112x112 rasmda)
const QOLIP = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
let det, rec;

// Rasm nuqtasini silliq o'qish (chetdan tashqarisi qora)
function nuqta(im, x, y, out) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, { width: w, height: h, data: d } = im;
  out[0] = out[1] = out[2] = 0;
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const px = x0 + i, py = y0 + j, k = (i ? fx : 1 - fx) * (j ? fy : 1 - fy);
    if (!k || px < 0 || py < 0 || px >= w || py >= h) continue;
    const o = (py * w + px) * 3;
    out[0] += d[o] * k; out[1] += d[o + 1] * k; out[2] += d[o + 2] * k;
  }
}
// Rasmni eni yoki bo'yi 640 dan oshmaydigan qilib kichraytiradi (o'rtacha rang bilan, mayda yuz buzilmaydi)
function kichik(im) {
  const s = Math.min(1, N / Math.max(im.width, im.height));
  if (s === 1) return im;
  const w = Math.max(1, Math.round(im.width * s)), h = Math.max(1, Math.round(im.height * s)), data = new Uint8Array(w * h * 3), kx = im.width / w, ky = im.height / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor(x * kx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * kx)), y0 = Math.floor(y * ky), y1 = Math.max(y0 + 1, Math.floor((y + 1) * ky));
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = y0; j < y1 && j < im.height; j++) for (let i = x0; i < x1 && i < im.width; i++) { const o = (j * im.width + i) * 3; r += im.data[o]; g += im.data[o + 1]; b += im.data[o + 2]; n++; }
    const o = (y * w + x) * 3; data[o] = r / n; data[o + 1] = g / n; data[o + 2] = b / n;
  }
  return { width: w, height: h, data };
}
async function top(im) {
  const t = new Float32Array(3 * N * N), P = N * N;
  for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) { const o = (y * im.width + x) * 3, k = y * N + x; t[k] = im.data[o + 2]; t[P + k] = im.data[o + 1]; t[2 * P + k] = im.data[o]; } // BGR
  const r = await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, N, N]) }), l = [];
  for (const s of [8, 16, 32]) {
    const c = r['cls_' + s].data, ob = r['obj_' + s].data, bb = r['bbox_' + s].data, kp = r['kps_' + s].data, n = N / s;
    for (let i = 0; i < n * n; i++) {
      const score = Math.sqrt(Math.min(1, Math.max(0, c[i])) * Math.min(1, Math.max(0, ob[i])));
      if (score < MIN) continue;
      const gx = i % n, gy = Math.floor(i / n), w = Math.exp(bb[i * 4 + 2]) * s, h = Math.exp(bb[i * 4 + 3]) * s;
      l.push({ score, w, h, x: (gx + bb[i * 4]) * s - w / 2, y: (gy + bb[i * 4 + 1]) * s - h / 2, p: [0, 1, 2, 3, 4].map(j => [(kp[i * 10 + j * 2] + gx) * s, (kp[i * 10 + j * 2 + 1] + gy) * s]) });
    }
  }
  l.sort((a, b) => b.score - a.score);
  const ol = [];
  for (const f of l) if (!ol.some(g => { const w = Math.min(f.x + f.w, g.x + g.w) - Math.max(f.x, g.x), h = Math.min(f.y + f.h, g.y + g.h) - Math.max(f.y, g.y), k = w > 0 && h > 0 ? w * h : 0; return k / (f.w * f.h + g.w * g.h - k) > 0.3; })) ol.push(f);
  return ol.sort((a, b) => b.w * b.h - a.w * a.h); // eng katta yuz birinchi
}
// Ko'z, burun, og'iz qolipga tushadigan burish va kattalashtirish (eng kichik kvadratlar)
function tekis(p) {
  let mx = 0, my = 0, ux = 0, uy = 0;
  for (let i = 0; i < 5; i++) { mx += p[i][0] / 5; my += p[i][1] / 5; ux += QOLIP[i][0] / 5; uy += QOLIP[i][1] / 5; }
  let a = 0, b = 0, q = 0;
  for (let i = 0; i < 5; i++) { const x = p[i][0] - mx, y = p[i][1] - my, u = QOLIP[i][0] - ux, v = QOLIP[i][1] - uy; a += x * u + y * v; b += x * v - y * u; q += x * x + y * y; }
  a /= q; b /= q;
  const k = a * a + b * b; // teskarisi: qolip nuqtasi -> rasm nuqtasi
  return (u, v) => { const x = u - ux, y = v - uy; return [(a * x + b * y) / k + mx, (a * y - b * x) / k + my]; };
}
async function raqam(im, f) {
  const t = new Float32Array(3 * 112 * 112), P = 112 * 112, m = tekis(f.p), c = [0, 0, 0];
  for (let y = 0; y < 112; y++) for (let x = 0; x < 112; x++) { const [a, b] = m(x, y), k = y * 112 + x; nuqta(im, a, b, c); t[k] = c[0]; t[P + k] = c[1]; t[2 * P + k] = c[2]; }
  const r = await rec.run({ [rec.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, 112, 112]) }), v = Float32Array.from(r[rec.outputNames[0]].data), n = Math.hypot(...v);
  return v.map(x => x / n);
}
async function ish(buf) {
  let im;
  try { im = jpeg.decode(buf, { useTArray: true, formatAsRGBA: false, maxResolutionInMP: 6, maxMemoryUsageInMB: 160 }); } catch { return { n: 0, buzuq: true }; }
  im = kichik(im);
  const l = await top(im), f = l[0];
  if (!f) return { n: 0 };
  return { n: l.filter(x => x.w * x.h > f.w * f.h * 0.5).length, score: f.score, w: f.w / Math.min(im.width, im.height), px: f.w, box: [f.x, f.y, f.w, f.h], p: f.p, v: await raqam(im, f) };
}
module.exports = { ish, async och(dir) {
  const o = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 };
  det = await ort.InferenceSession.create(fs.readFileSync(dir + '/yuz-topish.onnx'), o);
  rec = await ort.InferenceSession.create(fs.readFileSync(dir + '/yuz-tanish.onnx'), o);
} };
if (workerData?.dir) module.exports.och(workerData.dir).then(() => {
  parentPort.on('message', async ({ id, buf }) => {
    try { parentPort.postMessage({ id, r: await ish(buf) }); } catch (e) { parentPort.postMessage({ id, e: e.message }); }
  });
  parentPort.postMessage({ tayyor: true });
}, e => { throw e; });
