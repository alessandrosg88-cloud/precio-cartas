// Descarga cada día los precios de los juegos "extra" y los guarda en /data/<juego>.json
//  - Cartas, códigos, rarezas y precio en $ : TCGplayer (vía tcgcsv.com, datos públicos diarios)
//  - Precio en € : guía de precios pública de Cardmarket (archivos oficiales diarios)
// No necesita ninguna API key. Se ejecuta con: node scripts/update-data.mjs
import { writeFile, mkdir, rm, readFile } from 'node:fs/promises';

const GAMES = {
  onepiece: { name: 'One Piece',          tcg: [68],     cm: 18 },
  dragonball: { name: 'Dragon Ball',      tcg: [80, 27, 23], cm: 13 }, // Fusion World, Super Masters y Dragon Ball Z (Panini)
  digimon:  { name: 'Digimon',            tcg: [63],     cm: 17 },
  lorcana:  { name: 'Lorcana',            tcg: [71],     cm: 19 },
  gundam:   { name: 'Gundam',             tcg: [86],     cm: 24 },
  riftbound:{ name: 'League of Legends (Riftbound)', tcg: [89], cm: 22 },
  weiss:    { name: 'Weiß Schwarz',       tcg: [20],     cm: 10 },
  wow:      { name: 'World of Warcraft',  tcg: [13],     cm: 2 },
  // De estos tres las cartas sueltas se consultan en directo; aquí solo bajamos los productos sellados
  pokemon:  { name: 'Pokémon',            tcg: [3],      cm: 6, sealedOnly: true },
  yugioh:   { name: 'Yu-Gi-Oh!',          tcg: [2],      cm: 3, sealedOnly: true, prints: true }, // + precio de cada impresión (data/ygo)
  magic:    { name: 'Magic',              tcg: [1],      cm: 1, sealedOnly: true },
};
const only = process.argv[2]; // opcional: actualizar solo un juego («push»: solo mazos y precios japoneses, al cambiar este script)
const want = k => !only || only === k || (only === 'push' && ['decks', 'jp'].includes(k));

const UA = { 'User-Agent': 'precio-cartas (github.com/alessandrosg88-cloud/precio-cartas)' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url, headers = {}, tries = 4){
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { ...UA, ...headers } });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return await r.json();
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(1500 * i);
    }
  }
}
// Ejecuta tareas de pocas en pocas para no saturar el servidor
async function pool(items, n, fn){
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}
const norm = s => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const normCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Precio principal de Cardmarket: tendencia; si no hay, media; si solo hay foil, el de foil
const cmPrice = pg => pg ? (pg.trend || pg.avg || pg['trend-foil'] || pg['avg-foil'] || null) : null;
const r2 = v => v == null || v === 0 ? null : Math.round(v * 100) / 100;

// ---------- TCGplayer (tcgcsv) ----------
async function loadTcg(categoryId, sealedOnly, wantPrints){
  const groups = (await getJSON(`https://tcgcsv.com/tcgplayer/${categoryId}/groups`)).results;
  const sets = {}, cards = [], texts = {}, fields = new Set(), sealed = [], sealedSets = {}, prints = [];
  await pool(groups, 4, async g => {
    const [prods, prices] = await Promise.all([
      getJSON(`https://tcgcsv.com/tcgplayer/${categoryId}/${g.groupId}/products`).catch(() => ({ results: [] })),
      getJSON(`https://tcgcsv.com/tcgplayer/${categoryId}/${g.groupId}/prices`).catch(() => ({ results: [] })),
    ]);
    const byId = {};
    for (const p of prices.results || []) (byId[p.productId] ||= []).push(p);
    let n = 0;
    for (const p of prods.results || []) {
      const ext = Object.fromEntries((p.extendedData || []).map(e => [e.name, e.value]));
      if (!ext.Number && !ext.Rarity) {          // producto sellado (cajas, sobres, mazos…)
        const pr = (byId[p.productId] || [])[0] || {};
        sealed.push({ id: p.productId, n: p.name, g: g.groupId, u: r2(pr.marketPrice ?? pr.midPrice), ul: r2(pr.lowPrice), t: sealedType(p.name) });
        sealedSets[g.groupId] = { n: g.name, d: (g.publishedOn || '').slice(0, 10) };
        continue;
      }
      if (wantPrints && ext.Number) {
        // Precio de TCGplayer de cada impresión, separado por edición (1st Edition, Unlimited, Limited…)
        const ed = {};
        for (const x of byId[p.productId] || []) if (x.marketPrice || x.lowPrice || x.midPrice) ed[x.subTypeName || 'Normal'] = [r2(x.marketPrice ?? x.midPrice), r2(x.lowPrice)];
        prints.push({ n: p.name, c: ext.Number, r: ext.Rarity || '', g: g.name, gid: g.groupId, id: p.productId, p: ed });
      }
      if (sealedOnly) continue;
      // Texto y datos de la carta (efecto, coste, poder…) para "Cómo se usa esta carta"
      const t = {};
      for (const e of p.extendedData || []) if (!['Number', 'Rarity'].includes(e.name) && e.value) { t[e.displayName || e.name] = e.value; fields.add(e.displayName || e.name); }
      if (Object.keys(t).length) (texts[g.groupId] ||= {})[p.productId] = t;
      const pr = byId[p.productId] || [];
      const main = pr.find(x => /normal/i.test(x.subTypeName)) || pr[0] || {};
      const foil = pr.find(x => x !== main && /foil|holo/i.test(x.subTypeName));
      cards.push({
        id: p.productId, n: p.name, c: ext.Number || '', r: ext.Rarity || '', g: g.groupId,
        u: r2(main.marketPrice ?? main.midPrice), ul: r2(main.lowPrice),
        uf: foil ? r2(foil.marketPrice ?? foil.midPrice) : null,
      });
      n++;
    }
    if (n) sets[g.groupId] = { n: g.name, a: g.abbreviation || '', d: (g.publishedOn || '').slice(0, 10) };
  });
  console.log(`   Campos de texto: ${[...fields].join(', ')}`);
  return { sets, cards, texts, sealed, sealedSets, prints };
}

// Tipo de producto sellado según su nombre
function sealedType(name){
  const n = name.toLowerCase();
  if (/\bcase\b/.test(n)) return 'case';
  if (/elite trainer box|\betb\b/.test(n)) return 'etb';
  if (/booster box|booster display|draft booster box|play booster box|collector booster box|set booster box/.test(n)) return 'box';
  if (/\btins?\b/.test(n)) return 'coll';
  if (/deck|starter|structure|precon/.test(n)) return 'deck';
  if (/booster pack|\bpack\b|blister|sleeved booster|booster$/.test(n)) return 'pack';
  if (/\bdisplay\b/.test(n)) return 'box';
  if (/bundle|collection|premium|gift|box|set/.test(n)) return 'coll';
  return 'other';
}

// ---------- Cardmarket (archivos públicos oficiales) ----------
const CM = 'https://downloads.s3.cardmarket.com/productCatalog';
const CM_HEADERS = { Referer: 'https://www.cardmarket.com/' };
async function loadCardmarket(idGame){
  const [prods, guide, non] = await Promise.all([
    getJSON(`${CM}/productList/products_singles_${idGame}.json`, CM_HEADERS),
    getJSON(`${CM}/priceGuide/price_guide_${idGame}.json`, CM_HEADERS),
    getJSON(`${CM}/productList/products_nonsingles_${idGame}.json`, CM_HEADERS).catch(() => ({ products: [] })),
  ]);
  const products = prods.products || prods;
  const nonsingles = non.products || non;
  const prices = {};
  for (const p of guide.priceGuides || guide) prices[p.idProduct] = p;
  const updated = guide.createdAt || guide.created_at || prods.createdAt || null;
  console.log(`   Cardmarket: ${products.length} productos, ${Object.keys(prices).length} precios (fecha: ${updated}; claves: ${Object.keys(guide).join(',')})`);
  return { products, nonsingles, prices, updated };
}

// Une cada carta de TCGplayer con su producto de Cardmarket:
// 1) empareja expansiones por los nombres de cartas que comparten
// 2) dentro de cada expansión, empareja por nombre; si hay varias versiones con el
//    mismo nombre, las ordena por precio (la más barata con la más barata) y las marca como aproximadas
function matchCardmarket(tcg, cm){
  const byExp = {};
  for (const p of cm.products) (byExp[p.idExpansion] ||= []).push(p);
  const byGroup = {};
  for (const c of tcg.cards) (byGroup[c.g] ||= []).push(c);

  // Cardmarket a veces pone el código en el nombre: "Roronoa Zoro (OP01-001)".
  // Esos productos se emparejan por nombre + código en TODO el juego (sirve también para promos).
  const cmCode = p => { const m = p.name.match(/\(([A-Z0-9]+-[A-Z0-9]+)\)/i); return m ? normCode(m[1]) : ''; };
  const tcgCode = c => normCode(String(c.c).split(' ')[0]);
  const globalByCode = {};
  for (const p of cm.products) { const k = cmCode(p); if (k) (globalByCode[norm(p.name) + '|' + k] ||= []).push(p); }

  let matched = 0, rejected = 0;
  // Empareja una lista de cartas TCGplayer con una lista de productos Cardmarket de la misma carta
  const pair = (list, cmList) => {
    const price = p => cmPrice(cm.prices[p.idProduct]) ?? Infinity;
    const a = [...list].sort((x, y) => (x.u ?? Infinity) - (y.u ?? Infinity));
    const b = [...cmList].sort((x, y) => price(x) - price(y));
    const sameCount = a.length === b.length;
    const used = new Set();
    a.forEach((c, i) => {
      let p;
      if (sameCount) p = b[i];                                  // mismo nº de versiones: por orden de precio
      else {                                                    // si no: el de precio más parecido
        const target = Math.log((c.u || 0.1) * 0.92);
        p = b.filter(x => !used.has(x)).sort((x, y) =>
          Math.abs(Math.log(price(x) || 0.1) - target) - Math.abs(Math.log(price(y) || 0.1) - target))[0] || b[b.length - 1];
      }
      used.add(p);
      const pg = cm.prices[p.idProduct];
      if (!pg) return;
      const e = cmPrice(pg);
      // Comprobación: si el precio en € no se parece nada al de $, el emparejamiento es dudoso -> no lo usamos
      if (e && c.u && Math.max(e, c.u) > 3 && (e / c.u > 3 || e / c.u < 0.33)) { rejected++; return; }
      c.cm = p.idProduct;
      c.e = r2(e); c.el = r2(pg.low || pg['low-foil']); c.e30 = r2(pg.avg30 || pg['avg30-foil']);
      c.ef = r2(pg['trend-foil'] || pg['trend-holo']);
      c.e1 = r2(pg.avg1 || pg['avg1-foil']); c.e7 = r2(pg.avg7 || pg['avg7-foil']); // medias de 1 y 7 días (gráfico)
      if (a.length > 1 || b.length > 1) c.ea = 1;              // hay varias versiones: avisar
      matched++;
    });
  };

  // 1) Por nombre + código en todo el juego
  const tcgByCode = {};
  for (const c of tcg.cards) { const k = norm(c.n) + '|' + tcgCode(c); if (globalByCode[k]) (tcgByCode[k] ||= []).push(c); }
  for (const [k, list] of Object.entries(tcgByCode)) pair(list, globalByCode[k]);

  // 2) El resto, por nombre dentro de la expansión equivalente (solo productos sin código en el nombre)
  const expNames = Object.fromEntries(Object.entries(byExp).map(([e, ps]) => [e, new Set(ps.map(p => norm(p.name)))]));
  for (const cards of Object.values(byGroup)) {
    const names = new Set(cards.map(c => norm(c.n)));
    let best = null, bestScore = 0;
    for (const [e, set] of Object.entries(expNames)) {
      let inter = 0; for (const n of names) if (set.has(n)) inter++;
      const score = inter / Math.max(names.size, set.size);
      if (score > bestScore) { bestScore = score; best = e; }
    }
    if (!best || bestScore < 0.5) continue;
    const cmByName = {};
    for (const p of byExp[best]) if (!cmCode(p)) (cmByName[norm(p.name)] ||= []).push(p);
    const tcgByName = {};
    for (const c of cards) if (!c.cm && !tcgByCode[norm(c.n) + '|' + tcgCode(c)] && cmByName[norm(c.n)]) (tcgByName[norm(c.n)] ||= []).push(c);
    for (const [n, list] of Object.entries(tcgByName)) pair(list, cmByName[n]);
  }
  return `${matched} (descartadas por precio dudoso: ${rejected})`;
}

// Yu-Gi-Oh!: une cada impresión de TCGplayer con su producto de Cardmarket (precio en €).
// 1) cada expansión de TCGplayer con la de Cardmarket que más nombres de carta comparte
// 2) dentro de la expansión, por nombre; si hay varias versiones, por la rareza que Cardmarket pone
//    en el nombre ("Dark Magician (V.2 - Quarter Century Secret Rare)") y, si aún hay varias, por orden de precio
function matchPrintsCardmarket(prints, cm){
  const byExp = {};
  for (const p of cm.products) (byExp[p.idExpansion] ||= []).push(p);
  const expNames = Object.fromEntries(Object.entries(byExp).map(([e, ps]) => [e, new Set(ps.map(p => norm(p.name)))]));
  const byGroup = {};
  for (const x of prints) (byGroup[x.gid] ||= []).push(x);
  // Overframe (TCGplayer: "Extended Art"). Cardmarket puede marcarlo en el nombre del producto.
  const OF_RE = /overframe|extended art|\bEA\b/i;
  const cmOF = p => OF_RE.test(p.name.replace(/^[^(]*/, ''));
  // Starlight / Grand Master Rare de un código con Overframe: también son Overframe (TCGplayer no lo pone)
  const ofCodes = new Set(prints.filter(x => /extended art/i.test(x.n)).map(x => x.c));
  for (const x of prints) if (!/extended art/i.test(x.n) && ofCodes.has(x.c) && /starlight|grand master/i.test(x.r)) x.of = 1;
  const tcgOF = x => /extended art/i.test(x.n) || /extended art/i.test(x.v || '') || !!x.of;
  const rarOf = p => { const m = p.name.match(/\(V\.\d+\s*-\s*(.*)\)\s*$/i); if (!m) return '';
    return m[1].replace(/\(?\s*(overframe|extended art|EA)\s*\)?/ig, ' ').replace(/[()]/g, ' ').replace(/[-\s]+$/, '').replace(/\s+/g, ' ').trim().toLowerCase(); };
  const price = p => cmPrice(cm.prices[p.idProduct]);
  // precio de TCGplayer para comparar: el de mercado; si el mínimo es muchísimo mayor, el de mercado es un error
  // (p. ej. Grand Master Rare con mercado 20 $ y mínimo 8500 $)
  const tcgU = x => Math.min(...Object.values(x.p).map(([m, l]) => (m && l && l > m * 5 ? l : m || l) || Infinity));
  let n = 0, rejected = 0;
  console.log('   Ejemplos CM: ' + cm.products.filter(p => /^Dark Magician \(/.test(p.name)).slice(0, 8).map(p => p.name + ' [' + p.idExpansion + ']').join(' | '));
  // para comprobar cómo llama Cardmarket a las Overframe
  console.log('   Ejemplos CM Overframe: ' + cm.products.filter(p => /^(Dark Magician the Pharaoh's Servant|Cyber Dragon the Luminous Mech Dragon|Crimson Dragon Quetzalcoatl|Mirrorjade the Iceblade Dragon|Starving Venom Fusion Dragon - Four Heavenly Dragons)/i.test(p.name))
    .map(p => `${p.name} [${p.idExpansion}] €${price(p) ?? '-'}`).join(' | '));
  let ofN = 0, ofCm = 0;
  for (const list of Object.values(byGroup)) {
    const names = new Set(list.map(x => norm(x.n)));
    let best = null, bestScore = 0;
    for (const [e, set] of Object.entries(expNames)) {
      let inter = 0; for (const k of names) if (set.has(k)) inter++;
      const score = inter / Math.max(names.size, set.size);
      if (score > bestScore) { bestScore = score; best = e; }
    }
    if (!best || bestScore < 0.4) continue;
    const cmByName = {};
    for (const p of byExp[best]) (cmByName[norm(p.name)] ||= []).push(p);
    const tcgByName = {};
    for (const x of list) (tcgByName[norm(x.n)] ||= []).push(x);
    for (const [k, xs] of Object.entries(tcgByName)) {
      const ps = cmByName[k]; if (!ps) continue;
      // agrupa por rareza (si Cardmarket la indica) y empareja por orden de precio dentro de cada grupo
      // si Cardmarket marca las Overframe, la Overframe solo se empareja con Overframe y la normal con la normal
      const cmMarks = ps.some(cmOF);
      const groups = {};
      for (const x of xs) {
        const of = tcgOF(x);
        const pool = cmMarks ? ps.filter(p => cmOF(p) === of) : ps;
        const withR = pool.filter(p => rarOf(p) === x.r.toLowerCase());
        const key = (withR.length ? x.r.toLowerCase() : '*') + (cmMarks && of ? '|of' : '');
        (groups[key] ||= { xs: [], ps: withR.length ? withR : pool }).xs.push(x);
      }
      for (const { xs: gx, ps: gp } of Object.values(groups)) {
        const a = [...gx].sort((u, v) => tcgU(u) - tcgU(v));
        const b = [...gp].filter(p => price(p)).sort((u, v) => price(u) - price(v));
        if (!b.length) continue;
        if (k === 'dark magician') console.log(`   [DM] ${list[0].g}: TCG ${a.map(x => x.r + (x.v ? '/' + x.v : '') + ' $' + Object.values(x.p).map(q => q[0]).join('/')).join(', ')} || CM ${b.map(p => p.idProduct + ' ' + p.name + ' €' + price(p)).join(', ')}`);
        const same = a.length === b.length, used = new Set();
        a.forEach((x, i) => {
          const u = tcgU(x);
          // mismo nº de versiones: por orden de precio; si no, la de precio más parecido (aproximado),
          // sin usar dos veces el mismo producto (la Overframe no puede quedarse el precio de otra versión)
          const pr = same ? b[i] : !isFinite(u) ? null : b.filter(p => !used.has(p)).sort((p, q) => Math.abs(Math.log(price(p) / (u * 0.92))) - Math.abs(Math.log(price(q) / (u * 0.92))))[0];
          if (!pr) return;
          used.add(pr);
          const pg = cm.prices[pr.idProduct], e = price(pr);
          if (isFinite(u) && Math.max(e, u) > 3 && (e / u > 3 || e / u < 0.33)) { rejected++; return; }
          x.cm = pr.idProduct; x.e = r2(e); x.el = r2(pg.low); x.e30 = r2(pg.avg30); x.e1 = r2(pg.avg1); x.e7 = r2(pg.avg7);
          // aproximado solo si no se sabe seguro qué producto es (Cardmarket marca la rareza y la Overframe y hay uno solo)
          if (!same || a.length > 1) x.ea = 1; n++;
        });
      }
    }
  }
  for (const x of prints) if (tcgOF(x)) { ofN++; if (x.cm) ofCm++; }
  console.log(`   Overframe: ${ofN} impresiones, ${ofCm} con precio de Cardmarket`);
  return `${n} (descartadas por precio dudoso: ${rejected})`;
}

// Une cada producto sellado de TCGplayer con el de Cardmarket.
// Los nombres no son iguales ("Booster Box" vs "Booster Display"), así que comparamos las palabras
// importantes (la expansión) dentro del mismo tipo de producto y nos quedamos con el más parecido.
const STOP = new Set(['booster','box','display','pack','packs','case','the','of','and','english','en','tcg','card','game','set',
  'pokemon','yu','gi','oh','magic','gathering','mtg','sealed','trading','cards','edition','1st','unlimited','a','de',
  'disney','lorcana','dragon','ball','super','fusion','world','digimon','gundam','riftbound','league','legends','weiss','schwarz','warcraft','wow','bandai']);
const words = s => new Set(norm(s.replace(/&/g, ' and ')).split(' ').filter(w => w && !STOP.has(w)));
function matchSealed(list, cm, sets = {}){
  const cands = cm.nonsingles.filter(p => cmPrice(cm.prices[p.idProduct]))
    .map(p => ({ p, t: sealedType(p.name), w: words(p.name) }));
  const index = {};
  for (const c of cands) for (const w of c.w) (index[c.t + '|' + w] ||= []).push(c);
  let n = 0; const usedBy = {};
  for (const s of list) {
    let w = words(s.n);
    if (w.size < 2) w = words(s.n + ' ' + (sets[s.g]?.n || '')); // "Booster Pack" -> añade el nombre de la expansión
    if (!w.size) continue;
    const seen = new Set(); let best = null, bestScore = 0;
    for (const x of w) for (const c of index[s.t + '|' + x] || []) {
      if (seen.has(c)) continue; seen.add(c);
      let inter = 0; for (const y of w) if (c.w.has(y)) inter++;
      const score = inter / (w.size + c.w.size - inter);
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (!best || bestScore < 0.75) continue;
    const pg = cm.prices[best.p.idProduct], e = cmPrice(pg);
    if (s.u && Math.max(e, s.u) > 5 && (e / s.u > 2.5 || e / s.u < 0.4)) continue; // precio muy distinto: dudoso
    // cada producto de Cardmarket solo se usa una vez: para el que más se parece
    const prev = usedBy[best.p.idProduct];
    if (prev && prev.score >= bestScore) continue;
    if (prev) { delete prev.s.cm; delete prev.s.e; delete prev.s.el; delete prev.s.e30; n--; }
    usedBy[best.p.idProduct] = { s, score: bestScore };
    s.cm = best.p.idProduct; s.e = r2(e); s.el = r2(pg.low); s.e30 = r2(pg.avg30); n++;
  }
  const ej = list.filter(s => s.t === 'box').slice(0, 3).map(s => s.n).join(' | ');
  const ejc = cands.filter(c => c.t === 'box').slice(0, 3).map(c => c.p.name).join(' | ');
  console.log(`   Ejemplos TCG: ${ej}\n   Ejemplos CM: ${ejc}`);
  return n;
}

// ---------- Duel Masters (Torekakaku, precios en yenes de Japón) ----------
// Duel Masters no está en Cardmarket ni en TCGplayer. Torekakaku publica el precio de cada carta.
// Su robots.txt permite el acceso; vamos despacio (1 página cada ~1,2 s) para no cargar su servidor.
const TK = 'https://torekakaku.com';
const decode = s => String(s).replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
async function getText(url, tries = 3){
  for (let i = 1; ; i++) {
    try { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(r.status + ' ' + url); return await r.text(); }
    catch (e) { if (i >= tries) throw e; await sleep(3000 * i); }
  }
}
async function loadDuelMasters(){
  const html = await getText(`${TK}/dm/packlist/`);
  const packs = [...html.matchAll(/href="\/dm\/cardlist\/\?packid=(\d+)"[^>]*>([\s\S]*?)<\/a>/g)].map(m => {
    const t = decode(m[2]);
    const d = (t.match(/発売日[:：]\s*(\d{4}\/\d{2}\/\d{2})/) || [])[1] || '';
    return { id: m[1], n: t.replace(/発売日[\s\S]*$/, '').trim(), d: d.replace(/\//g, '-') };
  });
  const sets = {}, cards = [], seen = new Set();
  for (const pk of [...new Map(packs.map(x => [x.id, x])).values()]) {
    await sleep(1200);
    let h; try { h = await getText(`${TK}/dm/cardlist/?packid=${pk.id}`); } catch (e) { console.log('   ⚠️', e.message); continue; }
    sets[pk.id] = { n: pk.n, d: pk.d };
    for (const m of h.matchAll(/href="\/dm\/card\/\?cardid=(\d+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      if (seen.has(m[1])) continue;
      const b = m[2], f = cls => (b.match(new RegExp(`class="${cls}"[^>]*>([\\s\\S]*?)<\\/div>`)) || [])[1] || '';
      const kata = f('rankkata');
      const rar = decode((kata.match(/class="descitem"[^>]*>([\s\S]*?)<\/span>/) || [])[1] || '');
      const code = decode(kata.replace(/<span[\s\S]*?<\/span>/, ''));
      const yen = Number((decode(f('rankkakaku')).match(/([\d,]+)\s*円/) || [])[1]?.replace(/,/g, '')) || null;
      const name = decode(f('ranktitle'));
      if (!name) continue;
      seen.add(m[1]);
      cards.push({ id: Number(m[1]), n: name, c: code, r: rar, g: pk.id, y: yen });
    }
  }
  return { sets, cards };
}

// Precio por impresión (Yu-Gi-Oh!): un archivo por las 2 primeras letras del nombre de la carta,
// así la web descarga solo un archivo pequeño con todas las impresiones de esa carta.
// La web usa la misma regla (ygoShard) para encontrarlo.
const shardOf = n => norm(n).replace(/ /g, '').slice(0, 2).padEnd(2, '_');
async function writePrints(key, prints){
  const dir = `data/${key === 'yugioh' ? 'ygo' : key + '-prints'}`;
  const shards = {};
  // variante de la carta según el nombre del producto: "Dark Magician (Arkana) (Quarter Century Secret Rare)" -> "Arkana"
  const variant = n => [...String(n).matchAll(/\(([^()]+)\)/g)].map(m => m[1]).filter(t => !/rare|edition|parallel/i.test(t)).join(' · ');
  for (const x of prints) { const k = norm(x.n), v = variant(x.n);
    ((shards[shardOf(x.n)] ||= {})[k] ||= []).push({ c: x.c, r: x.r, g: x.g, id: x.id, p: x.p, ...(v ? { v } : {}),
      ...(x.of ? { of: 1 } : {}),
      ...(x.cm ? { cm: x.cm, e: x.e, el: x.el, e30: x.e30, e1: x.e1, e7: x.e7, ...(x.ea ? { ea: 1 } : {}) } : {}) }); }
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const updated = new Date().toISOString();
  for (const [k, d] of Object.entries(shards)) await writeFile(`${dir}/${k}.json`, JSON.stringify({ updated, d }));
  console.log(`   Impresiones con precio: ${prints.length} en ${Object.keys(shards).length} archivos (${dir})`);
}


// ---------- Historial diario de precios ----------
// data/hist/<juego>/<id % 64>.json = { d: [fechas], p: { id: [precio de cada fecha] } }
// Cada día se añade el precio de hoy y se guardan los últimos HIST_DAYS días.
// Solo cartas de al menos 0,50 (las muy baratas no interesan y harían los archivos enormes).
const HIST_DAYS = 120, HIST_MIN = 0.5;
async function updateHistory(key, entries, today = new Date().toISOString().slice(0, 10)){
  const dir = `data/hist/${key}`;
  await mkdir(dir, { recursive: true });
  const shards = {};
  for (const [id, v] of entries) if (id != null && v >= HIST_MIN) (shards[Number(id) % 64] ||= {})[id] = v;
  let n = 0;
  for (let k = 0; k < 64; k++) {
    let old = { d: [], p: {} };
    try { old = JSON.parse(await readFile(`${dir}/${k}.json`, 'utf8')); } catch (e) {}
    let d = old.d.filter(x => x !== today), at = old.d.indexOf(today);
    const p = {};
    for (const [id, vals] of Object.entries(old.p)) {
      const keep = at >= 0 ? vals.filter((_, i) => i !== at) : vals.slice();
      p[id] = keep;
    }
    d.push(today);
    const add = shards[k] || {};
    for (const id of new Set([...Object.keys(p), ...Object.keys(add)])) {
      const vals = p[id] || Array(d.length - 1).fill(null);
      vals.push(add[id] ?? null);
      p[id] = vals;
    }
    // recorta a los últimos días y quita cartas que ya no tienen ningún precio
    const cut = Math.max(0, d.length - HIST_DAYS);
    d = d.slice(cut);
    for (const id of Object.keys(p)) { p[id] = p[id].slice(cut); if (!p[id].some(v => v != null)) delete p[id]; else n++; }
    await writeFile(`${dir}/${k}.json`, JSON.stringify({ d, p }));
  }
  console.log(`   Historial: ${n} cartas (${dir})`);
}

// ---------- Portada: las que más suben, las que más bajan y las más caras ----------
// data/top/<juego>.json, pequeño, para no tener que descargar todo el juego al abrir la web
async function writeTop(key, list, sets = {}){
  await mkdir('data/top', { recursive: true });
  const pct = x => (x.e - x.e30) / x.e30;
  // las emparejadas de forma aproximada (ea) con cambios muy grandes suelen ser errores de emparejamiento
  const ok = list.filter(x => x.e >= 2 && x.e30 >= 2 && !(x.ea && Math.abs(pct(x)) > 0.4));
  const pick = x => ({ id: x.id, n: x.n, c: x.c, r: x.r, s: x.s, e: x.e, e30: x.e30, u: x.u, q: x.q });
  const uniq = arr => { const seen = new Set(); return arr.filter(x => { const k = x.n + '|' + x.c; if (seen.has(k)) return false; seen.add(k); return true; }); };
  const up = uniq([...ok].sort((a, b) => pct(b) - pct(a))).slice(0, 12).filter(x => pct(x) > 0.02).map(pick);
  const down = uniq([...ok].sort((a, b) => pct(a) - pct(b))).slice(0, 12).filter(x => pct(x) < -0.02).map(pick);
  const top = uniq([...list].filter(x => x.e || x.u).sort((a, b) => (b.e || b.u * 0.92) - (a.e || a.u * 0.92))).slice(0, 12).map(pick);
  const newest = Object.entries(sets).filter(([, x]) => x.d && !/promo|misc/i.test(x.n)).sort((a, b) => b[1].d.localeCompare(a[1].d))
    .slice(0, 8).map(([g, x]) => ({ g, n: x.n, d: x.d }));
  await writeFile(`data/top/${key}.json`, JSON.stringify({ updated: new Date().toISOString(), up, down, top, sets: newest }));
}

await mkdir('data/sealed', { recursive: true });
const index = {};
for (const [key, G] of Object.entries(GAMES)) {
  if (only && only !== key) continue;
  console.log(`\n== ${G.name} ==`);
  try {
    const all = { sets: {}, cards: [], texts: {}, sealed: [], sealedSets: {}, prints: [] };
    for (const cat of G.tcg) {
      const t = await loadTcg(cat, G.sealedOnly, G.prints);
      all.prints.push(...t.prints);
      Object.assign(all.sets, t.sets); all.cards.push(...t.cards); Object.assign(all.texts, t.texts);
      all.sealed.push(...t.sealed); Object.assign(all.sealedSets, t.sealedSets);
    }
    console.log(`   TCGplayer: ${all.cards.length} cartas en ${Object.keys(all.sets).length} sets`);
    let cmUpdated = null;
    try {
      const cm = await loadCardmarket(G.cm);
      cmUpdated = cm.updated;
      if (!G.sealedOnly) console.log(`   Emparejadas con Cardmarket: ${matchCardmarket(all, cm)}`);
      if (G.prints) console.log(`   Impresiones con precio Cardmarket: ${matchPrintsCardmarket(all.prints, cm)}`);
      console.log(`   Sellados: ${all.sealed.length}, con precio Cardmarket: ${matchSealed(all.sealed, cm, all.sealedSets)}`);
    } catch (e) { console.log('   ⚠️ Cardmarket no disponible:', e.message); }
    await writeFile(`data/sealed/${key}.json`, JSON.stringify({ updated: new Date().toISOString(), cmUpdated, sets: all.sealedSets, items: all.sealed }));
    if (G.prints && all.prints.length > 1000) {
      await writePrints(key, all.prints);
      const val = x => x.e ?? (Object.values(x.p || {}).map(q => q[0]).filter(Boolean).sort((a, b) => a - b)[0] || null);
      await updateHistory(key, all.prints.map(x => [x.id, val(x)]));
      await writeTop(key, all.prints.map(x => ({ id: x.id, n: x.n.replace(/\s*\([^)]*\)/g, '').trim(), c: x.c, r: x.r, s: x.g, e: x.e, e30: x.e30, ea: x.ea, q: x.c })));
    }
    if (G.sealedOnly) continue;
    const out = { game: G.name, updated: new Date().toISOString(), cmUpdated, sets: all.sets, cards: all.cards };
    await writeFile(`data/${key}.json`, JSON.stringify(out));
    await updateHistory(key, all.cards.map(c => [c.id, c.e ?? c.u]));
    await writeTop(key, all.cards.map(c => ({ ...c, s: all.sets[c.g]?.n, q: c.c ? String(c.c).split(' ')[0] : c.n })), all.sets);
    // textos: un archivo por expansión, así la web solo descarga lo que necesita
    await rm(`data/text/${key}`, { recursive: true, force: true });
    await mkdir(`data/text/${key}`, { recursive: true });
    for (const [g, t] of Object.entries(all.texts)) await writeFile(`data/text/${key}/${g}.json`, JSON.stringify(t));
    index[key] = { name: G.name, cards: all.cards.length, updated: out.updated };
  } catch (e) {
    console.log(`   ❌ Error en ${G.name}:`, e.message);
  }
}
// ---------- Mazos de Yu-Gi-Oh! (YGOPRODeck): mazos de torneo y meta, para «Buscar mazos» ----------
// La web no puede pedirlos directamente (YGOPRODeck no lo permite desde otras páginas), así que los guardamos aquí.
async function loadDecks(){
  const cats = [['Tournament Meta Decks', 'torneo', 6], ['Meta Decks', 'meta', 2]];
  const out = [], seen = new Set();
  const ids = x => { try { return JSON.parse(x || '[]').map(Number).filter(Boolean); } catch (e) { return []; } };
  const today = new Date().toISOString().slice(0, 10);
  for (const [cat, k, pages] of cats) for (let p = 0; p < pages; p++) {
    const list = await getJSON(`https://ygoprodeck.com/api/decks/getDecks.php?_sft_category=${encodeURIComponent(cat)}&limit=50&offset=${p * 50}`).catch(e => { console.log('   ⚠️', e.message); return []; });
    for (const d of list || []) {
      if (seen.has(d.deckNum)) continue; seen.add(d.deckNum);
      out.push({ id: d.deckNum, n: d.deck_name, c: k, t: d.tournamentName || '', pl: d.tournamentPlacement || '', pp: d.tournamentPlayerCount || null,
        who: d.tournamentPlayerName || d.username || '', at: /ago|hour|minute|day/i.test(d.submit_date || '') ? today : (d.submit_date || ''),
        u: d.pretty_url, cv: Number(d.cover_card) || null, pr: Number(d.deck_price) || null, m: ids(d.main_deck), e: ids(d.extra_deck), s: ids(d.side_deck) });
    }
    await sleep(1000);
  }
  return out;
}
if (want('decks') || only === 'yugioh') {
  console.log('\n== Mazos de Yu-Gi-Oh! (YGOPRODeck) ==');
  try {
    const decks = await loadDecks();
    // conserva la fecha de los que ya teníamos
    let old = {}; try { old = Object.fromEntries((JSON.parse(await readFile('data/decks.json', 'utf8')).decks || []).map(d => [d.id, d])); } catch (e) {}
    for (const d of decks) if (old[d.id]?.at) d.at = old[d.id].at;
    if (decks.length) await writeFile('data/decks.json', JSON.stringify({ updated: new Date().toISOString(), decks }));
    console.log(`   ${decks.length} mazos`);
  } catch (e) { console.log('   ❌ Error en mazos:', e.message); }
}
// ---------- Yu-Gi-Oh! japonés: precios en yenes de Yuyu-tei (遊々亭) ----------
// Tienda japonesa grande con el precio de cada carta del OCG por código y rareza. Su robots.txt permite
// leer las páginas; vamos despacio (1 página cada ~1,2 s). Mercari no: su web usa una API que su robots.txt prohíbe.
// data/jp/<prefijo>.json = { updated, c: { "LOCH-JP001": [{ r: "PSE", n: "nombre", y: 34800, s: "4" }] } }
const YY = 'https://yuyu-tei.jp';
async function loadYuyutei(){
  const home = await getText(`${YY}/sell/ygo/s/search?search_word=`);
  const slugs = [...new Set([...home.matchAll(/\/sell\/ygo\/s\/([a-z0-9]+)["']/gi)].map(m => m[1]).filter(x => x !== 'search'))];
  console.log(`   Yuyu-tei: ${slugs.length} expansiones`);
  const byPrefix = {}; let n = 0, fails = 0;
  const re = /<img[^>]*alt="([A-Z0-9]+-[A-Z]{0,2}[A-Z]?\d+)\s+(\S+)\s+([^"]*)"[^>]*class="card img-fluid"[\s\S]*?<strong[^>]*>\s*([\d,]+)\s*円\s*<\/strong>[\s\S]*?在庫\s*:\s*([^<\s]+)/g;
  for (const sl of slugs) {
    await sleep(1200);
    let h; try { h = await getText(`${YY}/sell/ygo/s/${sl}`); } catch (e) { fails++; continue; }
    for (const m of h.matchAll(re)) {
      const code = m[1], pre = code.split('-')[0];
      const list = ((byPrefix[pre] ||= {})[code] ||= []);
      const it = { r: m[2], n: decode(m[3]), y: Number(m[4].replace(/,/g, '')), s: m[5] };
      if (!list.some(x => x.r === it.r && x.n === it.n && x.y === it.y)) { list.push(it); n++; }
    }
  }
  return { byPrefix, n, fails, slugs: slugs.length };
}
if (want('jp')) {
  console.log('\n== Yu-Gi-Oh! japonés (Yuyu-tei) ==');
  try {
    const r = await loadYuyutei();
    if (r.n > 1000) {
      await rm('data/jp', { recursive: true, force: true });
      await mkdir('data/jp', { recursive: true });
      const updated = new Date().toISOString();
      for (const [pre, c] of Object.entries(r.byPrefix)) await writeFile(`data/jp/${pre.toLowerCase()}.json`, JSON.stringify({ updated, c }));
      await writeFile('data/jp/index.json', JSON.stringify({ updated, sets: Object.keys(r.byPrefix).length, cards: r.n }));
    }
    console.log(`   ${r.n} precios en ${Object.keys(r.byPrefix).length} prefijos (${r.fails} páginas fallidas de ${r.slugs})`);
  } catch (e) { console.log('   ❌ Error en Yuyu-tei:', e.message); }
}
if (!only || only === 'duelmasters') {
  console.log('\n== Duel Masters (Torekakaku) ==');
  try {
    const dm = await loadDuelMasters();
    console.log(`   ${dm.cards.length} cartas en ${Object.keys(dm.sets).length} packs, con precio: ${dm.cards.filter(c => c.y).length}`);
    if (dm.cards.length > 1000) // si algo falla y salen pocas, no machacamos los datos buenos de ayer
    {
      await writeFile('data/duelmasters.json', JSON.stringify({ game: 'Duel Masters', updated: new Date().toISOString(), currency: 'JPY', sets: dm.sets, cards: dm.cards }));
      await updateHistory('duelmasters', dm.cards.filter(c => c.y >= 100).map(c => [c.id, c.y]));
    }
    index.duelmasters = { name: 'Duel Masters', cards: dm.cards.length };
  } catch (e) { console.log('   ❌ Error en Duel Masters:', e.message); }
}
if (!only) await writeFile('data/index.json', JSON.stringify(index, null, 1));
console.log('\nListo.');
