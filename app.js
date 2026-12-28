/* Telas */
const KEY = 'meufinanceiro';
let db;
try { db = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { db = blank(); }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { alert('Não consegui salvar neste navegador. Não use aba anônima.'); } };
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brlRaw = v => (v / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = v => db.prefs.hide ? 'R$ ••••' : brlRaw(v);
const money = v => (v / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
const cents = s => { const t = String(s).replace(/[^\d,.-]/g, ''); const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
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

let tab = 'inicio', sub = '', q = '', ftype = '', fcat = '', calDay = '', month = today().slice(0, 7), year = +today().slice(0, 4), snapDate = today(), unmarked = {};
let exp = newExp(), inc = newInc();
function newExp() { return { value: '', date: today(), desc: '', cat: 'Geral', method: 'Crédito', cardId: '', accountId: '', n: 1, personId: '' }; }
function newInc() { return { value: '', date: today(), desc: '', accountId: '' }; }

/* ações registradas a cada desenho */
let acts = [];
const on = fn => { acts.push(fn); return `data-a="${acts.length - 1}"`; };
const btn = (t, fn, cls = '') => `<button type="button" class="${cls}" ${on(fn)}>${t}</button>`;
const chips = (list, sel, fn) => `<div class="chips">${list.map(([v, t]) => btn(esc(t), () => { fn(v); render(); }, v === sel ? 'on' : '')).join('')}</div>`;
document.addEventListener('click', e => { const b = e.target.closest('button[data-a]'); if (b) acts[b.dataset.a](b); });
const commit = () => { save(); render(); };

/* formulário genérico (criar, editar, remover) */
function form(title, fields, onSave, onRemove) {
  const d = $('#dlg');
  d.innerHTML = `<form method="dialog"><h2 style="margin-top:0">${esc(title)}</h2>${fields.map(f => {
    if (f.type === 'select') return `<label for="f_${f.k}">${f.label}</label><select id="f_${f.k}">${f.options.map(([v, t]) => `<option value="${esc(v)}" ${v === f.value ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    if (f.type === 'checkbox') return `<label class="row"><input type="checkbox" id="f_${f.k}" ${f.value ? 'checked' : ''}><span>${f.label}</span></label>`;
    const type = f.type === 'money' ? 'text" inputmode="decimal' : f.type || 'text';
    return `<label for="f_${f.k}">${f.label}</label><input id="f_${f.k}" type="${type}" value="${esc(f.type === 'money' ? (f.value ? money(f.value) : '') : f.value ?? '')}">`;
  }).join('')}<button class="pri" id="ok">Salvar</button>
  <div class="acts">${onRemove ? '<button type="button" id="rm">Remover</button>' : ''}<button type="button" id="no">Cancelar</button></div></form>`;
  d.querySelector('#no').onclick = () => d.close();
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
function vLancar() {
  const ranked = exp.date ? bestCards(db, exp.date) : [];
  if (!ranked.some(r => r.c.id === exp.cardId)) exp.cardId = ranked.length ? ranked[0].c.id : '';
  const accs = opts(db.accounts);
  if (!accs.some(a => a[0] === exp.accountId)) exp.accountId = accs.length ? accs[0][0] : '';
  const card = by(db.cards, exp.cardId);
  let h = `<h1>Nova despesa</h1><div class="hero">
    <label for="v" style="margin-top:0">Valor (R$)</label><input id="v" inputmode="decimal" placeholder="0,00" value="${esc(exp.value)}" data-m="exp.value">
    <label for="dt">Dia</label><input id="dt" type="date" value="${exp.date}" data-m="exp.date" data-r></div>
    <label for="ds">Descrição</label><input id="ds" value="${esc(exp.desc)}" data-m="exp.desc">
    <label>Categoria</label>${chips(db.cats.map(c => [c, c]), exp.cat, v => exp.cat = v)}`;
  if (exp.cat === 'Por Fora') h += `<label>Quem vai te pagar?</label>${chips(opts(db.people), exp.personId, v => exp.personId = v)}${btn('+ Nova pessoa', () => editPerson(), 'add')}`;
  h += `<label>Forma de pagamento</label>${chips(['Crédito', 'Débito', 'Pix', 'Dinheiro'].map(x => [x, x]), exp.method, v => exp.method = v)}`;
  if (exp.method === 'Crédito') {
    if (!ranked.length) h += box('Cadastre um cartão na aba Cartões, ou importe seus dados em Mais.');
    else {
      const best = ranked[0];
      h += `<div class="best"><div class="row">${icon(best.c)}<span><b>Melhor cartão: ${esc(best.c.name)}</b><br>1ª fatura ${br(best.due)}, daqui a ${best.days} dias</span></div></div>
      <label>Cartão usado</label>${chips(ranked.map(r => [r.c.id, `${r.c.name} · ${r.days}d`]), exp.cardId, v => exp.cardId = v)}
      <label for="np">Parcelas (1 = à vista)</label><input id="np" type="number" min="1" max="48" value="${exp.n}" data-m="exp.n" data-r>`;
      const total = cents(exp.value), n = Math.max(1, Math.min(48, +exp.n || 1));
      if (total > 0) {
        const first = invoiceDue(card, exp.date);
        h += box(split(total, n).map((v, i) => row(`${i + 1}/${n} · fatura ${br(i ? dayIn(addM(first.slice(0, 7), i), card.due) : first)}`, brl(v))).join(''));
      }
    }
  } else h += `<label>Sai de qual conta?</label>${chips(accs, exp.accountId, v => exp.accountId = v)}`;
  h += btn('Lançar despesa', () => {
    const value = cents(exp.value), n = Math.floor(+exp.n || 1);
    if (!need(value > 0, 'Digite o valor.') || !need(exp.date, 'Escolha o dia.')) return;
    if (exp.method === 'Crédito' && (!need(exp.cardId, 'Cadastre um cartão primeiro.') || !need(n >= 1 && n <= 48, 'Parcelas de 1 a 48.'))) return;
    if (exp.cat === 'Por Fora' && !need(exp.personId, 'Escolha quem vai te pagar.')) return;
    db.expenses.push({ id: uid(), ts: Date.now(), value, date: exp.date, desc: exp.desc.trim(), cat: exp.cat, method: exp.method,
      cardId: exp.method === 'Crédito' ? exp.cardId : '', accountId: exp.method === 'Crédito' ? '' : exp.accountId,
      n: exp.method === 'Crédito' ? n : 1, personId: exp.cat === 'Por Fora' ? exp.personId : '' });
    exp = newExp(); commit(); toast('Despesa lançada');
  }, 'pri');
  const last = db.expenses.filter(e => !e.imported).sort((a, b) => b.ts - a.ts).slice(0, 15);
  if (last.length) h += '<h2>Últimos lançamentos (toque para editar)</h2>' + last.map(e => btn(`<span class="row"><span style="text-align:left">${dm(e.date)} · ${esc(e.desc || e.cat)}<br><span class="small">${e.method === 'Crédito' ? esc(nameOf(db.cards, e.cardId)) + (e.n > 1 ? ' · ' + e.n + 'x' : '') : esc(e.method)}</span></span><b>${brl(e.value)}</b></span>`, () => editExpense(e), 'add')).join('');
  return h;
}
const isPaid = id => db.paid.some(p => p.items.some(i => i.key === id || i.key.startsWith(id + ':')));
function editExpense(e) {
  const locked = isPaid(e.id);
  form('Editar lançamento', [
    { k: 'desc', label: 'Descrição', value: e.desc }, { k: 'value', label: 'Valor total', type: 'money', value: e.value },
    { k: 'date', label: 'Dia da compra', type: 'date', value: e.date },
    { k: 'cat', label: 'Categoria', type: 'select', value: e.cat, options: db.cats.map(c => [c, c]) },
    { k: 'personId', label: 'Quem paga (Por Fora)', type: 'select', value: e.personId || '', options: [['', 'Ninguém (é meu)'], ...opts(db.people)] },
    ...(e.method === 'Crédito' ? [{ k: 'cardId', label: 'Cartão', type: 'select', value: e.cardId, options: opts(db.cards) }, { k: 'n', label: 'Parcelas', type: 'number', value: e.n }]
      : [{ k: 'accountId', label: 'Conta', type: 'select', value: e.accountId, options: opts(db.accounts) }])
  ], o => {
    if (!need(o.value > 0, 'Digite o valor.') || !need(o.date, 'Escolha o dia.')) return false;
    if (locked && (o.value !== e.value || o.date !== e.date || (e.method === 'Crédito' && (o.n !== e.n || o.cardId !== e.cardId)))) {
      alert('Já existe parcela paga. Só dá para mudar descrição, categoria e pessoa.'); return false;
    }
    if (o.date !== e.date || (o.cardId && o.cardId !== e.cardId)) delete e.invMonth;
    if (e.method === 'Crédito') o.n = Math.max(1, Math.min(48, Math.floor(o.n || 1)));
    Object.assign(e, o);
    db.paid.forEach(p => p.items.forEach(i => { if (i.key.startsWith(e.id + ':')) Object.assign(i, { desc: e.desc || e.cat, cat: e.cat, personId: e.personId }); }));
  }, () => {
    if (!sure(locked ? 'Há parcelas já pagas. Remover apaga só as parcelas em aberto e mantém o que foi pago. Continuar?' : 'Remover este lançamento?')) return false;
    db.expenses = db.expenses.filter(x => x !== e);
  });
}

/* ---------- Cartões ---------- */
function editCard(c) {
  const n = c || { name: '', ic: '', color: 'Amarelo', due: 10, best: 3, accountId: (db.accounts[0] || {}).id, auto: true, openClose: '', openDue: '', limit: 0 };
  form(c ? 'Editar cartão' : 'Novo cartão', [
    { k: 'name', label: 'Nome', value: n.name }, { k: 'ic', label: 'Ícone (até 2 letras)', value: n.ic },
    { k: 'color', label: 'Cor do ícone', type: 'select', value: n.color, options: Object.keys(COLORS).map(x => [x, COLORS[x][2]]) },
    { k: 'due', label: 'Dia do vencimento', type: 'number', value: n.due }, { k: 'best', label: 'Melhor dia de compra', type: 'number', value: n.best },
    { k: 'limit', label: 'Limite do cartão (opcional)', type: 'money', value: n.limit },
    { k: 'accountId', label: 'Fatura sai da conta', type: 'select', value: n.accountId, options: opts(db.accounts) },
    { k: 'auto', label: 'Descontar a fatura sozinho no vencimento', type: 'checkbox', value: n.auto !== false },
    { k: 'openDue', label: 'Só para cartão novo: fatura aberta vence em', type: 'date', value: n.openDue },
    { k: 'openClose', label: 'e fecha em (melhor data)', type: 'date', value: n.openClose }
  ], o => {
    if (!need(o.name, 'Dê um nome ao cartão.') || !need(day(o.due) && day(o.best), 'Dias de 1 a 31.')) return false;
    o.ic = o.ic.slice(0, 2).toUpperCase();
    if (c) Object.assign(c, o); else db.cards.push({ id: uid(), openFrom: '', ...o });
    applyDue(db);
  }, c && (() => {
    const open = invoices(db).filter(i => i.cardId === c.id).reduce((s, i) => s + i.open, 0);
    if (!sure(open ? `Este cartão tem ${brl(open)} em aberto. Ele sai da lista de novos lançamentos, mas as faturas continuam. Continuar?` : 'Remover este cartão?')) return false;
    if (open || db.paid.some(p => p.cardId === c.id)) c.off = true; else db.cards = db.cards.filter(x => x !== c);
  }));
}
function invoiceBox(i) {
  const c = by(db.cards, i.cardId);
  return box(`<div class="row"><span><b>${br(i.due)} · ${esc(c ? c.name : '—')}</b><br><span class="small">${i.open ? 'Em aberto ' + brl(i.open) : 'Paga'}</span></span><b>${brl(i.total)}</b></div><div class="acts">${btn('Ver itens', () => showInvoice(i))}${i.open ? btn('Marcar paga', () => form('Pagar fatura', [
    { k: 'date', label: 'Pago em', type: 'date', value: today() }, { k: 'accountId', label: 'Saiu da conta', type: 'select', value: c && c.accountId, options: opts(db.accounts) }
  ], o => { if (!need(o.date, 'Escolha a data.')) return false; payInvoice(db, i, o.date, o.accountId, Date.now()); })) : btn('Desfazer pagamento', () => {
    if (!sure('Reabrir esta fatura?')) return;
    db.paid = db.paid.filter(p => !(p.cardId === i.cardId && p.due === i.due));
    if (c && c.auto !== false && i.due <= today()) { c.auto = false; alert('Desliguei o desconto automático deste cartão. Religue em Editar quando quiser.'); }
    commit();
  })}</div>`);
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
  h += db.cards.filter(c => !c.off).map(c => {
    const next = all.find(i => i.cardId === c.id && i.open);
    const used = all.filter(i => i.cardId === c.id).reduce((s, i) => s + i.open, 0);
    return box(`<div class="row">${icon(c)}<span><b>${esc(c.name)}</b><br><span class="small">Vence ${c.due} · compra ${c.best}<br>${next ? dm(next.due) + ' · ' + brl(next.open) : 'Sem fatura'}</span></span>${btn('Editar', () => editCard(c))}</div>${c.limit ? bar(used, c.limit, 'Limite usado ' + brl(used) + ' de ' + brl(c.limit)) : ''}`);
  }).join('') + btn('+ Novo cartão', () => editCard(), 'add');
  const open = all.filter(i => i.open).slice(0, 12);
  if (open.length) h += '<h2>Faturas em aberto</h2>' + open.map(invoiceBox).join('');
  return h;
}

/* ---------- Receitas ---------- */
function editIncome(i) {
  form('Editar receita', [{ k: 'desc', label: 'Descrição', value: i.desc }, { k: 'value', label: 'Valor', type: 'money', value: i.value },
    { k: 'date', label: 'Dia', type: 'date', value: i.date }, { k: 'accountId', label: 'Conta', type: 'select', value: i.accountId, options: opts(db.accounts) }],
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
    inc = newInc(); commit(); toast('Receita lançada');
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
  db.accounts.filter(a => !a.off).forEach(a => {
    const v = saved ? saved.values[a.id] || 0 : balance(db, snapDate, a.id, ev);
    total += v;
    h += `<div class="row"><span>${esc(a.name)}</span><input style="width:150px;text-align:right" inputmode="decimal" aria-label="Saldo ${esc(a.name)}" data-acc="${a.id}" value="${money(v)}"></div>`;
  });
  h += row('<b>Total</b>', `<b>${brl(total)}</b>`) + `<div class="small">${saved ? 'Saldo salvo por você neste dia.' : 'Calculado pelo app. Confira no banco e salve.'}</div></div>`;
  h += btn('Salvar saldo do dia', () => {
    if (!need(snapDate && snapDate <= today(), 'Só dá para salvar saldo de hoje ou de dias passados.')) return;
    const values = {};
    document.querySelectorAll('[data-acc]').forEach(el => values[el.dataset.acc] = cents(el.value));
    db.snaps[snapDate] = { values, ts: Date.now() }; commit(); toast('Saldo salvo');
  }, 'pri') + btn('+ Nova conta', () => editAccount(), 'add') + btn('Editar ou remover contas', () => form('Qual conta?', [{ k: 'id', label: 'Conta', type: 'select', options: opts(db.accounts) }], o => { setTimeout(() => editAccount(by(db.accounts, o.id))); }), 'add');
  const now = today(), next = ev.filter(e => (e.date > now || e.pending) && e.type !== 'recebido').slice(0, 30);
  let run = balance(db, now, null, ev);
  h += '<h2>Projeção</h2>' + box(row('<b>Hoje</b>', `<b>${brl(run)}</b>`) + (next.map(e => {
    run += e.v;
    return `<div class="row"><span>${dm(e.date)} ${esc(e.desc)}<br><span class="small">${esc(nameOf(db.accounts, e.accountId))}${e.pending ? ' · vencida, não marcada como paga' : ''}</span></span><span style="text-align:right">${e.v < 0 ? '−' : '+'} ${money(Math.abs(e.v))}<br><b>${money(run)}</b></span></div>`;
  }).join('') || '<div>Nada previsto.</div>'));
  h += btn('+ Entrada prevista', () => { inc = newInc(); tab = 'receitas'; render(); }, 'add') + btn('+ Saída prevista', () => { exp = newExp(); exp.method = 'Pix'; tab = 'lancar'; render(); }, 'add');
  const hist = Object.keys(db.snaps).sort().reverse().slice(0, 30);
  if (hist.length) h += '<h2>Histórico salvo</h2>' + hist.map(d => btn(`<span class="row"><span>${br(d)}</span><b>${brl(Object.values(db.snaps[d].values).reduce((a, v) => a + v, 0))}</b></span>`, () => { snapDate = d; render(); scrollTo(0, 0); }, 'add')).join('');
  return h;
}

/* ---------- Contas fixas ---------- */
const MODES = { conta: 'Descontar da conta', receita: 'Entrada todo mês (salário)', cartao: 'Lançar no cartão', lembrete: 'Só lembrete' };
function editFixed(f) {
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
      Object.assign(f, rest);
      f.values = [...f.values.filter(x => x.from < m), { from: m, v: value }];
      if (m < f.start) f.start = m;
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
  h += db.fixed.filter(f => !f.end).map(f => {
    const ym = f.start > cur ? f.start : cur, k = f.id + '|' + ym, paid = db.fixedPaid[k];
    const how = f.mode === 'receita' ? 'Entra em ' + esc(nameOf(db.accounts, f.accountId)) : f.mode === 'conta' ? 'Desconta de ' + esc(nameOf(db.accounts, f.accountId)) : f.mode === 'cartao' ? 'No cartão ' + esc(nameOf(db.cards, f.cardId)) : 'Só lembrete';
    return box(`<div class="row"><span><b>Dia ${f.day} · ${esc(f.name)}</b><br><span class="small">${how}${paid ? ' · ' + (f.mode === 'receita' ? 'recebido ' : 'paga ') + mesNome(ym) : ''}</span></span><b>${brl(fixedValue(f, ym) || 0)}</b></div><div class="acts">${btn('Editar', () => editFixed(f))}${(f.mode === 'conta' || f.mode === 'receita') && !paid ? btn(f.mode === 'receita' ? 'Marcar recebido' : 'Marcar paga', () => { db.fixedPaid[k] = { v: fixedValue(f, ym), date: today(), accountId: f.accountId, name: f.name, in: f.mode === 'receita', ts: Date.now() }; commit(); }) : ''}${paid ? btn('Desfazer', () => { delete db.fixedPaid[k]; f.auto = false; commit(); alert('Desliguei o lançamento automático desta conta.'); }) : ''}</div>`);
  }).join('');
  return h + btn('+ Nova conta fixa', () => editFixed(), 'add');
}

/* ---------- Resumo ---------- */
const monthNav = () => `<div class="nav">${btn('‹', () => { month = addM(month, -1); render(); })}<b>${mesNome(month)}</b>${btn('›', () => { month = addM(month, 1); render(); })}</div>`;
function vResumo() {
  const s = monthSummary(db, month, unmarked), ev = events(db);
  const ini = balance(db, dayIn(addM(month, -1), 31), null, ev), fim = balance(db, dayIn(month, 31), null, ev);
  let h = '<h1>Resumo</h1>' + monthNav();
  h += `<div class="hero">Sobra projetada no mês<b class="big">${brl(s.sobra)}</b>${db.meta ? 'Meta: ' + brl(db.meta) + (s.sobra >= db.meta ? ' · dentro da meta' : ' · faltam ' + brl(db.meta - s.sobra)) : ''}</div>`;
  h += box(row('Entrou', brl(s.entrou)) + row('Saiu (tudo)', '− ' + brl(s.saiu)) + row('Por fora marcado (te pagam)', '+ ' + brl(s.marcado)));
  h += box(row('Saldo no começo do mês', brl(ini)) + row('Saldo projetado no fim do mês', `<b>${brl(fim)}</b>`));
  if (s.fora.length) h += '<h2>Marque o que não é seu</h2>' + box(s.fora.map(f => `<label class="row"><input type="checkbox" data-fora="${esc(f.key)}" ${unmarked[f.key] ? '' : 'checked'}><span>${esc(f.personId ? nameOf(db.people, f.personId) + ' · ' : '')}${esc(f.desc)} ${f.part}</span><b>${brl(f.v)}</b></label>`).join(''));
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
function vFora() {
  const owed = [];
  invoices(db).forEach(i => i.items.forEach(c => { if (c.personId || c.cat === 'Por Fora') owed.push({ ...c, date: i.due }); }));
  db.expenses.filter(e => e.method !== 'Crédito' && (e.personId || e.cat === 'Por Fora')).forEach(e => owed.push({ key: e.id, v: e.value, desc: e.desc || e.cat, personId: e.personId, date: e.date, part: '' }));
  owed.sort((a, b) => a.date.localeCompare(b.date));
  const limit = dayIn(month, 31);
  let h = '<h1>Por Fora</h1>' + monthNav() + '<div class="small">Mostra o que está pendente até o fim do mês escolhido.</div>';
  const people = [...db.people, ...(owed.some(o => !o.personId && !db.received[o.key]) ? [{ id: '', name: 'A definir' }] : [])];
  h += people.map(p => {
    const list = owed.filter(o => (o.personId || '') === p.id && o.date <= limit && (!db.received[o.key] || o.date.slice(0, 7) === month));
    const pend = list.filter(o => !db.received[o.key]).reduce((s, o) => s + o.v, 0);
    return box(row(`<b>${esc(p.name)}</b>`, `<b>${brl(pend)}</b>`) + list.map(o => `<div class="row"><span>${dm(o.date)} ${esc(o.desc)} ${o.part}<br><span class="small">${brl(o.v)}</span></span>${db.received[o.key]
      ? btn('Recebido ✓', () => { if (sure('Voltar para pendente?')) { delete db.received[o.key]; commit(); } })
      : btn('Recebi', () => form('Recebimento', [{ k: 'date', label: 'Recebido em', type: 'date', value: today() }, { k: 'accountId', label: 'Entrou na conta', type: 'select', options: opts(db.accounts) }],
        r => { if (!need(r.date, 'Escolha a data.')) return false; db.received[o.key] = { ...r, v: o.v, name: p.name, ts: Date.now() }; }))}${db.expenses.some(e => o.key === e.id || o.key.startsWith(e.id + ':')) ? btn('Editar', () => editExpense(db.expenses.find(e => o.key === e.id || o.key.startsWith(e.id + ':')))) : ''}</div>`).join('') +
      (p.id ? `<div class="acts">${btn('+ Lançar', () => { exp = newExp(); exp.cat = 'Por Fora'; exp.personId = p.id; tab = 'lancar'; render(); })}${btn('Editar nome', () => editPerson(p))}${btn('Remover', () => { editPerson(p); $('#rm').click(); })}</div>` : ''));
  }).join('');
  return h + btn('+ Nova pessoa', () => editPerson(), 'add');
}
function vFluxo() {
  const ev = events(db), days = [...new Set(ev.filter(e => e.date.slice(0, 7) === month).map(e => e.date))];
  const sum = (d, t) => { const v = ev.filter(e => e.date === d && t.includes(e.type)).reduce((s, e) => s + Math.abs(e.v), 0); return v ? money(v) : ''; };
  return '<h1>Fluxo do dia a dia</h1>' + monthNav() + box(`<div class="scroll"><table><tr><th>Dia</th><th>Entrada</th><th>Saída</th><th>Diário</th><th>Saldo</th></tr>${days.map(d => `<tr><td>${d.slice(8)}</td><td>${sum(d, ['entrada', 'recebido'])}</td><td>${sum(d, ['saida'])}</td><td>${sum(d, ['diario'])}</td><td>${money(balance(db, d, null, ev))}</td></tr>`).join('')}</table></div>${days.length ? '' : 'Sem movimentos neste mês.'}`);
}
function vAno() {
  const cards = db.cards, inv = invoices(db).filter(i => i.due.startsWith(String(year)));
  const get = (c, m) => inv.filter(i => i.cardId === c && +i.due.slice(5, 7) === m).reduce((s, i) => s + i.total, 0);
  const sums = MES.map((_, i) => monthSummary(db, `${year}-${pad(i + 1)}`));
  let h = `<h1>Visão do ano</h1><div class="nav">${btn('‹', () => { year--; render(); })}<b>${year}</b>${btn('›', () => { year++; render(); })}</div><h2>Faturas por cartão</h2>`;
  h += box(`<div class="scroll"><table><tr><th>Mês</th>${cards.map(c => `<th>${esc(c.name)}</th>`).join('')}<th>Total</th></tr>${MES.map((m, i) => `<tr><td>${m.slice(0, 3)}</td>${cards.map(c => `<td>${money(get(c.id, i + 1))}</td>`).join('')}<td><b>${money(cards.reduce((s, c) => s + get(c.id, i + 1), 0))}</b></td></tr>`).join('')}<tr><td><b>Ano</b></td>${cards.map(c => `<td><b>${money(inv.filter(x => x.cardId === c.id).reduce((s, x) => s + x.total, 0))}</b></td>`).join('')}<td><b>${money(inv.reduce((s, x) => s + x.total, 0))}</b></td></tr></table></div>`);
  h += '<h2>Entrou, saiu e sobra</h2>' + box(`<div class="scroll"><table><tr><th>Mês</th><th>Entrou</th><th>Saiu</th><th>Por fora</th><th>Sobra</th></tr>${sums.map((s, i) => `<tr><td>${MES[i].slice(0, 3)}</td><td>${money(s.entrou)}</td><td>${money(s.saiu)}</td><td>${money(s.marcado)}</td><td><b>${money(s.sobra)}</b></td></tr>`).join('')}</table></div>`);
  return h;
}
function listEditor(title, list, fields, label) {
  return `<h2>${title}</h2>` + box(list.map((x, i) => btn(`<span class="row"><span style="text-align:left">${esc(x.name)}</span><b>${x.v ? brl(x.v) : ''}</b></span>`, () => form('Editar', fields(x), o => { if (!need(o.name, 'Preencha o nome.')) return false; Object.assign(x, o); }, () => { if (!sure('Remover?')) return false; list.splice(i, 1); }), 'add')).join('') + btn(label, () => form('Novo', fields({}), o => { if (!need(o.name, 'Preencha o nome.')) return false; list.push(o); }), 'add'));
}
const nv = x => [{ k: 'name', label: 'Nome', value: x.name }, { k: 'v', label: 'Valor', type: 'money', value: x.v }];
/* ---------- utilidades visuais ---------- */
const go = (t) => { tab = t; render(); scrollTo(0, 0); };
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
function vInicio() {
  const ev = events(db), now = today(), ym = now.slice(0, 7);
  if (!db.cards.length && !db.expenses.length) return `<h1>Bem-vindo</h1>${box('<h2 style="margin-top:0">Comece trazendo seus dados</h2><p>Toque no botão abaixo e escolha o arquivo <b>meus-dados.json</b>.</p><label for="imp">Importar arquivo</label><input type="file" id="imp">')}`;
  const s = monthSummary(db, ym), saldo = balance(db, now, null, ev), fim = balance(db, dayIn(ym, 31), null, ev), neg = firstNegative(ev);
  const up = upcoming(ev, 15), best = bestCards(db, now)[0];
  let h = `<div class="top"><h1>Início</h1>${btn(db.prefs.hide ? 'Mostrar valores' : 'Ocultar valores', () => { db.prefs.hide = !db.prefs.hide; commit(); })}</div><div class="grid">`;
  h += `<div class="hero wide">Saldo hoje<b class="big">${brl(saldo)}</b>Previsto no fim de ${MES[+ym.slice(5) - 1].toLowerCase()}: <b>${brl(fim)}</b><div class="acts">${btn('+ Despesa', () => go('lancar'))}${btn('+ Receita', () => go('receitas'))}${btn('Atualizar saldo', () => go('saldo'))}</div></div>`;
  if (neg) h += `<div class="box alert wide"><b>Atenção:</b> pelo que está lançado, o saldo fica negativo em ${br(neg.date)} (${brl(neg.v)}). Confira se todas as entradas futuras, como o salário, estão cadastradas.</div>`;
  if (!db.prefs.backup || diffDays(db.prefs.backup, now) > 15) h += `<div class="box alert wide">Seus dados ficam só neste aparelho. ${db.prefs.backup ? 'O último backup foi em ' + br(db.prefs.backup) + '.' : 'Você ainda não fez backup.'} ${btn('Fazer backup agora', exportFile)}</div>`;
  h += box('<h2>Este mês</h2>' + row('Entra', brl(s.entrou)) + row('Sai', brl(s.saiu)) + row('Te devem (por fora)', brl(s.marcado)) + row('<b>Sobra</b>', `<b>${brl(s.sobra)}</b>`) + (db.meta ? bar(Math.max(0, s.sobra), db.meta, 'Meta de sobra ' + brl(db.meta), true) : ''));
  h += box('<h2>Vence nos próximos 15 dias</h2>' + (up.map(e => row(`${dm(e.date)} · ${esc(e.desc)}`, brl(-e.v))).join('') || '<div class="small">Nada a pagar.</div>') + (best ? `<div class="best"><span>Melhor cartão hoje: <b>${esc(best.c.name)}</b>, paga só em ${br(best.due)} (${best.days} dias)</span></div>` : ''));
  const cat = Object.entries(byCategory(db, ym)).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
  h += box('<h2>Para onde vai o dinheiro</h2>' + donut(cat));
  const months = Array.from({ length: 6 }, (_, i) => { const m = addM(ym, i); const x = monthSummary(db, m); return { l: MES[+m.slice(5) - 1].slice(0, 3), in: x.entrou, out: x.saiu }; });
  h += box('<h2>Próximos 6 meses</h2>' + chart(months));
  return h + '</div>';
}

/* ---------- Extrato ---------- */
function allTx() {
  const t = [];
  db.expenses.forEach(e => t.push({ type: 'despesa', date: e.method === 'Crédito' && e.imported ? dayIn(e.invMonth, 1) : e.date, desc: e.desc || e.cat, cat: e.cat, v: -e.value, sub: e.method === 'Crédito' ? nameOf(db.cards, e.cardId) + (e.n > 1 ? ' ' + e.n + 'x' : '') + (e.imported && e.invMonth ? ' · fatura ' + mesNome(e.invMonth) : '') : e.method, who: e.personId ? nameOf(db.people, e.personId) : '', edit: () => editExpense(e) }));
  db.incomes.forEach(i => t.push({ type: 'receita', date: i.date, desc: i.desc || 'Receita', cat: '', v: i.value, sub: nameOf(db.accounts, i.accountId), who: '', edit: () => editIncome(i) }));
  db.transfers.forEach(x => t.push({ type: 'transferencia', date: x.date, desc: 'Transferência', cat: '', v: x.value, sub: nameOf(db.accounts, x.from) + ' → ' + nameOf(db.accounts, x.to), who: '', edit: () => editTransfer(x) }));
  return t.sort((a, b) => b.date.localeCompare(a.date));
}
let shown = [];
function filtered() {
  const k = q.trim().toLowerCase();
  return allTx().filter(t => (!ftype || t.type === ftype) && (!fcat || t.cat === fcat) && (k ? `${t.desc} ${t.sub} ${t.who} ${t.cat} ${br(t.date)} ${money(Math.abs(t.v))}`.toLowerCase().includes(k) : t.date.slice(0, 7) === month));
}
function txList() {
  shown = filtered();
  const tot = shown.filter(t => t.type !== 'transferencia').reduce((s, t) => s + t.v, 0);
  return `<div class="small">${shown.length} lançamentos · resultado ${brl(tot)}</div>` + box(shown.slice(0, 200).map((t, i) => `<button type="button" class="tx" data-tx="${i}"><span>${dm(t.date)} · ${esc(t.desc)}<br><span class="small">${esc([t.cat, t.sub, t.who].filter(Boolean).join(' · '))}</span></span><b class="${t.v > 0 ? 'pos' : ''}">${brl(t.v)}</b></button>`).join('') || 'Nada encontrado.');
}
function vExtrato() {
  const sel = (id, v, list) => `<select id="${id}" aria-label="Filtro">${list.map(([a, b]) => `<option value="${esc(a)}" ${a === v ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
  return `<h1>Extrato</h1>${monthNav()}<input type="search" data-m="q" value="${esc(q)}" placeholder="Buscar em todos os meses" aria-label="Buscar"><div class="two">${sel('ft', ftype, [['', 'Tudo'], ['despesa', 'Despesas'], ['receita', 'Receitas'], ['transferencia', 'Transferências']])}${sel('fc', fcat, [['', 'Todas as categorias'], ...db.cats.map(c => [c, c])])}</div><div id="list">${txList()}</div>${btn('Exportar para planilha (CSV)', exportCsv, 'add')}`;
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function exportCsv() {
  const c = s => `"${String(s).replace(/"/g, '""').replace(/^([=+@])/, "'$1")}"`;
  download(`extrato-${today()}.csv`, '\ufeffData;Tipo;Descrição;Categoria;Onde;Pessoa;Valor\n' + allTx().map(t => [br(t.date), t.type, c(t.desc), c(t.cat), c(t.sub), c(t.who), money(t.v)].join(';')).join('\n'), 'text/csv');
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
    h += btn(`${d}<small class="${bal < 0 ? 'neg' : ''}">${db.prefs.hide ? '••' : Math.round(bal / 100).toLocaleString('pt-BR')}</small><u>${list.some(e => e.v > 0) ? '<i class="in"></i>' : ''}${list.some(e => e.v < 0) ? '<i class="out"></i>' : ''}</u>`, () => { calDay = date; render(); }, date === calDay ? 'on' : '');
  }
  const list = ev.filter(e => e.date === calDay && e.type !== 'transf');
  h += '</div><h2>' + br(calDay) + '</h2>' + box((list.map(e => row(esc(e.desc), brl(e.v))).join('') || 'Sem movimentos.') + row('<b>Saldo no fim do dia</b>', `<b>${brl(balance(db, calDay, null, ev))}</b>`));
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
function vPlanejar() {
  const cur = today().slice(0, 7), used = byCategory(db, month);
  let h = '<h1>Planejar</h1>' + monthNav() + help('Dê um limite para cada categoria: a barra fica amarela em 80% e vermelha quando passa. Em objetivos você acompanha o que está juntando, e em dívidas quanto pagar por mês.') + '<div class="grid">';
  h += box('<h2>Limite por categoria</h2>' + db.cats.filter(c => c !== 'Por Fora').map(c => `${row(esc(c), brl(used[c] || 0))}${db.limits[c] ? bar(used[c] || 0, db.limits[c], 'Limite ' + brl(db.limits[c])) : ''}${btn(db.limits[c] ? 'Mudar limite' : 'Definir limite', () => form('Limite de ' + c, [{ k: 'v', label: 'Limite por mês (0 remove)', type: 'money', value: db.limits[c] }], o => { if (o.v) db.limits[c] = o.v; else delete db.limits[c]; }), 'link')}`).join(''));
  h += box('<h2>Objetivos</h2>' + db.goals.map(g => { const left = Math.max(0, g.target - g.saved), months = g.date ? Math.max(1, (+g.date.slice(0, 4) - +cur.slice(0, 4)) * 12 + +g.date.slice(5, 7) - +cur.slice(5)) : 0; return btn(`<b>${esc(g.name)}</b>${bar(g.saved, g.target, brl(g.saved) + ' de ' + brl(g.target) + (months && left ? ' · guarde ' + brl(Math.ceil(left / months)) + '/mês' : ''), true)}`, () => editGoal(g), 'add'); }).join('') + btn('+ Novo objetivo', () => editGoal(), 'add'));
  h += box('<h2>Dívidas</h2>' + db.debts.map(d => btn(`<b>${esc(d.name)}</b>${bar(d.paid, d.total, 'Faltam ' + brl(d.total - d.paid) + ' · ' + brl(Math.ceil((d.total - d.paid) / Math.max(1, d.months))) + '/mês', true)}`, () => editDebt(d), 'add')).join('') + btn('+ Nova dívida', () => editDebt(), 'add'));
  const total = db.budget.reduce((s, x) => s + (x.v || 0), 0);
  h += box(listEditor('Orçamento planejado', db.budget, nv, '+ Item') + row('<b>Total por mês</b>', `<b>${brl(total)}</b>`) + btn('Meta de sobra: ' + brl(db.meta), () => form('Meta de sobra por mês', [{ k: 'meta', label: 'Valor', type: 'money', value: db.meta }], o => { db.meta = o.meta; }), 'add'));
  const d = db.dollar, now = Math.round(d.usd * d.rate);
  h += box('<h2>Dólar</h2>' + row('Dólares', db.prefs.hide ? '••••' : 'US$ ' + money(d.usd)) + row('Cotação informada', String(d.rate).replace('.', ',')) + row('Vale', brl(now)) + row('Investido', brl(d.invested)) + row('Lucro', brl(now - d.invested)) +
    btn('Atualizar', () => form('Dólar', [{ k: 'usd', label: 'Quantos dólares', type: 'money', value: d.usd }, { k: 'rate', label: 'Cotação', value: String(d.rate).replace('.', ',') }, { k: 'invested', label: 'Quanto investiu (R$)', type: 'money', value: d.invested }], o => { db.dollar = { usd: o.usd, rate: Number(o.rate.replace(',', '.')) || 0, invested: o.invested }; }), 'add'));
  return h + box(listEditor('Anotações', db.notes, nv, '+ Anotação')) + '</div>';
}

/* ---------- Aprender ---------- */
const GUIA = [
  ['Meu primeiro dia', '1. Em Saldo, digite quanto há em cada conta e salve.\n2. Em Cartões, confira vencimento, melhor dia e limite.\n3. Em Fixas, cadastre salário e contas de todo mês.\n4. Faça um backup em Ajustes.'],
  ['Rotina de 1 minuto', 'Gastou, toque no botão + e lance. Uma vez por semana, confira o saldo no banco e salve em Saldo.'],
  ['Melhor dia de compra', 'É quando a fatura do mês já fechou. Comprando a partir dele, o pagamento fica para a fatura seguinte. O app já sugere o cartão que te dá mais prazo.'],
  ['Parcelado', 'Informe o valor total e o número de parcelas. Cada parcela cai na fatura do seu mês.'],
  ['Por Fora', 'É compra sua no cartão que outra pessoa paga. Escolha a pessoa e, quando ela pagar, toque em Recebi.'],
  ['Saldo previsto', 'É o último saldo que você salvou, mais o que vai entrar, menos o que vai sair. Só é certo se as entradas e contas futuras estiverem lançadas.'],
  ['Limite e reserva', 'Gaste menos do que entra, pague a fatura inteira e junte uma reserva para imprevistos antes de outros objetivos.'],
  ['PC e celular', 'Cada aparelho guarda os próprios dados. Para passar de um para outro, exporte o backup em Ajustes e importe no outro. O backup substitui o que estiver lá.']];
const vAprender = () => '<h1>Aprender</h1>' + GUIA.map(([t, x]) => `<details class="box"><summary><b>${t}</b></summary><p>${x.replace(/\n/g, '<br>')}</p></details>`).join('');
function tour() {
  const d = $('#dlg'), steps = [['Bem-vindo', 'O Início mostra quanto você tem, o que vence e para onde o dinheiro vai.'], ['Lançar', 'O botão + registra um gasto em poucos toques.'], ['Ajuda', 'Em Menu, Aprender explica cada parte. Seus dados ficam só neste aparelho, então faça backup.']];
  let i = 0;
  const draw = () => {
    d.innerHTML = `<h2 style="margin-top:0">${steps[i][0]}</h2><p>${steps[i][1]}</p><button type="button" class="pri" id="nx">${i < 2 ? 'Próximo' : 'Começar'}</button>`;
    d.querySelector('#nx').onclick = () => { if (++i < 3) draw(); else { db.prefs.tour = true; save(); d.close(); } };
  };
  draw(); d.showModal();
}

/* ---------- Menu e Ajustes ---------- */
function vMenu() {
  return '<h1>Menu</h1><div class="menu">' + PAGES.filter(p => p[0] !== 'menu').map(p => btn(svg(p[0]) + p[1], () => go(p[0]))).join('') + '</div>';
}
function vAjustes() {
  let h = '<h1>Ajustes</h1><div class="grid">';
  h += box('<h2>Backup</h2><div class="small">Leva tudo para outro aparelho. Importar substitui o que está neste. Guarde o arquivo em local privado.</div>' + btn('Exportar backup', exportFile, 'pri') + '<label for="imp">Importar backup ou dados iniciais</label><input type="file" id="imp">');
  h += box('<h2>Aparência</h2>' + btn(db.prefs.dark ? 'Usar tema claro' : 'Usar tema escuro', () => { db.prefs.dark = !db.prefs.dark; commit(); }, 'add') + btn(db.prefs.hide ? 'Mostrar valores' : 'Ocultar valores', () => { db.prefs.hide = !db.prefs.hide; commit(); }, 'add') + btn('Rever apresentação', tour, 'add'));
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
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(db)], { type: 'application/json' }));
  a.download = `financeiro-backup-${today()}.json`; a.click();
  db.prefs.backup = today(); commit();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function valid(o) {
  const b = blank();
  const safeId = x => x && typeof x.id === 'string' && /^[\w-]+$/.test(x.id);
  return o && (o.v === 1 || (o.v === 2 && o.merge === true)) && Object.keys(b).every(k => !(k in o) || (Array.isArray(b[k]) === Array.isArray(o[k]) && typeof b[k] === typeof o[k]))
    && ['accounts', 'cards', 'expenses', 'incomes', 'fixed', 'people', 'goals', 'debts', 'transfers'].every(k => (o[k] || []).every(safeId))
    && (o.expenses || []).every(e => Number.isFinite(e.value) && Number.isInteger(e.n || 1)) && (o.cards || []).every(c => Number.isInteger(c.due) && Number.isInteger(c.best));
}

/* ---------- base ---------- */
const ICONS = { inicio: 'M4 11l8-7 8 7M6 10v10h12V10', extrato: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', lancar: 'M12 5v14M5 12h14', cartoes: 'M3 6h18v12H3zM3 10h18', receitas: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  saldo: 'M4 7h15v12H4zM4 7l11-3v3M15 13h1', fixas: 'M5 5h14v15H5zM5 10h14M8 3v4M16 3v4', resumo: 'M5 20v-7M12 20V4M19 20v-11', menu: 'M4 7h16M4 12h16M4 17h16',
  calendario: 'M5 5h14v15H5zM5 10h14M9 14h.01M15 14h.01', planejar: 'M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 12l7-7', fora: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M3 20c0-4 3-6 6-6s6 2 6 6M17 8v6M14 11h6',
  fluxo: 'M4 5h16v14H4zM4 10h16M10 5v14', ano: 'M4 19l5-6 4 3 7-9', aprender: 'M12 6c-3-2-6-2-8-1v13c2-1 5-1 8 1 3-2 6-2 8-1V5c-2-1-5-1-8 1zM12 6v13', ajustes: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4' };
const svg = id => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[id]}"/></svg>`;
const PAGES = [['inicio', 'Início', vInicio], ['extrato', 'Extrato', vExtrato], ['lancar', 'Despesa', vLancar], ['receitas', 'Receita', vReceitas], ['cartoes', 'Cartões', vCartoes], ['saldo', 'Saldo', vSaldo], ['fixas', 'Fixas', vFixas],
  ['calendario', 'Calendário', vCalendario], ['planejar', 'Planejar', vPlanejar], ['resumo', 'Resumo', vResumo], ['fora', 'Por Fora', vFora], ['fluxo', 'Fluxo diário', vFluxo], ['ano', 'Ano', vAno], ['aprender', 'Aprender', vAprender], ['ajustes', 'Ajustes', vAjustes], ['menu', 'Menu', vMenu]];
const PHONE = ['inicio', 'extrato', 'lancar', 'cartoes', 'menu'];
function render() {
  acts = [];
  document.documentElement.dataset.theme = db.prefs.dark ? 'dark' : '';
  $('#app').innerHTML = PAGES.find(t => t[0] === tab)[2]() + (tab === 'saldo' ? btn('Transferir entre contas', () => editTransfer(), 'add') : '');
  $('#nav').innerHTML = '<strong>Meu Financeiro</strong>' + PAGES.map(([id, t]) => btn(svg(id) + `<span>${id === 'lancar' ? 'Lançar' : t}</span>`, () => go(id), `${id === tab ? 'on' : ''} ${PHONE.includes(id) ? '' : 'desk'} ${id === 'lancar' ? 'fab' : ''} ${id === 'menu' ? 'mob' : ''}`)).join('');
}
document.addEventListener('click', e => { const b = e.target.closest('button[data-tx]'); if (b) shown[b.dataset.tx].edit(); });
function toast(t) {
  const d = document.createElement('div');
  d.textContent = t; d.setAttribute('role', 'status');
  d.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:88px;background:#0b2b16;color:#9fe870;padding:12px 20px;border-radius:24px;font-weight:700;z-index:3;white-space:nowrap';
  document.body.appendChild(d); setTimeout(() => d.remove(), 1800);
}
const models = { q: v => q = v, 'exp.value': v => exp.value = v, 'exp.date': v => exp.date = v, 'exp.desc': v => exp.desc = v, 'exp.n': v => exp.n = v, 'inc.value': v => inc.value = v, 'inc.date': v => inc.date = v, 'inc.desc': v => inc.desc = v, snapDate: v => snapDate = v || today() };
document.addEventListener('input', e => { const k = e.target.dataset.m; if (!k) return; models[k](e.target.value); if (k === 'q') $('#list').innerHTML = txList(); });
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.fora !== undefined) { unmarked[t.dataset.fora] = !t.checked; render(); }
  else if (t.id === 'imp' && t.files[0]) t.files[0].text().then(txt => {
    let o; try { o = JSON.parse(txt); } catch (x) { o = null; }
    if (!valid(o)) return alert('Este arquivo não é um backup válido.');
    if (o.merge) {
      if (!confirm('Juntar este arquivo ao que já está no app? Nada será apagado.')) return;
      merge(db, o);
    } else {
      if (!confirm('Substituir tudo que está neste aparelho por este arquivo?')) return;
      db = Object.assign(blank(), o);
    }
    applyDue(db); commit(); toast('Dados importados');
  });
  else if (t.id === 'ft') { ftype = t.value; render(); }
  else if (t.id === 'fc') { fcat = t.value; render(); }
  else if (t.dataset.r !== undefined || t.dataset.m === 'exp.value') render();
});
function boot() { if (applyDue(db)) save(); render(); if (!db.prefs.tour) tour(); }
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#dlg').open) boot(); });
boot();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
