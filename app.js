/* Telas */
const KEY = 'meufinanceiro';
let db;
db = blank();
/* ---------- senha: os dados ficam cifrados no aparelho (AES-GCM, chave vinda da senha) ---------- */
let secret = null, key = null, salt = null, queue = Promise.resolve(), locked = true, seen = Date.now(), tries = 0, waitUntil = 0;
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const stored = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } };
async function makeKey(pass, s) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: s, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
function save() {
  if (!key) return queue;
  const k = key, s = salt, text = new TextEncoder().encode(JSON.stringify(db));
  queue = queue.then(async () => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, text));
    localStorage.setItem(KEY, JSON.stringify({ enc: 1, salt: b64(s), iv: b64(iv), data: b64(data) }));
    window.onSaved?.();
  }).catch(() => alert('Não consegui salvar neste navegador. Não use aba anônima.'));
  return queue;
}
async function setPassword(pass) { salt = crypto.getRandomValues(new Uint8Array(16)); key = await makeKey(pass, salt); secret = pass; }
async function openWith(pass) {
  const o = stored(), s = unb64(o.salt), k = await makeKey(pass, s);
  const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, k, unb64(o.data));
  db = Object.assign(blank(), JSON.parse(new TextDecoder().decode(text))); key = k; salt = s; secret = pass;
}
const hasPassword = () => !!(stored() || {}).enc;
/* ---------- digital: a senha fica cifrada com uma chave que só a digital libera (WebAuthn PRF) ---------- */
const BIO = KEY + '_digital';
const bio = () => { try { return JSON.parse(localStorage.getItem(BIO)); } catch (e) { return null; } };
async function prf(id, s) {
  const r = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: location.hostname, allowCredentials: [{ type: 'public-key', id }], userVerification: 'required', extensions: { prf: { eval: { first: s } } } } });
  const out = r.getClientExtensionResults().prf?.results?.first;
  if (!out) throw new Error('sem prf');
  return crypto.subtle.importKey('raw', out, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function bioCreate(pass) {
  const s = crypto.getRandomValues(new Uint8Array(32));
  const c = await navigator.credentials.create({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: 'Saldo', id: location.hostname }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Saldo', displayName: 'Saldo' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' }, extensions: { prf: {} } } });
  if (!c.getClientExtensionResults().prf?.enabled) throw new Error('sem prf');
  const id = new Uint8Array(c.rawId), k = await prf(id, s), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(pass)));
  localStorage.setItem(BIO, JSON.stringify({ id: b64(id), s: b64(s), iv: b64(iv), data: b64(data) }));
}
async function bioPassword() {
  const o = bio(), k = await prf(unb64(o.id), unb64(o.s));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, k, unb64(o.data)));
}
let enableBio = () => {
  const d = $('#dlg');
  d.innerHTML = `<form><h2 style="margin-top:0">Ativar digital</h2><p class="small">Quem souber o PIN ou o desenho da tela do celular, ou tiver a digital cadastrada nele, também consegue entrar.</p><label for="c0">Sua senha do app</label><input id="c0" type="password" autocomplete="off" required><button class="pri">Ativar</button><div class="acts"><button type="button" id="no">Cancelar</button></div></form>`;
  d.querySelector('#no').onclick = () => d.close();
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const pass = d.querySelector('#c0').value;
    try { await queue; const o = stored(); await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, await makeKey(pass, unb64(o.salt)), unb64(o.data)); }
    catch (x) { return alert('Senha incorreta.'); }
    picking = Date.now();
    try { await bioCreate(pass); picking = 0; } catch (x) { picking = 0; return alert('Não deu para ativar a digital neste navegador ou aparelho. A senha continua funcionando.'); }
    d.close(); render(); toast('Digital ativada');
  };
  d.showModal();
};
/* oferece a digital logo depois de entrar com a senha */
async function offerBio() {
  const no = BIO + '_nao';
  if (bio() || localStorage.getItem(no) || location.protocol !== 'https:') return;
  const has = await window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.().catch(() => false);
  const d = $('#dlg'); if (!has || locked) return;
  if (d.open) return d.addEventListener('close', () => offerBio(), { once: true });
  d.innerHTML = '<h2 style="margin-top:0">Entrar com a digital?</h2><p class="small">Na próxima vez, é só tocar o dedo. Quem souber o PIN ou o desenho da tela do celular também consegue entrar.</p><button type="button" class="pri" id="yes">Ativar digital</button><div class="acts"><button type="button" id="no">Agora não</button></div>';
  d.querySelector('#no').onclick = () => { localStorage.setItem(no, '1'); d.close(); };
  d.querySelector('#yes').onclick = async () => {
    d.close(); picking = Date.now();
    try { await bioCreate(secret); picking = 0; render(); toast('Digital ativada'); }
    catch (x) { picking = 0; alert('Não deu para ativar a digital neste navegador ou aparelho. A senha continua funcionando.'); }
  };
  d.showModal();
}
function lockScreen() {
  aberto = false; locked = true; window.onLock?.(); secret = null; key = null; db = blank(); shown = []; q = ''; exp = newExp(); inc = newInc(); tab = 'inicio';
  const d = $('#dlg'); if (d.open) d.close(); d.innerHTML = '';
  $('#toast')?.remove(); anterior = '';
  $('#app').innerHTML = ''; $('#nav').innerHTML = '';
  const novo = !hasPassword(), el = $('#lock');
  el.hidden = false;
  const field = (id, t) => `<label for="${id}">${t}</label><input id="${id}" type="password" autocomplete="off" required>`;
  el.innerHTML = `<form><div class="logo">${svg('cadeado')}</div><h1>Saldo</h1>
    <p>${novo ? 'Crie uma senha com 6 caracteres ou mais. Ela protege seus dados neste aparelho.' : 'Digite sua senha para entrar.'}</p>
    ${!novo && bio() ? `<button type="button" class="pri" id="dig">Entrar com digital</button>` : ''}
    ${field('p1', 'Senha')}${novo ? field('p2', 'Repita a senha') : ''}
    <p id="err" role="alert"></p><button class="pri">${novo ? 'Criar senha e entrar' : 'Entrar'}</button>
    ${novo ? '<p class="note">Anote a senha. Sem ela, só dá para recuperar os dados por um backup.</p>' : '<button type="button" class="link" id="forgot">Esqueci a senha</button>'}</form>`;
  const err = t => el.querySelector('#err').textContent = t;
  el.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const pass = el.querySelector('#p1').value, b = el.querySelector('.pri');
    if (novo && pass.length < 6) return err('Use 6 caracteres ou mais.');
    if (novo && pass !== el.querySelector('#p2').value) return err('As duas senhas estão diferentes.');
    if (Date.now() < waitUntil) return err(`Muitas tentativas. Espere ${Math.ceil((waitUntil - Date.now()) / 1000)} segundos.`);
    b.disabled = true; err('');
    try {
      if (novo) { const old = stored(); db = Object.assign(blank(), old || {}); await setPassword(pass); await save(); }
      else await openWith(pass);
    } catch (x) {
      b.disabled = false;
      if (++tries >= 5) waitUntil = Date.now() + 30000 * (tries - 4);
      return err(window.crypto && crypto.subtle ? 'Senha incorreta.' : 'Este navegador não permite proteger com senha. Abra pelo endereço do app.');
    }
    tries = 0; locked = false; seen = Date.now(); el.hidden = true; el.innerHTML = ''; boot(); offerBio();
  };
  const g = el.querySelector('#dig');
  if (g) g.onclick = async () => {
    err('');
    try { await openWith(await bioPassword()); } catch (x) { return err('Não consegui ler a digital. Use a senha.'); }
    tries = 0; locked = false; seen = Date.now(); el.hidden = true; el.innerHTML = ''; boot();
  };
  const f = el.querySelector('#forgot');
  if (f) f.onclick = () => { if (confirm('Sem a senha não dá para ler os dados. Apagar TUDO deste aparelho para criar outra senha? Depois você importa um backup.')) { localStorage.removeItem(KEY); localStorage.removeItem(BIO); localStorage.removeItem(KEY + '_base'); localStorage.removeItem(KEY + '_antiga'); lockScreen(); } };
}
function changePassword() {
  const d = $('#dlg');
  d.innerHTML = `<form><h2 style="margin-top:0">Trocar senha</h2>${[['c0', 'Senha atual'], ['c1', 'Nova senha (6 ou mais)'], ['c2', 'Repita a nova']].map(([i, t]) => `<label for="${i}">${t}</label><input id="${i}" type="password" autocomplete="off" required>`).join('')}<button class="pri">Salvar</button><div class="acts"><button type="button" id="no">Cancelar</button></div></form>`;
  d.querySelector('#no').onclick = () => d.close();
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const [a, n, r] = ['c0', 'c1', 'c2'].map(i => d.querySelector('#' + i).value);
    if (!need(n.length >= 6 && n === r, 'A nova senha precisa ter 6 ou mais e ser igual nos dois campos.')) return;
    let o0; try { await queue; const o = stored(); o0 = o.salt; const k = await makeKey(a, unb64(o.salt)); await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, k, unb64(o.data)); }
    catch (x) { return alert('Senha atual incorreta.'); }
    if (bio() && !await confirmaDigital()) return;
    const base = await window.baseRead?.(), antiga = await window.oldRead?.() || { pass: a, salt: o0 }; await setPassword(n); await save(); if (base) await window.baseWrite?.(base); await window.oldWrite?.(antiga); localStorage.removeItem(BIO); d.close(); toast('Senha trocada. Ative a digital de novo.');
  };
  d.showModal();
}
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brlRaw = v => (v / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = v => db.prefs.hide ? 'R$ ••••' : brlRaw(v);
/* ---------- saldo total: sempre fechado; abre só com a digital (ou a senha, onde não há digital) ---------- */
let aberto = false;
const tot = v => aberto ? brlRaw(v) : 'R$ ••••';
const totN = (v, f) => aberto ? f(v) : '••';
function fecharSaldo() {
  aberto = false; if (locked) return;
  const d = $('#dlg'); if (d.open) d.close(); // janela aberta não pode deixar o saldo na tela atrás
  render();
}
/* tirar a digital também pede a digital, senão a senha contornaria o saldo fechado */
async function confirmaDigital() {
  picking = Date.now();
  try { await bioPassword(); picking = 0; return !locked; } catch (x) { picking = 0; alert('Digital não confirmada.'); return false; }
}
async function abrirSaldo() {
  if (aberto) return fecharSaldo();
  if (bio()) {
    picking = Date.now();
    try { await bioPassword(); } catch (x) { picking = 0; return toast('Digital não confirmada. O saldo continua fechado.'); }
    picking = 0; if (locked) return;
    aberto = true; return render();
  }
  const d = $('#dlg');
  d.innerHTML = `<form><h2 style="margin-top:0">Ver o saldo</h2><p class="small">A digital ainda não está ativada neste aparelho. Confirme com a senha do app e ative a digital em Ajustes.</p><label for="vs">Senha do app</label><input id="vs" type="password" autocomplete="off" required><button class="pri">Ver saldo</button><div class="acts"><button type="button" id="no">Cancelar</button></div></form>`;
  d.querySelector('#no').onclick = () => d.close();
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const pass = d.querySelector('#vs').value;
    try { await queue; const o = stored(); await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, await makeKey(pass, unb64(o.salt)), unb64(o.data)); }
    catch (x) { return alert('Senha incorreta.'); }
    d.close(); if (locked) return; aberto = true; render();
  };
  d.showModal();
}
const botaoSaldo = (cls = 'add') => btn(svg('cadeado') + `<span>${aberto ? 'Fechar saldo' : bio() ? 'Ver saldo com a digital' : 'Ver saldo'}</span>`, abrirSaldo, 'versaldo ' + cls);
document.addEventListener('visibilitychange', () => { if (document.hidden && aberto) fecharSaldo(); });
const money = v => (v / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
/* calculadora dos campos de valor: aceita 1.200 + 350,50 - 80 x 2 */
const numero = t => Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t);
const cents = s => {
  const t = String(s).replace(/\u2212/g, '-').replace(/[xX\u00d7]/g, '*').replace(/\u00f7/g, '/').replace(/[^\d,.+*/-]/g, '').replace(/[+*/-]+$/, '');
  const p = t.match(/\d[\d.,]*|[+*/-]/g) || [];
  let total = 0, termo = 0, sinal = 1, op = '', neg = 1;
  for (const x of p) {
    if (/\d/.test(x)) { const v = numero(x) * neg; neg = 1; termo = op === '*' ? termo * v : op === '/' ? termo / v : v; op = ''; }
    else if (op || (!total && !termo && sinal === 1 && x === '-' && p[0] === x)) { if (x === '-') neg = -neg; }
    else if (x === '+' || x === '-') { total += sinal * termo; termo = 0; sinal = x === '-' ? -1 : 1; }
    else op = x;
  }
  const r = total + sinal * termo;
  return Number.isFinite(r) ? Math.round(r * 100) : 0;
};
const br = d => d.split('-').reverse().join('/');
const dm = d => br(d).slice(0, 5);
const MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const mesNome = ym => MES[+ym.slice(5) - 1] + ' ' + ym.slice(0, 4);
const COLORS = { Amarelo: ['#9fe870', '#0b2b16', 'Lima'], Creme: ['#e3f6d8', '#0b2b16', 'Menta'], Escuro: ['#0b2b16', '#ffffff', 'Escuro'], Verde: ['#0f6b35', '#ffffff', 'Verde'] };
const icon = c => `<span class="ic" style="background:${(COLORS[c.color] || COLORS.Escuro)[0]};color:${(COLORS[c.color] || COLORS.Escuro)[1]}">${esc(c.ic || c.name.slice(0, 2).toUpperCase())}</span>`;
const by = (list, id) => list.find(x => x.id === id);
const nameOf = (list, id) => (by(list, id) || {}).name || '—';
const opts = list => list.filter(x => !x.off).map(x => [x.id, x.name]);
const row = (a, b) => `<div class="row"><span>${a}</span><span>${b}</span></div>`;
const box = h => `<div class="box">${h}</div>`;

let tab = 'inicio', sub = '', q = '', ftype = '', fcat = '', fonde = '', calDay = '', month = today().slice(0, 7), year = +today().slice(0, 4), snapDate = today(), unmarked = {};
let exp = newExp(), inc = newInc();
function newExp() { return { value: '', date: today(), desc: '', cat: 'Geral', method: 'Crédito', cardId: '', accountId: '', n: 1, personId: '' }; }
function newInc() { return { value: '', date: today(), desc: '', accountId: '' }; }

/* ações registradas a cada desenho */
let acts = [];
const on = fn => { acts.push(fn); return `data-a="${acts.length - 1}"`; };
const btn = (t, fn, cls = '') => `<button type="button" class="${cls}" ${on(fn)}>${t}</button>`;
const chips = (list, sel, fn) => `<div class="chips">${list.map(([v, t]) => btn(esc(t), () => { fn(v); render(); }, v === sel ? 'on' : '')).join('')}</div>`;
document.addEventListener('click', e => { const b = e.target.closest('button[data-a]'); if (b) acts[b.dataset.a](b); });
/* desfazer: guarda como os dados estavam no último desenho da tela */
let anterior = '';
const foto = () => JSON.stringify({ ...db, prefs: 0 });
const commit = () => {
  const antes = anterior; save(); render();
  const depois = foto();
  if (antes && antes !== depois) toast('Salvo', () => {
    if (locked || foto() !== depois) return alert('Já houve outra mudança; não dá mais para desfazer esta.');
    db = Object.assign(blank(), JSON.parse(antes), { prefs: db.prefs }); anterior = ''; save(); render(); toast('Desfeito');
  });
};

/* formulário genérico (criar, editar, remover) */
function form(title, fields, onSave, onRemove, extra) {
  const d = $('#dlg');
  d.innerHTML = `<form method="dialog"><h2 style="margin-top:0">${esc(title)}</h2>${fields.map(f => {
    if (f.type === 'select') return `<label for="f_${f.k}">${f.label}</label><select id="f_${f.k}">${f.options.map(([v, t]) => `<option value="${esc(v)}" ${v === f.value ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    if (f.type === 'checkbox') return `<label class="row"><input type="checkbox" id="f_${f.k}" ${f.value ? 'checked' : ''}><span>${f.label}</span></label>`;
    const type = f.type === 'money' ? 'text" inputmode="decimal' : f.type || 'text';
    return `<label for="f_${f.k}">${f.label}</label><input id="f_${f.k}" type="${type}" value="${esc(f.type === 'money' ? (f.value ? money(f.value) : '') : f.value ?? '')}">`;
  }).join('')}<button class="pri" id="ok">Salvar</button>
  <div class="acts">${extra ? `<button type="button" id="ex">${extra[0]}</button>` : ''}${onRemove ? '<button type="button" id="rm">Remover</button>' : ''}<button type="button" id="no">Cancelar</button></div></form>`;
  d.querySelector('#no').onclick = () => d.close();
  if (extra) d.querySelector('#ex').onclick = () => { d.close(); extra[1](); };
  if (onRemove) d.querySelector('#rm').onclick = () => { if (onRemove() !== false) { d.close(); commit(); } };
  d.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const o = {};
    fields.forEach(f => { const el = d.querySelector('#f_' + f.k); o[f.k] = f.type === 'checkbox' ? el.checked : f.type === 'money' ? cents(el.value) : f.type === 'number' ? Number(el.value) : el.value.trim(); });
    if (onSave(o) !== false) { d.close(); commit(); }
  };
  d.showModal();
}
const need = (cond, msg) => { if (!cond) alert(msg); return !!cond; };
const sure = msg => confirm(msg);
const day = n => Number.isInteger(n) && n >= 1 && n <= 31;

/* ---------- Lançar despesa ---------- */
/* próximo melhor dia (hoje conta) de um cartão que usa "dias antes do vencimento" */
function bestDate(c) {
  // a fatura fechou ontem (fechamento marcado nela): hoje é o melhor dia
  if (c.antes > 0 && Object.values(c.datas || {}).some(x => x.fechou && diffDays(x.fechou, today()) === 1)) return today();
  if (c.openDue && c.openClose && today() <= c.openClose) return c.openClose;
  let m = today().slice(0, 7);
  while (melhorDia(c, m) < today() || ((c.datas || {})[m] || {}).fechou) m = addM(m, 1); // fatura já fechada não conta
  return melhorDia(c, m);
}
function avisoMensalidade(card, data, n, primeira) {
  const l = parcelasComMensalidade(card, data, n, primeira);
  if (!l.length) return '';
  const desde = feeDesde(card), mes = `${MES[+desde.slice(5, 7) - 1].toLowerCase()}/${desde.slice(0, 4)}`;
  return `Atenção: ${n === 1 ? 'essa compra cai' : l.length === 1 ? `a parcela ${l[0].i}/${n} cai` : `${l.length} de ${n} parcelas (da ${l[0].i}ª em diante) caem`} a partir de ${mes}, quando o ${card.name} começa a cobrar mensalidade.`;
}
function parcHtml() {
  const card = by(db.cards, exp.cardId), total = cents(exp.value), n = Math.max(1, Math.min(48, Math.floor(+exp.n || 1)));
  if (!card) return '';
  let lim = '';
  if (card.limit) {
    const livre = card.limit - limitUsed(db, card.id, today()), resta = livre - total;
    lim = `<div class="best"><span>Disponível no <b>${esc(card.name)}</b>: ${brl(livre)}${total > 0 ? resta < 0 ? `. Essa compra passa ${brl(-resta)} do limite.` : `. Depois da compra: <b>${brl(resta)}</b>.` : ''}</span></div>`;
  }
  const aviso = avisoMensalidade(card, exp.date, n);
  if (aviso) lim += `<div class="best" role="alert"><span>⚠️ <b>${esc(aviso)}</b></span></div>`;
  if (!(total > 0)) return lim;
  const first = invoiceDue(card, exp.date), o = taxas(), todos = compararCartoes(db, total, n, exp.date, o), meu = simular(card, total, n, exp.date, o), melhor = todos[0];
  if (melhor && melhor.c.id !== card.id && melhor.total > meu.total) lim += `<div class="best"><span>Contando cashback e rendimento, o <b>${esc(melhor.c.name)}</b> deixa ${brl(melhor.total - meu.total)} a mais.</span></div>`;
  lim += box(row('Rendimento líquido até quitar', `<b class="pos">${brl(meu.liquido)}</b>`) + (meu.cb ? row('Cashback (desconto nas próximas faturas)', `<b class="pos">${brl(meu.cb)}</b>`) : '') + row('Sobra para você', `<b class="pos">${brl(meu.total)}</b>`) + row('Último pagamento', `${br(meu.ultimo)} (${MES[+meu.ultimo.slice(5, 7) - 1]})`));
  return lim + box(split(total, n).map((v, i) => row(`${i + 1}/${n} · fatura ${br(faturaDe(card, first, i))}`, brl(v))).join(''));
}
function recentes() {
  const seen = new Set();
  return db.expenses.filter(e => !e.refund).sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0)).filter(e => { const k = (e.desc || '').trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; }).slice(0, 6);
}
function repetir(e) {
  exp = { ...newExp(), value: money(e.value), desc: e.desc, cat: db.cats.includes(e.cat) ? e.cat : 'Geral', method: e.method, cardId: e.cardId || '', accountId: e.accountId || '', n: e.n || 1, personId: e.personId || '' };
  render(); scrollTo(0, 0); toast('Confira e toque em Lançar');
}
function vLancar() {
  const ranked = exp.date ? bestCards(db, exp.date) : [];
  if (!ranked.some(r => r.c.id === exp.cardId)) exp.cardId = ranked.length ? ranked[0].c.id : '';
  const accs = opts(db.accounts);
  if (!accs.some(a => a[0] === exp.accountId)) exp.accountId = accs.length ? accs[0][0] : '';
  const card = by(db.cards, exp.cardId);
  const rec = recentes();
  let h = `<h1>Nova despesa</h1>${rec.length ? `<div class="repeat" aria-label="Repetir um recente">${rec.map(e => btn(`${esc(e.desc)}<small>${brl(e.value)}</small>`, () => repetir(e))).join('')}</div>` : ''}<div class="hero">
    <label for="v" style="margin-top:0">Valor (R$)</label><input id="v" inputmode="decimal" placeholder="0,00" value="${esc(exp.value)}" data-m="exp.value">
    <label for="dt">Dia</label><input id="dt" type="date" value="${exp.date}" data-m="exp.date" data-r></div>
    <label for="ds">Descrição</label><input id="ds" value="${esc(exp.desc)}" data-m="exp.desc">
    <label>Categoria</label>${chips(db.cats.map(c => [c, c]), exp.cat, v => exp.cat = v)}`;
  if (exp.cat === 'Por Fora') h += `<label>Quem vai te pagar?</label>${chips(opts(db.people), exp.personId, v => exp.personId = v)}<div class="small">Dividiu em dois cartões? Lance um de cada vez com a mesma descrição: a dívida aparece junta.</div>${btn('+ Nova pessoa', () => editPerson(), 'add')}`;
  h += `<label>Forma de pagamento</label>${chips(['Crédito', 'Débito', 'Pix', 'Dinheiro'].map(x => [x, x]), exp.method, v => exp.method = v)}`;
  if (exp.method === 'Crédito') {
    if (!ranked.length) h += box('Cadastre um cartão na aba Cartões, ou importe seus dados em Ajustes.');
    else {
      const best = ranked[0];
      h += `<div class="best"><div class="row">${icon(best.c)}<span><b>Melhor cartão: ${esc(best.c.name)}</b><br>1ª fatura ${br(best.due)}, daqui a ${best.days} dias</span></div></div>
      <label>Cartão usado</label>${chips(ranked.map(r => [r.c.id, `${r.c.name} · ${r.days}d`]), exp.cardId, v => exp.cardId = v)}
      <label for="np">Parcelas (1 = à vista)</label><input id="np" type="number" min="1" max="48" value="${exp.n}" data-m="exp.n">`;
      h += `<div id="parc">${parcHtml()}</div>`;
    }
  } else h += `<label>Sai de qual conta?</label>${chips(accs, exp.accountId, v => exp.accountId = v)}`;
  h += btn('Lançar despesa', () => {
    const value = cents(exp.value), n = Math.floor(+exp.n || 1);
    if (!need(value > 0, 'Digite o valor.') || !need(exp.date, 'Escolha o dia.')) return;
    if (exp.method === 'Crédito' && (!need(exp.cardId, 'Cadastre um cartão primeiro.') || !need(n >= 1 && n <= 48, 'Parcelas de 1 a 48.'))) return;
    if (exp.cat === 'Por Fora' && !need(exp.personId, 'Escolha quem vai te pagar.')) return;
    const aviso = exp.method === 'Crédito' ? avisoMensalidade(by(db.cards, exp.cardId), exp.date, n) : '';
    if (aviso && !sure(aviso + ' Lançar mesmo assim?')) return;
    db.expenses.push({ id: uid(), ts: Date.now(), value, date: exp.date, desc: exp.desc.trim(), cat: exp.cat, method: exp.method,
      cardId: exp.method === 'Crédito' ? exp.cardId : '', accountId: exp.method === 'Crédito' ? '' : exp.accountId,
      n: exp.method === 'Crédito' ? n : 1, personId: exp.cat === 'Por Fora' ? exp.personId : '' });
    const quando = exp.method === 'Crédito' ? '' : exp.date;
    exp = newExp(); commit(); toast('Despesa lançada'); if (quando) avisaAntigo(quando);
  }, 'pri go');
  const last = db.expenses.filter(e => !e.imported).sort((a, b) => b.ts - a.ts).slice(0, 15);
  if (last.length) h += '<h2>Últimos lançamentos (toque para editar)</h2>' + last.map(e => btn(`<span class="row"><span style="text-align:left">${dm(e.date)} · ${esc(e.desc || e.cat)}<br><span class="small">${e.method === 'Crédito' ? esc(nameOf(db.cards, e.cardId)) + (e.n > 1 ? ' · ' + e.n + 'x' : '') : esc(e.method)}</span></span><b>${brl(e.value)}</b></span>`, () => editExpense(e), 'add')).join('');
  return h;
}
const isPaid = id => db.paid.some(p => p.items.some(i => i.key === id || i.key.startsWith(id + ':')));
function editExpense(e) {
  if (e.refund) return editRefund(e);
  const locked = isPaid(e.id);
  form('Editar lançamento', [
    { k: 'desc', label: 'Descrição', value: e.desc }, { k: 'value', label: 'Valor total', type: 'money', value: e.value },
    { k: 'date', label: 'Dia da compra', type: 'date', value: e.date },
    { k: 'cat', label: 'Categoria', type: 'select', value: e.cat, options: db.cats.map(c => [c, c]) },
    { k: 'personId', label: 'Quem paga (Por Fora)', type: 'select', value: e.personId || '', options: [['', 'Ninguém (é meu)'], ...opts(db.people)] },
    ...(e.method === 'Crédito' ? [{ k: 'cardId', label: 'Cartão', type: 'select', value: e.cardId, options: opts(db.cards) }, { k: 'n', label: 'Parcelas', type: 'number', value: e.n }]
      : [{ k: 'accountId', label: 'Conta', type: 'select', value: e.accountId, options: opts(db.accounts) }])
  ], o => {
    // descontos vindos da planilha têm valor negativo e continuam negativos
    if (!need(e.value < 0 ? o.value < 0 : o.value > 0, e.value < 0 ? 'Este é um desconto: digite o valor com o sinal de menos.' : 'Digite o valor.') || !need(o.date, 'Escolha o dia.')) return false;
    if (o.cat === 'Por Fora' && !need(o.personId, 'Escolha quem vai te pagar.')) return false;
    if (locked && (o.value !== e.value || o.date !== e.date || (e.method === 'Crédito' && (o.n !== e.n || o.cardId !== e.cardId)))) {
      alert('Já existe parcela paga. Só dá para mudar descrição, categoria e pessoa.'); return false;
    }
    if (e.method === 'Crédito') o.n = Math.max(1, Math.min(48, Math.floor(o.n || 1)));
    if (e.method === 'Crédito' && (o.n !== e.n || o.date !== e.date || o.cardId !== e.cardId)) {
      const card = by(db.cards, o.cardId), mudou = o.date !== e.date || o.cardId !== e.cardId, pulo = (db.moved || {})[e.id];
      let primeira = card && (!mudou && e.invMonth ? dayIn(e.invMonth, card.due) : invoiceDue(card, o.date));
      if (card && pulo) primeira = dayIn(addM(primeira.slice(0, 7), pulo), card.due);
      const aviso = avisoMensalidade(card, o.date, o.n, primeira);
      if (aviso && !sure(aviso + ' Salvar mesmo assim?')) return false;
    }
    if (o.date !== e.date || (o.cardId && o.cardId !== e.cardId)) delete e.invMonth;
    Object.assign(e, o);
    db.paid.forEach(p => p.items.forEach(i => { if (i.key.startsWith(e.id + ':')) Object.assign(i, { desc: e.desc || e.cat, cat: e.cat, personId: e.personId }); }));
  }, () => {
    if (!sure(locked ? 'Há parcelas já pagas. Remover apaga só as parcelas em aberto e mantém o que foi pago. Continuar?' : 'Remover este lançamento?')) return false;
    db.expenses = db.expenses.filter(x => x !== e && !(x.refund && (x.ref || '').startsWith(e.id + ':') && !isPaid(x.id)));
  }, e.value > 0 && ['Repetir hoje', () => {
    exp = { ...newExp(), value: money(e.value), desc: e.desc, cat: e.cat, method: e.method, cardId: e.cardId || '', accountId: e.accountId || '', n: e.n || 1, personId: e.personId || '' }; go('lancar'); toast('Confira e toque em Lançar despesa');
  }]);
}

/* ---------- Estorno ---------- */
function estornar(inv) {
  const alvo = inv.open > 0 ? inv : invoices(db).find(x => x.cardId === inv.cardId && x.open > 0 && x.due >= inv.due);
  if (!need(alvo, 'Não há fatura em aberto neste cartão para receber o estorno. Quando houver uma compra nova, lance nela.')) return;
  const compras = inv.items.filter(c => c.v > 0);
  const jaVoltou = k => -db.expenses.filter(e => e.refund && e.ref === k).reduce((s, e) => s + e.value, 0);
  form('Lançar estorno', [
    { k: 'ref', label: 'Qual compra foi estornada?', type: 'select', value: '', options: [['', 'Outra / valor avulso'], ...compras.map(c => [c.key, `${c.desc} ${c.part} · ${brlRaw(c.v)}`])] },
    { k: 'value', label: 'Valor estornado (vazio = a compra inteira)', type: 'money', value: 0 },
    { k: 'date', label: 'Dia do estorno', type: 'date', value: today() }
  ], o => {
    const c = compras.find(x => x.key === o.ref), resta = c ? c.v - jaVoltou(c.key) : 0;
    const v = o.value > 0 ? o.value : c ? resta : 0;
    if (!need(v > 0, c ? 'Essa compra já foi estornada por inteiro.' : 'Digite o valor do estorno.') || !need(o.date, 'Escolha o dia.')) return false;
    if (!need(!c || v <= resta, `O máximo dessa compra é ${brlRaw(resta)}.`)) return false;
    if (!need(v <= alvo.open + creditoCb(alvo), `A fatura de ${br(alvo.due)} tem ${brlRaw(alvo.open)} em aberto. Lance até esse valor e o restante na fatura seguinte.`)) return false;
    db.expenses.push({ id: uid(), ts: Date.now(), value: -v, date: o.date, invMonth: alvo.due.slice(0, 7), desc: 'Estorno: ' + (c ? c.desc : 'compra'), cat: c ? c.cat || 'Geral' : 'Geral', method: 'Crédito', cardId: inv.cardId, accountId: '', n: 1, personId: (c && c.personId) || '', refund: true, ref: c ? c.key : '' });
    applyDue(db); toast('Estorno lançado na fatura de ' + br(alvo.due));
  });
}
const creditoCb = i => i.items.filter(c => c.cbk && !c.paid).reduce((s, c) => s - c.v, 0);
function editRefund(e) {
  const pago = isPaid(e.id);
  form('Estorno', [{ k: 'desc', label: 'Descrição', value: e.desc }, { k: 'value', label: 'Valor estornado', type: 'money', value: -e.value }], o => {
    if (!need(o.value > 0, 'Digite o valor.')) return false;
    if (pago && o.value !== -e.value) { alert('Este estorno já entrou em uma fatura paga.'); return false; }
    const inv = invoices(db).find(i => i.items.some(x => x.key === e.id + ':0'));
    if (!need(pago || !inv || o.value <= inv.open + creditoCb(inv) - e.value, 'O estorno ficou maior que a fatura.')) return false;
    e.desc = o.desc; e.value = -o.value;
  }, () => {
    if (!need(!pago, 'Este estorno já entrou em uma fatura paga. Reabra a fatura antes.') || !sure('Remover o estorno?')) return false;
    db.expenses = db.expenses.filter(x => x !== e);
  });
}

/* ---------- Cartões ---------- */
function editCard(c) {
  const n = c || { name: '', ic: '', color: 'Amarelo', due: 10, best: 3, accountId: (db.accounts[0] || {}).id, auto: true, openClose: '', openDue: '', limit: 0 };
  form(c ? 'Editar cartão' : 'Novo cartão', [
    { k: 'name', label: 'Nome', value: n.name }, { k: 'ic', label: 'Ícone (até 2 letras)', value: n.ic },
    { k: 'color', label: 'Cor do ícone', type: 'select', value: n.color, options: Object.keys(COLORS).map(x => [x, COLORS[x][2]]) },
    { k: 'due', label: 'Dia do vencimento', type: 'number', value: n.due }, { k: 'best', label: 'Melhor dia de compra (se for sempre o mesmo dia)', type: 'number', value: n.best },
    { k: 'antes', label: 'Ou: melhor dia é quantos dias antes do vencimento? (vazio = usa o dia acima)', type: 'number', value: n.antes || '' },
    { k: 'limit', label: 'Limite do cartão (opcional)', type: 'money', value: n.limit },
    { k: 'first', label: 'Primeira fatura só em (opcional)', type: 'month', value: n.first || '' },
    { k: 'accountId', label: 'Fatura sai da conta', type: 'select', value: n.accountId, options: opts(db.accounts) },
    { k: 'auto', label: 'Descontar a fatura sozinho no vencimento', type: 'checkbox', value: n.auto !== false },
    { k: 'cb', label: 'Cashback em % (ex.: 1,2 · vazio = não tem)', value: n.cb ? String(n.cb).replace('.', ',') : '' },
    { k: 'cbBuyFrom', label: 'Cashback vale para compras feitas a partir de', type: 'date', value: n.cbBuyFrom || CB_DESDE },
    { k: 'cbUntil', label: 'até (ex.: 1 ano depois)', type: 'date', value: n.cbUntil || '' },
    { k: 'fee', label: 'Mensalidade em R$ (vazio = não tem)', type: 'money', value: n.fee || 0 },
    { k: 'feeFree', label: 'Isenta a partir de fatura do mês de R$', type: 'money', value: n.feeFree || 0 },
    { k: 'feeOff', label: 'Já sou isento (salário, investimento ou promoção)', type: 'checkbox', value: !!n.feeOff },
    { k: 'feeFrom', label: 'Mensalidade começa a ser cobrada em (avisa nas parcelas)', type: 'month', value: feeDesde(n) },
    { k: 'cbTiers', label: 'Cashback extra por fatura, além do % acima (1500:0,5 = a partir de R$ 1.500 volta 0,5%; separe faixas com ;)', value: n.cbTiers || '' },
    { k: 'openDue', label: 'Cartão novo ou vencimento trocado: fatura aberta vence em', type: 'date', value: n.openDue },
    { k: 'openClose', label: 'e o melhor dia depois dela é', type: 'date', value: n.openClose },
    { k: 'pula', label: 'Troquei o vencimento: o mês anterior a essa fatura fica sem fatura', type: 'checkbox', value: !!n.pula }
  ], o => {
    if (!need(o.name, 'Dê um nome ao cartão.') || !need(day(o.due) && (day(o.best) || (o.antes > 0 && !o.best)), 'Dias de 1 a 31.')) return false;
    o.ic = o.ic.slice(0, 2).toUpperCase();
    o.cb = Number(o.cb.replace('%', '').replace(',', '.')) || 0;
    if (!need(o.cb >= 0 && o.cb <= 20, 'Cashback de 0 a 20%.')) return false;
    o.cbTiers = o.cbTiers.trim();
    if (!need(o.fee >= 0 && o.feeFree >= 0, 'Mensalidade e fatura de isenção não podem ser negativas.')) return false;
    if (!need(!o.cbTiers || faixasCb(o.cbTiers).length === o.cbTiers.split(';').filter(x => x.trim()).length, 'Cashback por fatura: use valor:percentual, ex.: 1500:0,5; 3000:1')) return false;
    if (!need(Number.isInteger(o.antes) && o.antes >= 0 && o.antes <= 25, 'Dias antes do vencimento: de 1 a 25 (ou vazio).')) return false;
    /* a fatura aberta começou cerca de dois meses antes do melhor dia que a encerra */
    o.best = o.best || (c && c.best) || 1;
    const antigo = c ? mesSalto(c) : '', novo = o.pula && o.openDue ? addM(o.openDue.slice(0, 7), -1) : '';
    // depois que o mês pulado começou, ele fica gravado: só um novo dia de vencimento troca
    const gravado = antigo && today().slice(0, 7) >= antigo && !(novo && +o.due !== +c.due);
    o.salto = gravado ? antigo : !o.pula ? '' : novo || antigo;
    // uma troca anterior que já valeu continua valendo depois de uma nova
    if (c && antigo && o.salto !== antigo && today().slice(0, 7) >= antigo) o.saltos = [...new Set([...(c.saltos || []), antigo])];
    if (c && (+o.due !== +c.due || +o.best !== +c.best || o.antes !== (c.antes || 0))) fixarParcelas(db, c, today());
    const mudouDia = c && (+o.due !== +c.due || (o.openDue || '') !== (c.openDue || ''));
    o.openFrom = !(o.openDue && o.openClose) ? '' : c && c.openDue === o.openDue && c.openClose === o.openClose && !!c.pula === o.pula ? c.openFrom || '' : dayIn(addM(o.openClose.slice(0, 7), o.pula ? -2 : -1), Number(o.openClose.slice(8)));
    if (c) Object.assign(c, o); else db.cards.push({ id: uid(), ...o });
    // fatura deste mês em diante já paga acompanha o dia novo, para não abrir outra no mesmo mês
    if (mudouDia) db.paid.forEach(p => { if (p.cardId === c.id && p.due.slice(0, 7) >= today().slice(0, 7)) p.due = vencDoMes(c, p.due.slice(0, 7)); });
    applyDue(db);
  }, c && (() => {
    const open = invoices(db).filter(i => i.cardId === c.id).reduce((s, i) => s + Math.max(0, i.open), 0);
    if (!sure(open ? `Este cartão tem ${brl(open)} em aberto. Ele sai da lista de novos lançamentos, mas as faturas continuam. Continuar?` : 'Remover este cartão?')) return false;
    if (open || db.paid.some(p => p.cardId === c.id)) c.off = true; else db.cards = db.cards.filter(x => x !== c);
  }));
}
function editLimit(c) {
  form('Limite do ' + c.name, [{ k: 'limit', label: 'Limite total do cartão (0 remove)', type: 'money', value: c.limit }], o => { c.limit = Math.max(0, o.limit); });
}
/* só esta fatura: outro dia de vencimento (ex.: a última no dia antigo depois de trocar o vencimento) */
function mudarVencimento(c, i) {
  const m = i.due.slice(0, 7), atual = (c.datas || {})[m] || {};
  form('Vencimento da fatura de ' + mesNome(m), [
    { k: 'due', label: 'Esta fatura vence em', type: 'date', value: i.due },
    { k: 'fechou', label: 'Se ela já fechou: último dia de compra que entrou nela (vazio = segue o cartão)', type: 'date', value: atual.fechou || '' }
  ], o => {
    if (!need(o.due && o.due.slice(0, 7) === m, 'O vencimento precisa ser dentro de ' + mesNome(m) + '.')) return false;
    if (!need(!o.fechou || o.fechou < o.due, 'O dia do fechamento tem que ser antes do vencimento.')) return false;
    if (!need(!o.fechou || diffDays(o.fechou, o.due) <= 45, 'Confira o dia do fechamento: está longe demais do vencimento.')) return false;
    const normal = (c.openDue || '').startsWith(m) ? c.openDue : dayIn(m, c.due), datas = { ...c.datas };
    // só grava o vencimento quando é diferente do normal, para acompanhar mudanças no cartão
    if (o.due === normal && !o.fechou) delete datas[m]; else datas[m] = { due: o.due === normal ? '' : o.due, fechou: o.fechou };
    c.datas = datas;
    db.paid.forEach(p => { if (p.cardId === c.id && p.due.slice(0, 7) === m) p.due = o.due; }); // parte já paga fica na mesma fatura
    applyDue(db);
  });
}
function invoiceBox(i) {
  const c = by(db.cards, i.cardId);
  const veio = c && i.open > 0 && (c.first === i.due.slice(0, 7) || i.items.some(x => !x.paid && (db.moved || {})[moveKey(x)]));
  return box(`<div class="row"><span><b>${br(i.due)} · ${esc(c ? c.name : '—')}</b><br><span class="small">${i.open > 0 ? 'Em aberto ' + brl(i.open) : i.open < 0 ? 'Crédito a seu favor ' + brl(-i.open) : 'Paga'}</span></span><b>${brl(i.total)}</b></div><div class="acts">${btn('Ver itens', () => showInvoice(i))}${i.open > 0 ? btn('Marcar paga', () => form('Pagar fatura', [
    { k: 'date', label: 'Pago em', type: 'date', value: today() }, { k: 'accountId', label: 'Saiu da conta', type: 'select', value: c && c.accountId, options: opts(db.accounts) }
  ], o => { if (!need(o.date, 'Escolha a data.')) return false; payInvoice(db, i, o.date, o.accountId, Date.now()); })) + btn('Lançar estorno', () => estornar(i)) + btn('Jogar para frente', () => jogar(i)) + (c ? btn('Mudar vencimento', () => mudarVencimento(c, i)) : '') : btn('Lançar estorno', () => estornar(i)) + (i.items.some(x => x.paid) ? btn('Desfazer pagamento', () => {
    if (!sure('Reabrir esta fatura?')) return;
    db.paid = db.paid.filter(p => !(p.cardId === i.cardId && p.due === i.due));
    if (c && c.auto !== false && i.due <= today()) { c.auto = false; alert('Desliguei o desconto automático deste cartão. Religue em Editar quando quiser.'); }
    commit();
  }) : '')}</div>${veio ? btn('Desfazer: voltar um mês', () => desfazerJogada(i), 'link') : ''}`);
}
function jogar(i) {
  const c = by(db.cards, i.cardId), ym = i.due.slice(0, 7), prox = mesNome(addM(ym, 1));
  form(`Jogar para ${prox}`, [{ k: 'novas', label: `O ${esc(c.name)} só começa a cobrar em ${prox} (vale também para compras novas)`, type: 'checkbox', value: false }], o => {
    pushInvoice(db, i.cardId, ym, o.novas);
    fmonth = addM(ym, 1); toast(`Jogado para ${prox}`);
  });
}
function desfazerJogada(i) {
  if (!sure('Trazer de volta para o mês anterior o que está em aberto nesta fatura?')) return;
  pullInvoice(db, i.cardId, i.due.slice(0, 7)); fmonth = addM(i.due.slice(0, 7), -1); commit();
}
function showInvoice(i) {
  const d = $('#dlg');
  d.innerHTML = `<h2 style="margin-top:0">Fatura de ${br(i.due)}</h2>${i.items.map(c => {
    const e = db.expenses.find(x => c.key.startsWith(x.id + ':'));
    const t = `<span class="row"><span style="text-align:left">${esc(c.desc)} ${c.part}${c.personId ? ' · ' + esc(nameOf(db.people, c.personId)) : ''}</span><b>${brl(c.v)}</b></span>`;
    return e ? btn(t, () => { d.close(); editExpense(e); }, 'add') : row(esc(c.desc), brl(c.v));
  }).join('')}${btn('Fechar', () => d.close(), 'pri')}`;
  d.showModal();
}
function vCartoes() {
  const all = invoices(db);
  let h = '<h1>Meus cartões</h1>';
  const comLim = db.cards.filter(c => !c.off && c.limit);
  if (comLim.length) {
    const tot = comLim.reduce((s, c) => s + c.limit, 0), us = comLim.reduce((s, c) => s + limitUsed(db, c.id, today(), all), 0);
    h += box(`<div class="row"><span><b>Limite disponível</b><br><span class="small">${comLim.length} ${comLim.length > 1 ? 'cartões' : 'cartão'} com limite</span></span><b class="big-lim ${tot - us < 0 ? 'neg' : 'pos'}">${brl(tot - us)}</b></div>${bar(us, tot, 'Usado ' + brl(us) + ' de ' + brl(tot))}`);
  }
  h += btn('Ver todas as faturas do mês', () => verFaturas(''), 'pri') + btn('Qual cartão vale mais? (cashback e rendimento)', () => go('comparar'), 'add') + btn('Conferir limite com o banco', () => go('conferir'), 'add') + btn('Compras parceladas', () => go('parcelas'), 'add');
  h += '<div class="grid">' + db.cards.filter(c => !c.off).map(c => {
    const next = all.find(i => i.cardId === c.id && i.open > 0);
    const used = limitUsed(db, c.id, today(), all), livre = c.limit - used;
    return `<div class="box cartao" style="--c:${(COLORS[c.color] || COLORS.Escuro)[0]}">` + (`<div class="row">${icon(c)}<span><b>${esc(c.name)}</b><br><span class="small">Vence ${c.due} · compra ${c.antes > 0 ? dm(bestDate(c)) : c.best}<br>${next ? dm(next.due) + ' · ' + brl(next.open) : 'Sem fatura'}</span></span>${btn('Editar', () => editCard(c))}</div>${c.limit ? `<div class="row"><span>${livre < 0 ? 'Limite estourado em' : 'Limite disponível'}</span><b class="big-lim ${livre < 0 ? 'neg' : 'pos'}">${brl(Math.abs(livre))}</b></div>${bar(used, c.limit, 'Usado ' + brl(used) + ' de ' + brl(c.limit))}` : `<div class="small">Sem limite cadastrado${used ? ' · em aberto ' + brl(used) : ''}</div>`}${btn('Ver faturas de cada mês', () => verFaturas(c.id), 'add')}${btn(c.limit ? 'Mudar limite' : 'Colocar limite', () => editLimit(c), 'add')}</div>`);
  }).join('') + '</div>' + btn('+ Novo cartão', () => editCard(), 'add');
  const open = all.filter(i => i.open > 0).slice(0, 12);
  if (open.length) h += '<h2>Faturas em aberto</h2>' + open.map(invoiceBox).join('');
  return h;
}

/* ---------- Painel do mês ---------- */
function vPainel() {
  const p = painelMes(db, month), ano = month.slice(0, 4);
  const meses = MES.map((n, i) => { const ym = `${ano}-${pad(i + 1)}`; return { ym, l: n.slice(0, 3), ...painelMes(db, ym) }; });
  const cor = v => v < 0 ? 'neg' : 'pos';
  const cur = today().slice(0, 7), pct = v => v == null ? '—' : v + '%';
  const taxa = m => m.ym <= cur ? poupanca(m.entrou, m.gasto) : null, feitos = meses.filter(m => m.ym <= cur);
  const taxaAno = poupanca(feitos.reduce((s, m) => s + m.entrou, 0), feitos.reduce((s, m) => s + m.gasto, 0)), taxaMes = taxa({ ...p, ym: month });
  let h = '<h1>Painel do mês</h1>' + monthNav() + help('Aqui conta só o que é seu. Como na sua planilha, a parcela por fora do mês sai das entradas e das saídas. Se alguém paga adiantado, o resto continua na sua entrada e no saldo, rendendo, e aparece em Dinheiro dos outros. Faturas contam no mês do vencimento.');
  h += `<div class="hero">${p.sobra < 0 ? 'Faltou para você' : 'Sobrou para você'}<b class="big">${brl(p.sobra)}</b>Entrou ${brl(p.entrou)} · Gastou ${brl(p.gasto)}${p.ajuste ? ' · Ajuste ' + brl(p.ajuste) : ''}${taxaMes == null ? '' : ' · Poupança ' + taxaMes + '%'}</div>`;
  h += box(head('Seu gasto') + row('Tudo o que sai no mês', brl(p.gastoTotal)) + row('Parcelas e compras por fora', '− ' + brl(p.foraMes)) + row('<b>Gasto seu</b>', `<b>${brl(p.gasto)}</b>`));
  h += box(head('Seu dinheiro que entrou') + row('Tudo o que entra no mês', brl(p.entrouTotal)) + row('Parcelas por fora do mês', '− ' + brl(p.foraMes)) + row('<b>Entrada sua</b>', `<b>${brl(p.entrou)}</b>`));
  const r = p.guardado > 0 ? rendimento(p.guardado, dayIn(month, 1), dayIn(addM(month, 1), 1), taxas()).liquido : 0;
  h += box(head('Dinheiro dos outros') + (p.guardado >= 0 ? row('Guardado com você no fim do mês<br><span class="small">adiantado para as próximas parcelas</span>', `<b>${brl(p.guardado)}</b>`) + (r ? row('Pode render no mês (estimativa)', `<b class="pos">${brl(r)}</b>`) : '')
    : row('Você adiantou e ainda falta receber', `<b class="neg">${brl(-p.guardado)}</b>`)) + btn('Ver quem paga', () => go('fora'), 'add'));
  h += box(head('Sua conta no banco') + row('Saldo no fim do mês', tot(p.saldo)) + botaoSaldo() + (p.ajuste ? row('Ajuste (saldo salvo ou data do pagamento)', `<b class="${cor(p.ajuste)}">${brl(p.ajuste)}</b>`) : '') + '<div class="small">A sobra é quanto o saldo mudou no mês. O ajuste é a diferença entre isso e Entrou menos Gastou.</div>');
  const cats = Object.entries(p.cats).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
  if (cats.length) h += box(head('Onde foi o seu dinheiro') + donut(cats));
  h += box(head('Entrou x Gastou em ' + ano) + chart(meses.map(m => ({ l: m.l, in: Math.max(0, m.entrou), out: Math.max(0, m.gasto) }))));
  h += box(head('Mês a mês') + `<div class="scroll"><table class="mm"><tr><th>Mês</th><th>Entrou</th><th>Gasto</th><th>Sobra</th><th>Poup.</th></tr>${meses.map(m => `<tr><td>${btn(m.l, () => { month = m.ym; render(); scrollTo(0, 0); }, 'link').replace('<button ', '<button style="min-height:0;margin:0;padding:0;width:auto" ')}</td><td>${money(m.entrou)}</td><td>${money(m.gasto)}</td><td class="${cor(m.sobra)}"><b>${money(m.sobra)}</b></td><td>${pct(taxa(m))}</td></tr>`).join('')}<tr><td><b>Ano</b></td>${['entrou', 'gasto', 'sobra'].map(k => `<td><b>${money(meses.reduce((s, m) => s + m[k], 0))}</b></td>`).join('')}<td><b>${pct(taxaAno)}</b></td></tr></table></div><div class="small">Poupança = quanto da sua entrada não foi gasto. O total do ano vai até o mês atual.</div>`);
  return h;
}

/* ---------- Comparar cartões ---------- */
const cmp = { value: '', n: 1, date: '', pct: '', mes: '', pri: 'ganho' };
/* ---------- Mercado: dados oficiais buscados ao abrir o app ---------- */
const SERIES = { cdi: 4389, selic: 432, ipca12: 13522, ipcaMes: 433, usd: 1 };
let mercado = {}, buscando = false, buscou = 0;
try { mercado = JSON.parse(localStorage.getItem('fin-mercado')) || {}; } catch (x) { mercado = {}; }
async function buscarMercado(forcar) {
  if (buscando || (!forcar && Date.now() - buscou < 36e5)) return;
  buscando = true;
  let ok = 0;
  const pega = async (url, vez = 0) => {
    try { const r = await fetch(url(vez), { cache: 'no-store', signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(r.status); return await r.json(); }
    catch (e) { if (vez >= 3) throw e; await new Promise(f => setTimeout(f, 400 * (vez + 1))); return pega(url, vez + 1); }
  };
  // o Banco Central às vezes responde sem conteúdo a um pedido repetido: cada tentativa pede uma quantidade diferente
  const sorte = Math.floor(Math.random() * 7), antes = n => br(new Date(Date.parse(today()) - n * 864e5).toISOString().slice(0, 10));
  // a meta da Selic já vem com dias futuros, então ela é pedida por período, até hoje
  const bcb = id => pega(vez => { const n = (sorte + vez * 2) % 7; return `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${id}/dados${id === 432 ? `?formato=json&dataInicial=${antes(7 + n)}&dataFinal=${antes(0)}` : `/ultimos/${1 + n}?formato=json`}`; });
  await Promise.all([...Object.entries(SERIES).map(async ([k, id]) => {
    try {
      // a ordem das datas muda de uma série para outra: vale sempre a mais recente
      const x = (await bcb(id)).map(r => ({ v: Number(r.valor), data: String(r.data).split('/').reverse().join('-') })).filter(r => Number.isFinite(r.v) && /^\d{4}-\d{2}-\d{2}$/.test(r.data)).sort((a, b) => a.data.localeCompare(b.data)).pop();
      if (x) { mercado[k] = x; ok++; }
    } catch (e) { /* sem internet: fica o último valor guardado */ }
  }), (async () => { try { const t = await pega(() => 'titulos.json'); if (t.titulos) mercado.tesouro = t; } catch (e) { } })()]);
  buscando = false;
  if (!ok) return;
  buscou = Date.now(); mercado.em = today();
  try { localStorage.setItem('fin-mercado', JSON.stringify(mercado)); } catch (x) { }
  if (!locked && ['mercado', 'comparar', 'planejar'].includes(tab) && !$('#dlg').open && document.activeElement?.tagName !== 'INPUT') render();
}
const pc = v => v.toLocaleString('pt-BR', { maximumFractionDigits: 4 }) + '%';
function vMercado() {
  const l = (k, nome, fmt) => mercado[k] ? row(`${nome}<br><span class="small">${k === 'selic' ? 'meta atual' : 'de ' + br(mercado[k].data)}</span>`, `<b>${fmt(mercado[k].v)}</b>`) : row(nome, 'sem dado');
  const t = mercado.tesouro;
  return '<h1>Mercado</h1>' + help('Ao abrir o app com internet, ele busca CDI, Selic, IPCA e dólar no Banco Central. Sem internet, mostra o último valor guardado, com a data. Os títulos vêm do Tesouro Nacional e são atualizados em dias úteis.')
    + box(l('cdi', 'CDI ao ano', pc) + l('selic', 'Selic ao ano', pc) + l('ipca12', 'IPCA em 12 meses', pc) + l('ipcaMes', 'IPCA do mês', pc) + l('usd', 'Dólar (PTAX venda)', v => 'R$ ' + v.toFixed(4).replace('.', ',')))
    + btn('Atualizar agora', () => buscarMercado(true).then(render), 'add')
    + '<h2>Tesouro Direto</h2>' + (t ? box(`<div class="small">Taxa e preço de compra em ${br(t.data)}. Nem todo título da lista está à venda hoje.</div>` + t.titulos.map(x => row(`${esc(x.nome)} ${x.venc.slice(0, 4)}<br><span class="small">vence ${br(x.venc)} · R$ ${x.pu.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>`, `<b>${pc(x.taxa)}</b>`)).join('')) : box('<div class="small">Ainda sem os títulos. Toque em Atualizar agora.</div>'));
}
const taxas = () => {
  const r = { ...REND, ...db.rend };
  if (!r.manual && mercado.cdi) { r.cdi = mercado.cdi.v; r.cdiEm = mercado.cdi.data; }
  return r;
};
const pctTxt = v => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
const mesAno = d => `${MES[+d.slice(5, 7) - 1].toLowerCase()}/${d.slice(0, 4)}`;
/* mês a mês: quanto sai, quanto rendeu e quanto continua guardado */
const val = v => db.prefs.hide ? '••' : money(v);
const passoAPasso = r => `<details class="passos"><summary>Ver mês a mês e saldo previsto</summary><div class="scroll"><table><tr><th>Pagamento</th><th>Rende (R$)</th><th>Sai (R$)</th><th>Saldo (R$)</th></tr>${r.parcelas.map(p => `<tr><td>${br(p.due)}${p.due !== p.fatura ? '*' : ''}<br><span class="small">${p.du} dias úteis</span></td><td>${val(Math.round(p.rend))}</td><td>${val(p.sai)}${p.desconto ? `<br><span class="small">−${val(p.desconto)}</span>` : ''}</td><td>${val(Math.round(p.saldo))}</td></tr>`).join('')}</table></div><div class="small">${r.parcelas.some(p => p.due !== p.fatura) ? '* vencimento em dia sem banco: paga no próximo dia útil. ' : ''}O número menor em Sai é o desconto do cashback. Saldo = o que ainda está guardado para esta compra, antes do IR.${r.creditoFinal ? ` O último cashback (${brl(r.creditoFinal)}) vem de desconto na fatura seguinte.` : ''}</div></details>`;
function cmpHtml() {
  const v = cents(cmp.value), n = Math.min(48, Math.max(1, Math.floor(+cmp.n || 1))), data = cmp.date || today(), o = taxas();
  if (!(v > 0)) return '<div class="small">Digite o valor da compra para ver o resultado.</div>';
  const l = compararCartoes(db, v, n, data, o, cmp.pri);
  if (!l.length) return box('Cadastre um cartão na aba Cartões.');
  const r0 = l[0], r1 = l[1];
  const ganho = [...l].sort((a, b) => b.total - a.total || b.days - a.days)[0], prazo = [...l].sort((a, b) => b.days - a.days || b.total - a.total)[0];
  let frase;
  if (cmp.pri === 'prazo') frase = `Mais prazo: <b>${esc(r0.c.name)}</b>, paga a 1ª em ${br(r0.due)} (${r0.days} dias) e ganha ${brl(r0.total)}.` + (ganho.c !== r0.c && ganho.total > r0.total ? ` Para ganhar ${brl(ganho.total - r0.total)} a mais, use o ${esc(ganho.c.name)} e pague em ${br(ganho.due)}.` : '');
  else frase = `Vale mais: <b>${esc(r0.c.name)}</b>, ganho de ${brl(r0.total)}${r1 ? r0.total - r1.total ? ` (${brl(r0.total - r1.total)} a mais que o ${esc(r1.c.name)})` : ` (empata com ${esc(r1.c.name)})` : ''}.` + (prazo.c !== r0.c && prazo.days > r0.days ? ` Se preferir ter o dinheiro por mais tempo, o ${esc(prazo.c.name)} paga só em ${br(prazo.due)} (ganho ${brl(prazo.total)}).` : '');
  let h = `<div class="best"><span>${frase}</span></div>`;
  const pct = numero(String(cmp.pct).replace('%', '').trim() || '0');
  if (pct > 0 && pct < 100) {
    const a = aVista(v, pct, ganho, data, o);
    h += box(`<b>${a.vista ? 'Compensa pagar à vista' : 'Compensa parcelar no ' + esc(ganho.c.name)}</b>` + row(`À vista com ${pctTxt(pct)}: desconto ${brl(a.desc)}, rendendo até ${br(ganho.ultimo)}`, `<b>${brl(a.sobraVista)}</b>`) + row(`Em ${n}x: rendimento líquido + cashback`, `<b>${brl(a.sobraParc)}</b>`) + `<div class="small">Diferença de ${brl(a.dif)}. O à vista só ganha com desconto acima de ${pctTxt(a.minimo)}.</div>`);
  } else h += box(`<div class="small">Parcelando no ${esc(ganho.c.name)}, um desconto à vista só compensa se for maior que ${pctTxt(aVista(v, 0, ganho, data, o).minimo)}.</div>`);
  return h + l.map(r => box(`<div class="row"><span>${icon(r.c)} <b>${esc(r.c.name)}</b></span><b class="pos">${brl(r.total)}</b></div>`
    + row(`Paga em ${br(r.due)}${n > 1 ? ` (1ª de ${n})` : ''}`, `${r.days} dias`)
    + row('Última parcela', `${br(r.ultimo)} (${mesAno(r.ultimo)})`)
    + row('Rendimento bruto', brl(r.bruto)) + (r.iof ? row('IOF', '− ' + brl(r.iof)) : '') + (r.ir ? row('IR', '− ' + brl(r.ir)) : '')
    + row('Rendimento líquido', brl(r.liquido))
    + row('Cashback' + (r.cb ? ` (${String(r.c.cb).replace('.', ',')}%, desconto na fatura)` : ''), brl(r.cb))
    + row('<b>Sobra para você no fim</b>', `<b class="pos">${brl(r.total)}</b>`) + passoAPasso(r))).join('');
}
/* gasto médio no cartão: faturas deste mês e dos dois anteriores */
function gastoMedio() {
  const cur = today().slice(0, 7), ms = [cur, addM(cur, -1), addM(cur, -2)], t = {};
  invoices(db).forEach(i => { const ym = i.due.slice(0, 7); if (ms.includes(ym)) t[ym] = (t[ym] || 0) + i.items.reduce((s, c) => s + (c.cbk ? 0 : c.v), 0); });
  const l = Object.values(t).filter(x => x > 0);
  return l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : 100000;
}
function estHtml() {
  const porMes = cents(cmp.mes) || gastoMedio(), e = estrategia(db, porMes, cmp.date || today(), taxas(), cmp.pri);
  if (!e) return '<div class="small">Cadastre um cartão para ver a estratégia.</div>';
  const nomes = a => a.cards.map(c => esc(c.name)).join(' + '), lin = (t, a) => row(`${t}<br><span class="small">${nomes(a)} · em média ${a.prazo} dias para pagar</span>`, `<b class="pos">${brl(a.ganho)}</b>`);
  const um = e.um[0], escolhido = e.dois && (cmp.pri === 'prazo' ? e.todos.prazo - e.dois.prazo <= 1 : e.todos.ganho - e.dois.ganho <= Math.max(500, e.todos.ganho * .05)) ? e.dois : e.todos;
  const melhorSet = cmp.pri !== 'prazo' && um.ganho >= escolhido.ganho ? um : escolhido;
  let h = box(`<div class="small">Ganho em 12 meses a partir de ${mesAno(e.ini)}, gastando ${brl(porMes)} por mês, à vista no cartão.</div>`
    + lin('Só um cartão', um) + (e.dois ? lin('Melhor dupla', e.dois) : '') + (e.todos.cards.length > 2 ? lin('Todos, escolhendo pelo dia', e.todos) : ''));
  if (e.um.length > 1) h += box('<b>Cada cartão sozinho</b>' + e.um.map(a => row(nomes(a) + `<br><span class="small">${a.prazo} dias em média</span>`, brl(a.ganho))).join(''));
  if (db.cards.some(c => !c.off && (c.fee || c.cbTiers))) h += box(`<div class="small">Estes valores já descontam a mensalidade e somam o cashback por valor da fatura, considerando quanto cada cartão recebe na simulação. Não conta parcelas nem contas fixas, não junta gastos num cartão só para zerar a mensalidade, e a conta de uma compra única acima não usa esses dois campos.${e.um.filter(a => a.fee).map(a => ` Só ${esc(a.cards[0].name)}: mensalidade de ${brl(a.fee)} nesses 12 meses.`).join('')}</div>`);
  if (cmp.pri === 'prazo') {
    const g = estrategia(db, porMes, cmp.date || today(), taxas(), 'ganho').todos, perde = g.ganho - e.todos.ganho;
    if (perde > 0) h += box(`<b>Preço do prazo</b><div class="small">Buscando mais prazo, você deixa de ganhar ${brl(perde)} por ano. Pelo maior ganho seriam ${brl(g.ganho)} com ${g.prazo} dias em média para pagar.</div>`);
  }
  if (e.dois) {
    const ganhoDupla = e.dois.ganho - um.ganho, resto = e.todos.ganho - e.dois.ganho;
    const pz = e.dois.prazo - um.prazo, pzt = e.todos.prazo - e.dois.prazo;
    h += box(`<b>Quantos usar</b><div class="small">${cmp.pri === 'prazo' ? (pz > 0 ? `A dupla ${nomes(e.dois)} dá ${pz} dias a mais de prazo que só o ${nomes(um)}.` : `Só o ${nomes(um)} já dá o maior prazo.`) + (e.todos.cards.length > 2 ? pzt > 0 ? ` Usar todos dá mais ${pzt} dias.` : ' Um terceiro cartão não aumenta o prazo.' : '') : ''}${cmp.pri === 'prazo' ? '' : ganhoDupla > 0 ? `A dupla ${nomes(e.dois)} rende ${brl(ganhoDupla)} a mais por ano que usar só o ${nomes(um)}.` : `Usar só o ${nomes(um)} já é o melhor para o que você escolheu.`}${cmp.pri !== 'prazo' && e.todos.cards.length > 2 ? resto > 0 ? ' ' + `Usar todos rende só ${brl(resto)} a mais que a dupla.` : ' Um terceiro cartão não acrescenta nada.' : ''}</div>`);
    h += box(`<b>Calendário de uso em ${mesAno(e.ini)} (${nomes(melhorSet)})</b>` + e.trechos(melhorSet.cards).map(t => row(t.de === t.ate ? `Dia ${+t.de.slice(8)}` : `Do dia ${+t.de.slice(8)} ao ${+t.ate.slice(8)}`, `<b>${esc(t.c.name)}</b>`)).join(''));
  }
  return h;
}
const DICAS = [
  ['Se não der para pagar tudo', 'Não fique no mínimo nem no rotativo: compare o custo total (CET) do parcelamento da fatura com o de um empréstimo pessoal e escolha o mais barato.'],
  ['Confira a fatura', 'Confira cada lançamento. Se não reconhecer algum ou perder o cartão, avise o banco na hora.'],
  ['Pague sempre o total', 'O rotativo cobra muito mais do que qualquer rendimento ou cashback. Uma fatura paga pela metade apaga o ganho de anos.'],
  ['Compre logo depois do melhor dia', 'A compra feita no melhor dia de compra entra na fatura seguinte e dá o maior prazo.'],
  ['Cashback primeiro no à vista', 'Em compra pequena o cashback costuma valer mais que alguns dias a mais de prazo. Em compra grande e parcelada, compare aqui.'],
  ['Parcele sem juros só o que já cabe', 'Se a loja não dá desconto à vista e não cobra juros, parcelar deixa o dinheiro rendendo. Com juros, não vale.'],
  ['Separe o dinheiro na hora', 'Ao comprar no crédito, deixe o valor rendendo em um lugar de liquidez diária e só tire no vencimento. Sem isso não há ganho.'],
  ['Cashback do PicPay', 'Conta apenas compras no crédito feitas a partir de 30/12/2026. Pix, boleto, saque, juros, anuidade e pagamento de fatura não entram.'],
  ['Cuidado com anuidade e limite', 'Some a anuidade antes de escolher o cartão, e não gaste mais só para ganhar cashback.'],
  ['Menos cartões, menos erro', 'Se a diferença entre a dupla e todos for de poucos reais, fique com dois: um de cashback e um que feche em outra época do mês.']
];
function editTaxas() {
  const t = taxas();
  form('Rendimento usado nas contas', [
    { k: 'cdi', label: 'CDI % ao ano (vazio = automático, do Banco Central)', value: t.manual ? String(t.cdi).replace('.', ',') : '' },
    { k: 'pct', label: 'Onde o dinheiro fica rende quantos % do CDI?', value: String(t.pct).replace('.', ',') },
    { k: 'ir', label: 'Imposto de Renda', type: 'select', value: t.ir, options: [['fonte', 'Na fonte, por dia, alíquota máxima (22,5%)'], ['prazo', 'Pela tabela do prazo (22,5% a 15%)'], ['nao', 'Sem IR (isento)']] },
    { k: 'iof', label: 'Cobrar IOF se resgatar antes de 30 dias', type: 'checkbox', value: t.iof },
    { k: 'composto', label: 'Somar o rendimento ao saldo (rende sobre rendimento)', type: 'checkbox', value: !!t.composto }
  ], o => {
    const num = x => Number(x.replace('%', '').replace(',', '.'));
    o.manual = !!o.cdi.trim(); o.cdi = o.manual ? num(o.cdi) : REND.cdi; o.pct = num(o.pct);
    if (!need(o.cdi > 0 && o.cdi < 100 && o.pct > 0 && o.pct <= 300, 'Confira o CDI e o percentual.')) return false;
    db.rend = { ...o, cdiEm: o.manual ? today() : REND.cdiEm };
  });
}
function vComparar() {
  const t = taxas();
  if (!cmp.date) cmp.date = today();
  if (!cmp.mes) cmp.mes = money(gastoMedio());
  return `<h1>Comparar cartões</h1>${help('O dinheiro da compra fica rendendo só nos dias úteis dos bancos, e cada parcela sai no vencimento (ou no próximo dia útil). O app soma o rendimento líquido com o cashback, que vem como desconto na fatura seguinte. É uma estimativa: considera o CDI parado no valor informado.')}
    <div class="small">O que você quer priorizar?</div>${chips([['ganho', 'Maior ganho'], ['prazo', 'Mais prazo (liquidez)']], cmp.pri, x => cmp.pri = x)}
    <div class="hero"><label for="cv" style="margin-top:0">Valor da compra (R$)</label><input id="cv" inputmode="decimal" placeholder="0,00" value="${esc(cmp.value)}" data-m="cmp.value">
    <label for="cd">Dia da compra</label><input id="cd" type="date" value="${cmp.date}" data-m="cmp.date">
    <label for="cn">Parcelas</label><input id="cn" type="number" min="1" max="48" value="${cmp.n}" data-m="cmp.n">
    <label for="cp">Desconto à vista em % (opcional)</label><input id="cp" type="number" min="0" max="99" step="0.1" placeholder="ex.: 5" value="${esc(cmp.pct)}" data-m="cmp.pct"></div>`
    + box(`<div class="row"><span><b>CDI ${String(t.cdi).replace('.', ',')}% ao ano</b><br><span class="small">de ${br(t.cdiEm)} ${t.manual ? '(informado por você)' : ''} · rende ${String(t.pct).replace('.', ',')}% do CDI · ${t.ir === 'fonte' ? 'IR 22,5% na fonte' : t.ir === 'prazo' ? 'IR pelo prazo' : 'sem IR'} · ${t.iof ? 'com IOF' : 'sem IOF'} · ${t.composto ? 'rendimento sobre rendimento' : 'rende sobre o que falta pagar'}</span></span>${btn('Mudar', editTaxas)}</div>`)
    + `<div id="cmp">${cmpHtml()}</div><h2>Quantos cartões usar</h2><div class="hero"><label for="cm" style="margin-top:0">Quanto você gasta no cartão por mês (R$)</label><input id="cm" inputmode="decimal" value="${esc(cmp.mes)}" data-m="cmp.mes"></div><div id="est">${estHtml()}</div>`
    + '<h2>Estratégias</h2>' + box(DICAS.map(([a, b]) => `<details class="passos"><summary>${a}</summary><div class="small">${b}</div></details>`).join(''));
}

/* ---------- Faturas por cartão e por mês ---------- */
let fcard = '', fmonth = '';
function verFaturas(id) {
  const all = invoices(db).filter(i => !id || i.cardId === id), aberta = all.find(i => i.open > 0);
  fcard = id; fmonth = (aberta || all[all.length - 1] || { due: today() }).due.slice(0, 7); go('fatura');
}
const soma = (items, nome) => Object.entries(items.reduce((o, c) => { const k = nome(c); o[k] = (o[k] || 0) + c.v; return o; }, {})).sort((a, b) => b[1] - a[1]);
const partes = (lista, total) => lista.map(([t, v]) => v <= 0 ? row(esc(t), '<b class="pos">' + brl(v) + '</b>') : `${row(esc(t), '<b>' + brl(v) + '</b>')}${bar(v, total, Math.round(v / total * 100) + '% da fatura', true).replace(/ · \d+%<\/div>$/, '</div>')}`).join('');
function vFatura() {
  const all = invoices(db);
  if (fcard && !by(db.cards, fcard)) fcard = '';
  if (!fmonth) fmonth = today().slice(0, 7);
  /* só o cartão com lançamento no mês; o que está selecionado continua, para dar para trocar de mês */
  const noMes = new Set(all.filter(i => i.due.slice(0, 7) === fmonth).map(i => i.cardId));
  const cards = db.cards.filter(c => noMes.has(c.id) || c.id === fcard);
  const meus = all.filter(i => !fcard || i.cardId === fcard), doMes = meus.filter(i => i.due.slice(0, 7) === fmonth);
  const items = doMes.flatMap(i => i.items.map(c => ({ ...c, cardId: i.cardId })));
  const total = doMes.reduce((s, i) => s + i.total, 0), aberto = doMes.reduce((s, i) => s + i.open, 0);
  let h = '<h1>Faturas</h1>' + chips([['', 'Todos'], ...cards.map(c => [c.id, c.name])], fcard, v => fcard = v);
  h += `<div class="nav-mes">${btn('‹', () => { fmonth = addM(fmonth, -1); render(); }, 'round')}<b>${mesNome(fmonth)}</b>${btn('›', () => { fmonth = addM(fmonth, 1); render(); }, 'round')}</div>`;
  h += box(`<div class="row"><span><b>${fcard ? 'Fatura de ' + esc(nameOf(db.cards, fcard)) : 'Todas as faturas'}</b><br><span class="small">${!items.length ? 'Sem compras' : aberto ? 'Em aberto ' + brl(aberto) : 'Paga'}</span></span><b class="big-lim">${brl(total)}</b></div>`);
  if (items.length && total > 0) {
    if (!fcard) h += box(head('Quanto é de cada cartão') + partes(soma(items, c => nameOf(db.cards, c.cardId)), total));
    h += box(head('Por categoria') + partes(soma(items, c => c.cat || 'Geral'), total));
    h += box(head('Por tipo') + partes(soma(items, c => c.cbk ? 'Cashback' : c.refund ? 'Estorno' : c.key.startsWith('fix:') ? 'Conta fixa' : c.part ? 'Parcelado' : 'À vista'), total));
    if (items.some(c => c.personId)) h += box(head('De quem é') + partes(soma(items, c => c.personId ? nameOf(db.people, c.personId) : 'Meu'), total));
  }
  if (fcard) h += doMes.map(invoiceBox).join('');
  if (items.length) h += '<h2>Compras da fatura</h2>' + [...items].sort((a, b) => b.v - a.v).map(c => {
    const e = db.expenses.find(x => c.key.startsWith(x.id + ':'));
    const t = `<span class="row"><span style="text-align:left">${esc(c.desc)} ${c.part || ''}<br><span class="small">${esc([!fcard && nameOf(db.cards, c.cardId), c.cat, c.personId && nameOf(db.people, c.personId)].filter(Boolean).join(' · '))}</span></span><b>${brl(c.v)}</b></span>`;
    return e ? btn(t, () => editExpense(e), 'add') : box(t);
  }).join('');
  const porMes = soma(meus.flatMap(i => i.items.map(c => ({ ...c, m: i.due.slice(0, 7) }))), c => c.m).sort((a, b) => a[0].localeCompare(b[0]));
  if (porMes.length) h += '<h2>Mês a mês (toque para abrir)</h2>' + porMes.map(([m, v]) => btn(`<span class="row"><span>${mesNome(m)}</span><b>${brl(v)}</b></span>`, () => { fmonth = m; render(); scrollTo(0, 0); }, m === fmonth ? 'add on-mes' : 'add')).join('');
  return h + btn('Voltar aos cartões', () => go('cartoes'), 'add');
}

/* ---------- Conferir limite com o banco ---------- */
function resultadoBanco(c) {
  if (c.bank == null) return '<div class="small">Digite o valor em uso que aparece no banco.</div>';
  const app = limitUsed(db, c.id, today()), dif = c.bank - app;
  if (!dif) return '<div class="best"><span><b class="pos">✓ Bateu com o banco.</b></span></div>';
  if (dif < 0) return `<div class="best"><span>O app tem <b class="neg">${brl(-dif)} a mais</b> que o banco. Veja se há compra repetida ou fatura já paga sem marcar.</span></div>` + btn('Ver faturas', () => verFaturas(c.id), 'add');
  return `<div class="best"><span>Falta adicionar no app: <b class="big-lim neg">${brl(dif)}</b></span></div>` + btn('Adicionar esse valor', () => {
    exp = { ...newExp(), method: 'Crédito', cardId: c.id, value: money(dif), desc: 'Ajuste com o banco' }; go('lancar');
  }, 'pri');
}
function vConferir() {
  let h = '<h1>Conferir limite</h1>' + help('No app do banco, veja quanto do limite de cada cartão está em uso e digite aqui. O app compara com o que está lançado e mostra quanto falta. Ao adicionar, confira a data e as parcelas, porque elas definem em quais faturas o valor entra.') + '<div class="grid">';
  h += db.cards.filter(c => !c.off).map(c => box(`<div class="row">${icon(c)}<span><b>${esc(c.name)}</b><br><span class="small">No app: ${brl(limitUsed(db, c.id, today()))} em uso${c.bankDate ? ' · conferido em ' + dm(c.bankDate) : ''}</span></span></div><label for="bk_${esc(c.id)}">Limite em uso no banco (R$)</label><input id="bk_${esc(c.id)}" inputmode="decimal" placeholder="0,00" value="${c.bank == null ? '' : money(c.bank)}" data-bank="${esc(c.id)}"><div id="res_${esc(c.id)}">${resultadoBanco(c)}</div>`)).join('');
  return h + '</div>';
}
// atualiza só o resultado do cartão, sem redesenhar a tela (não fecha o teclado nem perde o toque)
document.addEventListener('input', e => {
  const id = e.target.dataset.bank; if (id === undefined) return;
  const c = db.cards.find(x => String(x.id) === id), v = e.target.value.trim();
  if ((v ? cents(v) : undefined) === c.bank) return; // nada mudou: não troca o botão no meio do toque
  if (v) { c.bank = cents(v); c.bankDate = today(); } else { delete c.bank; delete c.bankDate; }
  $('#res_' + id).innerHTML = resultadoBanco(c);
});
document.addEventListener('change', e => { if (e.target.dataset.bank !== undefined) save(); });

/* ---------- Compras parceladas ---------- */
let quitadas = false;
function parcelasDe(e, all = invoices(db)) {
  return all.flatMap(i => i.items.filter(c => c.key.startsWith(e.id + ':')).map(c => ({ ...c, due: i.due }))).sort((a, b) => +a.key.split(':').pop() - +b.key.split(':').pop());
}
function verParcelas(e) {
  const d = $('#dlg'), l = parcelasDe(e);
  d.innerHTML = `<h2 style="margin-top:0">${esc(e.desc || e.cat)}</h2><div class="small">${brl(e.value)} em ${e.n}x · ${esc(nameOf(db.cards, e.cardId))} · compra em ${br(e.date)}${e.personId ? ' · ' + esc(nameOf(db.people, e.personId)) + ' paga' : ''}</div>`
    + l.map(c => row(`${c.part} · fatura ${br(c.due)}<br><span class="small">${c.paid ? '✓ Fatura paga' : 'Em aberto'}${c.personId || c.cat === 'Por Fora' ? (got(c.key) >= c.v ? ' · já recebido' : got(c.key) ? ' · recebido ' + brl(got(c.key)) : ' · a receber') : ''}</span>`, `<b>${brl(c.v)}</b>`)).join('')
    + btn('Editar compra', () => { d.close(); editExpense(e); }, 'pri') + btn('Fechar', () => d.close(), 'add');
  d.showModal();
}
function sugestoes() {
  const l = findInstallments(db, today().slice(0, 7));
  if (!l.length) return '';
  const curto = m => MES[+m.slice(5) - 1].slice(0, 3) + '/' + m.slice(2, 4);
  return '<h2>Parecem parcelas</h2><div class="small">Valores iguais em meses seguidos, lançados um a um. Confirme só o que for compra parcelada (assinatura não é).</div>' + l.map(g => box(row(`<b>${g.n}x de ${brl(g.v)}</b><br><span class="small">${esc(nameOf(db.cards, g.cardId))} · ${esc(g.cat)} · ${curto(g.from)} a ${curto(g.to)}</span>`, `<b>${brl(g.v * g.n)}</b>`)
    + `<div class="acts">${btn('É parcelada', () => form('Compra parcelada', [{ k: 'desc', label: 'O que foi comprado?', value: '' },
      ...(g.cat === 'Por Fora' || g.personId ? [{ k: 'p', label: 'Quem vai te pagar?', type: 'select', value: g.personId, options: [['', 'A definir'], ...opts(db.people)] }] : [])], o => {
      joinInstallments(db, g, o.desc || 'Compra parcelada', o.p === undefined ? g.personId : o.p); toast('Virou compra parcelada');
    }))}${btn('Não é', () => { db.notParcel = db.notParcel || {}; db.notParcel[g.id] = 1; commit(); })}</div>`)).join('');
}
function vParcelas() {
  const all = invoices(db);
  const compras = db.expenses.filter(e => e.method === 'Crédito' && e.n > 1 && !e.refund).map(e => {
    const l = parcelasDe(e, all), pagas = l.filter(c => c.paid), falta = l.filter(c => !c.paid).reduce((s, c) => s + c.v, 0);
    return { e, l, pagas: pagas.length, falta };
  }).sort((a, b) => b.e.date.localeCompare(a.e.date));
  const abertas = compras.filter(x => x.falta > 0), lista = quitadas ? compras.filter(x => x.falta <= 0) : abertas;
  const o = taxas(), hoje = today();
  compras.forEach(x => { x.card = by(db.cards, x.e.cardId); const liquidas = x.l.map(c => ({ ...c, v: c.v + db.expenses.filter(r => r.refund && r.ref === c.key).reduce((s, r) => s + r.value, 0) })); x.g = ganhoParcelas(x.card, liquidas, hoje, o); });
  const soma = (l, f) => l.reduce((s, x) => s + f(x), 0);
  let h = '<h1>Compras parceladas</h1>' + box(row('<b>Ainda falta pagar</b>', `<b class="big-lim">${brl(soma(abertas, x => x.falta))}</b>`) + `<div class="small">${abertas.length} ${abertas.length === 1 ? 'compra em andamento' : 'compras em andamento'}</div>`
    + row('Cashback total', `<b class="pos">${brl(soma(compras, x => x.g.cashback))}</b>`) + row('Rendimento possível até quitar', `<b class="pos">${brl(soma(abertas, x => x.g.rend))}</b>`) + row('<b>Ganho possível</b>', `<b class="pos">${brl(soma(compras, x => x.g.cashback) + soma(abertas, x => x.g.rend))}</b>`)
    + '<div class="small">Rendimento líquido estimado, se o dinheiro das parcelas em aberto ficar aplicado de hoje até cada vencimento. O cashback vale só para compras lançadas a partir de 30/12/2026 às 13h43. Nas compras que outra pessoa paga, o rendimento só existe se ela te entregar o dinheiro antes do vencimento.</div>');
  const porCartao = [...new Set(compras.filter(x => x.falta > 0 || x.g.cashback).map(x => x.e.cardId))];
  if (porCartao.length) h += '<h2>Por cartão</h2>' + porCartao.map(id => { const l = abertas.filter(x => x.e.cardId === id), card = by(db.cards, id);
    return box(row(`<b>${esc(nameOf(db.cards, id))}</b><br><span class="small">${card ? 'vence dia ' + card.due + ' · ' + (card.cb ? esc(String(card.cb).replace('.', ',')) + '% de cashback' : 'sem cashback') : ''}</span>`, `<b>${brl(soma(l, x => x.falta))}</b><br><span class="small">falta pagar</span>`) + row('Cashback', brl(soma(compras.filter(x => x.e.cardId === id), x => x.g.cashback))) + row('Rendimento possível', brl(soma(l, x => x.g.rend)))); }).join('') + '<h2>Compras</h2>';
  h += chips([['a', 'Em andamento'], ['q', 'Quitadas']], quitadas ? 'q' : 'a', v => quitadas = v === 'q');
  h += lista.map(({ e, l, pagas, falta, g }) => box(`${row(`<b>${esc(e.desc || e.cat)}</b><br><span class="small">${esc(nameOf(db.cards, e.cardId))} · ${dm(e.date)}${e.personId ? ' · ' + esc(nameOf(db.people, e.personId)) + ' paga' : ''}</span>`, `<b>${brl(e.value)}</b><br><span class="small">${e.n}x de ${brl(l.length ? l[l.length - 1].v : 0)}</span>`)}${bar(pagas, l.length, `${pagas} de ${l.length} pagas · falta ${brl(falta)}`, true)}${g.proxima ? row('Próxima parcela', 'fatura ' + br(g.proxima)) + row('Última parcela', 'fatura ' + br(g.ultima)) : ''}${row('Cashback', brl(g.cashback))}${g.proxima ? row('Rendimento possível', brl(g.rend)) + row('<b>Ganho possível</b>', `<b class="pos">${brl(g.total)}</b>`) : ''}<div class="acts">${btn('Ver parcelas', () => verParcelas(e))}${btn('Editar', () => editExpense(e))}</div>`)).join('')
    || box(quitadas ? 'Nenhuma compra quitada ainda.' : 'Nenhuma compra parcelada em andamento. Lance uma despesa no crédito com 2 parcelas ou mais.');
  return h + sugestoes();
}

/* ---------- Receitas ---------- */
function editIncome(i) {
  form('Editar receita', [{ k: 'desc', label: 'Descrição', value: i.desc }, { k: 'value', label: 'Valor', type: 'money', value: i.value },
    { k: 'date', label: 'Dia', type: 'date', value: i.date }, { k: 'accountId', label: 'Conta', type: 'select', value: i.accountId, options: opts(db.accounts) },
    { k: 'fora', label: 'É pagamento por fora (dinheiro de outra pessoa)', type: 'checkbox', value: receitaFora(i) }],
  o => { if (!need(o.value > 0 && o.date, 'Preencha valor e dia.')) return false; Object.assign(i, o); },
  () => { if (!sure('Remover esta receita?')) return false; db.incomes = db.incomes.filter(x => x !== i); });
}
function vReceitas() {
  const accs = opts(db.accounts);
  if (!accs.some(a => a[0] === inc.accountId)) inc.accountId = accs.length ? accs[0][0] : '';
  let h = `<h1>Nova receita</h1><div class="hero"><label for="iv" style="margin-top:0">Valor (R$)</label><input id="iv" inputmode="decimal" placeholder="0,00" value="${esc(inc.value)}" data-m="inc.value"><label for="id">Dia (pode ser futuro)</label><input id="id" type="date" value="${inc.date}" data-m="inc.date"></div>
  <label for="is">Descrição</label><input id="is" value="${esc(inc.desc)}" data-m="inc.desc"><label>Entra em qual conta?</label>${chips(accs, inc.accountId, v => inc.accountId = v)}`;
  h += btn('Lançar receita', () => {
    const value = cents(inc.value);
    if (!need(value > 0, 'Digite o valor.') || !need(inc.date, 'Escolha o dia.') || !need(inc.accountId, 'Cadastre uma conta.')) return;
    db.incomes.push({ id: uid(), ts: Date.now(), value, date: inc.date, desc: inc.desc.trim(), accountId: inc.accountId });
    const quando = inc.date;
    inc = newInc(); commit(); toast('Receita lançada'); avisaAntigo(quando);
  }, 'pri');
  const list = [...db.incomes].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 24);
  if (list.length) h += '<h2>Receitas (toque para editar)</h2>' + list.map(i => btn(`<span class="row"><span style="text-align:left">${br(i.date)} · ${esc(i.desc || 'Receita')}</span><b>${brl(i.value)}</b></span>`, () => editIncome(i), 'add')).join('');
  return h;
}

/* ---------- Saldo ---------- */
function editAccount(a) {
  form(a ? 'Editar conta' : 'Nova conta', [{ k: 'name', label: 'Nome da conta', value: a && a.name }], o => {
    if (!need(o.name, 'Dê um nome.')) return false;
    if (a) a.name = o.name; else db.accounts.push({ id: uid(), name: o.name });
  }, a && (() => {
    if (db.accounts.filter(x => !x.off).length < 2) { alert('Deixe pelo menos uma conta.'); return false; }
    if (db.cards.some(c => !c.off && c.accountId === a.id) || db.fixed.some(f => !f.end && (f.mode === 'conta' || f.mode === 'receita') && f.accountId === a.id)) { alert('Troque antes a conta nos cartões e contas fixas que usam esta.'); return false; }
    if (!sure('Remover a conta? O histórico é mantido. Passe o saldo dela para outra conta e salve o saldo do dia.')) return false;
    a.off = true;
  }));
}
function vSaldo() {
  const ev = events(db), saved = db.snaps[snapDate];
  let total = 0;
  let h = `<h1>Saldo do dia</h1><input type="date" id="sd" aria-label="Dia" value="${snapDate}" data-m="snapDate" data-r>` + '<div class="box" style="margin-top:8px">';
  if (!aberto) h += '<div class="small">O saldo está fechado. Abra para ver e salvar o saldo de cada conta.</div>' + botaoSaldo('pri');
  else db.accounts.filter(a => !a.off).forEach(a => {
    const v = saved ? saved.values[a.id] || 0 : balance(db, snapDate, a.id, ev);
    total += v;
    h += `<div class="row"><span>${esc(a.name)}</span><input style="width:150px;text-align:right" inputmode="decimal" aria-label="Saldo ${esc(a.name)}" data-acc="${a.id}" value="${money(v)}"></div>`;
  });
  if (aberto) h += row('<b>Total</b>', `<b id="tot">${tot(total)}</b>`) + `<div class="small">${saved ? 'Saldo salvo por você neste dia.' : 'Calculado pelo app. Confira no banco e salve.'}</div>` + botaoSaldo();
  h += '</div>';
  if (aberto) h += btn('Salvar saldo do dia', () => {
    if (!need(snapDate && snapDate <= today(), 'Só dá para salvar saldo de hoje ou de dias passados.')) return;
    const values = {};
    document.querySelectorAll('[data-acc]').forEach(el => values[el.dataset.acc] = cents(el.value));
    db.snaps[snapDate] = { values, ts: Date.now() }; commit(); toast('Saldo salvo');
  }, 'pri');
  h += btn('+ Nova conta', () => editAccount(), 'add') + btn('Editar ou remover contas', () => form('Qual conta?', [{ k: 'id', label: 'Conta', type: 'select', options: opts(db.accounts) }], o => { setTimeout(() => editAccount(by(db.accounts, o.id))); }), 'add');
  const now = today(), next = ev.filter(e => (e.date > now || e.pending) && e.type !== 'recebido').slice(0, 30);
  let run = balance(db, now, null, ev);
  h += '<h2>Projeção</h2>' + box(row('<b>Hoje</b>', `<b>${tot(run)}</b>`) + (next.map(e => {
    run += e.v;
    return `<div class="row"><span>${dm(e.date)} ${esc(e.desc)}<br><span class="small">${esc(nameOf(db.accounts, e.accountId))}${e.pending ? ' · vencida, não marcada como paga' : ''}</span></span><span style="text-align:right">${e.v < 0 ? '−' : '+'} ${money(Math.abs(e.v))}<br><b>${totN(run, money)}</b></span></div>`;
  }).join('') || '<div>Nada previsto.</div>'));
  h += btn('+ Entrada prevista', () => { inc = newInc(); tab = 'receitas'; render(); }, 'add') + btn('+ Saída prevista', () => { exp = newExp(); exp.method = 'Pix'; tab = 'lancar'; render(); }, 'add');
  const hist = Object.keys(db.snaps).sort().reverse().slice(0, 30);
  if (hist.length) h += '<h2>Histórico salvo</h2>' + hist.map(d => btn(`<span class="row"><span>${br(d)}</span><b>${tot(Object.values(db.snaps[d].values).reduce((a, v) => a + v, 0))}</b></span>`, () => { snapDate = d; render(); scrollTo(0, 0); }, 'add')).join('');
  return h;
}

/* ---------- Contas fixas ---------- */
const MODES = { conta: 'Descontar da conta', receita: 'Entrada todo mês (salário)', cartao: 'Lançar no cartão', lembrete: 'Só lembrete' };
function editFixed(f) {
  if (f && f.next && by(db.fixed, f.next)) return editFixed(by(db.fixed, f.next));
  const cur = today().slice(0, 7);
  const n = f || { name: '', day: 10, mode: 'conta', accountId: (db.accounts[0] || {}).id, cardId: '', auto: true, start: cur, values: [] };
  const from = n.start > cur ? n.start : cur;
  form(f ? 'Editar conta fixa' : 'Nova conta fixa', [
    { k: 'name', label: 'Nome', value: n.name }, { k: 'value', label: 'Valor por mês', type: 'money', value: f ? fixedValue(n, from) : 0 },
    { k: 'from', label: f ? 'Este valor vale a partir do mês' : 'Começa no mês', type: 'month', value: from },
    { k: 'day', label: 'Dia do vencimento', type: 'number', value: n.day },
    { k: 'mode', label: 'O que o app faz?', type: 'select', value: n.mode, options: Object.entries(MODES) },
    { k: 'accountId', label: 'Conta (de onde sai ou onde entra)', type: 'select', value: n.accountId, options: opts(db.accounts) },
    { k: 'cardId', label: 'Se for no cartão: qual', type: 'select', value: n.cardId, options: [['', '—'], ...opts(db.cards)] },
    { k: 'auto', label: 'Lançar automaticamente no dia', type: 'checkbox', value: n.auto !== false }
  ], o => {
    if (!need(o.name && o.value > 0 && /^\d{4}-\d{2}$/.test(o.from), 'Preencha nome, valor e mês (AAAA-MM).') || !need(day(o.day), 'Dia de 1 a 31.')) return false;
    if (!need(o.mode !== 'cartao' || o.cardId, 'Escolha o cartão.')) return false;
    const { value, from: m, ...rest } = o;
    if (f) {
      const values = [...f.values.filter(x => x.from < m), { from: m, v: value }];
      const troca = o.mode !== f.mode && (o.mode === 'cartao' || f.mode === 'cartao');
      if (!need(!troca || !f.end, 'Esta conta foi encerrada. Para mudar entre conta e cartão, crie uma nova.')) return false;
      let de = f.start;
      if (troca) {
        // a nova forma só vale depois do último mês já pago, na conta ou na fatura
        const pagos = [...Object.keys(db.fixedPaid).filter(k => k.startsWith(f.id + '|')).map(k => k.split('|')[1]),
          ...db.paid.flatMap(p => p.items).filter(i => i.key.startsWith(`fix:${f.id}:`)).map(i => i.key.split(':')[2])].sort();
        const ultimo = pagos.pop();
        de = ultimo && ultimo >= cur ? addM(ultimo, 1) : cur;
        if (f.mode === 'cartao') while (dayIn(de, f.day) <= today()) de = addM(de, 1);
      }
      if (de > f.start) {
        const nova = { ...f, ...rest, id: f.id + '~', start: de, values }; // id fixo: dois aparelhos não criam duas
        db.fixed.push(nova); f.end = de; f.next = nova.id;
        toast('A mudança vale a partir de ' + mesNome(de));
      } else {
        Object.assign(f, rest);
        f.values = values;
        // não recua para os meses que ainda são da conta que esta substituiu
        const ant = db.fixed.find(x => x.next === f.id), ini = ant && ant.end > m ? ant.end : m;
        if (ini < f.start) f.start = ini;
      }
    } else db.fixed.push({ id: uid(), ...rest, start: m, values: [{ from: m, v: value }] });
    applyDue(db);
  }, f && (() => {
    if (!sure('Remover? O que já foi pago continua no histórico.')) return false;
    f.end = today().slice(0, 7);
    if (!db.fixedPaid[f.id + '|' + f.end] && f.start >= f.end) db.fixed = db.fixed.filter(x => x !== f);
  }));
}
function vFixas() {
  const cur = today().slice(0, 7);
  let h = '<h1>Contas fixas</h1>';
  const c = custoAnual(db);
  if (c.fixas.length || c.cartoes.length) h += box('<h2>Quanto custa por ano</h2>' + c.fixas.map(x => row(esc(x.nome), brl(x.ano))).join('') + (c.fixas.length ? row('<b>Contas fixas por ano</b>', `<b>${brl(c.totalFixas)}</b>`) : '')
    + c.cartoes.map(x => row(`Mensalidade ${esc(x.nome)}<br><span class="small">${[x.desde ? 'a partir de ' + mesNome(x.desde) : '', x.isenta ? 'isenta com fatura de ' + brl(x.isenta) : ''].filter(Boolean).join(' · ')}</span>`, brl(x.ano))).join('')
    + '<div class="small">Valor de hoje × 12. Vale revisar o que você não usa e pedir desconto no que for caro.</div>');
  h += db.fixed.filter(f => !f.end || (f.next && f.end > cur)).map(f => {
    const ym = f.start > cur ? f.start : cur, k = f.id + '|' + ym, paid = db.fixedPaid[k];
    const how = f.mode === 'receita' ? 'Entra em ' + esc(nameOf(db.accounts, f.accountId)) : f.mode === 'conta' ? 'Desconta de ' + esc(nameOf(db.accounts, f.accountId)) : f.mode === 'cartao' ? 'No cartão ' + esc(nameOf(db.cards, f.cardId)) : 'Só lembrete';
    return box(`<div class="row"><span><b>Dia ${f.day} · ${esc(f.name)}</b><br><span class="small">${how}${f.end ? ' · só até ' + mesNome(addM(f.end, -1)) : ''}${paid ? ' · ' + (f.mode === 'receita' ? 'recebido ' : 'paga ') + mesNome(ym) : ''}</span></span><b>${brl(fixedValue(f, ym) || 0)}</b></div><div class="acts">${btn('Editar', () => editFixed(f))}${(f.mode === 'conta' || f.mode === 'receita') && !paid ? btn(f.mode === 'receita' ? 'Marcar recebido' : 'Marcar paga', () => { db.fixedPaid[k] = { v: fixedValue(f, ym), date: today(), accountId: f.accountId, name: f.name, in: f.mode === 'receita', ts: Date.now() }; commit(); }) : ''}${paid ? btn('Desfazer', () => { delete db.fixedPaid[k]; f.auto = false; commit(); alert('Desliguei o lançamento automático desta conta.'); }) : ''}</div>`);
  }).join('');
  return h + btn('+ Nova conta fixa', () => editFixed(), 'add');
}

/* ---------- Resumo ---------- */
const monthNav = () => `<div class="nav">${btn('‹', () => { month = addM(month, -1); render(); })}<b>${mesNome(month)}</b>${btn('›', () => { month = addM(month, 1); render(); })}</div>`;
function vResumo() {
  const s = monthSummary(db, month);
  let h = '<h1>Resumo</h1>' + monthNav();
  h += `<div class="hero">Sobra do mês<b class="big">${brl(s.sobra)}</b>${db.meta ? 'Meta: ' + brl(db.meta) + (s.sobra >= db.meta ? ' · dentro da meta' : ' · faltam ' + brl(db.meta - s.sobra)) : ''}</div>`;
  const cur = today().slice(0, 7), titulo = month < cur ? 'Como o mês fechou' : 'Previsão até o fim do mês';
  const sinal = v => (v < 0 ? '− ' : '+ ') + brl(Math.abs(v));
  h += box(`<h2>${titulo}</h2>` + (s.hoje != null ? row('Já aconteceu (até hoje)', `<b class="${s.hoje < 0 ? 'neg' : 'pos'}">${brl(s.hoje)}</b>`) : '')
    + row('Saldo antes do mês', tot(s.ini)) + row('Entradas na conta', sinal(s.entradas)) + row('Recebido por fora', sinal(s.recebido)) + row('Saídas da conta', sinal(-s.saidas))
    + (s.ajuste ? row('Ajuste do saldo salvo<br><span class="small">o que não foi lançado</span>', sinal(s.ajuste)) : '')
    + row('Saldo no fim do mês', tot(s.fim)) + botaoSaldo() + row(`<b>${s.sobra < 0 ? 'Faltou' : 'Sobrou'}</b>`, `<b class="${s.sobra < 0 ? 'neg' : 'pos'}">${brl(s.sobra)}</b>`));
  if (month >= cur) {
    const e = estimativa(db, month);
    if (e.total) h += box('<h2>Com os gastos do dia a dia</h2>' + row('Gasto seu num mês típico<br><span class="small">mediana dos últimos 3 meses fechados</span>', brl(e.tipico)) + row('Ainda não lançado neste mês', brl(e.mes)) + (month > cur ? row('Somado desde hoje', brl(e.total)) : '')
      + row('<b>Saldo no fim do mês, com a estimativa</b>', `<b>${tot(s.fim - e.total)}</b>`) + '<div class="small">É uma estimativa. Quanto mais você lançar, menor ela fica.</div>');
  }
  if (s.falta || s.vencidas) h += box((s.falta ? row('Ainda falta te pagarem', brl(s.falta)) + row('Sobra se te pagarem', `<b>${brl(s.sobra + s.falta)}</b>`) : '')
    + (s.vencidas ? row('<b class="neg">Vencido e não pago</b>', `<b class="neg">${brl(s.vencidas)}</b>`) : ''));
  h += box('<h2>Gastos e receitas do mês</h2>' + row('Receitas lançadas', brl(s.entrou)) + row('Gastos (faturas no vencimento)', brl(s.saiu)));
  const agora = byCategory(db, month), antes = byCategory(db, addM(month, -1));
  const nomes = [...new Set([...Object.keys(agora), ...Object.keys(antes)])].filter(c => agora[c] || antes[c]).sort((a, b) => (agora[b] || 0) - (agora[a] || 0));
  if (nomes.length) h += `<h2>Comparado com ${MES[+addM(month, -1).slice(5) - 1].toLowerCase()}</h2>` + box(nomes.map(c => { const d = (agora[c] || 0) - (antes[c] || 0); return row(`${esc(c)}<br><span class="small">antes ${brl(antes[c] || 0)}</span>`, `<b>${brl(agora[c] || 0)}</b><br><span class="small ${d > 0 ? 'neg' : 'pos'}">${d > 0 ? '▲ ' : d < 0 ? '▼ ' : ''}${brl(Math.abs(d))}</span>`); }).join(''));
  h += btn('Quem me deve', () => go('fora'), 'pri');
  const inv = invoices(db).filter(i => i.due.slice(0, 7) === month);
  if (inv.length) h += '<h2>Faturas do mês</h2>' + inv.map(invoiceBox).join('');
  const lem = db.fixed.filter(f => f.mode === 'lembrete' && f.start <= month && (!f.end || month < f.end));
  if (lem.length) h += '<h2>Lembretes</h2>' + box(lem.map(f => row(`Dia ${f.day} · ${esc(f.name)}`, brl(fixedValue(f, month) || 0))).join(''));
  return h;
}

/* ---------- Mais ---------- */
function editPerson(p) {
  form(p ? 'Editar pessoa' : 'Nova pessoa', [{ k: 'name', label: 'Nome', value: p && p.name }], o => {
    if (!need(o.name, 'Digite o nome.')) return false;
    if (p) p.name = o.name; else { const id = uid(); db.people.push({ id, name: o.name }); exp.personId = id; }
  }, p && (() => {
    if (!sure('Remover da lista? As compras continuam na fatura e passam a contar como suas.')) return false;
    db.expenses.forEach(e => { if (e.personId === p.id) { e.personId = ''; if (e.cat === 'Por Fora') e.cat = 'Geral'; } });
    db.paid.forEach(x => x.items.forEach(i => { if (i.personId === p.id) { i.personId = ''; if (i.cat === 'Por Fora') i.cat = 'Geral'; } }));
    db.people = db.people.filter(x => x !== p);
  }));
}
/* por fora: a pessoa pode pagar em partes; cada pagamento é uma entrada separada */
const gotKeys = k => Object.keys(db.received).filter(x => x === k || x.startsWith(k + '#'));
const got = k => gotKeys(k).reduce((s, x) => s + db.received[x].v, 0);
function receive(items, name, sugerido) {
  const pend = items.reduce((s, o) => s + o.v - got(o.key), 0);
  const din = db.accounts.find(a => !a.off && (a.id === 'din' || /dinheiro/i.test(a.name)));
  form('Recebimento de ' + name, [{ k: 'v', label: `Quanto a pessoa pagou (falta ${brlRaw(pend)})`, type: 'money', value: sugerido || pend }, { k: 'date', label: 'Recebido em', type: 'date', value: today() }, { k: 'accountId', label: 'Entrou na conta', type: 'select', value: din && din.id, options: opts(db.accounts) }], r => {
    if (!need(r.v > 0 && r.v <= pend, 'Digite um valor até ' + brlRaw(pend) + '.') || !need(r.date, 'Escolha a data.')) return false;
    let rest = r.v;
    items.forEach(o => {
      const v = Math.min(rest, o.v - got(o.key)); if (v <= 0) return;
      const k = db.received[o.key] ? o.key + '#' + uid() : o.key;
      db.received[k] = { v, date: r.date, accountId: r.accountId, name, ts: Date.now() }; rest -= v;
    });
  });
}
function definirQuem(itens) {
  const ids = new Set(itens.map(o => db.expenses.find(e => o.key === e.id || o.key.startsWith(e.id + ':'))).filter(Boolean).map(e => e.id));
  form('Quem paga estes?', [{ k: 'p', label: `${ids.size} lançamentos sem nome`, type: 'select', options: opts(db.people) }], o => {
    if (!need(o.p, 'Escolha a pessoa.') || !sure(`Passar os ${ids.size} lançamentos para ${nameOf(db.people, o.p)}?`)) return false;
    db.expenses.forEach(e => { if (ids.has(e.id)) e.personId = o.p; });
    db.paid.forEach(p => p.items.forEach(i => { if (ids.has(moveKey(i))) i.personId = o.p; }));
  });
}
function cobrar(nome, compras, ateMes, total) {
  const linhas = compras.map(g => `• ${g.desc}: falta ${brlRaw(g.itens.reduce((s, o) => s + Math.max(0, o.v - got(o.key)), 0))}`);
  const texto = `Oi, ${nome}! Segue o que está em aberto:\n${linhas.join('\n')}\n\n${ateMes ? `Até ${mesNome(month)}: ${brlRaw(ateMes)}\n` : ''}Total: ${brlRaw(total)}`;
  if (navigator.share) return navigator.share({ text: texto }).catch(() => {});
  window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank', 'noopener');
}
function vFora() {
  const owed = [];
  invoices(db).forEach(i => i.items.forEach(c => { if (c.personId || c.cat === 'Por Fora') owed.push({ ...c, date: i.due }); }));
  db.expenses.filter(e => e.method !== 'Crédito' && (e.personId || e.cat === 'Por Fora')).forEach(e => owed.push({ key: e.id, v: e.value, desc: e.desc || e.cat, personId: e.personId, date: e.date, part: '' }));
  owed.splice(0, owed.length, ...netRefunds(owed).filter(o => o.date >= foraDesde(db) && (o.v > 0 || got(o.key) > 0)));
  owed.sort((a, b) => a.date.localeCompare(b.date));
  const limit = dayIn(month, 31);
  const aberto = o => o.v - got(o.key), soma = l => l.reduce((s, o) => s + Math.max(0, aberto(o)), 0);
  let h = '<h1>Por Fora</h1>' + box(row('<b>Falta te pagarem, no total</b>', `<b class="big-lim">${brl(soma(owed))}</b>`) + `<div class="small">Conta o que vence de ${br(foraDesde(db))} em diante, incluindo os próximos meses.</div>` + btn('Mudar a data inicial', () => form('Contar Por Fora a partir de', [{ k: 'd', label: 'Data inicial', type: 'date', value: foraDesde(db) }], o => { if (!need(o.d, 'Escolha a data.')) return false; db.foraDesde = o.d; }), 'link')) + monthNav() + '<div class="small">A lista mostra o que está pendente até o fim do mês escolhido.</div>';
  const people = [...db.people, ...(owed.some(o => !o.personId && aberto(o) > 0) ? [{ id: '', name: 'A definir' }] : [])];
  h += people.map(p => {
    const open = o => o.v - got(o.key);
    const list = owed.filter(o => (o.personId || '') === p.id && o.date <= limit && (open(o) > 0 || o.date.slice(0, 7) === month));
    const due = list.filter(o => open(o) > 0), pend = due.reduce((s, o) => s + open(o), 0);
    const todos = owed.filter(o => (o.personId || '') === p.id), falta = soma(todos), pagou = todos.reduce((s, o) => s + got(o.key), 0);
    // cada compra, juntando os cartões em que foi dividida (mesma descrição)
    const compras = [...todos.reduce((m, o) => { const k = o.desc.trim().toLowerCase(); const g = m.get(k) || { desc: o.desc, itens: [] }; g.itens.push(o); return m.set(k, g); }, new Map()).values()].filter(g => soma(g.itens) > 0);
    const resumo = compras.map(g => {
      const total = g.itens.reduce((s, o) => s + o.v, 0), pg = g.itens.reduce((s, o) => s + got(o.key), 0), prox = g.itens.filter(o => aberto(o) > 0).length;
      return `<div class="compra">${row(`<b>${esc(g.desc)}</b>`, `falta <b>${brl(total - pg)}</b>`)}${bar(pg, total, `Pagou ${brl(pg)} de ${brl(total)} · ${prox} ${prox > 1 ? 'parcelas' : 'parcela'} em aberto`, true)}</div>`;
    }).join('');
    const cabeca = row(`<b>${esc(p.name)}</b>`, `falta <b class="big-lim">${brl(falta)}</b>`) + `<div class="small">Já pagou ${brl(pagou)} · até ${mesNome(month)}: ${brl(pend)}</div>`
      + (falta && p.id ? btn('Enviar cobrança (WhatsApp)', () => cobrar(p.name, compras, pend, falta), 'add') : '')
      + (falta ? btn('Recebi um pagamento', () => receive(todos.filter(o => aberto(o) > 0), p.name, pend || soma(todos.filter(o => o.date.slice(0, 7) === (todos.find(x => aberto(x) > 0) || o).date.slice(0, 7)))), 'pri') : '') + resumo;
    return box(cabeca + (list.length ? '<h3>Parcelas até este mês</h3>' : '') + list.map(o => `<div class="row"><span>${dm(o.date)} ${esc(o.desc)} ${o.part}<br><span class="small">${brl(o.v)}${got(o.key) && open(o) > 0 ? ' · pagou ' + brl(got(o.key)) + ', falta ' + brl(open(o)) : ''}</span></span>${open(o) <= 0
      ? btn('Recebido ✓', () => { if (sure('Voltar para pendente?')) { gotKeys(o.key).forEach(k => delete db.received[k]); commit(); } })
      : btn('Recebi', () => receive([o], p.name))}${db.expenses.some(e => o.key === e.id || o.key.startsWith(e.id + ':')) ? btn('Editar', () => editExpense(db.expenses.find(e => o.key === e.id || o.key.startsWith(e.id + ':')))) : ''}</div>`).join('') +
      (!p.id && falta && db.people.length ? btn('Definir quem paga estes', () => definirQuem(todos), 'add') : '') +
      (p.id ? `<div class="acts">${btn('+ Lançar', () => { exp = newExp(); exp.cat = 'Por Fora'; exp.personId = p.id; tab = 'lancar'; render(); })}${btn('Editar nome', () => editPerson(p))}${btn('Remover', () => { editPerson(p); $('#rm').click(); })}</div>` : ''));
  }).join('');
  return h + btn('+ Nova pessoa', () => editPerson(), 'add');
}
function vFluxo() {
  const ev = events(db), mov = ev.filter(e => e.date.slice(0, 7) === month && e.type !== 'transf').map(e => e.date);
  const days = [...new Set([...mov, ...Object.keys(db.snaps).filter(d => d.slice(0, 7) === month)])].sort();
  const sum = (d, t) => { const v = ev.filter(e => e.date === d && t.includes(e.type)).reduce((s, e) => s + Math.abs(e.v), 0); return v ? money(v) : ''; };
  // nos dias com saldo salvo, mostra quanto ele difere da conta feita com os lançamentos
  const ajuste = d => {
    if (!db.snaps[d]) return '';
    const vespera = new Date(Date.parse(d) - 864e5).toISOString().slice(0, 10);
    if (!lastSnap(db, vespera)) return '<br><span class="small">✓</span>';
    const conta = balance(db, vespera, null, ev) + ev.filter(e => e.date === d && !e.pending).reduce((s, e) => s + e.v, 0);
    const dif = balance(db, d, null, ev) - conta;
    return `<br><span class="small">✓${dif ? ' ' + (dif > 0 ? '+' : '') + (db.prefs.hide ? '••' : money(dif)) : ''}</span>`;
  };
  const p = painelMes(db, month);
  const resumo = box(head('Resumo do mês') + row('<b>Entrou no total</b>', `<b>${brl(p.entrouTotal)}</b>`) + row('<b>Saiu no total</b>', `<b>${brl(p.gastoTotal)}</b>`) + row('Por fora (sai das entradas e das saídas)', '− ' + brl(p.foraMes))
    + row('Entrada sua', brl(p.entrou)) + row('Saída sua', brl(p.gasto)) + (p.ajuste ? row('Ajuste (saldo salvo ou data do pagamento)', brl(p.ajuste)) : '')
    + row(`<b>${p.sobra < 0 ? 'Faltou' : 'Sobrou'}</b>`, `<b class="${p.sobra < 0 ? 'neg' : 'pos'}">${brl(p.sobra)}</b>`));
  return '<h1>Fluxo do dia a dia</h1>' + monthNav() + botaoSaldo() + resumo + help('O <b>✓</b> marca o dia em que você salvou o saldo. O saldo salvo vale mais que a conta dos lançamentos até aquele dia, e o número ao lado do ✓ mostra a diferença.') + box(`<div class="scroll"><table class="fluxo"><tr><th>Dia</th><th>Entrada</th><th>Saída</th><th>Diário</th><th>Saldo</th></tr>${days.map(d => `<tr><td>${d.slice(8)}</td><td>${sum(d, ['entrada', 'recebido'])}</td><td>${sum(d, ['saida'])}</td><td>${sum(d, ['diario'])}</td><td>${totN(balance(db, d, null, ev), money)}${ajuste(d)}</td></tr>`).join('')}</table></div>${days.length ? '' : '<div class="small">Sem movimentos neste mês.</div>'}`);
}
function vAno() {
  const cards = db.cards, inv = invoices(db).filter(i => i.due.startsWith(String(year)));
  const get = (c, m) => inv.filter(i => i.cardId === c && +i.due.slice(5, 7) === m).reduce((s, i) => s + i.total, 0);
  const sums = MES.map((_, i) => monthSummary(db, `${year}-${pad(i + 1)}`));
  let h = `<h1>Visão do ano</h1><div class="nav">${btn('‹', () => { year--; render(); })}<b>${year}</b>${btn('›', () => { year++; render(); })}</div><h2>Faturas por cartão</h2>`;
  h += box(`<div class="scroll"><table><tr><th>Mês</th>${cards.map(c => `<th>${esc(c.name)}</th>`).join('')}<th>Total</th></tr>${MES.map((m, i) => `<tr><td>${m.slice(0, 3)}</td>${cards.map(c => `<td>${money(get(c.id, i + 1))}</td>`).join('')}<td><b>${money(cards.reduce((s, c) => s + get(c.id, i + 1), 0))}</b></td></tr>`).join('')}<tr><td><b>Ano</b></td>${cards.map(c => `<td><b>${money(inv.filter(x => x.cardId === c.id).reduce((s, x) => s + x.total, 0))}</b></td>`).join('')}<td><b>${money(inv.reduce((s, x) => s + x.total, 0))}</b></td></tr></table></div>`);
  h += '<h2>Entrou, saiu e sobra</h2>' + box(`<div class="scroll"><table><tr><th>Mês</th><th>Entrou</th><th>Saiu</th><th>Por fora</th><th>Sobra</th></tr>${sums.map((s, i) => `<tr><td>${MES[i].slice(0, 3)}</td><td>${money(s.entrou)}</td><td>${money(s.saiu)}</td><td>${money(s.marcado)}</td><td><b>${money(s.sobra)}</b></td></tr>`).join('')}</table></div><div class="small">Sobra = saldo no fim do mês menos o saldo no fim do mês anterior.</div>`);
  return h;
}
function listEditor(title, list, fields, label) {
  return `<h2>${title}</h2>` + box(list.map((x, i) => btn(`<span class="row"><span style="text-align:left">${esc(x.name)}</span><b>${x.v ? brl(x.v) : ''}</b></span>`, () => form('Editar', fields(x), o => { if (!need(o.name, 'Preencha o nome.')) return false; Object.assign(x, o); }, () => { if (!sure('Remover?')) return false; list.splice(i, 1); }), 'add')).join('') + btn(label, () => form('Novo', fields({}), o => { if (!need(o.name, 'Preencha o nome.')) return false; list.push(o); }), 'add'));
}
const nv = x => [{ k: 'name', label: 'Nome', value: x.name }, { k: 'v', label: 'Valor', type: 'money', value: x.v }];
/* ---------- utilidades visuais ---------- */
const go = (t) => { tab = t; render(); scrollTo(0, 0); const a = $('#app'); a.classList.remove('entra'); void a.offsetWidth; a.classList.add('entra'); };
const bar = (v, max, label, goal) => { const p = max > 0 ? Math.round(v / max * 100) : 0; return `<div class="bar ${goal ? '' : p > 100 ? 'bad' : p > 80 ? 'warn' : ''}" role="img" aria-label="${p}%"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></div><div class="small">${label} · ${p}%</div>`; };
const help = t => `<details class="help"><summary>Como funciona?</summary><p>${t}</p></details>`;
const PAL = ['#0f6b35', '#9fe870', '#f1be49', '#2d8fbd', '#c2577a', '#7a5bd0', '#d9793a', '#6b7f72'];
function donut(data) {
  const tot = data.reduce((s, d) => s + d[1], 0); if (!tot) return '<div class="small">Sem gastos neste mês.</div>';
  let off = 25;
  return `<div class="donut"><svg viewBox="0 0 42 42" aria-hidden="true">${data.map((d, i) => { const p = d[1] / tot * 100, c = `<circle cx="21" cy="21" r="15.915" fill="none" stroke="${PAL[i % 8]}" stroke-width="7" stroke-dasharray="${p} ${100 - p}" stroke-dashoffset="${off}"/>`; off -= p; return c; }).join('')}</svg>
  <div>${data.map((d, i) => `<div class="row"><span><i class="dot" style="background:${PAL[i % 8]}"></i>${esc(d[0])}</span><span>${brl(d[1])} · ${Math.round(d[1] / tot * 100)}%</span></div>`).join('')}</div></div>`;
}
function chart(months) {
  const max = Math.max(1, ...months.flatMap(m => [m.in, m.out])), W = 360, H = 130, w = W / months.length;
  return `<svg class="chart" viewBox="0 0 ${W} ${H + 18}" role="img" aria-label="Entradas e saídas por mês">${months.map((m, i) => `<rect x="${i * w + 4}" y="${H - m.in / max * H}" width="${w / 2 - 5}" height="${Math.max(0, m.in / max * H)}" rx="3" fill="#0f6b35"><title>${m.l} entrou ${brl(m.in)}</title></rect><rect x="${i * w + w / 2}" y="${H - m.out / max * H}" width="${w / 2 - 5}" height="${Math.max(0, m.out / max * H)}" rx="3" fill="#f1be49"><title>${m.l} saiu ${brl(m.out)}</title></rect><text x="${i * w + w / 2}" y="${H + 14}" text-anchor="middle">${m.l}</text>`).join('')}</svg>
  <div class="small"><i class="dot" style="background:#0f6b35"></i>Entrou <i class="dot" style="background:#f1be49"></i>Saiu</div>`;
}
/* primeiro dia em que o saldo previsto fica negativo (até 12 meses) */
function firstNegative(ev) {
  const now = today(), lim = addM(now.slice(0, 7), 12) + '-28';
  let run = balance(db, now, null, ev);
  if (run < 0) return { date: now, v: run };
  const next = ev.filter(e => (e.date > now || e.pending) && e.date <= lim && e.type !== 'recebido');
  for (const e of next) { run += e.v; if (run < 0) return { date: e.date < now ? now : e.date, v: run }; }
  return null;
}
const upcoming = (ev, days) => { const now = today(), lim = new Date(Date.parse(now) + days * 864e5).toISOString().slice(0, 10); return ev.filter(e => e.date >= now && e.date <= lim && e.v < 0 && !e.paid && (e.inv || e.fixed)); };

/* ---------- Início ---------- */
const reais = v => db.prefs.hide ? '••' : Math.abs(v) >= 100000 ? (v / 100000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : Math.round(v / 100).toLocaleString('pt-BR');
function lineChart(pts) {
  const W = 360, H = 110, lo = Math.min(0, ...pts.map(p => p.v)), hi = Math.max(1, ...pts.map(p => p.v));
  const x = i => 24 + i * (W - 48) / (pts.length - 1), y = v => 20 + (hi - v) / (hi - lo) * (H - 20);
  const line = pts.map((p, i) => `${x(i)},${y(p.v)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H + 22}" role="img" aria-label="Saldo previsto no fim de cada mês">
    <line x1="10" x2="${W - 10}" y1="${y(0)}" y2="${y(0)}" stroke="var(--line)"/>
    <polygon points="${x(0)},${y(0)} ${line} ${x(pts.length - 1)},${y(0)}" fill="var(--green)" opacity=".12"/>
    <polyline points="${line}" fill="none" stroke="var(--green)" stroke-width="2.5" stroke-linejoin="round"/>
    ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="4" fill="${p.v < 0 ? '#d0342c' : 'var(--green)'}"/><text x="${x(i)}" y="${y(p.v) - 8}" text-anchor="middle">${reais(p.v)}</text><text x="${x(i)}" y="${H + 16}" text-anchor="middle">${p.l}</text>`).join('')}</svg>`;
}
const link = (t, fn) => btn(t, fn, 'link');
const head = (t, extra = '') => `<div class="head"><h2>${t}</h2>${extra}</div>`;
function vInicio() {
  const ev = events(db), now = today(), ym = now.slice(0, 7);
  if (!db.cards.length && !db.expenses.length) return `<h1>Bem-vindo</h1>${box('<h2>Comece trazendo seus dados</h2><p>Escolha o arquivo <b>meus-dados.json</b> ou um backup.</p><label for="imp">Importar arquivo</label><input type="file" id="imp">')}${btn('Começar do zero', () => go('saldo'), 'add')}${window.cloudBox ? cloudBox() : ''}`;
  const s = monthSummary(db, ym), saldo = balance(db, now, null, ev), fim = balance(db, dayIn(ym, 31), null, ev), neg = firstNegative(ev);
  const up = upcoming(ev, 15), best = bestCards(db, now)[0], mes = MES[+ym.slice(5) - 1].toLowerCase(), hora = new Date().getHours();
  let h = `<div class="top"><div><h1>${hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite'}</h1><div class="small">${mesNome(ym)}${window.cloudShort ? cloudShort() : ''}</div></div><div class="tools">${btn(svg(db.prefs.hide ? 'fechado' : 'olho'), () => { db.prefs.hide = !db.prefs.hide; commit(); }, 'round')}${btn(svg('cadeado'), lockScreen, 'round')}</div></div><div class="grid">`;
  h += `<div class="hero wide">Saldo hoje<b class="big">${tot(saldo)}</b><span class="soft">Fim de ${mes}: ${tot(fim)}</span>${botaoSaldo('noheroi')}<div class="quick">${[['lancar', 'Despesa'], ['receitas', 'Receita'], ['saldo', 'Saldo'], ['cartoes', 'Cartões']].map(([id, t]) => btn(svg(id) + `<span>${t}</span>`, () => go(id))).join('')}</div></div>`;
  if (neg) h += `<div class="box alert wide"><b>Atenção:</b> o saldo fica negativo em ${br(neg.date)}${aberto ? ` (${brlRaw(neg.v)})` : ''}. ${link('Ver o calendário', () => { month = neg.date.slice(0, 7); calDay = neg.date; go('calendario'); })}</div>`;
  h += `<div class="kpis wide">${[['Entra no mês', s.entrou, 'pos'], ['Sai no mês', s.saiu, ''], ['Falta te pagarem', s.fora.filter(f => f.date >= foraDesde(db)).reduce((t, f) => t + Math.max(0, f.v - got(f.key)), 0), ''], ['Sobra', s.sobra, s.sobra < 0 ? 'neg' : 'pos']].map(([t, v, c]) => `<div class="box"><span class="small">${t}</span><b class="${c}">${brl(v)}</b></div>`).join('')}</div>`;
  const pct = s.entrou ? Math.round(Math.max(0, s.saiu - s.marcado) / s.entrou * 100) : 0;
  h += btn('Painel do mês: o que é seu, mês a mês', () => { month = ym; go('painel'); }, 'pri wide');
  h += bloco('como', box(head('Como está o mês') + (s.entrou ? `<p class="lead">De cada R$ 100 que entram, <b>R$ ${pct}</b> são gastos seus.</p>${bar(Math.max(0, s.saiu - s.marcado), s.entrou, pct <= 70 ? 'Folga boa' : pct <= 100 ? 'Atenção: pouca folga' : 'Gastando mais do que entra')}` : '<p class="lead">Nenhuma entrada lançada neste mês.</p>') + (db.meta ? `<div class="small">${s.sobra >= db.meta ? '✓ Meta de sobra atingida' : 'Faltam ' + brl(db.meta - s.sobra) + ' para a meta de sobra'}</div>` : '')));
  h += bloco('proximos', box(head('Próximos 15 dias', link('Calendário', () => go('calendario'))) + (up.map(e => `<div class="row"><span class="date"><b>${e.date.slice(8)}</b>${MES[+e.date.slice(5, 7) - 1].slice(0, 3)}</span><span>${esc(e.desc)}</span><span>${brl(-e.v)}</span></div>`).join('') || '<div class="small">Nada a pagar.</div>') + (best ? `<div class="best"><span>Para comprar hoje use o <b>${esc(best.c.name)}</b>: só paga em ${br(best.due)}.</span></div>` : '') + btn('Me avisar um dia antes (calendário)', exportIcs, 'add')));
  const months = Array.from({ length: 6 }, (_, i) => { const m = addM(ym, i), x = monthSummary(db, m); return { l: MES[+m.slice(5) - 1].slice(0, 3), in: x.entrou, out: x.saiu, v: balance(db, dayIn(m, 31), null, ev) - estimativa(db, m).total }; });
  h += bloco('previsto', box(head('Saldo previsto', link('Ano', () => go('ano'))) + (aberto ? lineChart(months) + '<div class="small">Conta o que está lançado e uma estimativa dos gastos do dia a dia. O saldo do topo conta só o lançado.</div>' : '<div class="small">O saldo está fechado.</div>' + botaoSaldo())));
  h += bloco('fluxo', box(head('Entra x Sai') + chart(months)));
  const cat = Object.entries(byCategory(db, ym)).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
  h += bloco('categorias', box(head('Para onde vai o dinheiro', link('Extrato', () => go('extrato'))) + donut(cat)));
  const all = invoices(db), cards = db.cards.filter(c => !c.off).map(c => ({ c, n: all.find(i => i.cardId === c.id && i.open > 0) })).filter(x => x.n);
  h += bloco('faturas', box(head('Próximas faturas', link('Cartões', () => go('cartoes'))) + (cards.map(({ c, n }) => `<div class="row">${icon(c)}<span><b>${esc(c.name)}</b><br><span class="small">vence ${br(n.due)}</span></span><span>${brl(n.open)}</span></div>`).join('') || '<div class="small">Nenhuma fatura em aberto.</div>')));
  const steps = [...(window.cloudBox ? [['Entrar com Google para sincronizar', cloudOn(), () => go('ajustes')]] : []), ['Fazer um backup', !!db.prefs.backup && diffDays(db.prefs.backup, now) <= 15, () => go('ajustes')], ['Salvar o saldo desta semana', Object.keys(db.snaps).some(d => diffDays(d, now) <= 7), () => go('saldo')], ['Criar um objetivo', db.goals.length > 0, () => go('planejar')], ['Definir um limite de gasto', Object.keys(db.limits).length > 0, () => go('planejar')]];
  const done = steps.filter(x => x[1]).length;
  if (done < steps.length) h += bloco('passos', box(head('Seus próximos passos') + bar(done, steps.length, `${done} de ${steps.length} feitos`) + steps.map(([t, ok, fn]) => ok ? `<div class="step ok">✓ ${t}</div>` : btn(`○ ${t}`, fn, 'step')).join('')));
  if (db.goals.length) h += bloco('objetivos', box(head('Objetivos', link('Planejar', () => go('planejar'))) + db.goals.map(g => `<b>${esc(g.name)}</b>${bar(g.saved, g.target, brl(g.saved) + ' de ' + brl(g.target))}`).join('')));
  return h + btn('Personalizar o Início', personalizar, 'link wide') + '</div>';
}

/* ---------- Extrato ---------- */
/* Compra no cartão sai do seu bolso na fatura: cada parcela entra no mês em que vence.
   "compras" mostra o outro lado, a compra inteira no dia em que foi feita. */
function allTx(compras, ref = month) {
  const t = [], cur = today().slice(0, 7), quem = id => id ? nameOf(db.people, id) : '';
  db.expenses.filter(e => compras ? e.method === 'Crédito' : e.method !== 'Crédito').forEach(e => t.push({ type: compras ? 'compra' : 'despesa', date: compras && e.imported && e.invMonth ? dayIn(e.invMonth, 1) : e.date, desc: e.desc || e.cat, cat: e.cat, v: -e.value, sub: compras ? [nameOf(db.cards, e.cardId), e.n > 1 && e.n + 'x'].filter(Boolean).join(' · ') : e.method, who: quem(e.personId), edit: () => editExpense(e) }));
  if (compras) return t.sort((a, b) => b.date.localeCompare(a.date));
  invoices(db).forEach(inv => inv.items.forEach(c => {
    const [a, b] = c.key.split(':'), fixa = a === 'fix', f = fixa && db.fixed.find(x => String(x.id) === b), e = !fixa && db.expenses.find(x => String(x.id) === a);
    // assinatura no cartão se repete sem fim: a busca só leva até o mês que vem ou o mês aberto
    if (fixa && !c.paid && inv.due.slice(0, 7) > (ref > addM(cur, 1) ? ref : addM(cur, 1))) return;
    t.push({ type: 'despesa', date: inv.due, desc: c.desc || c.cat, cat: c.cat || 'Geral', v: -c.v, who: quem(c.personId),
      sub: [nameOf(db.cards, inv.cardId), c.part && 'parcela ' + c.part, e && !e.imported && 'compra ' + dm(e.date)].filter(Boolean).join(' · '),
      edit: () => e ? editExpense(e) : f ? editFixed(f) : (fcard = inv.cardId, fmonth = inv.due.slice(0, 7), go('fatura')) });
  }));
  const fixo = (entra, date, desc, v, accountId, f) => t.push({ type: entra ? 'receita' : 'despesa', date, desc, cat: entra ? '' : 'Fixa', v: entra ? v : -v, sub: nameOf(db.accounts, accountId), who: '', edit: () => f ? editFixed(f) : go('fixas') });
  Object.entries(db.fixedPaid).forEach(([k, p]) => fixo(p.in, p.date, p.name, p.v, p.accountId, db.fixed.find(f => String(f.id) === k.split('|')[0])));
  db.incomes.forEach(i => t.push({ type: 'receita', date: i.date, desc: i.desc || 'Receita', cat: '', v: i.value, sub: nameOf(db.accounts, i.accountId), who: '', edit: () => editIncome(i) }));
  Object.values(db.received).forEach(r => t.push({ type: 'receita', date: r.date, desc: 'Recebido: ' + r.name, cat: 'Por Fora', v: r.v, sub: nameOf(db.accounts, r.accountId), who: '', edit: () => { month = r.date.slice(0, 7); go('fora'); } }));
  db.transfers.forEach(x => t.push({ type: 'transferencia', date: x.date, desc: 'Transferência', cat: '', v: x.value, sub: nameOf(db.accounts, x.from) + ' → ' + nameOf(db.accounts, x.to), who: '', edit: () => editTransfer(x) }));
  return t.sort((a, b) => b.date.localeCompare(a.date));
}
let shown = [];
function filtered() {
  const k = q.trim().toLowerCase();
  return allTx(ftype === 'compra').filter(t => (!ftype || t.type === ftype) && (!fcat || t.cat === fcat) && (k ? `${t.desc} ${t.sub} ${t.who} ${t.cat} ${br(t.date)} ${money(Math.abs(t.v))}`.toLowerCase().includes(k) : t.date.slice(0, 7) === month));
}
const listaTx = () => box(shown.slice(0, 200).map((t, i) => `<button type="button" class="tx" data-tx="${i}"><span>${dm(t.date)} · ${esc(t.desc)}<br><span class="small">${esc([t.cat, t.sub, t.who].filter(Boolean).join(' · '))}</span></span><b class="${t.v > 0 ? 'pos' : ''}">${brl(t.v)}</b></button>`).join('') || 'Nada encontrado.');
function txList() {
  shown = filtered().filter(t => !fonde || String(t.sub).split(/ → | · /).includes(fonde));
  const tot = shown.filter(t => t.type !== 'transferencia').reduce((s, t) => s + t.v, 0);
  const ent = shown.filter(t => t.type === 'receita').reduce((s, t) => s + t.v, 0);
  if (ftype === 'compra') return `<div class="small">Compras inteiras, no dia em que foram feitas. Não são a saída do mês: essa vem nas faturas.</div><div class="kpis tres"><div class="box"><span class="small">Total comprado</span><b>${brl(-tot)}</b></div></div><div class="small">${shown.length} compras</div>` + listaTx();
  return `<div class="kpis tres"><div class="box"><span class="small">Entradas</span><b class="pos">${brl(ent)}</b></div><div class="box"><span class="small">Saídas</span><b>${brl(ent - tot)}</b></div><div class="box"><span class="small">Resultado</span><b class="${tot < 0 ? 'neg' : 'pos'}">${brl(tot)}</b></div></div><div class="small">${shown.length} lançamentos</div>` + listaTx();
}
function vExtrato() {
  const sel = (id, v, list) => `<select id="${id}" aria-label="Filtro">${list.map(([a, b]) => `<option value="${esc(a)}" ${a === v ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
  return `<h1>Extrato</h1>${monthNav()}<input type="search" data-m="q" value="${esc(q)}" placeholder="Buscar em todos os meses" aria-label="Buscar"><div class="two">${sel('ft', ftype, [['', 'Tudo'], ['despesa', 'Despesas'], ['receita', 'Receitas'], ['transferencia', 'Transferências'], ['compra', 'Compras inteiras']])}${sel('fc', fcat, [['', 'Categorias'], ...db.cats.map(c => [c, c])])}</div>${sel('fw', fonde, [['', 'Todos os cartões e contas'], ...[...new Set([...db.cards, ...db.accounts].map(x => x.name))].map(n => [n, n])])}<div id="list">${txList()}</div>${btn('Exportar para planilha (CSV)', exportCsv, 'add')}`;
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function exportCsv() {
  const c = s => `"${String(s).replace(/"/g, '""').replace(/^([=+@])/, "'$1")}"`;
  download(`extrato-${today()}.csv`, '\ufeffData;Tipo;Descrição;Categoria;Onde;Pessoa;Valor\n' + allTx(false, today().slice(0, 7)).map(t => [br(t.date), t.type, c(t.desc), c(t.cat), c(t.sub), c(t.who), money(t.v)].join(';')).join('\n'), 'text/csv');
}
function editTransfer(x) {
  const n = x || { value: 0, date: today(), from: (db.accounts[0] || {}).id, to: (db.accounts[1] || {}).id };
  form('Transferência entre contas', [{ k: 'value', label: 'Valor', type: 'money', value: n.value }, { k: 'date', label: 'Dia', type: 'date', value: n.date },
    { k: 'from', label: 'Sai de', type: 'select', value: n.from, options: opts(db.accounts) }, { k: 'to', label: 'Entra em', type: 'select', value: n.to, options: opts(db.accounts) }],
  o => { if (!need(o.value > 0 && o.date && o.from !== o.to, 'Preencha o valor e escolha contas diferentes.')) return false; if (x) Object.assign(x, o); else db.transfers.push({ id: uid(), ts: Date.now(), ...o }); },
  x && (() => { if (!sure('Remover?')) return false; db.transfers = db.transfers.filter(y => y !== x); }));
}

/* ---------- Calendário ---------- */
function vCalendario() {
  const ev = events(db), [y, m] = month.split('-').map(Number), first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), last = +dayIn(month, 31).slice(8);
  if (calDay.slice(0, 7) !== month) calDay = today().slice(0, 7) === month ? today() : month + '-01';
  let h = '<h1>Calendário</h1>' + monthNav() + help('Verde é dinheiro entrando e amarelo é conta ou gasto saindo. O número pequeno é o saldo previsto no fim do dia, em reais. Toque num dia para ver os detalhes.') + '<div class="cal">' + ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map(d => `<em>${d}</em>`).join('') + '<span></span>'.repeat(first);
  for (let d = 1; d <= last; d++) {
    const date = dayIn(month, d), list = ev.filter(e => e.date === date && e.type !== 'transf'), bal = balance(db, date, null, ev);
    h += btn(`${d}<small class="${aberto && bal < 0 ? 'neg' : ''}">${totN(bal, v => Math.round(v / 100).toLocaleString('pt-BR'))}</small><u>${list.some(e => e.v > 0) ? '<i class="in"></i>' : ''}${list.some(e => e.v < 0) ? '<i class="out"></i>' : ''}</u>`, () => { calDay = date; render(); }, date === calDay ? 'on' : '');
  }
  const list = ev.filter(e => e.date === calDay && e.type !== 'transf');
  h += '</div><h2>' + br(calDay) + '</h2>' + box((list.map(e => row(esc(e.desc), brl(e.v))).join('') || 'Sem movimentos.') + row('<b>Saldo no fim do dia</b>', `<b>${tot(balance(db, calDay, null, ev))}</b>`) + botaoSaldo());
  return h + btn('Ver tabela do mês', () => go('fluxo'), 'add') + btn('Levar vencimentos para o calendário do celular', exportIcs, 'add');
}
function exportIcs() {
  const list = upcoming(events(db), 365), t = s => String(s).replace(/([,;\\])/g, '\\$1').replace(/\n/g, ' ');
  if (!need(list.length, 'Não há vencimentos futuros.')) return;
  const next = d => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10).replace(/-/g, '');
  download('vencimentos.ics', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MeuFinanceiro//PT', ...list.flatMap(e => ['BEGIN:VEVENT', `UID:${e.date}-${e.inv ? e.inv.cardId : e.fixed}@meufinanceiro`, 'DTSTAMP:' + today().replace(/-/g, '') + 'T000000Z', 'DTSTART;VALUE=DATE:' + e.date.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + next(e.date), 'SUMMARY:' + t(`Pagar ${e.desc}: ${brlRaw(-e.v)}`), 'BEGIN:VALARM', 'TRIGGER:-PT15H', 'ACTION:DISPLAY', 'DESCRIPTION:Vencimento', 'END:VALARM', 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n'), 'text/calendar');
}

/* ---------- Planejar ---------- */
function editGoal(g) {
  const n = g || { name: '', target: 0, saved: 0, date: '' };
  form(g ? 'Editar objetivo' : 'Novo objetivo', [{ k: 'name', label: 'Objetivo (ex.: reserva)', value: n.name }, { k: 'target', label: 'Quanto quer juntar', type: 'money', value: n.target }, { k: 'saved', label: 'Quanto já tem guardado', type: 'money', value: n.saved }, { k: 'date', label: 'Até quando (opcional)', type: 'date', value: n.date }],
    o => { if (!need(o.name && o.target > 0, 'Preencha nome e valor.')) return false; if (g) Object.assign(g, o); else db.goals.push({ id: uid(), ...o }); },
    g && (() => { if (!sure('Remover?')) return false; db.goals = db.goals.filter(y => y !== g); }));
}
function editDebt(d) {
  const n = d || { name: '', total: 0, paid: 0, months: 1 };
  form(d ? 'Editar dívida' : 'Nova dívida', [{ k: 'name', label: 'Para quem / o quê', value: n.name }, { k: 'total', label: 'Valor total', type: 'money', value: n.total }, { k: 'paid', label: 'Já paguei', type: 'money', value: n.paid }, { k: 'months', label: 'Quitar em quantos meses', type: 'number', value: n.months }],
    o => { if (!need(o.name && o.total > 0, 'Preencha nome e valor.')) return false; if (d) Object.assign(d, o); else db.debts.push({ id: uid(), ...o }); },
    d && (() => { if (!sure('Remover?')) return false; db.debts = db.debts.filter(y => y !== d); }));
}
function boxReserva() {
  const v = db.reserva || {}, r = { meses: Math.min(36, Math.max(1, parseInt(v.meses, 10) || 6)), guardado: Number(v.guardado) || 0, saldo: !!v.saldo }, tipico = gastoTipico(db), meta = tipico * r.meses;
  const guardado = r.saldo ? Math.max(0, balance(db, today())) : r.guardado, fechado = r.saldo && !aberto;
  const editar = btn('Ajustar reserva', () => form('Reserva de emergência', [{ k: 'meses', label: 'Quantos meses de gasto quer guardar', type: 'number', value: r.meses }, { k: 'guardado', label: 'Quanto já tem guardado para isso', type: 'money', value: r.guardado }, { k: 'saldo', label: 'Contar meu saldo total como reserva', type: 'checkbox', value: r.saldo }],
    o => { if (!need(Number.isInteger(o.meses) && o.meses >= 1 && o.meses <= 36, 'De 1 a 36 meses.')) return false; db.reserva = { meses: o.meses, guardado: Math.max(0, o.guardado), saldo: !!o.saldo }; }), 'add');
  if (!tipico) return box('<h2>Reserva de emergência</h2><div class="small">Lance os gastos de pelo menos um mês para calcular.</div>' + editar);
  return box('<h2>Reserva de emergência</h2>' + row(`Meta: ${r.meses} meses de gasto<br><span class="small">${brl(tipico)} por mês típico</span>`, `<b>${brl(meta)}</b>`)
    + (fechado ? '<div class="small">O saldo está fechado.</div>' + botaoSaldo()
      : bar(guardado, meta, brl(guardado) + ' guardados', true) + row('Cobre', (guardado / tipico).toFixed(1).replace('.', ',') + ' meses') + row(guardado >= meta ? '✓ Meta atingida' : 'Falta guardar', brl(Math.max(0, meta - guardado)))
      + (r.saldo ? '<div class="small">O saldo pode incluir dinheiro de outras pessoas.</div>' : '')) + editar);
}
function vPlanejar() {
  const cur = today().slice(0, 7), used = byCategory(db, month);
  let h = '<h1>Planejar</h1>' + monthNav() + help('Dê um limite para cada categoria: a barra fica amarela em 80% e vermelha quando passa. Em objetivos você acompanha o que está juntando, e em dívidas quanto pagar por mês.') + '<div class="grid">';
  h += box('<h2>Limite por categoria</h2>' + db.cats.filter(c => c !== 'Por Fora').map(c => `${row(esc(c), brl(used[c] || 0))}${db.limits[c] ? bar(used[c] || 0, db.limits[c], 'Limite ' + brl(db.limits[c])) : ''}${btn(db.limits[c] ? 'Mudar limite' : 'Definir limite', () => form('Limite de ' + c, [{ k: 'v', label: 'Limite por mês (0 remove)', type: 'money', value: db.limits[c] }], o => { if (o.v) db.limits[c] = o.v; else delete db.limits[c]; }), 'link')}`).join(''));
  h += box('<h2>Objetivos</h2>' + db.goals.map(g => { const left = Math.max(0, g.target - g.saved), months = g.date ? Math.max(1, (+g.date.slice(0, 4) - +cur.slice(0, 4)) * 12 + +g.date.slice(5, 7) - +cur.slice(5)) : 0; return btn(`<b>${esc(g.name)}</b>${bar(g.saved, g.target, brl(g.saved) + ' de ' + brl(g.target) + (months && left ? ' · guarde ' + brl(Math.ceil(left / months)) + '/mês' : ''), true)}`, () => editGoal(g), 'add'); }).join('') + btn('+ Novo objetivo', () => editGoal(), 'add'));
  h += boxReserva();
  h += box('<h2>Dívidas</h2>' + db.debts.map(d => btn(`<b>${esc(d.name)}</b>${bar(d.paid, d.total, 'Faltam ' + brl(d.total - d.paid) + ' · ' + brl(Math.ceil((d.total - d.paid) / Math.max(1, d.months))) + '/mês', true)}`, () => editDebt(d), 'add')).join('') + btn('+ Nova dívida', () => editDebt(), 'add'));
  const total = db.budget.reduce((s, x) => s + (x.v || 0), 0);
  h += box(listEditor('Orçamento planejado', db.budget, nv, '+ Item') + row('<b>Total por mês</b>', `<b>${brl(total)}</b>`) + btn('Meta de sobra: ' + brl(db.meta), () => form('Meta de sobra por mês', [{ k: 'meta', label: 'Valor', type: 'money', value: db.meta }], o => { db.meta = o.meta; }), 'add'));
  const d = { ...db.dollar, rate: mercado.usd?.v || db.dollar.rate }, now = Math.round(d.usd * d.rate);
  h += box('<h2>Dólar</h2>' + row('Dólares', db.prefs.hide ? '••••' : 'US$ ' + money(d.usd)) + row(mercado.usd ? 'Cotação do Banco Central' : 'Cotação informada', String(d.rate).replace('.', ',')) + row('Vale', brl(now)) + row('Investido', brl(d.invested)) + row('Lucro', brl(now - d.invested)) +
    btn('Atualizar', () => form('Dólar', [{ k: 'usd', label: 'Quantos dólares', type: 'money', value: d.usd }, { k: 'rate', label: 'Cotação', value: String(d.rate).replace('.', ',') }, { k: 'invested', label: 'Quanto investiu (R$)', type: 'money', value: d.invested }], o => { db.dollar = { usd: o.usd, rate: Number(o.rate.replace(',', '.')) || 0, invested: o.invested }; }), 'add'));
  return h + box(listEditor('Anotações', db.notes, nv, '+ Anotação')) + '</div>';
}

/* ---------- Aprender ---------- */
const GUIA = [
  ['Meu primeiro dia', '1. Em Saldo, digite quanto há em cada conta e salve.\n2. Em Cartões, confira vencimento, melhor dia e limite.\n3. Em Fixas, cadastre salário e contas de todo mês.\n4. Faça um backup em Ajustes.'],
  ['Rotina de 1 minuto', 'Gastou, toque no botão + e lance. Uma vez por semana, confira o saldo no banco e salve em Saldo.'],
  ['Melhor dia de compra', 'É quando a fatura do mês já fechou. Comprando a partir dele, o pagamento fica para a fatura seguinte. O app já sugere o cartão que te dá mais prazo.'],
  ['Repetir um gasto', 'Na tela de despesa, toque em um dos recentes no topo. Os campos se preenchem com a data de hoje; confira e toque em Lançar.'],
  ['Aviso de vencimento', 'No Início, toque em Me avisar um dia antes e abra o arquivo com o calendário do celular. Repita quando as faturas mudarem.'],
  ['Parcelado', 'Informe o valor total e o número de parcelas. Cada parcela cai na fatura do seu mês.'],
  ['Por Fora', 'É compra sua no cartão que outra pessoa paga. Escolha a pessoa e, quando ela pagar, toque em Recebi um pagamento e digite quanto foi, mesmo que seja só uma parte. Não lance também como Receita.'],
  ['Saldo previsto', 'É o último saldo que você salvou, mais o que vai entrar, menos o que vai sair. O gráfico do Início e o "com a estimativa" do Resumo descontam também os gastos do dia a dia ainda não lançados. Só é certo se as entradas futuras estiverem lançadas.'],
  ['Limite e reserva', 'Gaste menos do que entra, pague a fatura inteira e junte uma reserva para imprevistos antes de outros objetivos.'],
  ['Calculadora', 'Em qualquer campo de valor, toque em +, −, × ou ÷ e digite o próximo número. O resultado aparece embaixo.'],
  ['Limite dos cartões', 'Em Cartões, coloque o limite de cada um. Em Conferir limite, digite o que o banco mostra em uso e o app diz quanto falta lançar.'],
  ['Faturas e estorno', 'Em Cartões, veja as faturas de cada mês. Nelas dá para lançar um estorno, total ou parcial, ou jogar o que está aberto para o mês seguinte.'],
  ['Compras parceladas', 'Em Parceladas você acompanha cada compra, edita e confirma as sequências que vieram das planilhas.'],
  ['Desfazer', 'Depois de salvar, apagar ou mudar algo, toque em Desfazer na faixa que aparece embaixo. Ela fica alguns segundos.'],
  ['Do seu jeito', 'Em Ajustes, escolha tema, cor, tamanho da letra e o que aparece no Início.'],
  ['Cobrar pelo WhatsApp', 'Em Por Fora, toque em Enviar cobrança na pessoa. O texto sai pronto e você escolhe para quem mandar.'],
  ['Sobra do mês', 'É o saldo no fim do mês menos o saldo no fim do mês anterior. No Resumo aparece a conta: entradas, recebido por fora, saídas e o ajuste do saldo salvo.'],
  ['PC e celular', 'Em Ajustes, toque em Entrar com Google nos dois aparelhos e use a mesma senha do app. Os lançamentos passam de um para o outro sozinhos quando há internet. O backup em arquivo continua valendo como cópia extra.']];
const vAprender = () => '<h1>Aprender</h1>' + GUIA.map(([t, x]) => `<details class="box"><summary><b>${t}</b></summary><p>${x.replace(/\n/g, '<br>')}</p></details>`).join('');
function tour() {
  const d = $('#dlg'), steps = [['Bem-vindo', 'O Início mostra quanto você tem, o que vence e para onde o dinheiro vai.'], ['Lançar', 'O botão + registra um gasto em poucos toques.'], ['Ajuda', 'Em Menu, Aprender explica cada parte. Em Ajustes, entre com o Google para usar no celular e no PC.']];
  let i = 0;
  const draw = () => {
    d.innerHTML = `<h2 style="margin-top:0">${steps[i][0]}</h2><p>${steps[i][1]}</p><button type="button" class="pri" id="nx">${i < 2 ? 'Próximo' : 'Começar'}</button>`;
    d.querySelector('#nx').onclick = () => { if (++i < 3) draw(); else { db.prefs.tour = true; save(); d.close(); } };
  };
  draw(); d.showModal();
}

/* ---------- Menu e Ajustes ---------- */
const GRUPOS = [['Dia a dia', ['lancar', 'receitas', 'saldo', 'cartoes', 'comparar', 'parcelas', 'conferir', 'extrato', 'fixas']], ['Planejar', ['calendario', 'planejar', 'fora', 'mercado']], ['Análises', ['painel', 'inicio', 'resumo', 'fluxo', 'ano']], ['App', ['aprender', 'ajustes']]];
function vMenu() {
  return '<h1>Menu</h1>' + GRUPOS.map(([g, ids]) => `<h2>${g}</h2><div class="menu">` + ids.map(id => btn(svg(id) + PAGES.find(p => p[0] === id)[1], () => go(id))).join('') + '</div>').join('') + btn(svg('cadeado') + ' Bloquear o app', lockScreen, 'add lockbtn');
}
function vAjustes() {
  let h = '<h1>Ajustes</h1><div class="grid">';
  h += box('<h2>Backup</h2><div class="small">Importar substitui o que está neste aparelho. O backup com senha só abre com a senha de quando foi criado. Se esquecer a senha, só o backup sem senha recupera.</div>' + btn('Exportar backup com senha', exportProtegido, 'pri') + btn('Exportar sem senha', exportAberto, 'add') + '<label for="imp">Importar backup ou dados iniciais</label><input type="file" id="imp">');
  h += box('<h2>Segurança</h2><div class="small">O app pede a senha quando você fecha e abre (ou atualiza a página) e depois do tempo sem uso escolhido abaixo. Trocar de aba ou de app não bloqueia antes disso.</div>' + (bio() ? btn('Desativar digital', async () => { if (await confirmaDigital()) { localStorage.removeItem(BIO); aberto = false; render(); } }, 'add') : window.PublicKeyCredential ? btn('Ativar digital', enableBio, 'add') : '') + [5, 10].map(m => btn(((db.prefs.lock || 5) === m ? '✓ ' : '') + `Bloquear após ${m} minutos sem uso`, () => { db.prefs.lock = m; commit(); }, 'add')).join('') + btn('Trocar senha', changePassword, 'add') + btn('Bloquear agora', lockScreen, 'add'));
  if (window.cloudBox) h += cloudBox();
  h += box('<h2>Aparência</h2>' + '<label>Tema</label>' + chips([['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']], tema(), v => { db.prefs.tema = v; db.prefs.dark = v === 'dark'; save(); }) + '<label>Cor</label>' + chips(CORES, db.prefs.cor || 'verde', v => { db.prefs.cor = v; save(); }) + '<label>Tamanho da letra</label>' + chips([['', 'Normal'], ['g', 'Grande']], db.prefs.grande ? 'g' : '', v => { db.prefs.grande = v === 'g'; save(); }) + btn('Escolher o que aparece no Início', personalizar, 'add') + btn(db.prefs.hide ? 'Mostrar valores' : 'Ocultar valores', () => { db.prefs.hide = !db.prefs.hide; commit(); }, 'add') + btn('Rever apresentação', tour, 'add'));
  h += box('<h2>Categorias</h2>' + db.cats.map(c => c === 'Por Fora' ? row(c, 'fixa') : btn(esc(c), () => form('Categoria', [{ k: 'name', label: 'Nome', value: c }], o => {
    if (!need(o.name && !db.cats.includes(o.name), 'Nome vazio ou repetido.')) return false;
    db.cats[db.cats.indexOf(c)] = o.name; db.expenses.forEach(e => { if (e.cat === c) e.cat = o.name; });
    db.paid.forEach(p => p.items.forEach(i => { if (i.cat === c) i.cat = o.name; }));
    if (db.limits[c]) { db.limits[o.name] = db.limits[c]; delete db.limits[c]; }
  }, () => { if (db.cats.length < 3 || !sure('Remover a categoria?')) return false; db.cats = db.cats.filter(x => x !== c); delete db.limits[c]; }), 'add')).join('') +
    btn('+ Categoria', () => form('Nova categoria', [{ k: 'name', label: 'Nome' }], o => { if (!need(o.name && !db.cats.includes(o.name), 'Nome vazio ou repetido.')) return false; db.cats.push(o.name); }), 'add'));
  return h + '</div>';
}
function exportFile() {
  download(`financeiro-backup-${today()}-protegido.json`, localStorage.getItem(KEY), 'application/json');
  db.prefs.backup = today(); commit();
}
function exportAberto() {
  if (!aberto) { toast('O arquivo leva o saldo. Confirme e toque em Exportar de novo.'); return abrirSaldo(); }
  if (!sure('Este arquivo pode ser lido por qualquer pessoa. Guarde em local seguro. Continuar?')) return;
  download(`financeiro-backup-${today()}-sem-senha.json`, JSON.stringify(db), 'application/json');
  db.prefs.backup = today(); commit();
}
async function exportProtegido() { await save(); exportFile(); }
function importar(o) {
  if (!valid(o)) return alert('Este arquivo não é um backup válido.');
  if (o.merge) {
    if (!confirm('Juntar este arquivo ao que já está no app? Nada será apagado.')) return;
    merge(db, o);
  } else {
    if (!confirm('Substituir tudo que está neste aparelho por este arquivo?' + (window.cloudOn?.() ? ' Como você está com a conta Google, a troca vale também para o outro aparelho.' : ''))) return;
    db = Object.assign(blank(), o);
  }
  db.prefs.tour = true; applyDue(db); commit(); toast('Dados importados');
}
/* backup protegido: tenta a senha atual; se for de outra senha, pergunta */
async function abrirBackup(o) {
  const tentar = async pass => JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, await makeKey(pass, unb64(o.salt)), unb64(o.data))));
  try { return importar(await tentar(secret)); } catch (e) { }
  const d = $('#dlg');
  d.innerHTML = `<form><h2 style="margin-top:0">Senha do backup</h2><p class="small">Digite a senha que o app tinha quando este arquivo foi criado.</p><input id="c0" type="password" aria-label="Senha do backup" autocomplete="off" required><button class="pri">Abrir</button><div class="acts"><button type="button" id="no">Cancelar</button></div></form>`;
  d.querySelector('#no').onclick = () => d.close();
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    let data; try { data = await tentar(d.querySelector('#c0').value); } catch (x) { return alert('Senha incorreta ou arquivo danificado.'); }
    d.close(); importar(data);
  };
  d.showModal();
}
function valid(o) {
  const b = blank();
  const safeId = x => x && typeof x.id === 'string' && /^[\w-]+$/.test(x.id);
  return o && (o.v === 1 || (o.v === 2 && o.merge === true)) && Object.keys(b).every(k => !(k in o) || (Array.isArray(b[k]) === Array.isArray(o[k]) && typeof b[k] === typeof o[k]))
    && ['accounts', 'cards', 'expenses', 'incomes', 'fixed', 'people', 'goals', 'debts', 'transfers'].every(k => (o[k] || []).every(safeId))
    && (o.expenses || []).every(e => Number.isFinite(e.value) && Number.isInteger(e.n || 1)) && (o.cards || []).every(c => Number.isInteger(c.due) && Number.isInteger(c.best)
      && Object.entries(c.datas || {}).every(([m, x]) => /^\d{4}-\d{2}$/.test(m) && x && [x.due, x.fechou].every(d => !d || /^\d{4}-\d{2}-\d{2}$/.test(d)))
      && (c.saltos === undefined || (Array.isArray(c.saltos) && c.saltos.every(m => /^\d{4}-\d{2}$/.test(m)))));
}

/* ---------- base ---------- */
const ICONS = { fatura: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', parcelas: 'M4 6h16M4 12h11M4 18h6', conferir: 'M4 6h16v12H4zM4 10h16M8 15l2 2 4-4', cadeado: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3', olho: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6', fechado: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6zM4 20L20 4', inicio: 'M4 11l8-7 8 7M6 10v10h12V10', extrato: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', lancar: 'M12 5v14M5 12h14', cartoes: 'M3 6h18v12H3zM3 10h18', receitas: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  saldo: 'M4 7h15v12H4zM4 7l11-3v3M15 13h1', fixas: 'M5 5h14v15H5zM5 10h14M8 3v4M16 3v4', resumo: 'M5 20v-7M12 20V4M19 20v-11', menu: 'M4 7h16M4 12h16M4 17h16',
  comparar: 'M7 4v16M17 4v16M4 8h6M14 16h6', painel: 'M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z', mercado: 'M4 4v16h16M8 15l3-4 3 2 5-6', calendario: 'M5 5h14v15H5zM5 10h14M9 14h.01M15 14h.01', planejar: 'M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 12l7-7', fora: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M3 20c0-4 3-6 6-6s6 2 6 6M17 8v6M14 11h6',
  fluxo: 'M4 5h16v14H4zM4 10h16M10 5v14', ano: 'M4 19l5-6 4 3 7-9', aprender: 'M12 6c-3-2-6-2-8-1v13c2-1 5-1 8 1 3-2 6-2 8-1V5c-2-1-5-1-8 1zM12 6v13', ajustes: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4' };
const svg = id => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[id]}"/></svg>`;
const PAGES = [['inicio', 'Início', vInicio], ['extrato', 'Extrato', vExtrato], ['lancar', 'Despesa', vLancar], ['receitas', 'Receita', vReceitas], ['cartoes', 'Cartões', vCartoes], ['comparar', 'Comparar', vComparar], ['mercado', 'Mercado', vMercado], ['fatura', 'Faturas', vFatura], ['parcelas', 'Parceladas', vParcelas], ['conferir', 'Conferir limite', vConferir], ['saldo', 'Saldo', vSaldo], ['fixas', 'Fixas', vFixas],
  ['calendario', 'Calendário', vCalendario], ['planejar', 'Planejar', vPlanejar], ['painel', 'Painel', vPainel], ['resumo', 'Resumo', vResumo], ['fora', 'Por Fora', vFora], ['fluxo', 'Fluxo diário', vFluxo], ['ano', 'Ano', vAno], ['aprender', 'Aprender', vAprender], ['ajustes', 'Ajustes', vAjustes], ['menu', 'Menu', vMenu]];
const PHONE = ['inicio', 'extrato', 'lancar', 'cartoes', 'menu'];
const CORES = [['verde', 'Verde'], ['azul', 'Azul'], ['roxo', 'Roxo'], ['grafite', 'Grafite']];
const tema = () => db.prefs.tema || (db.prefs.dark ? 'dark' : 'light');
const escuroSistema = matchMedia('(prefers-color-scheme: dark)');
function aparencia() {
  const r = document.documentElement, escuro = tema() === 'dark' || (tema() === 'auto' && escuroSistema.matches);
  r.dataset.theme = escuro ? 'dark' : ''; r.dataset.cor = db.prefs.cor || 'verde'; r.dataset.letra = db.prefs.grande ? 'g' : '';
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = getComputedStyle(r).getPropertyValue('--bg').trim();
}
escuroSistema.addEventListener('change', () => { if (!locked) aparencia(); });
const BLOCOS = [['como', 'Como está o mês'], ['proximos', 'Próximos 15 dias'], ['previsto', 'Saldo previsto'], ['fluxo', 'Entra x Sai'], ['categorias', 'Para onde vai o dinheiro'], ['faturas', 'Próximas faturas'], ['passos', 'Próximos passos'], ['objetivos', 'Objetivos']];
const bloco = (id, html) => (db.prefs.ocultos || []).includes(id) ? '' : html;
function personalizar() {
  form('O que aparece no Início', BLOCOS.map(([k, t]) => ({ k, label: t, type: 'checkbox', value: !(db.prefs.ocultos || []).includes(k) })), o => { db.prefs.ocultos = BLOCOS.map(b => b[0]).filter(k => !o[k]); });
}
function render() {
  acts = [];
  aparencia(); anterior = foto();
  $('#app').innerHTML = PAGES.find(t => t[0] === tab)[2]() + (tab === 'saldo' ? btn('Transferir entre contas', () => editTransfer(), 'add') : '');
  $('#nav').innerHTML = '<strong>Saldo</strong>' + PAGES.map(([id, t]) => btn(svg(id) + `<span>${id === 'lancar' ? 'Lançar' : t}</span>`, () => go(id), `${id === tab ? 'on' : ''} ${PHONE.includes(id) ? '' : 'desk'} ${id === 'lancar' ? 'fab' : ''} ${id === 'menu' ? 'mob' : ''}`)).join('');
}
document.addEventListener('click', e => { const b = e.target.closest('button[data-tx]'); if (b) shown[b.dataset.tx].edit(); });
let toastFim = 0;
function toast(t, desfazer) {
  let d = $('#toast');
  if (!d) { d = document.createElement('div'); d.id = 'toast'; d.setAttribute('role', 'status'); d.innerHTML = '<span></span>'; document.body.appendChild(d); }
  d.firstChild.textContent = t;
  if (desfazer) {
    d.querySelector('button')?.remove();
    const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Desfazer';
    b.onclick = () => { d.remove(); desfazer(); }; d.appendChild(b);
  }
  clearTimeout(toastFim); toastFim = setTimeout(() => d.remove(), d.querySelector('button') ? 6000 : 2000);
}
const models = { q: v => q = v, 'exp.value': v => exp.value = v, 'exp.date': v => exp.date = v, 'exp.desc': v => exp.desc = v, 'exp.n': v => exp.n = v, 'inc.value': v => inc.value = v, 'inc.date': v => inc.date = v, 'inc.desc': v => inc.desc = v, snapDate: v => snapDate = v || today(), 'cmp.value': v => cmp.value = v, 'cmp.date': v => cmp.date = v, 'cmp.n': v => cmp.n = v, 'cmp.pct': v => cmp.pct = v, 'cmp.mes': v => cmp.mes = v };
document.addEventListener('input', e => { const k = e.target.dataset.m; if (!k) return; models[k](e.target.value); if (k === 'cmp.mes') $('#est').innerHTML = estHtml(); else if (k.startsWith('cmp.')) { $('#cmp').innerHTML = cmpHtml(); if (k === 'cmp.date') $('#est').innerHTML = estHtml(); } else if (k === 'q') $('#list').innerHTML = txList(); else if ((k === 'exp.value' || k === 'exp.n') && $('#parc')) $('#parc').innerHTML = parcHtml(); });
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.fora !== undefined) { unmarked[t.dataset.fora] = !t.checked; render(); }
  else if (t.id === 'imp' && t.files[0]) t.files[0].text().then(txt => {
    let o; try { o = JSON.parse(txt); } catch (x) { o = null; }
    if (o && o.enc === 1) abrirBackup(o); else importar(o);
    t.value = '';
  });
  else if (t.id === 'ft') { ftype = t.value; render(); }
  else if (t.id === 'fc') { fcat = t.value; render(); }
  else if (t.id === 'fw') { fonde = t.value; render(); }
  else if (t.dataset.r !== undefined) render();
});
const campoValor = el => el instanceof HTMLInputElement && el.getAttribute('inputmode') === 'decimal';
const temConta = v => /\d\s*[-+*/xX\u00d7\u00f7\u2212]/.test(v);
const previa = el => { const o = $('#calc output'); if (o) o.textContent = temConta(el.value) ? '= ' + brl(cents(el.value)) : 'Some direto aqui'; };
let campo = null;
function calculadora(el) {
  campo = el;
  let b = $('#calc');
  if (!b) {
    b = document.createElement('div'); b.id = 'calc';
    b.innerHTML = ['+', '\u2212', '\u00d7', '\u00f7'].map((s, i) => `<button type="button" aria-label="${['Somar', 'Subtrair', 'Multiplicar', 'Dividir'][i]}">${s}</button>`).join('') + '<output aria-live="polite"></output>';
    b.addEventListener('pointerdown', e => e.preventDefault()); // mantém o teclado aberto
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', e => {
      const k = e.target.closest('button'); if (!k || !campo.isConnected) return;
      const v = campo.value.replace(/\s*[-+\u2212\u00d7\u00f7*/]\s*$/, '');
      if (!v) return;
      campo.value = v + ' ' + k.textContent + ' '; campo.focus(); campo.setSelectionRange(campo.value.length, campo.value.length);
      campo.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  const alvo = el.closest('.row') || el;
  if (alvo.nextElementSibling !== b) alvo.after(b);
  previa(el);
}
document.addEventListener('focusin', e => { if (campoValor(e.target)) calculadora(e.target); });
document.addEventListener('input', e => {
  if (!campoValor(e.target)) return;
  previa(e.target);
  if (e.target.dataset.acc !== undefined) $('#tot').textContent = tot([...document.querySelectorAll('[data-acc]')].reduce((a, x) => a + cents(x.value), 0));
});
// ao sair do campo, a conta vira o resultado
document.addEventListener('focusout', e => {
  const el = e.target;
  if (!campoValor(el) || !temConta(el.value)) return;
  el.value = money(cents(el.value));
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
let atalho = new URLSearchParams(location.search).get('ir');
// lançamento com dia anterior ao último saldo salvo não muda o saldo: avisa
function avisaAntigo(date) {
  const s = lastSnap(db, today());
  if (s && date < s.date) alert(`Lançado. Atenção: você salvou o saldo em ${br(s.date)}, depois desse dia. Por isso o saldo de hoje não muda. Se esse valor ainda não estava no saldo salvo, mude o dia do lançamento.`);
}
function boot() { if (locked) return; if (atalho && PAGES.some(p => p[0] === atalho)) { tab = atalho; atalho = null; } if (applyDue(db)) save(); render(); if (!db.prefs.tour) tour(); window.onOpen?.(); buscarMercado(); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) buscarMercado(); });
window.addEventListener('online', () => buscarMercado(true));
const idle = ms => !locked && Date.now() - seen > ms;
const limite = () => (db.prefs.lock === 10 ? 10 : 5) * 60000;
let picking = 0;
document.addEventListener('click', e => { if (e.target.type === 'file') picking = Date.now(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  picking = 0;
  if (idle(limite())) lockScreen(); else if (!$('#dlg').open) boot();
});
window.addEventListener('focus', () => { picking = 0; });
window.addEventListener('pagehide', () => { if (!locked) lockScreen(); });
// se o tempo já estourou, o primeiro toque bloqueia em vez de renovar
['pointerdown', 'keydown', 'pointermove', 'wheel', 'touchstart', 'scroll'].forEach(t => document.addEventListener(t, () => { if (idle(limite())) lockScreen(); else seen = Date.now(); }, { capture: true, passive: true }));
setInterval(() => { if (idle(limite())) lockScreen(); }, 15000);
lockScreen();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
