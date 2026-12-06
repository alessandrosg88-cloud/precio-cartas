/* Fondo de la página: cartas en movimiento (efecto cristal), negro o blanco.
   Botón 🃏 junto al botón de tema. La elección se guarda en localStorage ('pc_fondo'). */
(function () {
  'use strict';
  if (window.PC_BG) return;   // la copia invisible que actualiza precios no necesita fondo
  const KEY = 'pc_fondo';
  const ICON = { cards: '🃏', still: '🖼️', black: '⚫', white: '⚪' };
  const LABEL = { cards: 'Cartas en movimiento', still: 'Cartas quietas', black: 'Fondo negro', white: 'Fondo blanco' };

  // ---------- imágenes (más Yu-Gi-Oh! y Pokémon, sin pasarse)
  const ygo = [89631139, 46986414, 74677422, 70781052, 44508094, 23995346, 55144522, 33396948, 38033121,
    6983839, 83764718, 40044918, 25451383, 14558127, 97268402, 80280737, 1861629, 84013237]
    .map(i => `https://images.ygoprodeck.com/images/cards_small/${i}.jpg`); // miniaturas: el fondo las muestra a 143px
  const pkm = ['base1/4', 'base1/2', 'base1/10', 'base1/15', 'base1/16', 'base2/10', 'neo1/9', 'swsh7/215',
    'sv3pt5/199', 'swsh12pt5/160', 'sv4pt5/234', 'swsh8/271', 'sm12/241', 'xy12/108', 'base1/58', 'sv3pt5/151']
    .map(s => `https://images.pokemontcg.io/${s}.png`); // versión pequeña: las _hires pesan ~1 MB cada una
  const op = ['OP01/OP01-001', 'OP01/OP01-120', 'OP05/OP05-119', 'OP01/OP01-025', 'OP02/OP02-001', 'OP03/OP03-001',
    'OP04/OP04-083', 'OP05/OP05-060', 'OP06/OP06-118', 'OP07/OP07-051', 'OP02/OP02-013', 'OP01/OP01-060']
    .map(c => `https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/one-piece/${c}_EN.webp`);
  const dg = ['BT1-084', 'BT1-010', 'BT2-020', 'BT3-112', 'ST1-03', 'BT5-086', 'BT4-115', 'EX1-073']
    .map(c => `https://images.digimoncard.io/images/cards/${c}.jpg`);
  const db = ['FB01-003', 'FB01-010', 'FB01-031', 'FB01-060', 'FB01-120', 'FB01-139', 'FB02-005', 'FB02-031',
    'FB02-050', 'FB02-100', 'FB02-139', 'FB03-003', 'FB03-020', 'FB03-070', 'FB03-100', 'FB03-139']
    .map(c => `https://www.dbs-cardgame.com/fw/images/cards/card/en/${c}.webp`);
  const pools = [[ygo, .33], [pkm, .30], [op, .13], [dg, .12], [db, .12]];
  const pick = () => {
    let r = Math.random();
    for (const [a, w] of pools) if ((r -= w) < 0) return a[Math.floor(Math.random() * a.length)];
    return ygo[0];
  };

  // ---------- estilos
  const css = document.createElement('style');
  css.id = 'pcFondoStyle';
  css.textContent = `
/* Rendimiento: el oscurecido va en una capa fija (::after) en vez de filter, y cada fila es su propia capa de GPU */
#cardBg{position:fixed;inset:0;z-index:0;overflow:hidden;pointer-events:none;display:none;flex-direction:column;justify-content:space-between;transform:rotate(-6deg) scale(1.25);contain:strict}
#cardBg::after{content:"";position:absolute;inset:0;background:rgba(0,0,0,.6)}
html.bg-cards #cardBg{display:flex}
#cardBg .row{display:flex;width:max-content;animation:cardBgMove linear infinite;will-change:transform;backface-visibility:hidden}
#cardBg img{height:200px;width:143px;object-fit:cover;border-radius:6px;display:block}
@keyframes cardBgMove{from{transform:translateX(-50%)}to{transform:translateX(0)}}
@media (prefers-reduced-motion:reduce){#cardBg .row{animation:none}}
html.bg-still #cardBg .row{animation-play-state:paused;will-change:auto}
html.bg-cards .wrap{position:relative;z-index:1}
/* cuadros en modo cristal sobre el fondo de cartas.
   El desenfoque (backdrop-filter) se recalcula en cada fotograma mientras las cartas se mueven,
   así que solo lo llevan los pocos paneles grandes, con un radio menor. Los elementos que se
   repiten muchas veces (filas de la lista, resultados, botones rápidos, KPIs) usan un fondo
   semiopaco sin desenfoque: se ven casi igual y no cuestan nada. */
html.bg-cards .quick button,html.bg-cards .gxsec,html.bg-cards .hval,html.bg-cards .hsearch,html.bg-cards .kpi,html.bg-cards .list .item,html.bg-cards .result,html.bg-cards .prof,html.bg-cards .menu-list,html.bg-cards .help{background:linear-gradient(160deg,rgba(40,38,52,.82),rgba(22,20,30,.78))!important;border:1px solid rgba(255,255,255,.16)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 6px 18px rgba(0,0,0,.3)!important}
html.bg-cards .gxsec,html.bg-cards .hval,html.bg-cards .hsearch,html.bg-cards .prof,html.bg-cards .menu-list,html.bg-cards .help{background:linear-gradient(160deg,rgba(255,255,255,.12),rgba(255,255,255,.04))!important;-webkit-backdrop-filter:blur(10px) saturate(150%);backdrop-filter:blur(10px) saturate(150%)}
html.bg-cards .gxsec .list .item,html.bg-cards .gxsec .result{background:rgba(255,255,255,.06)!important}
html.bg-cards .gxsec .top5 button,html.bg-cards .gxsec .mis,html.bg-cards .gxsec .mrow{background:rgba(255,255,255,.06)!important;border-color:rgba(255,255,255,.12)!important}
html.bg-cards .quick button i{background:rgba(255,255,255,.1)!important}
/* las animaciones de entrada, al terminar, no deben quedarse aplicadas: si no, el cristal no difumina el fondo */
html.bg-cards #gx,html.bg-cards #gx > *,html.bg-cards #out,html.bg-cards #out > *{animation-fill-mode:backwards!important}
html.bg-cards nav.tabbar{background:rgba(17,16,22,.45)!important;backdrop-filter:blur(12px) saturate(1.4);-webkit-backdrop-filter:blur(12px) saturate(1.4);border-right:1px solid rgba(255,255,255,.08)!important}
html.bg-cards header.appbar{background:transparent!important}
html.bg-cards header.appbar::before{content:"";position:absolute;inset:0;z-index:-1;background:rgba(17,16,22,.35);backdrop-filter:blur(12px) saturate(1.4);-webkit-backdrop-filter:blur(12px) saturate(1.4)}
html.bg-cards .wrap h1,html.bg-cards .wrap h2,html.bg-cards .wrap h3,html.bg-cards .hgreet *{text-shadow:0 2px 12px rgba(0,0,0,.75)}
#bgPickWrap{position:relative;display:inline-block}
#bgPickMenu{position:absolute;right:0;top:calc(100% + 6px);display:none;flex-direction:column;gap:2px;padding:6px;min-width:190px;border-radius:14px;background:rgba(30,28,38,.8);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);border:1px solid rgba(255,255,255,.12);z-index:50;box-shadow:0 10px 30px rgba(0,0,0,.4)}
#bgPickMenu.open{display:flex}
#bgPickMenu button{all:unset;cursor:pointer;padding:8px 10px;border-radius:9px;color:#fff;font-size:14px}
#bgPickMenu button:hover{background:rgba(255,255,255,.1)}
#bgPickMenu button.on{background:rgba(140,120,255,.4)}
html[data-theme=light] #bgPickMenu{background:rgba(255,255,255,.9);border-color:rgba(0,0,0,.08)}
html[data-theme=light] #bgPickMenu button{color:#222}
html[data-theme=light] #bgPickMenu button:hover{background:rgba(0,0,0,.06)}`;
  document.head.appendChild(css);

  // ---------- fondo de cartas (se crea solo la primera vez que hace falta)
  let bg = null;
  function buildBg() {
    if (bg) return;
    bg = document.createElement('div');
    bg.id = 'cardBg';
    bg.setAttribute('aria-hidden', 'true');
    for (let r = 0; r < 5; r++) {
      const row = document.createElement('div');
      row.className = 'row';
      row.style.animationDuration = (70 + r * 12) + 's';
      const set = [];
      for (let i = 0; i < 16; i++) set.push(pick());
      [...set, ...set].forEach(u => {
        const im = document.createElement('img');
        im.loading = 'lazy'; im.decoding = 'async'; im.alt = '';
        im.onerror = () => { im.onerror = null; im.src = ygo[Math.floor(Math.random() * ygo.length)]; };
        im.src = u;
        row.appendChild(im);
      });
      bg.appendChild(row);
    }
    document.body.prepend(bg);
  }

  // ---------- tema: con cartas siempre oscuro para que se lea
  const root = document.documentElement;
  function forceTheme(t) {
    if (root.dataset.theme === t) return;
    if (typeof window.setTheme === 'function') window.setTheme(t);
    else root.dataset.theme = t;
  }
  new MutationObserver(() => {
    if (root.classList.contains('bg-cards') && root.dataset.theme !== 'dark') forceTheme('dark');
  }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  // ---------- botón
  let btn, menu;
  function apply(mode, save) {
    if (!ICON[mode]) mode = 'cards';
    const withCards = mode === 'cards' || mode === 'still';
    if (withCards) buildBg();
    root.classList.toggle('bg-cards', withCards);
    root.classList.toggle('bg-still', mode === 'still');
    forceTheme(mode === 'white' ? 'light' : 'dark');
    if (save) try { localStorage.setItem(KEY, mode); } catch (e) {}
    if (btn) {
      btn.textContent = ICON[mode];
      btn.title = 'Fondo: ' + LABEL[mode];
      menu.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === mode));
    }
  }

  function init() {
    const tb = document.getElementById('themeBtn');
    if (tb && !document.getElementById('bgPickWrap')) {
      const wrap = document.createElement('div');
      wrap.id = 'bgPickWrap';
      btn = document.createElement('button');
      btn.className = 'tbtn';
      btn.type = 'button';
      btn.setAttribute('aria-label', 'Fondo');
      btn.setAttribute('aria-haspopup', 'menu');
      menu = document.createElement('div');
      menu.id = 'bgPickMenu';
      menu.setAttribute('role', 'menu');
      menu.innerHTML = Object.keys(ICON)
        .map(m => `<button type="button" role="menuitem" data-m="${m}">${ICON[m]} ${LABEL[m]}</button>`).join('');
      btn.onclick = e => { e.stopPropagation(); menu.classList.toggle('open'); };
      menu.onclick = e => {
        const m = e.target.closest('button')?.dataset.m;
        if (m) { apply(m, true); menu.classList.remove('open'); }
      };
      document.addEventListener('click', () => menu.classList.remove('open'));
      wrap.append(btn, menu);
      tb.after(wrap);
    }
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch (e) {}
    apply(saved || 'cards', false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
