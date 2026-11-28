// =====================================================================
//  MAZOS (Yu-Gi-Oh!) — en «Reglas»
//  1) Constructor de mazos con las cartas de TU colección: cuenta cuántas copias tienes de cada carta
//     y la lista de prohibidas/limitadas del TCG. Main 40–60, Extra 0–15, Side 0–15.
//  2) Buscar mazos de torneo y meta (YGOPRODeck, guardados cada día en data/decks.json) y ver
//     cuántas de sus cartas tienes y cuáles te faltan. Se pueden copiar a «Mis mazos».
//  Los mazos se guardan en este dispositivo (localStorage), por cuenta.
// =====================================================================
(function(){
const YGOAPI = 'https://db.ygoprodeck.com/api/v7';
const EXTRA_RE = /fusion|synchro|xyz|link/i;            // frameType de las cartas del Extra Deck
const LIMIT = { Banned: 0, Forbidden: 0, Limited: 1, 'Semi-Limited': 2 };
const img = id => `https://images.ygoprodeck.com/images/cards_small/${id}.jpg`;
const LSget = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const LSset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const uid = () => window.cuentaAPI?.user?.uid || 'anon';
const DKEY = () => 'pc_decks_' + uid();
const fmtE = v => v ? (typeof eur === 'function' ? eur(v) : v.toFixed(2) + ' €') : '';

// ---- Información de cartas (YGOPRODeck) por passcode ----
const info = {};
async function loadInfo(ids){
  const need = [...new Set(ids.map(Number))].filter(id => id && !info[id]);
  for (let i = 0; i < need.length; i += 60) {
    const part = need.slice(i, i + 60);
    const r = await getJSON(`${YGOAPI}/cardinfo.php?id=${part.join(',')}`).catch(() => null);
    for (const c of r?.data || []) { info[c.id] = c; for (const im of c.card_images || []) if (im.id !== c.id) info[im.id] ||= c; }
    // las que fallan en bloque (una sola mala hace fallar todo): de una en una
    if (!r?.data) for (const id of part) { const x = (await getJSON(`${YGOAPI}/cardinfo.php?id=${id}`).catch(() => null))?.data?.[0]; if (x) info[id] = x; }
  }
}
const isExtra = c => EXTRA_RE.test(c?.frameType || '');
const kindOfCard = c => !c ? 'otra' : isExtra(c) ? 'extra' : /spell/i.test(c.type) ? 'magia' : /trap/i.test(c.type) ? 'trampa' : 'monstruo';
const KORD = { monstruo: 0, magia: 1, trampa: 2, extra: 3, otra: 4 };
const KIND = { monstruo: '🟧 Monstruos', magia: '🟩 Mágicas', trampa: '🟪 Trampas', extra: '⬛ Extra', otra: 'Otras' };
const limitOf = c => { const b = c?.banlist_info?.ban_tcg; return b in LIMIT ? LIMIT[b] : 3; };
const banTxt = c => { const b = c?.banlist_info?.ban_tcg; return b ? ({ Banned: '⛔ Prohibida', Forbidden: '⛔ Prohibida', Limited: '①  Limitada', 'Semi-Limited': '② Semilimitada' })[b] || b : ''; };

// ---- Tu colección -> passcodes (con caché del código de cada impresión) ----
let colCache = null;
async function myCards(force){
  if (colCache && !force) return colCache;
  const api = window.cuentaAPI;
  const list = (api?.list?.() || []).filter(i => i.game === 'yugioh' && i.qty > 0 && !i.sealed);
  const map = LSget('pc_code2id', {});
  const codeOf = i => String(i.label || '').split(' · ')[0].trim() || i.q || '';
  const todo = [...new Set(list.map(codeOf).filter(c => c && !(c in map)))];
  let k = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { while (k < todo.length) { const code = todo[k++];
    let id = (await getJSON(`${YGOAPI}/cardsetsinfo.php?setcode=${encodeURIComponent(code)}`).catch(() => null))?.id || 0;
    if (!id && typeof ocgLookup === 'function') {   // japonesas / códigos que YGOPRODeck no tiene
      const f = await ocgLookup(code).catch(() => null);
      const c = f && typeof ygoCardByName === 'function' ? await ygoCardByName(f.hits[0].name) : null;
      id = c?.id || 0;
    }
    map[code] = id; } }));
  LSset('pc_code2id', map);
  const own = {};
  for (const i of list) { const id = map[codeOf(i)]; if (!id) continue;
    const o = own[id] ||= { id, qty: 0, name: i.name, value: 0, items: [] };
    o.qty += i.qty; o.items.push(i); if (i.cur === 'EUR' && i.value && (!o.value || i.value < o.value)) o.value = i.value; }
  await loadInfo(Object.keys(own));
  // varias impresiones con distinto passcode de arte pueden ser la misma carta: se juntan por el id principal
  const byMain = {};
  for (const o of Object.values(own)) { const c = info[o.id]; const mid = c?.id || o.id;
    const m = byMain[mid] ||= { id: mid, qty: 0, name: o.name, value: 0, items: [] };
    m.qty += o.qty; m.items.push(...o.items); if (o.value && (!m.value || o.value < m.value)) m.value = o.value; }
  // la misma carta con otro número (ilustración alternativa, p. ej. Blue-Eyes de LDK2): se busca por su nombre en inglés
  const byName = {};
  for (const o of Object.values(byMain)) { const nm = info[o.id]?.name; if (!nm) continue;
    const b = byName[nm]; if (!b) byName[nm] = o; else if (b !== o) { b.qty += o.qty; b.items.push(...o.items); delete byMain[o.id]; } }
  const ownP = new Proxy(byMain, { get(t, k){ if (typeof k !== 'string' || k in t) return t[k];
    const nm = /^\d+$/.test(k) ? info[k]?.name : null; return nm ? byName[nm] : undefined; } });
  colCache = { own: ownP, missing: list.filter(i => !map[codeOf(i)]).length, total: list.length };
  return colCache;
}

// ---- Mazos guardados ----
const decks = () => LSget(DKEY(), []);
const saveDecks = d => LSset(DKEY(), d);
const newDeck = (name = T('Mi mazo')) => ({ id: Date.now(), name, main: {}, extra: {}, side: {}, from: null });
const count = sec => Object.values(sec).reduce((a, b) => a + b, 0);
const usedOf = (d, id) => (d.main[id] || 0) + (d.extra[id] || 0) + (d.side[id] || 0);

let state = { tab: 'suggest', deck: null, q: '', f: 'all', sq: '', sf: 'all', sort: 'own' };

function css(){
  if (document.getElementById('mz-css')) return;
  const st = document.createElement('style'); st.id = 'mz-css';
  st.textContent = `
  .mz-tabs{display:flex;gap:8px;margin:0 0 14px;flex-wrap:wrap}
  .mz-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);gap:16px;align-items:start}
  @media (max-width:900px){.mz-grid{grid-template-columns:1fr}}
  .mz-box{border:1px solid var(--line);border-radius:14px;padding:12px;background:var(--card)}
  .mz-box h3{margin:0 0 8px;font-size:15px}
  .mz-tools{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px}
  .mz-tools input,.mz-tools select{flex:1 1 140px;min-width:0}
  .mz-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:10px;max-height:70vh;overflow:auto;padding:2px 4px 6px 2px}
  .mz-dgrid{max-height:none;overflow:visible;margin:4px 0 10px;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:8px}
  .mz-dgrid .mz-row{padding:5px;gap:4px} .mz-dgrid .mz-row .nm{font-size:11.5px}
  .mz-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px;padding:7px;border:1px solid var(--line);border-radius:12px;background:var(--bg);text-align:center}
  .mz-row:hover{border-color:var(--accent);background:var(--accent-soft)}
  .mz-row img{flex:1 1 100%;width:100%;aspect-ratio:59/86;object-fit:cover;border-radius:6px;background:var(--line);box-shadow:0 2px 6px rgba(0,0,0,.18)}
  .mz-row .nm{flex:1 1 100%;min-width:0;font-size:12.5px;font-weight:600;line-height:1.25;overflow-wrap:anywhere}
  .mz-row .nm small{display:block;color:var(--muted);font-size:11px;font-weight:400;margin-top:2px}
  .mz-row .ct{font-weight:800;font-variant-numeric:tabular-nums;min-width:24px;text-align:center;font-size:14px}
  .mz-row button{border:1px solid var(--line);background:var(--card);color:var(--text);border-radius:8px;min-width:32px;height:30px;padding:0 8px;cursor:pointer;font:inherit;font-size:12px;font-weight:800}
  .mz-row button:hover:not(:disabled){border-color:var(--accent);color:var(--accent)}
  .mz-row button:disabled{opacity:.35;cursor:default}
  .mz-row.miss .nm{color:var(--bad,#d33)}
  .mz-sec{margin:10px 0 4px;font-weight:800;font-size:13px;display:flex;justify-content:space-between}
  .mz-sec .bad{color:var(--bad,#d33)} .mz-sec .ok{color:var(--good)}
  .mz-head{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 8px}
  .mz-head input{flex:1 1 180px;font-weight:700}
  .mz-warn{font-size:12.5px;margin:6px 0;padding:6px 10px;border-radius:8px;background:var(--gold-soft,#fff4d6)}
  .mz-ok{font-size:12.5px;margin:6px 0;padding:6px 10px;border-radius:8px;background:var(--accent-soft)}
  .mz-decks{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}
  .mz-deck{display:flex;flex-direction:column;gap:8px;text-align:left;border:1px solid var(--line);border-radius:16px;padding:12px;background:var(--card);color:var(--text);cursor:pointer;font:inherit;box-shadow:0 1px 3px rgba(0,0,0,.06)}
  .mz-deck:hover{border-color:var(--accent)}
  .mz-strip{display:grid;grid-template-columns:repeat(5,1fr);gap:5px}
  .mz-strip img{width:100%;aspect-ratio:59/86;object-fit:cover;border-radius:5px;background:var(--line);box-shadow:0 1px 4px rgba(0,0,0,.2)}
  .mz-deck .mz-txt{display:block;min-width:0}
  .mz-deck b{display:block;font-size:15px;line-height:1.25;margin-bottom:2px} .mz-deck small{display:block;color:var(--muted);font-size:12.5px;line-height:1.35}
  .mz-deck .mz-btns{margin:4px 0 0}
  .mz-deck .gbtn{font-size:13px;padding:7px 12px;min-height:0;line-height:1.2;border-radius:10px;box-shadow:none;width:auto}
  .mz-bar{height:6px;border-radius:99px;background:var(--line);margin-top:5px;overflow:hidden}.mz-bar i{display:block;height:100%;background:var(--good)}
  .mz-btns{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}`;
  document.head.appendChild(st);
}

// =====================================================================
//  Pantalla
// =====================================================================
window.showDecks = async function(tab){
  if (tab) state.tab = tab;
  css();
  // dentro de «Reglas» (vista Perfil): si se abre desde otra pantalla, se cambia a esa vista
  if (typeof setView === 'function' && typeof view !== 'undefined' && view !== 'me') { try { sub = 'guide'; } catch (e) {} setView('me'); }
  redraw = () => showDecks();
  const api = window.cuentaAPI;
  const tabs = `<div class="mz-tabs chips">
      <button class="chip${state.tab === 'suggest' ? ' on' : ''}" data-t="suggest">✨ ${T('¿Qué mazo puedo hacer?')}</button>
      <button class="chip${state.tab === 'build' ? ' on' : ''}" data-t="build">🧱 ${T('Crear mazo con mi colección')}</button>
      <button class="chip${state.tab === 'mine' ? ' on' : ''}" data-t="mine">📂 ${T('Mis mazos')} (${decks().length})</button>
      <button class="chip${state.tab === 'search' ? ' on' : ''}" data-t="search">🔎 ${T('Buscar mazos')}</button>
      <button class="chip" data-t="rules">📖 ${T('Reglas')}</button></div>`;
  const wire = () => {
    out.querySelectorAll('.mz-tabs [data-t]').forEach(b => b.onclick = () => b.dataset.t === 'rules' ? showGuide('yugioh') : showDecks(b.dataset.t));
    if (typeof wireBack === 'function') wireBack();
  };
  const page = body => { out.innerHTML = `${typeof backBtn === 'function' ? backBtn() : ''}<div class="gpage"><h2>🃏 ${T('Mazos de Yu-Gi-Oh!')}</h2>${tabs}${body}</div>`; wire(); };
  if (state.tab === 'search') return searchPage(page);
  if (state.tab === 'mine') return minePage(page);
  if (!api?.user) { page(`<div class="msg">${T('Entra en tu cuenta para crear mazos con las cartas de tu colección.')}</div><button class="gbtn" id="mzlogin">${T('Entrar')}</button>`);
    const b = document.getElementById('mzlogin'); if (b) b.onclick = () => api?.login?.(''); return; }
  page(`<p class="note">${T('Cargando tus cartas…')}</p>`);
  const col = await myCards();
  if (state.tab === 'suggest') return suggestPage(page, col);
  if (state.tab !== 'build') return;
  buildPage(page, col);
};

// =====================================================================
//  ¿Qué mazo puedo hacer? — la página mira tu colección y propone mazos
// =====================================================================
const loadDeckData = async () => deckData ||= await getJSON('data/decks.json?v=' + new Date().toISOString().slice(0, 10)).catch(() => null);
// pone una carta en el mazo respetando las copias que tienes y la lista de prohibidas
function put(d, id, n, own){
  const c = info[id]; const max = Math.min(own[id]?.qty || 0, limitOf(c)) - usedOf(d, id);
  const k = Math.max(0, Math.min(n, max)); if (!k) return 0;
  const sec = isExtra(c) ? d.extra : d.main;
  if (sec === d.extra && count(d.extra) + k > 15) return 0;
  if (sec === d.main && count(d.main) + k > 60) return 0;
  sec[id] = (sec[id] || 0) + k; return k;
}
// 5 cartas para enseñar el mazo: primero las más usadas/valiosas del Extra y del Main, sin repetir
const stripOf = ids => { const u = [...new Set(ids.map(Number).filter(Boolean))].slice(0, 5);
  return u.length ? `<span class="mz-strip">${u.map(id => `<img src="${img(id)}" alt="" loading="lazy">`).join('')}</span>` : ''; };
const deckIds = d => [...Object.entries(d.main).sort((a, b) => b[1] - a[1]).map(x => x[0]), ...Object.keys(d.extra)];
function deckValue(d, own){ let v = 0; for (const sec of [d.main, d.extra, d.side]) for (const [id, n] of Object.entries(sec)) v += (own[id]?.value || 0) * n; return v; }

async function suggestPage(page, col){
  const own = col.own;
  if (!Object.keys(own).length) return page(`<div class="msg">${T('Tu colección no tiene cartas de Yu-Gi-Oh! todavía.')}</div>`);
  page(`<p class="note">${T('Mirando tu colección…')}</p>`);
  const dd = await loadDeckData();
  if (state.tab !== 'suggest') return;
  // cuántos mazos de torneo usan cada carta (para saber qué cartas genéricas son buenas)
  const freq = {};
  for (const x of dd?.decks || []) for (const id of new Set([...x.m, ...x.e])) freq[id] = (freq[id] || 0) + 1;
  const ownIds = Object.keys(own).map(Number);
  const card = id => info[id];

  // 1) Mazos de productos que tienes completos (barajas de estructura, Legendary Decks…)
  const groups = {};
  for (const o of Object.values(own)) for (const i of o.items) {
    const code = String(i.label || '').split(' · ')[0];
    const m = code.match(/^([A-Z0-9]+)-[A-Z]{0,2}([A-Z]?)\d+$/); if (!m) continue;
    const key = m[1] + (m[2] ? '-' + m[2] : '');
    const g = groups[key] ||= { key, set: i.set || m[1], ids: {} };
    g.ids[o.id] = Math.max(g.ids[o.id] || 0, i.qty);
  }
  const products = Object.values(groups).map(g => { const d = newDeck(`${g.set} (${g.key})`);
      for (const [id, n] of Object.entries(g.ids)) put(d, Number(id), n, own);
      return { g, d, nM: count(d.main), nE: count(d.extra) }; })
    // solo mazos (barajas de estructura, Legendary Decks…), no sobres ni colecciones
    .filter(x => x.nM >= 20 && (/-/.test(x.g.key) || /deck|structure|starter|baraja/i.test(x.g.set))).sort((a, b) => b.nM - a.nM).slice(0, 8);

  // 2) Por arquetipo: tus cartas del arquetipo + las que lo nombran + cartas genéricas buenas que tengas
  const arch = {};
  for (const id of ownIds) { const a = card(id)?.archetype; if (a) arch[a] = (arch[a] || 0) + Math.min(own[id].qty, limitOf(card(id))); }
  const staples = ownIds.filter(id => !card(id)?.archetype && !isExtra(card(id)) && limitOf(card(id)) > 0).sort((a, b) => (freq[b] || 0) - (freq[a] || 0));
  const archDecks = Object.entries(arch).filter(([, n]) => n >= 5).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([a, n]) => {
    const d = newDeck(`${a} (${T('con tus cartas')})`);
    const core = ownIds.filter(id => card(id)?.archetype === a);
    const support = ownIds.filter(id => card(id)?.archetype !== a && String(card(id)?.desc || '').includes(`"${a}`));
    for (const id of [...core, ...support]) put(d, id, 3, own);
    const coreN = count(d.main) + count(d.extra);
    for (const id of staples) { if (count(d.main) >= 40) break; put(d, id, Math.min(3, 40 - count(d.main)), own); }
    return { a, d, coreN, nM: count(d.main), nE: count(d.extra), ready: count(d.main) >= 40 };
  }).sort((x, y) => (y.ready - x.ready) || (y.coreN - x.coreN));

  // 3) Mazos de torneo más parecidos a tu colección
  await loadInfo((dd?.decks || []).flatMap(x => [...x.m, ...x.e]));
  if (state.tab !== 'suggest') return;
  const near = (dd?.decks || []).map(x => { const need = {}; for (const id of [...x.m, ...x.e]) need[id] = (need[id] || 0) + 1;
      let have = 0, miss = 0; const missIds = [];
      for (const [id, n] of Object.entries(need)) { const h = Math.min(n, own[id]?.qty || 0); have += h; if (n > h) { miss += n - h; missIds.push([Number(id), n - h]); } }
      return { x, have, tot: x.m.length + x.e.length, miss, missIds }; })
    .sort((a, b) => b.have / b.tot - a.have / a.tot).slice(0, 6);
  await loadInfo(near.flatMap(n => n.missIds.map(m => m[0])));
  const missCost = n => n.missIds.reduce((s, [id, k]) => s + k * (Number(info[id]?.card_prices?.[0]?.cardmarket_price) || 0), 0);
  if (state.tab !== 'suggest') return;

  const deckCard = (title, sub, ids, extra, btn) => `<div class="mz-deck">${stripOf(ids)}<span class="mz-txt"><b>${esc(title)}</b><small>${sub}</small>${extra || ''}
      <span class="mz-btns">${btn}</span></span></div>`;
  const sugg = [];
  page(`
    <p class="note">${T('La página mira las {0} cartas distintas de Yu-Gi-Oh! de tu colección y te propone mazos que puedes montar con ellas.', Object.keys(own).length)}</p>
    ${products.length ? `<h3>📦 ${T('Mazos que ya tienes completos')}</h3><p class="note">${T('Barajas de estructura y mazos de productos que tienes casi enteros en tu colección.')}</p>
      <div class="mz-decks">${products.map(p => { sugg.push(p.d); const ok = p.nM >= 40;
        return deckCard(p.d.name, `Main ${p.nM} · Extra ${p.nE}${deckValue(p.d, own) ? ' · ' + fmtE(deckValue(p.d, own)) : ''}`, deckIds(p.d),
          `<small>${ok ? '✅ ' + T('¡Listo para jugar!') : '⚠️ ' + T('Te faltan {0} cartas para llegar a 40', 40 - p.nM)}</small>`,
          `<button class="gbtn" data-sg="${sugg.length - 1}">🧱 ${T('Abrir en el constructor')}</button>`); }).join('')}</div>` : ''}
    <h3>🧬 ${T('Mazos por arquetipo con tus cartas')}</h3>
    <p class="note">${T('Junta tus cartas de cada arquetipo, las que lo apoyan y las cartas genéricas buenas que tienes (las que más se usan en torneos).')}</p>
    ${archDecks.length ? `<div class="mz-decks">${archDecks.map(x => { sugg.push(x.d);
      return deckCard(x.a, `${T('{0} cartas del arquetipo', x.coreN)} · Main ${x.nM} · Extra ${x.nE}`, deckIds(x.d).filter(id => info[id]?.archetype === x.a).concat(deckIds(x.d)),
        `<small>${x.ready ? '✅ ' + T('¡Puedes montarlo ya!') : '⚠️ ' + T('Te faltan {0} cartas para llegar a 40', 40 - x.nM)}</small><div class="mz-bar"><i style="width:${Math.min(100, x.nM / 40 * 100)}%"></i></div>`,
        `<button class="gbtn" data-sg="${sugg.length - 1}">🧱 ${T('Abrir en el constructor')}</button><button class="gbtn soft" data-miss="${esc(x.a)}">🛒 ${T('Qué cartas me faltan')}</button>`); }).join('')}</div>`
      : `<p class="note">${T('No tienes suficientes cartas de ningún arquetipo (mínimo 5).')}</p>`}
    ${near.length ? `<h3>🏆 ${T('Mazos de torneo más parecidos a tu colección')}</h3>
      <div class="mz-decks">${near.map((n, k) => deckCard(n.x.n, `${n.x.c === 'torneo' ? '🏆 ' : '📈 '}${esc([n.x.pl, n.x.t].filter(Boolean).join(' · ') || n.x.who)}`, [n.x.cv, ...n.x.e, ...n.x.m],
        `<small>${T('Tienes {0} de {1} cartas', n.have, n.tot)} · ${T('te faltan {0}', n.miss)}${missCost(n) ? ' (~' + fmtE(missCost(n)) + ')' : ''}</small><div class="mz-bar"><i style="width:${n.have / n.tot * 100}%"></i></div>`,
        `<button class="gbtn soft" data-near="${k}">👀 ${T('Ver mazo')}</button>`)).join('')}</div>` : ''}`);
  out.querySelectorAll('[data-sg]').forEach(b => b.onclick = () => { state.deck = structuredClone(sugg[Number(b.dataset.sg)]); state.q = ''; showDecks('build'); });
  out.querySelectorAll('[data-near]').forEach(b => b.onclick = () => { state.tab = 'search'; openDeck(near[Number(b.dataset.near)].x, col, page); });
  out.querySelectorAll('[data-miss]').forEach(b => b.onclick = () => archMissing(b.dataset.miss, own, freq, page));
}

// Cartas de un arquetipo: las que tienes y las que te faltan (con precio y cuánto se usan en torneos)
async function archMissing(a, own, freq, page){
  page(`<p class="note">${T('Buscando las cartas de {0}…', esc(a))}</p>`);
  const r = await getJSON(`${YGOAPI}/cardinfo.php?archetype=${encodeURIComponent(a)}`).catch(() => null);
  const cards = (r?.data || []).filter(c => !/token|skill/i.test(c.type));
  // también las que nombran al arquetipo (apoyo), si se usan en torneos
  const sup = await getJSON(`${YGOAPI}/cardinfo.php?fname=${encodeURIComponent(a)}`).catch(() => null);
  for (const c of sup?.data || []) if (!cards.some(x => x.id === c.id) && !/token|skill/i.test(c.type)) cards.push(c);
  for (const c of cards) info[c.id] ||= c;
  const price = c => Number(c.card_prices?.[0]?.cardmarket_price) || 0;
  const have = cards.filter(c => own[c.id]?.qty), miss = cards.filter(c => !own[c.id]?.qty && limitOf(c) > 0)
    .sort((x, y) => (freq[y.id] || 0) - (freq[x.id] || 0) || price(x) - price(y));
  const row = (c, n) => `<div class="mz-row${n ? '' : ' miss'}"><img src="${img(c.id)}" alt="" loading="lazy"><span class="nm">${esc(own[c.id]?.name || c.name)}<small>${T(KIND[kindOfCard(c)])}${n ? ' · ' + T('tienes {0}', n) : ''}${freq[c.id] ? ' · ' + T('en {0} mazos de torneo', freq[c.id]) : ''}${banTxt(c) ? ' · ' + T(banTxt(c)) : ''}</small></span>
    <span class="ct" style="min-width:64px">${price(c) ? fmtE(price(c)) : ''}</span>${n ? '' : `<button data-buy="${c.id}" title="${T('Ver precio')}">🔎</button>`}</div>`;
  const top = miss.slice(0, 15), cost = top.reduce((s, c) => s + price(c), 0);
  page(`<button class="link" id="mzback">← ${T('Volver a «¿Qué mazo puedo hacer?»')}</button>
    <h3 style="margin:8px 0 2px">🧬 ${esc(a)}</h3>
    <p class="note">${T('Tienes {0} de las {1} cartas de {2}. Las que faltan están ordenadas por lo que más se usan en torneos.', have.length, cards.length, esc(a))}</p>
    ${top.length ? `<div class="mz-warn">🛒 ${T('Las {0} más importantes que te faltan costarían unos {1} (una de cada, la edición más barata en Cardmarket).', top.length, fmtE(cost))}</div>` : `<div class="mz-ok">✅ ${T('¡Tienes todas las cartas de este arquetipo!')}</div>`}
    <div class="mz-grid">
      <div class="mz-box"><h3>🛒 ${T('Te faltan')} (${miss.length})</h3><div class="mz-list">${miss.map(c => row(c, 0)).join('') || `<p class="note">${T('Ninguna')}</p>`}</div></div>
      <div class="mz-box"><h3>📚 ${T('Ya las tienes')} (${have.length})</h3><div class="mz-list">${have.map(c => row(c, own[c.id].qty)).join('')}</div></div>
    </div>`);
  document.getElementById('mzback').onclick = () => showDecks('suggest');
  out.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => { const c = info[b.dataset.buy]; if (!c) return;
    if (typeof game !== 'undefined' && game !== 'yugioh') document.querySelector('.tab[data-game="yugioh"]')?.click();
    $('q').value = c.name; if (typeof setView === 'function') setView('search'); search(); });
}

// ---------- Constructor ----------
function buildPage(page, col){
  let d = state.deck || (state.deck = decks()[0] ? structuredClone(decks()[0]) : newDeck());
  const own = col.own;
  const ids = [...new Set([...Object.keys(own), ...Object.keys(d.main), ...Object.keys(d.extra), ...Object.keys(d.side)].map(Number))];
  const draw = async () => {
    await loadInfo(ids);
    const name = id => own[id]?.name || info[id]?.name || '#' + id;
    const q = normName(state.q || '');
    const avail = Object.values(own).filter(o => (state.f === 'all' || kindOfCard(info[o.id]) === state.f) && (!q || normName(o.name + ' ' + (info[o.id]?.name || '') + ' ' + (info[o.id]?.archetype || '')).includes(q)))
      .sort((a, b) => KORD[kindOfCard(info[a.id])] - KORD[kindOfCard(info[b.id])] || a.name.localeCompare(b.name));
    const maxOf = id => Math.min(own[id]?.qty || 0, limitOf(info[id]));
    const canAdd = id => usedOf(d, id) < maxOf(id);
    const nM = count(d.main), nE = count(d.extra), nS = count(d.side);
    const probs = [];
    if (nM < 40) probs.push(T('El Main Deck necesita al menos 40 cartas (tienes {0}).', nM));
    if (nM > 60) probs.push(T('El Main Deck no puede tener más de 60 cartas.'));
    if (nE > 15) probs.push(T('El Extra Deck no puede tener más de 15 cartas.'));
    if (nS > 15) probs.push(T('El Side Deck no puede tener más de 15 cartas.'));
    const miss = [];
    for (const id of new Set([...Object.keys(d.main), ...Object.keys(d.extra), ...Object.keys(d.side)].map(Number))) {
      const u = usedOf(d, id), lim = limitOf(info[id]), o = own[id]?.qty || 0;
      if (u > lim) probs.push(T('«{0}»: {1} (máximo {2}).', name(id), banTxt(info[id]), lim));
      if (u > o) miss.push([id, u - o]);
    }
    const value = Object.entries({ ...d.main }).concat(Object.entries(d.extra), Object.entries(d.side)).reduce((s, [id, n]) => s + (own[id]?.value || 0) * Math.min(n, own[id]?.qty || 0), 0);
    const secHTML = (key, title, lo, hi) => {
      const sec = d[key], n = count(sec);
      const byK = {};
      for (const [id, c] of Object.entries(sec)) (byK[kindOfCard(info[id])] ||= []).push([Number(id), c]);
      return `<div class="mz-sec"><span>${title}</span><span class="${n < lo || n > hi ? 'bad' : 'ok'}">${n} / ${lo ? lo + '–' : ''}${hi}</span></div>
        ${n ? Object.entries(byK).sort((a, b) => KORD[a[0]] - KORD[b[0]]).map(([k, arr]) => `<div class="note">${T(KIND[k])} · ${arr.reduce((s, x) => s + x[1], 0)}</div><div class="mz-list mz-dgrid">` + arr.sort((a, b) => name(a[0]).localeCompare(name(b[0]))).map(([id, c]) => {
          const o = own[id]?.qty || 0;
          return `<div class="mz-row${c > o ? ' miss' : ''}"><img src="${img(id)}" alt="" loading="lazy"><span class="nm">${esc(name(id))}<small>${c > o ? T('te faltan {0}', c - o) : T('tienes {0}', o)}${banTxt(info[id]) ? ' · ' + T(banTxt(info[id])) : ''}</small></span>
            <button data-a="rm" data-s="${key}" data-id="${id}">−</button><span class="ct">${c}</span><button data-a="add" data-s="${key}" data-id="${id}"${canAdd(id) ? '' : ' disabled'}>+</button></div>`; }).join('') + '</div>').join('')
          : `<p class="note">${T('Vacío')}</p>`}`;
    };
    page(`
      <div class="mz-head"><input id="mzname" value="${esc(d.name)}" aria-label="${T('Nombre del mazo')}">
        <button class="gbtn" id="mzsave">💾 ${T('Guardar')}</button><button class="gbtn soft" id="mznew">＋ ${T('Nuevo')}</button>
        <button class="gbtn soft" id="mzydk">⬇️ .ydk</button><button class="gbtn soft" id="mztxt">📋 ${T('Copiar lista')}</button></div>
      ${d.from ? `<p class="note">${T('Copiado de: {0}', esc(d.from))}</p>` : ''}
      ${col.missing ? `<p class="note">${T('{0} cartas de tu colección no se han podido reconocer (código desconocido).', col.missing)}</p>` : ''}
      ${probs.length ? `<div class="mz-warn">⚠️ ${probs.map(esc).join('<br>⚠️ ')}</div>` : `<div class="mz-ok">✅ ${T('Mazo válido para jugar (TCG).')}</div>`}
      ${miss.length ? `<div class="mz-warn">🛒 ${T('Te faltan {0} cartas para este mazo.', miss.reduce((s, x) => s + x[1], 0))}</div>` : ''}
      <div class="mz-grid">
        <div class="mz-box"><h3>📚 ${T('Tus cartas')} <small class="note">(${Object.keys(own).length} ${T('distintas')})</small></h3>
          <div class="mz-tools"><input id="mzq" placeholder="🔎 ${T('Buscar en tu colección (nombre o arquetipo)')}" value="${esc(state.q)}">
            <select id="mzf">${[['all', 'Todas'], ['monstruo', '🟧 Monstruos'], ['magia', '🟩 Mágicas'], ['trampa', '🟪 Trampas'], ['extra', '⬛ Extra']].map(([k, t]) => `<option value="${k}"${state.f === k ? ' selected' : ''}>${T(t)}</option>`).join('')}</select></div>
          <div class="mz-list">${avail.map(o => { const c = info[o.id], u = usedOf(d, o.id), mx = maxOf(o.id);
            return `<div class="mz-row"><img src="${img(o.id)}" alt="" loading="lazy"><span class="nm">${esc(o.name)}<small>${T(KIND[kindOfCard(c)])} · ${T('tienes {0}', o.qty)}${u ? ' · ' + T('en el mazo {0}', u) : ''}${banTxt(c) ? ' · ' + T(banTxt(c)) : ''}</small></span>
              <button data-a="add" data-s="${isExtra(c) ? 'extra' : 'main'}" data-id="${o.id}"${u < mx ? '' : ' disabled'} title="${T(isExtra(c) ? 'Añadir al Extra' : 'Añadir al Main')}">+ ${isExtra(c) ? 'Extra' : 'Main'}</button>
              <button data-a="add" data-s="side" data-id="${o.id}"${u < mx ? '' : ' disabled'} title="${T('Añadir al Side')}">+ Side</button></div>`; }).join('') || `<p class="note">${T('No hay cartas que coincidan.')}</p>`}</div></div>
        <div class="mz-box"><h3>🃏 ${esc(d.name)} ${value ? `<small class="note">· ${T('valor de tus cartas')}: ${fmtE(value)}</small>` : ''}</h3>
          ${secHTML('main', 'Main Deck', 40, 60)}${secHTML('extra', 'Extra Deck', 0, 15)}${secHTML('side', 'Side Deck', 0, 15)}</div>
      </div>`);
    const $$ = id => document.getElementById(id);
    $$('mzname').oninput = e => { d.name = e.target.value; };
    $$('mzq').oninput = e => { state.q = e.target.value; clearTimeout(draw.t); draw.t = setTimeout(async () => { await draw(); const f = $$('mzq'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }, 250); };
    $$('mzf').onchange = e => { state.f = e.target.value; draw(); };
    out.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
      const id = Number(b.dataset.id), sec = d[b.dataset.s];
      if (b.dataset.a === 'add') { if (!canAdd(id)) return; sec[id] = (sec[id] || 0) + 1; }
      else { sec[id] = (sec[id] || 0) - 1; if (sec[id] <= 0) delete sec[id]; }
      draw();
    });
    $$('mzsave').onclick = () => { const all = decks().filter(x => x.id !== d.id); saveDecks([{ ...d, saved: Date.now() }, ...all]); $$('mzsave').textContent = '✓ ' + T('Guardado'); };
    $$('mznew').onclick = () => { state.deck = newDeck(); showDecks('build'); };
    $$('mzydk').onclick = () => { const ln = sec => Object.entries(sec).flatMap(([id, n]) => Array(n).fill(id)).join('\n');
      const txt = `#created by Precio Cartas\n#main\n${ln(d.main)}\n#extra\n${ln(d.extra)}\n!side\n${ln(d.side)}\n`;
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' })); a.download = (d.name || 'mazo').replace(/[^\w\- ]+/g, '') + '.ydk'; a.click(); };
    $$('mztxt').onclick = () => { const ln = (t, sec) => `${t} (${count(sec)})\n` + Object.entries(sec).map(([id, n]) => `${n}x ${info[id]?.name || name(id)}`).join('\n');
      navigator.clipboard?.writeText([d.name, ln('Main', d.main), ln('Extra', d.extra), ln('Side', d.side)].join('\n\n')).then(() => { $$('mztxt').textContent = '✓ ' + T('Copiada'); }); };
  };
  draw();
}

// ---------- Mis mazos ----------
async function minePage(page){
  const list = decks();
  const col = window.cuentaAPI?.user ? await myCards().catch(() => null) : null;
  const ids = list.flatMap(d => [...Object.keys(d.main), ...Object.keys(d.extra)]);
  await loadInfo(list.map(d => Number(Object.keys(d.main)[0])).filter(Boolean));
  page(list.length ? `<div class="mz-decks">${list.map(d => { const n = count(d.main) + count(d.extra), have = col ? [...Object.entries(d.main), ...Object.entries(d.extra), ...Object.entries(d.side)].reduce((s, [id, c]) => s, 0) : 0;
      const tot = [...Object.entries(d.main), ...Object.entries(d.extra), ...Object.entries(d.side)];
      const own = col ? tot.reduce((s, [id, c]) => s + Math.min(c, col.own[id]?.qty || 0), 0) : null, all = tot.reduce((s, [, c]) => s + c, 0);
      const cover = Object.keys(d.extra)[0] || Object.keys(d.main)[0];
      return `<div class="mz-deck" data-id="${d.id}">${stripOf(deckIds(d))}<span class="mz-txt"><b>${esc(d.name)}</b>
        <small>Main ${count(d.main)} · Extra ${count(d.extra)} · Side ${count(d.side)}</small>
        ${own != null ? `<small>${T('Tienes {0} de {1} cartas', own, all)}</small><div class="mz-bar"><i style="width:${all ? own / all * 100 : 0}%"></i></div>` : ''}
        <span class="mz-btns"><button class="gbtn soft" data-open="${d.id}">✏️ ${T('Editar')}</button><button class="gbtn soft" data-del="${d.id}">🗑</button></span></span></div>`; }).join('')}</div>`
    : `<div class="msg">${T('Aún no tienes mazos. Créalo en «Crear mazo con mi colección» o copia uno de «Buscar mazos».')}</div>`);
  out.querySelectorAll('[data-open]').forEach(b => b.onclick = e => { e.stopPropagation(); state.deck = structuredClone(decks().find(x => String(x.id) === b.dataset.open)); showDecks('build'); });
  out.querySelectorAll('[data-del]').forEach(b => b.onclick = e => { e.stopPropagation(); const x = decks().find(x => String(x.id) === b.dataset.del);
    if (b.dataset.sure) { saveDecks(decks().filter(x => String(x.id) !== b.dataset.del)); if (state.deck?.id === x?.id) state.deck = null; showDecks('mine'); }
    else { b.dataset.sure = 1; b.textContent = T('¿Borrar?'); } });
}

// ---------- Buscar mazos ----------
let deckData = null;
async function searchPage(page){
  page(`<p class="note">${T('Cargando mazos…')}</p>`);
  deckData ||= await getJSON('data/decks.json?v=' + new Date().toISOString().slice(0, 10)).catch(() => null);
  if (state.tab !== 'search') return;
  if (!deckData?.decks?.length) return page(`<div class="msg">${T('Todavía no hay mazos descargados. Se actualizan cada día.')}</div>`);
  const col = window.cuentaAPI?.user ? await myCards().catch(() => null) : null;
  const all = deckData.decks;
  if (col) await loadInfo(all.flatMap(x => [...x.m, ...x.e]));
  if (state.tab !== 'search') return;
  const pct = d => { if (!col) return null; const tot = [...d.m, ...d.e]; if (!tot.length) return 0;
    const need = {}; for (const id of tot) need[id] = (need[id] || 0) + 1;
    let have = 0; for (const [id, n] of Object.entries(need)) have += Math.min(n, col.own[id]?.qty || col.own[info[id]?.id]?.qty || 0);
    return have / tot.length; };
  const draw = () => {
    const q = normName(state.sq || '');
    let list = all.filter(d => (state.sf === 'all' || d.c === state.sf) && (!q || normName([d.n, d.t, d.who, d.pl].join(' ')).includes(q)));
    if (state.sort === 'own' && col) list = [...list].sort((a, b) => pct(b) - pct(a));
    else if (state.sort === 'price') list = [...list].sort((a, b) => (a.pr || 1e9) - (b.pr || 1e9));
    const shown = list.slice(0, 120);
    page(`<div class="mz-tools"><input id="mzsq" placeholder="🔎 ${T('Buscar mazo, arquetipo o torneo (ej. Snake-Eye, Yubel…)')}" value="${esc(state.sq)}">
        <select id="mzsf">${[['all', 'Todos'], ['torneo', '🏆 De torneo'], ['meta', '📈 Meta']].map(([k, t]) => `<option value="${k}"${state.sf === k ? ' selected' : ''}>${T(t)}</option>`).join('')}</select>
        <select id="mzso">${[['own', 'Los que más cartas tengo'], ['new', 'Más recientes'], ['price', 'Más baratos']].map(([k, t]) => `<option value="${k}"${state.sort === k ? ' selected' : ''}>${T(t)}</option>`).join('')}</select></div>
      <p class="note">${T('{0} mazos · YGOPRODeck, actualizado el {1}', list.length, new Date(deckData.updated).toLocaleDateString())}${col ? '' : ' · ' + T('Entra en tu cuenta para ver cuántas cartas tienes de cada mazo.')}</p>
      <div class="mz-decks">${shown.map(d => { const p = pct(d);
        return `<button class="mz-deck" data-id="${d.id}">${stripOf([d.cv, ...d.e, ...d.m])}<span class="mz-txt"><b>${esc(d.n)}</b>
          <small>${d.c === 'torneo' ? '🏆 ' : '📈 '}${esc([d.pl, d.t].filter(Boolean).join(' · ') || d.who)}</small>
          <small>${d.pr ? T('Precio aprox.') + ' ' + d.pr.toFixed(0) + ' $' : ''}${d.at ? ' · ' + esc(d.at) : ''}</small>
          ${p != null ? `<small>${T('Tienes el {0}% de las cartas', Math.round(p * 100))}</small><div class="mz-bar"><i style="width:${p * 100}%"></i></div>` : ''}</span></button>`; }).join('')}</div>`);
    const $$ = id => document.getElementById(id);
    $$('mzsq').oninput = e => { state.sq = e.target.value; clearTimeout(draw.t); draw.t = setTimeout(() => { draw(); const f = $$('mzsq'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }, 250); };
    $$('mzsf').onchange = e => { state.sf = e.target.value; draw(); };
    $$('mzso').onchange = e => { state.sort = e.target.value; draw(); };
    out.querySelectorAll('.mz-deck').forEach(b => b.onclick = () => openDeck(all.find(d => String(d.id) === b.dataset.id), col, page));
  };
  draw();
}

async function openDeck(d, col, page){
  page(`<p class="note">${T('Cargando el mazo…')}</p>`);
  await loadInfo([...d.m, ...d.e, ...d.s]);
  const own = id => col?.own[id]?.qty ?? col?.own[info[id]?.id]?.qty ?? 0;
  const group = arr => { const g = {}; for (const id of arr) g[id] = (g[id] || 0) + 1; return Object.entries(g).map(([id, n]) => [Number(id), n]); };
  let missN = 0, missE = 0;
  const sec = (t, arr) => { const g = group(arr);
    return `<div class="mz-sec"><span>${t}</span><span>${arr.length}</span></div><div class="mz-list mz-dgrid">` + g.sort((a, b) => KORD[kindOfCard(info[a[0]])] - KORD[kindOfCard(info[b[0]])] || (info[a[0]]?.name || '').localeCompare(info[b[0]]?.name || '')).map(([id, n]) => {
      const o = col ? own(id) : null, falta = o == null ? 0 : Math.max(0, n - o), c = info[id];
      const pe = Number(c?.card_prices?.[0]?.cardmarket_price) || 0;
      if (falta) { missN += falta; missE += falta * pe; }
      return `<div class="mz-row${falta ? ' miss' : ''}"><img src="${img(id)}" alt="" loading="lazy"><span class="nm">${esc(c?.name || '#' + id)}<small>${T(KIND[kindOfCard(c)])}${o != null ? ' · ' + (falta ? T('te faltan {0}', falta) : T('la tienes')) : ''}${pe ? ' · ' + T('desde') + ' ' + fmtE(pe) : ''}${banTxt(c) ? ' · ' + T(banTxt(c)) : ''}</small></span><span class="ct">${n}×</span></div>`; }).join('') + '</div>';
  };
  const body = sec('Main Deck', d.m) + sec('Extra Deck', d.e) + (d.s.length ? sec('Side Deck', d.s) : '');
  page(`<button class="link" id="mzback">← ${T('Volver a los mazos')}</button>
    <h3 style="margin:8px 0 2px">${esc(d.n)}</h3>
    <p class="note">${esc([d.pl, d.t, d.who, d.pp ? T('{0} jugadores', d.pp) : ''].filter(Boolean).join(' · '))}</p>
    ${col ? (missN ? `<div class="mz-warn">🛒 ${T('Te faltan {0} cartas', missN)}${missE ? ' · ' + T('unos {0} en Cardmarket (la edición más barata)', fmtE(missE)) : ''}</div>` : `<div class="mz-ok">✅ ${T('¡Tienes todas las cartas de este mazo!')}</div>`) : ''}
    <div class="mz-btns"><button class="gbtn" id="mzcopy">📥 ${T('Copiar a mis mazos')}</button>
      <a class="gbtn soft" href="https://ygoprodeck.com/deck/${encodeURIComponent(d.u)}" target="_blank" rel="noopener">YGOPRODeck ↗</a></div>
    <div class="mz-box">${body}</div>`);
  document.getElementById('mzback').onclick = () => showDecks('search');
  document.getElementById('mzcopy').onclick = () => {
    const x = newDeck(d.n); x.from = [d.n, d.pl, d.t].filter(Boolean).join(' · ');
    for (const [k, arr] of [['main', d.m], ['extra', d.e], ['side', d.s]]) for (const id of arr) x[k][id] = (x[k][id] || 0) + 1;
    saveDecks([x, ...decks()]); state.deck = x; showDecks('build');
  };
}
})();
