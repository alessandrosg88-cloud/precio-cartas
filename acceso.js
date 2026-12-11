// =====================================================================
//  ACCESO PRIVADO
//  La web queda cerrada: solo se ve después de entrar con uno de los emails
//  autorizados (PERMITIDOS) y su contraseña (Firebase Authentication).
//  Para dejar entrar a alguien más, añade su email a la lista PERMITIDOS.
//  Fondo de cartas que se mueven, cuadro de cristal (estilo iPhone) y botón
//  «Entrar con Google». Se carga en <head> con: <script src="acceso.js?v=4"></script>
//  (precio-telefono tiene su propia copia de este archivo).
// =====================================================================
(() => {
  const ADMIN = 'colezzionisaglimbenimedina@gmail.com';
  const PERMITIDOS = [ADMIN, 'giova9955@gmail.com', 'alessandrosg88@gmail.com'];
  const allowed = e => PERMITIDOS.includes(String(e || '').trim().toLowerCase());
  const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const CFG = {
    apiKey: 'AIzaSyBe6sgVxhXGKYilnV0Dghj8Z9wn6TSWobc',
    authDomain: 'precio-cartas.firebaseapp.com',
    projectId: 'precio-cartas',
    storageBucket: 'precio-cartas.firebasestorage.app',
    messagingSenderId: '729865479700',
    appId: '1:729865479700:web:f960c11e34422c9d7a2901',
  };

  // 1) Oculta la página desde el primer momento
  const root = document.documentElement;
  root.classList.add('locked');
  const st = document.createElement('style');
  st.textContent = `
    html.locked body > *:not(#accGate){display:none!important}
    html.locked body{overflow:hidden}
    #accGate{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;
      background:#0f172a;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:16px}
    html:not(.locked) #accGate{display:none}
    #accGate form{background:#fff;color:#0f172a;border-radius:16px;padding:28px 24px;width:100%;max-width:340px;
      box-shadow:0 20px 50px rgba(0,0,0,.4);display:flex;flex-direction:column;gap:12px}
    #accGate .accLogo{width:130px;height:130px;border-radius:50%;margin:0 auto}
    #accGate h2{margin:0 0 4px;font-size:22px;text-align:center}
    #accGate p{margin:0;font-size:14px;color:#475569;text-align:center}
    #accGate input{font:inherit;font-size:16px;padding:12px;border:1px solid #cbd5e1;border-radius:10px;width:100%;box-sizing:border-box}
    #accGate button{font:inherit;font-size:16px;font-weight:600;padding:12px;border:0;border-radius:10px;background:#2563eb;color:#fff;cursor:pointer}
    #accGate button:disabled{opacity:.6;cursor:default}
    #accGate .accMsg{min-height:18px;font-size:14px;color:#dc2626}
    #accGate .accMsg.ok{color:#475569}
    #accGate .accLink{background:none;color:#2563eb;font-weight:500;font-size:14px;padding:4px}
    /* fondo: filas de cartas que se mueven hacia la derecha */
    #accGate{overflow:hidden;background:#07070c}
    #accGate .accBg{position:absolute;inset:-35% -20%;display:flex;flex-direction:column;justify-content:center;gap:8px;
      transform:rotate(-10deg);pointer-events:none;z-index:0}
    #accGate .accRow{display:flex;gap:8px;width:max-content;animation:accRight var(--d,90s) linear infinite;will-change:transform}
    #accGate .accRow img{width:118px;aspect-ratio:63/88;object-fit:cover;border-radius:7px;display:block;flex:none;
      filter:brightness(.6) saturate(1.1);box-shadow:0 4px 12px rgba(0,0,0,.5)}
    @keyframes accRight{from{transform:translateX(-50%)}to{transform:translateX(0)}}
    @media (prefers-reduced-motion:reduce){#accGate .accRow{animation:none}}
    #accGate::before{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;
      background:radial-gradient(ellipse at center,rgba(7,7,12,.6) 0%,rgba(7,7,12,.15) 55%,rgba(7,7,12,.55) 100%)}
    /* cuadro de cristal, estilo iPhone */
    #accGate form{position:relative;z-index:2;color:#fff;border-radius:28px;
      background:linear-gradient(160deg,rgba(255,255,255,.22),rgba(255,255,255,.08));
      -webkit-backdrop-filter:blur(28px) saturate(180%);backdrop-filter:blur(28px) saturate(180%);
      border:1px solid rgba(255,255,255,.35);
      box-shadow:inset 0 1px 0 rgba(255,255,255,.45),inset 0 -1px 0 rgba(255,255,255,.08),0 25px 60px rgba(0,0,0,.55)}
    #accGate h2{color:#fff;text-shadow:0 2px 8px rgba(0,0,0,.6)}
    #accGate p,#accGate .accMsg.ok{color:rgba(255,255,255,.85)}
    #accGate .accMsg{color:#fca5a5}
    #accGate input{background:rgba(255,255,255,.14);color:#fff;border:1px solid rgba(255,255,255,.28);border-radius:14px;
      -webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
    #accGate input::placeholder{color:rgba(255,255,255,.7)}
    #accGate #accBtn{background:#0A84FF;border-radius:14px;box-shadow:0 6px 18px rgba(10,132,255,.45)}
    #accGate .accLink{color:#fff;opacity:.9}
    #accGate #accGoogle{display:flex;align-items:center;justify-content:center;gap:10px;border-radius:14px;
      border:1px solid rgba(255,255,255,.5);background:rgba(255,255,255,.92);color:#1f1f1f;font-size:15px}
    #accGate .accOr{text-align:center;color:rgba(255,255,255,.75);font-size:13px}`;
  document.head.appendChild(st);

  const $ = id => document.getElementById(id);

  // Cartas del fondo: Yu-Gi-Oh! y Pokémon algo más que el resto (3 de cada 12), y 2 de cada 12
  // de One Piece, Digimon y Dragon Ball. Fotos de las mismas webs que usa la página.
  const split = s => s.split(',');
  const tcg = id => `https://tcgplayer-cdn.tcgplayer.com/product/${id}_200w.jpg`;
  const POOL = {
    y: split('86066372,58921041,4280258,14558127,31833038,85289965,24224830,8267140,65681983,50588353,53129443,54693926,91800273,83326048,82385847,94145021,97268402,15693423,46772449,78661338,81439173,24299458,55063751,73642296,59438930,23656668,18144507,64697431,65741786,61740673,10045474,1845204,75452921,2857636,38342335,14532163,97631303,11074235,21887175,37520316,83764719,76375976,27204311,35261759,49238328')
      .map(id => `https://images.ygoprodeck.com/images/cards_small/${id}.jpg`),
    p: split('199,4,6,9,25,150,151,94,143,205,200,203,1,7,3,24,26,38,59,65,68,76,92,93,130,131,144,145,146,149,148,147,133,134,135,136,201,202,204,206,207,182,183,184,185')
      .map(n => `https://images.pokemontcg.io/sv3pt5/${n}.png`),
    o: split('632504,721093,657411,712117,619217,597065,584366,454666,610802,587962,692137,619218,657406,733596,646747,590988,646573,629758,509466,583773,596984,509465,646746,527019,629179,710741,668672,514195,561185,629189').map(tcg),
    d: split('BT13-020,BT8-112,BT13-112,BT3-091,BT2-032,BT15-101,BT17-078,BT20-060,BT3-112,BT16-102,BT15-038,EX1-048,EX1-007,EX7-059,BT7-056,BT20-020,BT23-102,BT20-101,EX6-029,EX10-010,BT17-077,BT17-038,EX13-060,BT24-034,BT25-092,BT22-084,BT19-074,EX7-030,EX10-060,EX12-047')
      .map(c => `https://images.digimoncard.io/images/cards/${c}.jpg`),
    b: split('620240,489357,620241,620238,620236,589467,619388,682126,498052,542111,620237,265514,557282,684065,672170,650955,513113,648098,167130,541038,626628,702602,660420,615446,684063,684067,672166,650953,711455,194484').map(tcg),
  };
  function bgHtml(){
    const pat = 'ypoydpbyopdb', ix = { y: 0, p: 0, o: 0, d: 0, b: 0 }, seq = [];
    for (let i = 0; i < 112; i++) { const k = pat[i % 12]; seq.push(POOL[k][ix[k]++ % POOL[k].length]); }
    let h = '';
    for (let r = 0; r < 7; r++) {
      const imgs = seq.slice(r * 16, r * 16 + 16).map(u => `<img src="${u}" alt="" decoding="async" onerror="this.remove()">`).join('');
      h += `<div class="accRow" style="--d:${70 + (r % 3) * 18}s">${imgs}${imgs}</div>`;
    }
    return `<div class="accBg" aria-hidden="true">${h}</div>`;
  }
  const G_ICON = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-5 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';

  function drawGate(){
    if ($('accGate')) return;
    document.body.insertAdjacentHTML('afterbegin', `<div id="accGate">${bgHtml()}<form id="accForm" autocomplete="on">
      <img class="accLogo" src="logo.jpg" alt="Colezzioni Saglimbeni Medina">
      <h2>🔒 Acceso privado</h2>
      <p>Solo pueden entrar los usuarios autorizados.</p>
      <button id="accGoogle" type="button">${G_ICON}Entrar con Google</button>
      <div class="accOr">o con tu email</div>
      <input id="accEmail" type="email" placeholder="Email" autocomplete="username" required>
      <input id="accPass" type="password" placeholder="Contraseña" autocomplete="current-password" required>
      <button id="accBtn" type="submit" disabled>Comprobando…</button>
      <button id="accNew" type="button" class="accLink">Crear mi cuenta</button>
      <button id="accForgot" type="button" class="accLink">¿Olvidaste la contraseña?</button>
      <div class="accMsg ok" id="accMsg"></div>
    </form></div>`);
  }
  const msg = (t, ok) => { const m = $('accMsg'); if (m) { m.textContent = t; m.className = 'accMsg' + (ok ? ' ok' : ''); } };
  const ready = () => { const b = $('accBtn'); if (b) { b.disabled = false; b.textContent = 'Entrar'; } };

  // 2) Espera a que la página (y su Firebase) se haya cargado y comprueba la sesión
  document.addEventListener('DOMContentLoaded', async () => {
    drawGate();
    try {
      const { initializeApp, getApps, getApp } = await import(FB + 'firebase-app.js');
      const { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut,
        GoogleAuthProvider, signInWithPopup } = await import(FB + 'firebase-auth.js');
      // usa la misma app de Firebase que la página (así la sesión es la misma)
      const app = getApps().length ? getApp() : initializeApp(CFG);
      const auth = getAuth(app);
      const isAdmin = u => !!u && allowed(u.email);

      onAuthStateChanged(auth, u => {
        if (isAdmin(u)) { root.classList.remove('locked'); return; }
        root.classList.add('locked');
        if (u) { signOut(auth); msg('Esta cuenta no tiene acceso.'); }
        ready();
      });

      $('accForm').addEventListener('submit', async e => {
        e.preventDefault();
        const email = $('accEmail').value.trim().toLowerCase();
        if (!allowed(email)) return msg('Email o contraseña incorrectos.');
        $('accBtn').disabled = true; msg('');
        try { await signInWithEmailAndPassword(auth, email, $('accPass').value); $('accPass').value = ''; }
        catch { msg('Email o contraseña incorrectos.'); }
        ready();
      });

      // entrar con Google: si la cuenta no está autorizada, onAuthStateChanged la saca y lo avisa
      $('accGoogle').addEventListener('click', async () => {
        msg('');
        try { await signInWithPopup(auth, new GoogleAuthProvider()); }
        catch (e) {
          if (e?.code === 'auth/popup-closed-by-user' || e?.code === 'auth/cancelled-popup-request') return;
          msg(e?.code === 'auth/account-exists-with-different-credential'
            ? 'Ese email ya tiene cuenta con contraseña: entra con email y contraseña.'
            : 'No se pudo entrar con Google. Inténtalo otra vez.');
        }
      });

      // crear la cuenta (solo con un email autorizado)
      $('accNew').addEventListener('click', async () => {
        const email = $('accEmail').value.trim().toLowerCase(), pass = $('accPass').value;
        if (!allowed(email)) return msg('Este email no está autorizado para entrar.');
        if (pass.length < 6) return msg('Escribe una contraseña de al menos 6 caracteres.');
        $('accBtn').disabled = true; msg('');
        try { await createUserWithEmailAndPassword(auth, email, pass); $('accPass').value = ''; }
        catch (e) { msg(e?.code === 'auth/email-already-in-use' ? 'Ese email ya tiene cuenta: pulsa «Entrar» (o «¿Olvidaste la contraseña?»).' : 'No se pudo crear la cuenta. Inténtalo otra vez.'); }
        ready();
      });

      // envía al email escrito (si está autorizado) un enlace para poner una contraseña nueva
      $('accForgot').addEventListener('click', async () => {
        const email = $('accEmail').value.trim().toLowerCase();
        if (!email) return msg('Escribe tu email y pulsa otra vez.');
        if (!allowed(email)) return msg('Este email no está autorizado para entrar.');
        try { await sendPasswordResetEmail(auth, email);
          msg('Te hemos enviado un email a ' + email + ' para poner la contraseña. Mira también en spam.', true); }
        catch { msg('No se pudo enviar el email. Inténtalo otra vez.'); }
      });
    } catch {
      msg('No se pudo conectar. Recarga la página.');
    }
  });
})();
