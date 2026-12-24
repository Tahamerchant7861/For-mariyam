// StyleMatch backend: collects products from the public product feeds
// (Shopify /products.json) of Indian fashion stores and writes
// stylematch/data/products.json. Runs on GitHub Actions; costs nothing.
import fs from 'node:fs/promises';

// d = store domain, n = display name, g = default audience if a product doesn't say
const STORES = [
  { d: 'www.libas.in', n: 'Libas', g: 'women' },
  { d: 'www.bunaai.com', n: 'Bunaai', g: 'women' },
  { d: 'www.bonkerscorner.com', n: 'Bonkers Corner', g: 'unisex' },
  { d: 'www.snitch.co.in', n: 'Snitch', g: 'men' },
  { d: 'www.suta.in', n: 'Suta', g: 'women' },
  { d: 'www.littleboxindia.com', n: 'Littlebox', g: 'women' },
  { d: 'freakins.com', n: 'Freakins', g: 'unisex' },
  { d: 'www.powerlook.in', n: 'Powerlook', g: 'men' },
  { d: 'thehouseofrare.com', n: 'Rare Rabbit', g: 'men' },
  { d: 'www.okhai.org', n: 'Okhai', g: 'women' },
  { d: 'www.fablestreet.com', n: 'FableStreet', g: 'women' },
  { d: 'www.houseofmasaba.com', n: 'House of Masaba', g: 'women' },
  { d: 'berrylush.com', n: 'Berrylush', g: 'women' },
  { d: 'www.lovegen.in', n: 'Lovegen', g: 'women' },
  { d: 'www.jisora.com', n: 'Jisora', g: 'women' },
  { d: 'www.kalkifashion.com', n: 'Kalki', g: 'women' },
  { d: 'www.thesouledstore.com', n: 'The Souled Store', g: 'unisex' },
  { d: 'thebearhouse.com', n: 'The Bear House', g: 'men' },
  { d: 'www.mulmul.com', n: 'Mulmul', g: 'women' },
  { d: 'www.nicobar.com', n: 'Nicobar', g: 'unisex' },
  { d: 'www.campussutra.com', n: 'Campus Sutra', g: 'unisex' },
  { d: 'www.virgio.com', n: 'Virgio', g: 'women' },
  { d: 'www.urbanmonkey.com', n: 'Urban Monkey', g: 'unisex' },
  { d: 'offduty.in', n: 'Offduty', g: 'unisex' },
  { d: 'www.saltattire.com', n: 'Salt Attire', g: 'women' },
  { d: 'www.theloom.in', n: 'The Loom', g: 'women' },
  { d: 'www.aachho.com', n: 'Aachho', g: 'women' },
  { d: 'www.indya.com', n: 'Indya', g: 'women' },
  { d: 'www.theindianethnicco.com', n: 'Indian Ethnic Co', g: 'women' },
];
const MAX_PAGES = 8; // up to 2,000 products per store
const UA = 'Mozilla/5.0 (compatible; StyleMatchBot/1.0; personal outfit finder; +https://tahamerchant7861.github.io/for-mariyam/stylematch/)';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const W = /\b(women|womens|woman|ladies|girls?|her)\b/;
const M = /\b(men|mens|man|boys?|his)\b/;
function audience(text, def) {
  const w = W.test(text), m = M.test(text);
  if (w && !m) return 'women';
  if (m && !w) return 'men';
  return def;
}

const items = [], stores = {};
for (const s of STORES) {
  let n = 0;
  try {
    for (let p = 1; p <= MAX_PAGES; p++) {
      const r = await fetch(`https://${s.d}/products.json?limit=250&page=${p}`, {
        headers: { 'user-agent': UA, accept: 'application/json' },
        signal: AbortSignal.timeout(25000),
      });
      if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) { console.log(s.n, 'page', p, 'status', r.status); break; }
      const ps = (await r.json()).products || [];
      for (const x of ps) {
        const av = (x.variants || []).filter(v => v.available !== false && +v.price > 0);
        if (!av.length || !x.images?.length) continue;
        const price = Math.min(...av.map(v => +v.price));
        const mrp = Math.max(...av.map(v => +v.compare_at_price || 0));
        const tags = (Array.isArray(x.tags) ? x.tags : String(x.tags || '').split(',')).map(t => t.trim()).filter(Boolean);
        const colours = (x.options || []).filter(o => /colou?r|shade/i.test(o.name)).flatMap(o => o.values || []);
        const type = (x.product_type || '').trim();
        const keys = [...colours, ...tags.slice(0, 30)].join('|').toLowerCase().slice(0, 350);
        let img = x.images[0].src || '';
        img = img.replace(/^https:\/\/cdn\.shopify\.com\/s\/files\//, '');
        items.push({
          t: x.title.trim().slice(0, 140),
          y: type.toLowerCase(),
          k: keys,
          s: s.n,
          u: `https://${s.d}/products/${x.handle}`,
          i: img,
          p: Math.round(price),
          m: mrp > price ? Math.round(mrp) : 0,
          g: audience(`${x.title} ${type} ${tags.join(' ')}`.toLowerCase(), s.g),
        });
        n++;
      }
      if (ps.length < 250) break;
      await sleep(1000);
    }
  } catch (e) { console.log(s.n, 'failed:', e.message); }
  // Some stores publish their feed in US dollars, not rupees: skip those.
  const mine = items.filter(x => x.s === s.n).map(x => x.p).sort((a, b) => a - b);
  const median = mine.length ? mine[Math.floor(mine.length / 2)] : 0;
  if (mine.length && median < 300) {
    console.log(s.n, 'skipped: prices look like a foreign currency (median', median, ')');
    for (let i = items.length - 1; i >= 0; i--) if (items[i].s === s.n) items.splice(i, 1);
    n = 0;
  }
  stores[s.n] = n;
  console.log(s.n, n);
}

if (items.length < 200) {
  console.log('Too few products collected, keeping the previous file.');
  process.exit(0);
}
await fs.mkdir(new URL('./data/', import.meta.url), { recursive: true });
await fs.writeFile(new URL('./data/products.json', import.meta.url),
  JSON.stringify({ updated: new Date().toISOString(), stores, items }));
console.log('Total', items.length);
