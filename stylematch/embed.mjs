// StyleMatch backend, step 2: an "image fingerprint" for every product photo,
// so the page can find products that look like a photo (e.g. an Instagram screenshot).
// Uses the free open model DINOv2-small. Fingerprints are cached between runs:
// only new products are processed. Writes data/emb.json (product links) + data/emb.bin.
import fs from 'node:fs/promises';
import { pipeline, RawImage } from '@huggingface/transformers';

const DIR = new URL('./data/', import.meta.url);
const D = 384;
const MAX_NEW = +(process.env.MAX_NEW || 6000);
const DEADLINE = Date.now() + +(process.env.MINUTES || 80) * 60000;

const items = JSON.parse(await fs.readFile(new URL('products.json', DIR))).items;
let oldIds = [], oldBin = new Int8Array(0);
try {
  oldIds = JSON.parse(await fs.readFile(new URL('emb.json', DIR))).ids;
  oldBin = new Int8Array(await fs.readFile(new URL('emb.bin', DIR)));
} catch { console.log('No previous fingerprints, starting fresh.'); }
const have = new Map(oldIds.map((u, i) => [u, i]));

const extract = await pipeline('image-feature-extraction', 'Xenova/dinov2-small', { dtype: 'q8' });

const imgUrl = i => {
  const u = i.startsWith('http') ? i : 'https://cdn.shopify.com/s/files/' + i;
  return u + (u.includes('?') ? '&' : '?') + 'width=256';
};
const toVec = data => {
  const v = data.slice(0, D); // first token = whole-image summary
  let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1;
  const q = new Int8Array(D);
  for (let k = 0; k < D; k++) q[k] = Math.max(-127, Math.min(127, Math.round(v[k] / n * 127)));
  return q;
};

const ids = [], vecs = [];
const todo = [];
for (const p of items) {
  if (have.has(p.u)) { const i = have.get(p.u); ids.push(p.u); vecs.push(oldBin.subarray(i * D, (i + 1) * D)); }
  else todo.push(p);
}
console.log('Cached:', ids.length, 'New to process:', todo.length);

let made = 0, failed = 0;
const BATCH = 8;
for (let b = 0; b < todo.length && made < MAX_NEW && Date.now() < DEADLINE; b += BATCH) {
  const chunk = todo.slice(b, b + BATCH);
  const imgs = await Promise.all(chunk.map(p => RawImage.fromURL(imgUrl(p.i)).catch(() => null)));
  for (let k = 0; k < chunk.length; k++) {
    if (!imgs[k]) { failed++; continue; }
    try {
      const out = await extract(imgs[k]);
      ids.push(chunk[k].u); vecs.push(toVec(out.data)); made++;
    } catch { failed++; }
  }
  if (b % 400 === 0) console.log('progress', made, 'failed', failed);
}
console.log('Made', made, 'failed', failed, 'total', ids.length);
if (!ids.length) process.exit(0);

const bin = new Int8Array(ids.length * D);
vecs.forEach((v, i) => bin.set(v, i * D));
await fs.writeFile(new URL('emb.bin', DIR), bin);
await fs.writeFile(new URL('emb.json', DIR), JSON.stringify({ model: 'Xenova/dinov2-small q8', dim: D, updated: new Date().toISOString(), ids }));
