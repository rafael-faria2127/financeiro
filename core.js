/* Cálculos: datas, faturas, contas fixas e saldos. Valores sempre em centavos. */
const pad = n => String(n).padStart(2, '0');
const ymd = (y, m, d) => { // m de 1 a 12, pode estourar; dia limitado ao fim do mês
  const b = new Date(Date.UTC(y, m - 1, 1)), yy = b.getUTCFullYear(), mm = b.getUTCMonth() + 1;
  return `${yy}-${pad(mm)}-${pad(Math.min(d, new Date(Date.UTC(yy, mm, 0)).getUTCDate()))}`;
};
const parts = s => s.split('-').map(Number);
const addM = (ym, n) => { const [y, m] = parts(ym); return ymd(y, m + n, 1).slice(0, 7); };
const dayIn = (ym, d) => { const [y, m] = parts(ym); return ymd(y, m, d); };
const diffDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const today = () => { const d = new Date(); return ymd(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function blank() {
  return { v: 1, accounts: [{ id: 'din', name: 'Dinheiro' }], cards: [], cats: ['Geral', 'Lazer', 'Moto / Carro', 'Por Fora'],
    expenses: [], incomes: [], fixed: [], people: [], paid: [], fixedPaid: {}, received: {}, moved: {}, notParcel: {}, snaps: {},
    meta: 0, budget: [], notes: [], limits: {}, rend: {}, goals: [], debts: [], transfers: [], prefs: {}, dollar: { usd: 0, rate: 0, invested: 0 } };
}

/* Vencimento da fatura em que uma compra feita na data d entra */
function invoiceDue(card, d) {
  const due = dueNormal(card, d);
  return card.first && due.slice(0, 7) < card.first ? dayIn(card.first, card.due) : due; // cartão que só começa a cobrar em certo mês
}
function dueNormal(card, d) {
  if (card.openClose && card.openDue && d < card.openClose && d >= (card.openFrom || '0000')) return card.openDue;
  let ym = d.slice(0, 7), close = dayIn(ym, card.best);
  if (close <= d) { ym = addM(ym, 1); close = dayIn(ym, card.best); }
  let due = dayIn(ym, card.due);
  if (due <= close) due = dayIn(addM(ym, 1), card.due);
  return due;
}
function bestCards(db, d) {
  return db.cards.filter(c => !c.off).map(c => ({ c, due: invoiceDue(c, d), days: diffDays(d, invoiceDue(c, d)) })).sort((a, b) => b.days - a.days);
}
function split(total, n) {
  const q = Math.floor(total / n), r = total - q * n;
  return Array.from({ length: n }, (_, i) => q + (i === 0 ? r : 0));
}
function fixedValue(f, ym) {
  let v = null;
  [...f.values].sort((a, b) => a.from.localeCompare(b.from)).forEach(x => { if (x.from <= ym) v = x.v; });
  return v;
}
function fixedMonths(f, until) {
  const out = [];
  for (let ym = f.start; ym <= until && (!f.end || ym < f.end); ym = addM(ym, 1)) out.push(ym);
  return out;
}
const horizon = () => addM(today().slice(0, 7), 36);

/* Todas as cobranças de cartão: compras, parcelas e contas fixas no cartão */
function cardCharges(db) {
  const out = [], until = horizon();
  const byId = Object.fromEntries(db.cards.map(c => [c.id, c]));
  db.expenses.filter(e => e.method === 'Crédito').forEach(e => {
    const card = byId[e.cardId]; if (!card) return;
    let first = e.invMonth ? (e.refund && (card.openDue || '').startsWith(e.invMonth) ? card.openDue : dayIn(e.invMonth, card.due)) : invoiceDue(card, e.date);
    const pulo = (db.moved || {})[e.id]; // jogada para frente
    if (pulo) first = dayIn(addM(first.slice(0, 7), pulo), card.due);
    split(e.value, e.n || 1).forEach((v, i) => out.push({
      key: `${e.id}:${i}`, cardId: card.id, due: i ? dayIn(addM(first.slice(0, 7), i), card.due) : first,
      v, desc: e.desc || e.cat, cat: e.cat, personId: e.personId, refund: e.refund, ref: e.ref, part: e.n > 1 ? `${i + 1}/${e.n}` : '', exp: e.id, ts: e.ts }));
  });
  db.fixed.filter(f => f.mode === 'cartao' && byId[f.cardId]).forEach(f => fixedMonths(f, until).forEach(ym => {
    const v = fixedValue(f, ym); if (v == null) return;
    const key = `fix:${f.id}:${ym}`, card = byId[f.cardId], pulo = (db.moved || {})[key];
    let due = invoiceDue(card, dayIn(ym, f.day));
    if (pulo) due = dayIn(addM(due.slice(0, 7), pulo), card.due);
    out.push({ key, cardId: f.cardId, due, v, desc: f.name, cat: 'Fixa', part: '', ts: 0 });
  }));
  return out;
}
/* limite tomado: tudo em aberto, menos assinatura no cartão que ainda não foi cobrada */
function limitUsed(db, cardId, now, all = invoices(db)) {
  let s = 0;
  all.filter(i => i.cardId === cardId).forEach(i => i.items.forEach(c => {
    if (c.paid) return;
    if (c.key.startsWith('fix:')) {
      const [, id, ym] = c.key.split(':'), f = db.fixed.find(x => String(x.id) === id);
      if (f && dayIn(ym, f.day) > now) return;
    }
    s += c.v;
  }));
  return s;
}
function paidKeys(db) {
  const m = new Map();
  db.paid.forEach(p => p.items.forEach(i => m.set(i.key, { ...i, cardId: p.cardId, due: p.due })));
  return m;
}
const moveKey = c => c.key.startsWith('fix:') ? c.key : c.key.slice(0, c.key.lastIndexOf(':'));
/* Joga o que está em aberto numa fatura para a do mês seguinte (as parcelas seguintes vão junto) */
function pushInvoice(db, cardId, ym, fromNowOn) {
  const card = db.cards.find(c => c.id === cardId), next = addM(ym, 1);
  const open = () => invoices(db).filter(i => i.cardId === cardId && i.due.slice(0, 7) === ym).flatMap(i => i.items.filter(c => !c.paid));
  if (fromNowOn && !(card.first > next)) card.first = next;
  db.moved = db.moved || {};
  new Set(open().map(moveKey)).forEach(k => db.moved[k] = (db.moved[k] || 0) + 1);
}
/* Desfaz: traz de volta um mês o que foi jogado para esta fatura */
function pullInvoice(db, cardId, ym) {
  const card = db.cards.find(c => c.id === cardId);
  const keys = new Set(invoices(db).filter(i => i.cardId === cardId && i.due.slice(0, 7) === ym).flatMap(i => i.items.filter(c => !c.paid)).map(moveKey));
  if (card.first === ym) delete card.first;
  keys.forEach(k => { if ((db.moved || {})[k]) { if (--db.moved[k] <= 0) delete db.moved[k]; } });
}
/* Cashback: % do cartão sobre a fatura paga dentro do prazo de validade */
function cashback(card, items, date) {
  if (!card || !(card.cb > 0) || (card.cbFrom && date < card.cbFrom) || (card.cbUntil && date > card.cbUntil)) return null;
  const v = Math.round(Math.max(0, items.reduce((s, i) => s + i.v, 0)) * card.cb / 100);
  return v ? { v, accountId: card.cbAcc || card.accountId, name: card.name } : null;
}
/* Feriados sem CDI (nacionais, carnaval, Sexta-feira Santa e Corpus Christi) */
function feriados(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const pascoa = Date.UTC(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, (h + l - 7 * m + 114) % 31 + 1);
  return new Set([...['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].map(d => y + '-' + d),
    ...[-48, -47, -2, 60].map(n => new Date(pascoa + n * 864e5).toISOString().slice(0, 10))]);
}
function diasUteis(de, ate) {
  let n = 0;
  for (let t = Date.parse(de); t < Date.parse(ate); t += 864e5) {
    const d = new Date(t), s = d.toISOString().slice(0, 10), w = d.getUTCDay();
    if (w && w !== 6 && !feriados(d.getUTCFullYear()).has(s)) n++;
  }
  return n;
}
const REND = { cdi: 13.65, cdiEm: '2026-12-23', pct: 100, ir: 'fonte', iof: true };
/* Rendimento de um valor em centavos parado do dia "de" até o dia "ate" */
function rendimento(valor, de, ate, o = REND) {
  const dias = Math.max(0, diffDays(de, ate)), dia = (Math.pow(1 + o.cdi / 100, 1 / 252) - 1) * o.pct / 100;
  const bruto = valor * (Math.pow(1 + dia, diasUteis(de, ate)) - 1);
  const iof = o.iof && dias < 30 ? bruto * (dias ? Math.floor((30 - dias) * 100 / 30) : 100) / 100 : 0;
  const aliq = o.ir === 'nao' ? 0 : o.ir === 'fonte' || dias <= 180 ? 22.5 : dias <= 360 ? 20 : dias <= 720 ? 17.5 : 15;
  const ir = (bruto - iof) * aliq / 100;
  return { dias, bruto: Math.round(bruto), iof: Math.round(iof), ir: Math.round(ir), liquido: Math.round(bruto) - Math.round(iof) - Math.round(ir), aliq };
}
/* Qual cartão deixa mais dinheiro no bolso: rendimento até pagar + cashback */
function compararCartoes(db, valor, n, data, o = { ...REND, ...db.rend }) {
  return db.cards.filter(c => !c.off).map(card => {
    const first = invoiceDue(card, data);
    let rend = 0, cb = 0;
    const parcelas = split(valor, n).map((v, i) => {
      const due = i ? dayIn(addM(first.slice(0, 7), i), card.due) : first, r = rendimento(v, data, due, o), k = cashback(card, [{ v }], due);
      rend += r.liquido; cb += k ? k.v : 0;
      return { v, due, ...r, cb: k ? k.v : 0 };
    });
    return { c: card, parcelas, due: first, days: diffDays(data, first), rend, cb, total: rend + cb };
  }).sort((a, b) => b.total - a.total || b.days - a.days);
}
/* Faturas: o que já foi pago fica congelado; o resto segue as datas atuais do cartão */
function invoices(db) {
  const map = new Map(), done = paidKeys(db);
  const get = (cardId, due) => {
    const k = cardId + '|' + due;
    if (!map.has(k)) map.set(k, { cardId, due, items: [], open: 0, total: 0 });
    return map.get(k);
  };
  done.forEach(i => { const inv = get(i.cardId, i.due); inv.items.push({ ...i, paid: true }); inv.total += i.v; });
  cardCharges(db).forEach(c => {
    if (done.has(c.key)) return;
    const inv = get(c.cardId, c.due); inv.items.push(c); inv.total += c.v; inv.open += c.v;
  });
  const out = [...map.values()].sort((a, b) => a.due.localeCompare(b.due));
  // estorno maior que o que sobrou na fatura: o crédito vai para a próxima fatura do mesmo cartão
  out.forEach((inv, n) => {
    if (inv.open >= 0) return;
    const prox = out.slice(n + 1).find(x => x.cardId === inv.cardId);
    if (!prox) return;
    inv.items.filter(c => !c.paid && c.v < 0).forEach(c => {
      if (inv.open >= 0) return;
      inv.items.splice(inv.items.indexOf(c), 1); inv.total -= c.v; inv.open -= c.v;
      const m = { ...c, due: prox.due }; prox.items.push(m); prox.total += m.v; prox.open += m.v;
    });
  });
  return out.filter(i => i.items.length);
}
function payInvoice(db, inv, date, accountId, ts) {
  const items = inv.items.filter(i => !i.paid);
  if (!items.length) return;
  const cb = cashback(db.cards.find(c => c.id === inv.cardId), items, date);
  db.paid.push({ id: uid(), cardId: inv.cardId, due: inv.due, date, accountId, ts, ...(cb && { cb }), items: items.map(i => ({ key: i.key, v: i.v, desc: i.desc, cat: i.cat, personId: i.personId, part: i.part, refund: i.refund, ref: i.ref })) });
}
/* Junta um arquivo de histórico sem apagar nem repetir nada */
function merge(db, o) {
  ['accounts', 'cards', 'people', 'fixed', 'expenses', 'incomes', 'paid', 'goals', 'debts', 'transfers'].forEach(k => {
    const have = new Set(db[k].map(x => x.id));
    db[k].push(...(o[k] || []).filter(x => !have.has(x.id)));
  });
  ['received', 'fixedPaid', 'snaps'].forEach(k => { db[k] = { ...(o[k] || {}), ...db[k] }; });
}
/* Ao abrir o app: aplica o que venceu (desconto automático) */
function applyDue(db, now = today()) {
  let n = 0;
  invoices(db).forEach(inv => {
    const card = db.cards.find(c => c.id === inv.cardId);
    if (inv.open > 0 && card && card.auto !== false && inv.due <= now) { payInvoice(db, inv, inv.due, card.accountId, Date.parse(inv.due)); n++; }
  });
  db.fixed.filter(f => (f.mode === 'conta' || f.mode === 'receita') && f.auto !== false).forEach(f => fixedMonths(f, now.slice(0, 7)).forEach(ym => {
    const k = f.id + '|' + ym, date = dayIn(ym, f.day), v = fixedValue(f, ym);
    if (date <= now && v != null && !db.fixedPaid[k]) { db.fixedPaid[k] = { v, date, accountId: f.accountId, name: f.name, in: f.mode === 'receita', ts: Date.parse(date) }; n++; }
  }));
  return n;
}
/* Movimentos de dinheiro (pagos e previstos) */
function events(db, now = today()) {
  const out = [];
  const add = (date, v, desc, accountId, type, ts, extra) => out.push({ date, v, desc, accountId, type, ts: ts || 0, ...extra });
  db.incomes.forEach(i => add(i.date, i.value, i.desc || 'Receita', i.accountId, 'entrada', i.ts));
  db.expenses.filter(e => e.method !== 'Crédito').forEach(e => add(e.date, -e.value, e.desc || e.cat, e.accountId, 'diario', e.ts, { personId: e.personId, key: e.id, exp: e.id }));
  const name = id => (db.cards.find(c => c.id === id) || {}).name || 'cartão removido';
  db.paid.forEach(p => add(p.date, -p.items.reduce((s, i) => s + i.v, 0), 'Fatura ' + name(p.cardId), p.accountId, 'saida', p.ts, { paid: true }));
  db.paid.forEach(p => { if (p.cb) add(p.date, p.cb.v, 'Cashback ' + p.cb.name, p.cb.accountId, 'entrada', p.ts, { paid: true, cashback: true }); });
  invoices(db).filter(i => i.open > 0).forEach(i => {
    const k = cashback(db.cards.find(c => c.id === i.cardId), i.items.filter(c => !c.paid), i.due);
    if (k) add(i.due, k.v, 'Cashback ' + k.name, k.accountId, 'entrada', 0, { cashback: true, previsto: true });
    const card = db.cards.find(c => c.id === i.cardId);
    add(i.due, -i.open, 'Fatura ' + name(i.cardId), card && card.accountId, 'saida', 0, { inv: i });
  });
  Object.values(db.fixedPaid).forEach(p => add(p.date, p.in ? p.v : -p.v, p.name, p.accountId, p.in ? 'entrada' : 'saida', p.ts, { paid: true }));
  db.fixed.filter(f => f.mode === 'conta' || f.mode === 'receita').forEach(f => fixedMonths(f, horizon()).forEach(ym => {
    const v = fixedValue(f, ym);
    if (v != null && !db.fixedPaid[f.id + '|' + ym]) add(dayIn(ym, f.day), f.mode === 'receita' ? v : -v, f.name, f.accountId, f.mode === 'receita' ? 'entrada' : 'saida', 0, { fixed: f.id, ym });
  }));
  (db.transfers || []).forEach(t => { add(t.date, -t.value, 'Transferência', t.from, 'transf', t.ts); add(t.date, t.value, 'Transferência', t.to, 'transf', t.ts); });
  Object.values(db.received).forEach(r => add(r.date, r.v, 'Recebido: ' + r.name, r.accountId, 'recebido', r.ts));
  // previsto que ainda não foi pago e já venceu: não altera o saldo de hoje
  out.forEach(e => { e.pending = !!(e.inv || e.fixed || e.previsto) && e.date <= now; });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
function lastSnap(db, date) {
  const d = Object.keys(db.snaps).filter(x => x <= date).sort().pop();
  return d ? { date: d, ...db.snaps[d] } : null;
}
const after = (e, s) => !s || e.date > s.date || (e.date === s.date && e.ts > s.ts);
/* Saldo (total ou de uma conta) no fim do dia "date" */
function balance(db, date, accountId, ev = events(db), now = today()) {
  const s = lastSnap(db, date);
  let b = s ? (accountId ? s.values[accountId] || 0 : Object.values(s.values).reduce((a, v) => a + v, 0)) : 0;
  ev.forEach(e => {
    if (accountId && e.accountId !== accountId) return;
    const d = e.pending ? now : e.date;
    if (e.pending && date <= now) return;
    if (d <= date && after(e, s)) b += e.v;
  });
  return b;
}
/* abate o estorno do que a pessoa devia pela compra original */
const foraDesde = db => db.foraDesde || '2026-12-28'; // o que venceu antes não conta como pendente
function netRefunds(list) {
  const out = list.filter(x => !x.ref).map(x => ({ ...x }));
  list.filter(x => x.ref).forEach(r => { const o = out.find(x => x.key === r.ref); if (o) o.v = Math.max(0, o.v + r.v); });
  return out;
}
/* Acha valores iguais, no mesmo cartão, em 3 meses seguidos ou mais (lançados um a um) */
function findInstallments(db, ym) {
  const mes = {};
  invoices(db).forEach(i => i.items.forEach(c => { mes[c.key] = i.due.slice(0, 7); }));
  const grupos = new Map();
  db.expenses.filter(e => e.method === 'Crédito' && (e.n || 1) === 1 && !e.refund && mes[e.id + ':0']).forEach(e => {
    const k = [e.cardId, e.value, e.cat, e.personId || ''].join('|');
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push({ e, m: mes[e.id + ':0'] });
  });
  const out = [];
  grupos.forEach(l => {
    let resto = l.sort((a, b) => a.m.localeCompare(b.m));
    while (resto.length) {
      const run = [resto[0]];
      resto.slice(1).forEach(x => { if (x.m === addM(run[run.length - 1].m, 1)) run.push(x); });
      resto = resto.filter(x => !run.includes(x));
      const id = run[0].e.id;
      if (run.length >= 3 && run.length <= 48 && run[run.length - 1].m >= ym && !(db.notParcel || {})[id])
        out.push({ id, ids: run.map(x => x.e.id), from: run[0].m, to: run[run.length - 1].m, n: run.length, v: run[0].e.value, cardId: run[0].e.cardId, cat: run[0].e.cat, personId: run[0].e.personId || '' });
    }
  });
  return out.sort((a, b) => b.n - a.n || b.v - a.v);
}
/* Junta esses lançamentos numa compra parcelada sem mudar o valor de nenhuma fatura */
function joinInstallments(db, g, desc, personId) {
  const first = db.expenses.find(e => e.id === g.ids[0]), n = g.ids.length;
  const troca = {};
  g.ids.forEach((id, i) => { troca[id + ':0'] = `${first.id}:${i}`; });
  db.paid.forEach(p => p.items.forEach(it => {
    const novo = troca[it.key]; if (!novo) return;
    Object.assign(it, { key: novo, desc, personId, part: `${+novo.split(':').pop() + 1}/${n}` });
  }));
  const rec = {};
  Object.entries(db.received).forEach(([k, v]) => { const [base, extra] = k.split('#'); rec[(troca[base] || base) + (extra ? '#' + extra : '')] = v; });
  db.received = rec;
  db.expenses.forEach(e => { if (e.ref && troca[e.ref]) e.ref = troca[e.ref]; });
  g.ids.forEach(id => { if (db.moved) delete db.moved[id]; });
  Object.assign(first, { value: g.v * n, n, invMonth: g.from, desc, personId });
  const fora = new Set(g.ids.slice(1));
  db.expenses = db.expenses.filter(e => !fora.has(e.id));
}
/* Resumo por competência: fatura conta no mês do vencimento, mesmo se paga antes */
function monthSummary(db, ym, unmarked = {}) {
  let entrou = db.incomes.filter(i => i.date.slice(0, 7) === ym).reduce((s, i) => s + i.value, 0);
  let saiu = invoices(db).filter(i => i.due.slice(0, 7) === ym).reduce((s, i) => s + i.total, 0)
    + db.expenses.filter(e => e.method !== 'Crédito' && e.date.slice(0, 7) === ym).reduce((s, e) => s + e.value, 0);
  Object.entries(db.fixedPaid).filter(([k]) => k.endsWith('|' + ym)).forEach(([, p]) => { if (p.in) entrou += p.v; else saiu += p.v; });
  db.fixed.filter(f => (f.mode === 'conta' || f.mode === 'receita') && f.start <= ym && (!f.end || ym < f.end) && !db.fixedPaid[f.id + '|' + ym]).forEach(f => {
    const v = fixedValue(f, ym) || 0; if (f.mode === 'receita') entrou += v; else saiu += v;
  });
  const fora = [];
  invoices(db).filter(i => i.due.slice(0, 7) === ym).forEach(i => i.items.forEach(c => { if (c.personId || c.cat === 'Por Fora') fora.push({ date: i.due, key: c.key, v: c.v, desc: c.desc, personId: c.personId, part: c.part }); }));
  db.expenses.filter(e => e.method !== 'Crédito' && e.date.slice(0, 7) === ym && (e.personId || e.cat === 'Por Fora')).forEach(e => fora.push({ date: e.date, key: e.id, v: e.value, desc: e.desc || e.cat, personId: e.personId, part: '' }));
  // estornos de outros meses também abatem a compra original
  const est = invoices(db).flatMap(i => i.items).filter(c => c.ref);
  const liquido = netRefunds([...fora.filter(f => !est.some(r => r.key === f.key)), ...est]).filter(f => f.v > 0);
  const marcado = liquido.filter(f => !unmarked[f.key]).reduce((s, f) => s + f.v, 0);
  events(db).forEach(e => { if (e.cashback && e.date.slice(0, 7) === ym) entrou += e.v; });
  return { entrou, saiu, fora: liquido, marcado, ...realMonth(db, ym, liquido) };
}
/* Painel: separa o que é seu do que é de outras pessoas (por fora), mês a mês */
const receitaFora = i => i.fora ?? /por\s*fora/i.test(i.desc || '');
function painelMes(db, ym) {
  const s = monthSummary(db, ym), inv = invoices(db);
  const itens = [...inv.flatMap(i => i.items.map(c => ({ ...c, date: i.due }))),
    ...db.expenses.filter(e => e.method !== 'Crédito').map(e => ({ key: e.id, v: e.value, cat: e.cat, personId: e.personId, date: e.date }))];
  const dela = c => !!(c.personId || c.cat === 'Por Fora');
  const chaves = new Set(itens.filter(dela).map(c => c.key)), ehFora = c => dela(c) || chaves.has(c.ref);
  const pagos = [...Object.values(db.received).map(r => ({ date: r.date, v: r.v })), ...db.incomes.filter(receitaFora).map(i => ({ date: i.date, v: i.value }))];
  const soma = l => l.reduce((t, x) => t + x.v, 0), noMes = l => l.filter(x => x.date.slice(0, 7) === ym);
  const foraMes = soma(noMes(itens).filter(ehFora)), recebido = soma(noMes(pagos));
  const entrouTotal = s.entrou + soma(noMes(Object.values(db.received)));
  // igual à planilha: a parcela por fora do mês sai das entradas e das saídas
  const entrou = entrouTotal - foraMes, gasto = s.saiu - foraMes;
  const cats = {};
  noMes(itens).filter(c => !ehFora(c)).forEach(c => { const k = c.cat || 'Geral'; cats[k] = (cats[k] || 0) + c.v; });
  const resto = gasto - Object.values(cats).reduce((t, v) => t + v, 0);
  if (resto) cats.Fixa = (cats.Fixa || 0) + resto;
  // dinheiro dos outros que ainda está com você no fim do mês (negativo: você adiantou)
  const ate = dayIn(ym, 31), desde = foraDesde(db), janela = l => l.filter(x => x.date >= desde && x.date <= ate);
  const guardado = soma(janela(pagos)) - soma(janela(itens).filter(ehFora));
  // a sobra é a mesma do Início (mudança do saldo); o que não vem de entradas e gastos fica em "ajuste"
  return { entrou, gasto, sobra: s.sobra, ajuste: s.sobra - (entrou - gasto), entrouTotal, gastoTotal: s.saiu, foraMes, recebido, guardado, cats, saldo: s.fim, variacao: s.sobra };
}
/* Sobra real: saldo no fim do mês menos o saldo no fim do mês anterior */
function realMonth(db, ym, fora = [], now = today()) {
  const ev = events(db, now), antes = dayIn(addM(ym, -1), 31), ate = dayIn(ym, 31);
  const soma = l => l.reduce((s, e) => s + e.v, 0);
  // vencido e não pago só pesa no saldo de hoje em diante
  const doMes = ev.filter(e => { if (e.pending && ate <= now) return false; return (e.pending ? now : e.date).slice(0, 7) === ym; });
  let ini = balance(db, antes, null, ev, now);
  // sem saldo salvo antes do mês: parte do primeiro saldo salvo dentro dele e desconta o que veio até ali
  const d = !lastSnap(db, antes) && Object.keys(db.snaps).filter(x => x > antes && x <= ate).sort()[0];
  if (d) {
    const s = { date: d, ...db.snaps[d] };
    ini = Object.values(s.values).reduce((t, v) => t + v, 0) - soma(doMes.filter(e => !e.pending && !after(e, s)));
  }
  const fim = balance(db, ate, null, ev, now), sobra = fim - ini;
  const tipo = t => soma(doMes.filter(e => t.includes(e.type)));
  const entradas = tipo(['entrada']), recebido = tipo(['recebido']), saidas = -tipo(['diario', 'saida']);
  const ajuste = sobra - (entradas + recebido - saidas);
  const hoje = ym === now.slice(0, 7) ? balance(db, now, null, ev, now) - ini : null;
  const vencidas = ym <= now.slice(0, 7) ? -soma(ev.filter(e => e.pending && e.date.slice(0, 7) <= ym && (ym === now.slice(0, 7) || e.date.slice(0, 7) === ym))) : 0;
  const got = k => Object.entries(db.received).filter(([x]) => x === k || x.startsWith(k + '#')).reduce((s, [, r]) => s + r.v, 0);
  const falta = fora.filter(f => f.date >= foraDesde(db)).reduce((s, f) => s + Math.max(0, f.v - got(f.key)), 0);
  return { ini, fim, sobra, entradas, recebido, saidas, ajuste, hoje, vencidas, falta };
}
/* gastos do mês por categoria (cartão conta no mês da fatura) */
function byCategory(db, ym) {
  const t = {};
  const add = (c, v) => { t[c] = (t[c] || 0) + v; };
  invoices(db).filter(i => i.due.slice(0, 7) === ym).forEach(i => i.items.forEach(c => add(c.cat || 'Geral', c.v)));
  db.expenses.filter(e => e.method !== 'Crédito' && e.date.slice(0, 7) === ym).forEach(e => add(e.cat, e.value));
  Object.entries(db.fixedPaid).filter(([k, p]) => k.endsWith('|' + ym) && !p.in).forEach(([, p]) => add('Fixa', p.v));
  db.fixed.filter(f => f.mode === 'conta' && f.start <= ym && (!f.end || ym < f.end) && !db.fixedPaid[f.id + '|' + ym]).forEach(f => add('Fixa', fixedValue(f, ym) || 0));
  return t;
}
/* junta o que mudou neste aparelho (mine) e na nuvem (theirs) desde a última sincronização (base) */
function merge3(base, mine, theirs) {
  const b = base || blank(), same = (x, y) => JSON.stringify(x) === JSON.stringify(y), pick = (o, m, t) => same(m, o) ? t : m;
  const out = { ...blank() };
  Object.keys(out).forEach(k => { const v = pick(b[k], mine[k], theirs[k]); if (v !== undefined) out[k] = v; });
  ['accounts', 'cards', 'people', 'fixed', 'expenses', 'incomes', 'paid', 'goals', 'debts', 'transfers'].forEach(k => {
    const map = l => new Map((l || []).map(x => [x.id, x])), o = map(b[k]), m = map(mine[k]), t = map(theirs[k]);
    out[k] = [...new Set([...m.keys(), ...t.keys()])].map(id => pick(o.get(id), m.get(id), t.get(id))).filter(Boolean);
  });
  ['received', 'moved', 'notParcel', 'fixedPaid', 'snaps', 'limits'].forEach(k => {
    const o = b[k] || {}, m = mine[k] || {}, t = theirs[k] || {};
    out[k] = {};
    new Set([...Object.keys(m), ...Object.keys(t)]).forEach(id => { const v = pick(o[id], m[id], t[id]); if (v !== undefined) out[k][id] = v; });
  });
  // os dois aparelhos podem ter pago a mesma fatura sozinhos: cada parcela vale uma vez
  const seen = new Set();
  out.paid = [...out.paid].sort((x, y) => (x.ts - y.ts) || x.id.localeCompare(y.id)).map(p => {
    const items = p.items.filter(i => !seen.has(i.key)); items.forEach(i => seen.add(i.key));
    if (items.length === p.items.length) return p;
    const soma = l => l.reduce((s, i) => s + i.v, 0), parte = items.length && soma(p.items) ? soma(items) / soma(p.items) : 0;
    const { cb, ...resto } = p;
    return { ...resto, items, ...(cb && parte > 0 && { cb: { ...cb, v: Math.round(cb.v * parte) } }) };
  }).filter(p => p.items.length);
  const desde = pick(b.foraDesde, mine.foraDesde, theirs.foraDesde);
  if (desde) out.foraDesde = desde; else delete out.foraDesde;
  out.prefs = mine.prefs;
  return out;
}
if (typeof module !== 'undefined') module.exports = { painelMes, receitaFora, cashback, diasUteis, rendimento, compararCartoes, REND, findInstallments, joinInstallments, foraDesde, netRefunds, pushInvoice, pullInvoice, cardCharges, limitUsed, merge3, byCategory, merge, blank, invoiceDue, bestCards, split, invoices, applyDue, events, balance, monthSummary, fixedValue, payInvoice, addM, dayIn };
