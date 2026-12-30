/* Sincronização: login Google + Firestore. Os dados sobem cifrados com a senha do app. */
const FB = { apiKey: 'AIzaSyDIO55YRJNBz5513cVov6cXyLOM5uiB8cE', authDomain: 'meu-treino-6b5ee.firebaseapp.com', projectId: 'meu-treino-6b5ee', storageBucket: 'meu-treino-6b5ee.firebasestorage.app', messagingSenderId: '658784412242', appId: '1:658784412242:web:2c5631e66b817dbf3d358b' };
const BASE = KEY + '_base';
let fbApp = null, user = null, nuvemMsg = '', timer = null, unsub = null, lastT = 0, chain = Promise.resolve(), asking = false;

const passar = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const lacre = async o => {
  const k = key, s = salt, iv = crypto.getRandomValues(new Uint8Array(12));
  const z = await passar(new TextEncoder().encode(JSON.stringify(o)), new CompressionStream('gzip'));
  const d = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, z));
  return { enc: 1, z: 1, salt: b64(s), iv: b64(iv), data: b64(d) };
};
const abre = async (o, k) => {
  let d = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, k, unb64(o.data)));
  if (o.z) d = await passar(d, new DecompressionStream('gzip'));
  return JSON.parse(new TextDecoder().decode(d));
};
const OLD = KEY + '_antiga';
async function oldRead() { try { return await abre(JSON.parse(localStorage.getItem(OLD)), key); } catch (e) { return null; } }
async function oldWrite(o) { localStorage.setItem(OLD, JSON.stringify(await lacre(o))); }
/* janela aberta ou campo em uso: não troca os dados por baixo de quem está digitando */
const busy = () => $('#dlg').open || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
async function baseRead() {
  try { const o = JSON.parse(localStorage.getItem(BASE)); return o && (!user || o.uid === user.uid) ? { uid: o.uid, gen: o.gen, db: await abre(o, key) } : null; } catch (e) { return null; }
}
async function baseWrite(b) { try { localStorage.setItem(BASE, JSON.stringify({ uid: b.uid, gen: b.gen, ...await lacre(b.db) })); } catch (e) { } }
const cloudOn = () => !!user;
const cloudShort = () => user ? ' · ' + (nuvemMsg || 'sincronizando…') : '';
/* ajuda quando a conta Google não aparece (comum em app instalado pelo Samsung Internet) */
function ajudaLogin(){return /Android/.test(navigator.userAgent)?'<details style="margin-top:10px;font-size:14px;text-align:left"><summary>Sua conta Google não aparece?</summary><p>1. Abra o Chrome, entre em gmail.com e ative a sua conta do celular.</p><p>2. Abra este app no Chrome e toque em Entrar com Google.</p><p>3. Se funcionar, instale o app pelo Chrome.</p><p><a style="color:inherit;text-decoration:underline" href="intent://'+location.host+location.pathname+'#Intent;scheme=https;package=com.android.chrome;end">Abrir no Chrome</a></p></details>':''}
function cloudBox() {
  return box('<h2>Conta Google</h2>' + (user
    ? `<div class="small">${esc(user.email || '')}<br>${esc(nuvemMsg || 'Sincronizando…')}</div>` + btn('Sincronizar agora', () => schedule(0), 'add') + btn('Sair da conta', () => { if (sure('Sair? Os dados continuam neste aparelho.')) fbApp.auth().signOut(); }, 'add')
    : `<div class="small">Para usar no celular e no PC ao mesmo tempo. Use a mesma senha do app nos dois.${nuvemMsg ? '<br>' + esc(nuvemMsg) : ''}</div>` + btn('Entrar com Google', entrar, 'pri') + ajudaLogin()));
}
function redraw() { if (!locked && !$('#dlg').open && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) render(); }
function entrar() {
  if (!fbApp) { load(); return alert('Sem conexão com o login. Verifique a internet e tente de novo.'); }
  picking = Date.now();
  fbApp.auth().signInWithPopup((()=>{const g=new firebase.auth.GoogleAuthProvider();g.setCustomParameters({prompt:'select_account'});return g})()).catch(e => { if (!/popup-closed|cancelled-popup/.test(e.code || '')) alert(e.code === 'auth/popup-blocked' ? 'O navegador bloqueou a janela de login. Libere os pop-ups deste site.' : 'Não foi possível entrar (' + (e.code || e.message) + ').'); });
}
const schedule = ms => { clearTimeout(timer); if (user && !locked) timer = setTimeout(() => chain = chain.then(sync), ms); };
const ref = () => fbApp.firestore().collection('usuarios').doc(user.uid).collection('partes').doc('financeiro');
const semPrefs = d => ({ ...d, prefs: {} });
/* compara conteúdo sem ligar para a ordem, senão dois aparelhos ficam regravando um ao outro */
const canon = v => Array.isArray(v) ? (v.every(x => x && x.id) ? [...v].sort((x, y) => x.id.localeCompare(y.id)) : v).map(canon)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
const igual = (x, y) => JSON.stringify(canon(x)) === JSON.stringify(canon(y));

/* adotar a senha de outra conta abriria o saldo: só com o dono confirmando (aparelho vazio não tem o que proteger) */
const temDados = () => !igual(semPrefs(db), semPrefs(blank()));
const pedeAtual = () => temDados() && !bio();
async function donoConfirma() {
  if (!temDados()) return true;
  if (bio()) return confirmaDigital();
  return $('#c9')?.value === secret;
}
/* a nuvem foi gravada com outra senha (ou com o "tempero" de outro aparelho) */
async function adopt(remote) {
  const s = unb64(remote.salt);
  const tentar = async pass => { const k = await makeKey(pass, s); const data = await abre(remote, k); if (locked || pass !== secret && !await donoConfirma() || locked) throw new Error('nao-confirmado'); const base = await baseRead(); key = k; salt = s; if (pass !== secret) localStorage.removeItem(BIO); secret = pass; if (base) await baseWrite(base); await save(); return data; };
  try { return await tentar(secret); } catch (e) { }
  if (asking || $('#dlg').open) return null;
  asking = true;
  const d = $('#dlg');
  d.innerHTML = `<form><h2 style="margin-top:0">Senha do outro aparelho</h2><p class="small">Os dados na sua conta estão protegidos com outra senha. Digite a senha usada no outro aparelho. Ela passa a valer também neste.</p><input id="c0" type="password" aria-label="Senha do outro aparelho" autocomplete="off" required>${pedeAtual() ? '<label for="c9">Senha atual deste aparelho (protege o saldo)</label><input id="c9" type="password" autocomplete="off" required>' : ''}<button class="pri">Confirmar</button><div class="acts"><button type="button" id="no">Agora não</button></div><button type="button" class="link" id="wipe">Esqueci essa senha</button></form>`;
  d.querySelector('#no').onclick = () => { d.close(); nuvemMsg = 'Falta a senha do outro aparelho'; redraw(); };
  d.querySelector('#wipe').onclick = async () => {
    if (!db.cards.length && !db.expenses.length) return alert('Este aparelho está vazio. Importe um backup antes, para não perder os dados da nuvem.');
    if (!confirm('Apagar a cópia da nuvem e enviar os dados DESTE aparelho no lugar? O que só existir na nuvem será perdido.')) return;
    try { await ref().delete(); } catch (x) { return alert('Sem conexão. Tente de novo.'); }
    localStorage.removeItem(BASE); asking = false; d.close(); schedule(0);
  };
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    try { await tentar(d.querySelector('#c0').value); } catch (x) { return alert(x.message === 'nao-confirmado' ? 'Não confirmado. Os dados deste aparelho não mudaram.' : 'Senha incorreta.'); }
    asking = false; d.close(); schedule(0);
  };
  d.addEventListener('close', () => { asking = false; }, { once: true });
  d.showModal();
  return null;
}
async function sync() {
  if (!user || locked || !key) return;
  if (busy()) return schedule(3000);
  const u = user;
  try {
    const snap = await ref().get({ source: 'server' });
    if (locked || user !== u) return;
    const remote = snap.exists ? snap.data() : null;
    let theirs = null, rekey = false;
    if (remote) {
      const antiga = remote.salt !== b64(salt) && await oldRead();
      if (antiga && antiga.salt === remote.salt) { theirs = await abre(remote, await makeKey(antiga.pass, unb64(antiga.salt))).catch(() => null); rekey = !!theirs; }
      if (!theirs) theirs = remote.salt === b64(salt) ? await abre(remote, key).catch(() => adopt(remote)) : await adopt(remote);
      if (!theirs) return;
    }
    if (locked) return;
    let base = await baseRead();
    const other = JSON.parse(localStorage.getItem(BASE) || 'null');
    if (!base && other && other.uid !== u.uid && theirs && !confirm('Esta é outra conta Google. Juntar os dados deste aparelho com os dela?')) return fbApp.auth().signOut();
    const gen = remote ? remote.gen : uid();
    if (base && base.gen !== gen) base = null;
    const before = JSON.stringify(db);
    const merged = theirs ? merge3(base && base.db, JSON.parse(before), theirs) : JSON.parse(before);
    if (!theirs || rekey || !igual(semPrefs(merged), semPrefs(Object.assign(blank(), theirs)))) {
      const blob = { ...await lacre(semPrefs(merged)), t: Date.now(), gen };
      await fbApp.firestore().runTransaction(async tx => {
        const cur = await tx.get(ref());
        if ((cur.exists ? cur.data().t : 0) !== (remote ? remote.t : 0)) throw new Error('mudou');
        tx.set(ref(), blob);
      });
      lastT = blob.t;
    } else lastT = remote.t;
    if (locked) return;
    localStorage.removeItem(OLD);
    if (JSON.stringify(db) !== before || busy()) return schedule(1500);
    await baseWrite({ uid: u.uid, gen, db: semPrefs(merged) });
    const changed = !igual(merged, JSON.parse(before));
    if (changed) { db = merged; applyDue(db); await save(); }
    nuvemMsg = 'salvo na nuvem às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    redraw();
  } catch (e) {
    if (e.message === 'mudou') return schedule(1000);
    console.warn(e);
    nuvemMsg = e.code === 'permission-denied' ? 'a nuvem recusou o acesso' : 'sem conexão, envia depois';
    redraw();
  }
}
function listen() {
  unsub?.(); unsub = null;
  if (user && !locked) unsub = ref().onSnapshot(d => { if (d.exists && d.data().t !== lastT && !d.metadata?.hasPendingWrites) schedule(500); }, () => { });
}
window.onSaved = () => schedule(2500);
window.onOpen = () => { if (user) { if (!unsub) listen(); schedule(300); } };
window.onLock = () => { clearTimeout(timer); unsub?.(); unsub = null; nuvemMsg = ''; };

const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(); }; document.head.appendChild(s); });
let loading = false;
async function load() {
  if (fbApp || loading || !location.protocol.startsWith('http')) return;
  loading = true;
  try {
    if (!window.firebase) for (const m of ['app', 'auth', 'firestore']) await script(`https://www.gstatic.com/firebasejs/13.5.1/firebase-${m}-compat.js`);
    fbApp = firebase.apps.find(a => a.name === 'financeiro') || firebase.initializeApp(FB, 'financeiro');
    fbApp.auth().onAuthStateChanged(x => { user = x; nuvemMsg = ''; if (x) { picking = 0; listen(); schedule(0); } else window.onLock(); redraw(); });
  } catch (e) { }
  loading = false;
}
addEventListener('online', () => { load(); schedule(500); });
load();
redraw();
