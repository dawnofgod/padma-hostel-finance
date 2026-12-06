'use strict';
const P = window.padma;
const D = P.dates;
const DEP = P.logic.DEPOSIT_CAT;
const BR = P.logic.BRANCHES;
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => 'Rs. ' + (Number(n) || 0).toLocaleString('en-IN');
const num = (v) => Number(v) || 0;
const sumOf = (rows) => rows.reduce((a, r) => a + num(r.amount), 0);
const uid = (p) => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const isRef = (r) => !!r.refundable || r.category === DEP;
const ym = (d) => String(d || '').slice(0, 7);

let token = null, S = null, branch = 'PHB-01', tab = 'dashboard', STATUS = {}, INFO = {};
const view = { dash: { y: 0, m: 0 }, fee: { y: 0, m: 0 }, inc: { y: 0, m: 0 }, exp: { y: 0, m: 0 }, stuQ: '', stuShow: 'staying', bal: { scope: 'one', q: '', show: 'all' }, incStu: '', feeStu: '' };
let photoData = '', lastAdm = null;
const pickers = {};

const B = () => S.branches[branch];
const nowBs = () => D.today();
const monthName = (m) => D.MONTHS[m - 1];
// Charge-by-days always counts a month as 30 days (17,000 for 12 days = 17,000 × 12 ÷ 30 = 6,800).
const FEE_MONTH_DAYS = 30;
const bedPrice = (beds) => S.settings.bedPrices[P.logic.bedTypeOf(beds)] || 0;
// Each room can have its own monthly price per student; otherwise the bed-rate from Settings.
const roomPrice = (r) => (r && num(r.price)) || (r ? bedPrice(r.beds.length) : 0);

// ---------- feedback ----------
let toastTimer;
function toast(msg, bad) {
  const t = $('toast');
  t.className = 'fixed bottom-6 right-6 z-[70] card px-4 py-3 shadow-xl text-sm ' + (bad ? 'toast-err' : 'toast-ok');
  t.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 4500);
}
function modal({ title, body, ok = 'Save', cancel = 'Cancel', onOk, wide, onCancel }) {
  const root = $('modalRoot');
  root.innerHTML = `<div class="modal-back"><div class="modal" ${wide ? `style="max-width:${typeof wide === 'number' ? wide : 680}px"` : ''}><h3>${esc(title)}</h3><div id="mBody">${body}</div><div id="mErr" class="text-xs text-rose-600 mt-2 hidden"></div><div class="flex justify-end gap-2 mt-5">${cancel ? '<button class="btn px-4 py-2 rounded-md border border-slate-300 bg-white text-sm" id="mCancel">' + esc(cancel) + '</button>' : ''}<button class="btn px-4 py-2 rounded-md text-white text-sm font-semibold dynamic-bg" id="mOk">${esc(ok)}</button></div></div></div>`;
  const close = () => { root.innerHTML = ''; };
  const first = root.querySelector('input,select'); if (first) first.focus();
  if ($('mCancel')) $('mCancel').onclick = () => { close(); if (onCancel) onCancel(); };
  $('mOk').onclick = async () => {
    const vals = {};
    root.querySelectorAll('[name]').forEach((el) => { vals[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
    try {
      const r = onOk ? await onOk(vals) : true;
      if (typeof r === 'string') { const e = $('mErr'); e.textContent = r; e.classList.remove('hidden'); return; }
      if (r !== false) close();
    } catch (e) { const er = $('mErr'); er.textContent = e.message || String(e); er.classList.remove('hidden'); }
  };
  root.querySelectorAll('input').forEach((i) => i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') $('mOk').click(); }));
  return close;
}
const confirmBox = (title, text, ok = 'Yes') => new Promise((res) => {
  modal({ title, body: `<p class="text-sm text-slate-600">${esc(text)}</p>`, ok, onOk: () => { res(true); }, });
  const c = $('mCancel'); const old = c.onclick; c.onclick = () => { old(); res(false); };
});
const field = (label, inner) => `<div class="mb-3"><label class="field-label">${esc(label)}</label>${inner}</div>`;
const inp = (name, val = '', extra = '') => `<input name="${name}" value="${esc(val)}" class="field-input" ${extra}>`;

async function persist() {
  try { STATUS = await P.save(token, S); updateSaveUi(); } catch (e) { toast('Could not store data: ' + e.message, true); }
}

// ---------- BS date picker ----------
// A box you can type in, with a ▾ arrow that opens the full list. Used for month and day in every date.
const MONTH_ALIASES = [['baisakh', 'baishakh', 'baisak', 'besakh'], ['jestha', 'jeth', 'jeshtha'], ['asar', 'ashadh', 'asadh', 'ashar'], ['shrawan', 'saun', 'srawan', 'sawan'], ['bhadra', 'bhadau', 'bhadra'], ['aswin', 'asoj', 'ashwin'], ['kartik', 'katik', 'kartika'], ['mangsir', 'mansir', 'marga'], ['poush', 'pus', 'paush', 'push'], ['magh', 'mag'], ['falgun', 'fagun', 'phalgun'], ['chaitra', 'chait', 'chaitr']];
function parseMonth(t) {
  t = String(t || '').trim().toLowerCase(); if (!t) return null;
  if (/^\d+$/.test(t)) { const n = +t; return n >= 1 && n <= 12 ? n : null; }
  for (let i = 0; i < 12; i++) if (MONTH_ALIASES[i].some((a) => a.startsWith(t) || t.startsWith(a)) || D.MONTHS[i].toLowerCase().startsWith(t)) return i + 1;
  return null;
}
function combo(wrap, kind) {
  wrap.className = 'combo'; wrap.dataset.p = kind;
  wrap.innerHTML = `<input type="text" autocomplete="off" inputmode="${kind === 'd' ? 'numeric' : 'text'}"><button type="button" tabindex="-1" aria-label="Open list">▾</button><div class="combo-list hidden"></div>`;
  const input = wrap.querySelector('input'); const btn = wrap.querySelector('button'); const list = wrap.querySelector('.combo-list');
  let opts = []; let val = null;
  const show = (v) => { const o = opts.find((x) => x.v === v); input.value = o ? o.label : ''; };
  const api = {
    setOptions(o) { opts = o; list.innerHTML = o.map((x) => `<div data-v="${x.v}">${x.label}</div>`).join(''); },
    get value() { return val; },
    set value(v) { val = +v; show(val); },
  };
  const commit = (v) => { if (v != null && opts.some((x) => x.v === v)) { val = v; } show(val); wrap.dispatchEvent(new Event('change', { bubbles: true })); };
  const close = () => list.classList.add('hidden');
  // the list floats above everything (fixed), so a dialog's edge never cuts it off
  const place = () => { const r = wrap.getBoundingClientRect(); const h = Math.min(220, opts.length * 32 + 4); const below = window.innerHeight - r.bottom > h + 8;
    Object.assign(list.style, { position: 'fixed', left: r.left + 'px', width: r.width + 'px', top: (below ? r.bottom + 2 : Math.max(4, r.top - h - 2)) + 'px', right: 'auto' }); };
  window.addEventListener('scroll', (e) => { if (e.target !== list) close(); }, true); window.addEventListener('resize', close);
  btn.addEventListener('mousedown', (e) => { e.preventDefault(); if (list.classList.contains('hidden')) { place(); list.classList.remove('hidden'); list.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); const on = list.querySelector(`[data-v="${val}"]`); if (on) on.classList.add('on'); const cur = list.querySelector(`[data-v="${val}"]`); if (cur) list.scrollTop = cur.offsetTop - 64; input.focus(); } else close(); });
  list.addEventListener('mousedown', (e) => { const d = e.target.closest('[data-v]'); if (!d) return; e.preventDefault(); close(); commit(+d.dataset.v); });
  input.addEventListener('focus', () => input.select());
  input.addEventListener('blur', () => { close(); const t = input.value; const v = kind === 'm' ? parseMonth(t) : (/^\d+$/.test(t.trim()) ? +t.trim() : null); commit(v); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const i = opts.findIndex((x) => x.v === val); const n = opts[Math.max(0, Math.min(opts.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) commit(n.v); input.select(); }
    else if (e.key === 'Escape') close();
  });
  return api;
}
function makePicker(id, value, y1, y2) {
  const el = $(id); if (!el) return;
  const t = nowBs().bs;
  const v = D.parse(value) || { year: t.year, month: t.month, day: t.day };
  y1 = y1 || D.MIN_YEAR; y2 = y2 || Math.min(D.MAX_YEAR, t.year + 5);
  let ys = ''; for (let y = y2; y >= y1; y--) ys += `<option value="${y}">${y}</option>`;
  el.innerHTML = `<select data-p="y">${ys}</select><div></div><div></div>`;
  const sy = el.querySelector('select'); const [wm, wd] = el.querySelectorAll('div');
  const sm = combo(wm, 'm'); const sd = combo(wd, 'd');
  sm.setOptions(D.MONTHS.map((n, i) => ({ v: i + 1, label: n })));
  const fillDays = () => {
    const n = D.daysInMonth(+sy.value, +sm.value); const cur = +sd.value || v.day;
    sd.setOptions(Array.from({ length: n }, (_, i) => ({ v: i + 1, label: String(i + 1) })));
    sd.value = Math.min(cur, n);
  };
  sy.value = v.year; sm.value = v.month; fillDays();
  const api = {
    get: () => `${sy.value}-${pad(sm.value)}-${pad(sd.value)}`,
    set: (s) => { const p = D.parse(s); if (!p) return; sy.value = p.year; sm.value = p.month; fillDays(); sd.value = p.day; },
    onChange: null,
  };
  const ch = (ev) => { if (!wd.contains(ev.target)) fillDays(); if (api.onChange) api.onChange(api.get()); };
  el.addEventListener('change', ch);
  pickers[id] = api; return api;
}
const adOf = (bs) => { try { return D.bsToAdString(bs); } catch { return ''; } };

// ---------- clock / online / save ui ----------
function tickClock() {
  const t = nowBs(); const h12 = t.time.h % 12 || 12;
  $('clockTime').textContent = `${pad(h12)}:${pad(t.time.m)}:${pad(t.time.s)} ${t.time.h < 12 ? 'AM' : 'PM'}`;
  $('clockDate').textContent = `${D.WEEKDAYS[t.weekday]}, ${D.formatLong(t.bs.str)} B.S.`;
}
async function checkOnline() {
  let on = navigator.onLine; try { on = await P.isOnline(); } catch { /* ignore */ }
  $('onlineDot').className = 'pulse-dot ' + (on ? 'pulse-online' : 'pulse-offline');
  $('onlineText').textContent = on ? 'ONLINE' : 'OFFLINE';
}
function updateSaveUi() {
  const dirty = !!STATUS.dirty;
  $('saveLabel').textContent = STATUS.busy ? (STATUS.message || 'Saving…') : dirty ? '💾 Save ●' : '💾 Save';
  const last = STATUS.lastSaveAt ? new Date(STATUS.lastSaveAt) : null;
  const days = last ? Math.floor((Date.now() - last.getTime()) / 86400000) : null;
  const banner = $('saveBanner');
  if (dirty && (days === null || days >= 7)) {
    banner.classList.remove('hidden');
    $('saveBannerText').textContent = days === null ? 'You have entries that have never been saved into the month folders (PDF reports).' : `Last saved ${days} day(s) ago. Press Save to update this month's PDF reports.`;
  } else banner.classList.add('hidden');
  if (tab === 'settings') renderSettings();
}
async function doSave(web) {
  const btn = web ? $('webBtn') : $('saveBtn'); btn.disabled = true;
  try {
    if (web) {
      const r = await P.backup.download(token);
      toast(r && r.where === 'folder' ? `Backup saved in your folder: ${r.path}` : 'Backup file downloaded (no save folder chosen — it went to Downloads).');
    } else {
      $('saveLabel').textContent = 'Saving…';
      STATUS = await P.reports.save(token);
      toast(STATUS.errors ? STATUS.message : (STATUS.drive ? `Saved and uploaded to Google Drive. ${STATUS.changed} PDF(s) updated.` + (STATUS.message ? ' ' + STATUS.message + '.' : '') : (STATUS.message ? STATUS.message + '.' : `Saved. ${STATUS.changed} PDF(s) updated in the month folders.`)), !!STATUS.errors || !!STATUS.message);
    }
  } catch (e) { toast(e.message || String(e), true); }
  btn.disabled = false; $('webLabel').textContent = '⬇ Backup file'; updateSaveUi();
}

// ---------- login ----------
// Staff log in with the username + password the admin made for them (first time online, then also offline).
let ACC = {};
const showErr = (m) => { const e = $('loginErr'); e.textContent = m || ''; e.classList.toggle('hidden', !m); };
function step(id) {
  document.querySelectorAll('.gate-step').forEach((el) => el.classList.toggle('hidden', el.id !== 'step' + id));
  showErr('');
  if (id === 'Login') setTimeout(() => $('loginUser').focus(), 30);
}
async function prepareLogin() {
  P.account.env().then((env) => { if (env === 'test') { $('envBadge').classList.remove('hidden'); document.title = 'Padma Hostel Finance TEST'; } });
  ACC = await P.account.info();
  if (ACC.username) $('loginUser').value = ACC.username;
  step('Login');
}
async function login() {
  $('loginBtn').disabled = true;
  try {
    const r = await P.account.login($('loginUser').value.trim(), $('loginPass').value);
    if (!r.ok) return showErr(r.error || 'Wrong username or password.');
    token = r.token; INFO.fallback = false;
    const d = await P.load(token);
    S = d.state; INFO.folder = d.folder; INFO.dbFile = d.dbFile; STATUS = d.status;
    ACC = await P.account.info();
    $('loginPass').value = '';
    $('loginScreen').classList.add('hidden'); $('app').classList.remove('hidden');
    initApp();
  } finally { $('loginBtn').disabled = false; }
}
function applyBranding() {
  $('hdrSub').textContent = ACC.env === 'test' ? 'Finance Console · TEST' : 'Finance Console';
  const who = ACC.profile ? ' · ' + ACC.profile : '';
  $('hdrSub').title = (ACC.email || '') + who;
}

// ---------- shell ----------
function setBranch(id) {
  branch = id;
  document.body.classList.toggle('theme-phb', id === 'PHB-01');
  document.body.classList.toggle('theme-phg', id === 'PHG-02');
  document.querySelectorAll('.branch-btn').forEach((b) => b.classList.toggle('branch-active', b.dataset.branch === id));
  $('admBranch').textContent = BR[id].name; if ($('admTitle')) $('admTitle').textContent = BR[id].name.toUpperCase() + ' — Student Application Form';
  fillRoomSelect(); calcBill(); renderTab();
}
function setTab(t) {
  tab = t;
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('tab-active', b.dataset.tab === t));
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('hidden', p.id !== 'tab-' + t));
  renderTab();
}
function renderTab() {
  ({ dashboard: renderDashboard, rooms: renderRooms, admission: renderAdmList, students: renderStudents, monthly: renderMonthly, income: () => renderLedger('income'), expenditure: () => renderLedger('expenditure'), settings: renderSettings, balance: renderBalance }[tab])();
}

function monthPicker(key, withAll, act) {
  const t = nowBs().bs; const v = view[key];
  if (!v.y) { v.y = t.year; v.m = t.month; }
  let ys = ''; for (let y = Math.min(D.MAX_YEAR, t.year + 2); y >= t.year - 6; y--) ys += `<option value="${y}" ${y === v.y ? 'selected' : ''}>${y}</option>`;
  return `<select class="field-input" style="width:auto" data-chg="${act}" data-k="${key}" data-f="y">${ys}</select>
  <select class="field-input" style="width:auto" data-chg="${act}" data-k="${key}" data-f="m">${withAll ? `<option value="0" ${!v.m ? 'selected' : ''}>Whole year</option>` : ''}${D.MONTHS.map((n, i) => `<option value="${i + 1}" ${v.m === i + 1 ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
}

// ---------- totals ----------
function totals(b, y, m) {
  const inP = (r) => { const p = D.parse(r.dateBS); return p && p.year === y && (!m || p.month === m); };
  const inc = b.income.filter(inP), exp = b.expenditure.filter(inP);
  const revenue = sumOf(inc.filter((r) => !isRef(r))), expenditure = sumOf(exp);
  return { revenue, expenditure, net: revenue - expenditure, deposits: sumOf(inc.filter(isRef)) };
}
const feeRows = (b, ymStr) => P.logic.feeStatus({ students: b.students, fees: b.fees }, ymStr);
// all fees still unpaid from each student's first month up to this month
function dueAllMonths(b, curYm) {
  const since = b.students.map((s) => String(s.since || '')).filter((x) => /^\d{4}-\d{2}$/.test(x)).sort()[0];
  let total = 0; const who = new Set();
  if (!since) return { total, students: 0 };
  let [y, m] = since.split('-').map(Number); let guard = 0;
  while (`${y}-${pad(m)}` <= curYm && guard++ < 120) {
    feeRows(b, `${y}-${pad(m)}`).forEach((r) => { const d = r.status === 'unpaid' ? r.expected : r.due; if (d > 0) { total += d; who.add(r.s.id); } });
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return { total, students: who.size };
}
const netCls = (n) => (n < 0 ? 'text-rose-600' : 'text-emerald-600');

// ---------- DASHBOARD ----------
function renderDashboard() {
  const t = nowBs().bs; const v = view.dash; if (!v.y) { v.y = t.year; v.m = t.month; }
  const b = B(); const mt = totals(b, v.y, v.m), yt = totals(b, v.y, 0);
  const all = P.logic.BRANCHES;
  const other = Object.keys(all).map((id) => ({ id, m: totals(S.branches[id], v.y, v.m), y: totals(S.branches[id], v.y, 0) }));
  const stat = (label, val, cls, sub) => `<div class="card p-5"><div class="text-[11px] mono text-slate-500">${label}</div><div class="stat-num text-2xl font-bold mt-1 ${cls || ''}">${val}</div>${sub ? `<div class="text-xs text-slate-500 mt-1">${sub}</div>` : ''}</div>`;
  const beds = b.rooms.reduce((a, r) => a + r.beds.length, 0), occ = b.rooms.reduce((a, r) => a + r.beds.filter((x) => x.name).length, 0);
  const curYm = t.year + '-' + pad(t.month);
  const fr = feeRows(b, curYm);
  const cnt = { paid: 0, part: 0, unpaid: 0 }; fr.forEach((r) => { cnt[r.status] += 1; });
  const due = fr.reduce((a, r) => a + r.due + (r.status === 'unpaid' && !r.paid ? 0 : 0), 0);
  const heldAll = sumOf(b.income.filter((r) => isRef(r) && !r.refundedOn));
  const dueAll = dueAllMonths(b, curYm);
  const heldBoth = Object.keys(all).reduce((a, id) => a + sumOf(S.branches[id].income.filter((r) => isRef(r) && !r.refundedOn)), 0);
  const dueBoth = Object.keys(all).reduce((a, id) => a + dueAllMonths(S.branches[id], curYm).total, 0);
  // 12-month chart
  const mon = Array.from({ length: 12 }, (_, i) => totals(b, v.y, i + 1));
  const max = Math.max(1, ...mon.map((x) => Math.max(x.revenue, x.expenditure)));
  const bars = mon.map((x, i) => {
    const hr = Math.round((x.revenue / max) * 120), he = Math.round((x.expenditure / max) * 120), cx = 20 + i * 52;
    return `<rect x="${cx}" y="${140 - hr}" width="18" height="${hr}" fill="#10b981"><title>${monthName(i + 1)} revenue ${money(x.revenue)}</title></rect><rect x="${cx + 20}" y="${140 - he}" width="18" height="${he}" fill="#f43f5e"><title>${monthName(i + 1)} expenditure ${money(x.expenditure)}</title></rect><text x="${cx + 19}" y="156" font-size="9" text-anchor="middle" fill="#64748b">${monthName(i + 1).slice(0, 3)}</text>`;
  }).join('');
  $('tab-dashboard').innerHTML = `
  <div class="flex items-center justify-between mb-4 flex-wrap gap-3"><div><div class="text-lg font-bold">${esc(BR[branch].name)} — Dashboard</div><div class="text-xs text-slate-500 mono">Revenue excludes refundable security deposits.</div></div><div class="flex gap-2">${monthPicker('dash', false, 'dash')}</div></div>
  <div class="text-xs font-bold mono text-slate-400 uppercase mb-2">Payable &amp; receivable — today</div>
  <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5 cursor-pointer" data-act="go-balance" title="Open the Balance Sheet to see each student">
    ${stat('PAYABLE — DEPOSITS TO RETURN', money(heldAll), 'text-amber-700', `Refundable security deposits not returned yet (${b.income.filter((r) => isRef(r) && !r.refundedOn).length} students). Both hostels: ${money(heldBoth)}`)}
    ${stat('RECEIVABLE — FEES STILL DUE', money(dueAll.total), 'text-rose-600', `Unpaid monthly fees up to ${monthName(t.month)} ${t.year} (${dueAll.students} students). Both hostels: ${money(dueBoth)}`)}
  </div>
  <div class="text-xs text-slate-500 mb-5" style="margin-top:-.75rem">Click a box to see each student in the <span class="link" data-act="go-balance">Balance Sheet</span>.</div>
  <div class="text-xs font-bold mono text-slate-400 uppercase mb-2">${monthName(v.m)} ${v.y} — monthly</div>
  <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-5">${stat('MONTHLY REVENUE', money(mt.revenue), 'text-emerald-600')}${stat('MONTHLY EXPENDITURE', money(mt.expenditure), 'text-rose-600')}${stat('MONTHLY NET PROFIT', money(mt.net), netCls(mt.net))}</div>
  <div class="text-xs font-bold mono text-slate-400 uppercase mb-2">Year ${v.y} — yearly</div>
  <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-5">${stat('YEARLY REVENUE', money(yt.revenue), 'text-emerald-600')}${stat('YEARLY EXPENDITURE', money(yt.expenditure), 'text-rose-600')}${stat('YEARLY NET PROFIT', money(yt.net), netCls(yt.net))}</div>
  <div class="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-5">
    <div class="card p-5 lg:col-span-2"><div class="flex justify-between mb-2"><div class="font-bold text-sm">Revenue vs expenditure by month, ${v.y}</div><div class="text-xs"><span style="color:#10b981">■</span> Revenue &nbsp;<span style="color:#f43f5e">■</span> Expenditure</div></div><svg viewBox="0 0 640 165" class="w-full">${bars}<line x1="10" x2="630" y1="140" y2="140" stroke="#cbd5e1"/></svg></div>
    <div class="card p-5"><div class="font-bold text-sm mb-3">Right now</div>
      <div class="text-sm space-y-2"><div class="flex justify-between"><span class="text-slate-500">Beds occupied</span><b class="stat-num">${occ} / ${beds}</b></div>
      <div class="flex justify-between"><span class="text-slate-500">Fee ${monthName(t.month)}: paid</span><b class="stat-num text-emerald-600">${cnt.paid}</b></div>
      <div class="flex justify-between"><span class="text-slate-500">Part paid</span><b class="stat-num text-amber-600">${cnt.part}</b></div>
      <div class="flex justify-between"><span class="text-slate-500">Not paid</span><b class="stat-num text-rose-600">${cnt.unpaid}</b></div>
      <div class="flex justify-between"><span class="text-slate-500">Fee still due</span><b class="stat-num">${money(fr.reduce((a, r) => a + (r.status === 'unpaid' ? r.expected : r.due), 0))}</b></div>
      <div class="flex justify-between"><span class="text-slate-500">Deposits held</span><b class="stat-num">${money(heldAll)}</b></div></div></div>
  </div>
  <div class="card p-5"><div class="font-bold text-sm mb-3">Both hostels — ${monthName(v.m)} ${v.y} / year ${v.y}</div>
    <table class="sheet"><thead><tr><th>Hostel</th><th class="r">Month revenue</th><th class="r">Month expenditure</th><th class="r">Month net</th><th class="r">Year revenue</th><th class="r">Year expenditure</th><th class="r">Year net</th></tr></thead><tbody>
    ${other.map((o) => `<tr><td>${esc(BR[o.id].name)}</td><td class="r">${money(o.m.revenue)}</td><td class="r">${money(o.m.expenditure)}</td><td class="r ${netCls(o.m.net)}">${money(o.m.net)}</td><td class="r">${money(o.y.revenue)}</td><td class="r">${money(o.y.expenditure)}</td><td class="r ${netCls(o.y.net)}">${money(o.y.net)}</td></tr>`).join('')}
    </tbody><tfoot><tr><td>Total</td>${['m', 'y'].map((k) => { const rv = other.reduce((a, o) => a + o[k].revenue, 0), ex = other.reduce((a, o) => a + o[k].expenditure, 0); return `<td class="r">${money(rv)}</td><td class="r">${money(ex)}</td><td class="r">${money(rv - ex)}</td>`; }).join('')}</tr></tfoot></table></div>`;
}



// ---------- STUDENT PROFILE (admission form + every payment) ----------
function studentOfEntry(b, r) {
  if (r.studentId) return r.studentId;
  const ref = String(r.ref || '');
  if (ref.startsWith('adm:')) { const rec = b.records.find((x) => x.id === ref.slice(4)); return rec ? rec.studentId : ''; }
  if (ref.startsWith('fee:')) { const f = b.fees.find((x) => x.ref === ref); return f ? f.studentId : ''; }
  return '';
}
const entriesOf = (b, stuId) => b.income.filter((r) => studentOfEntry(b, r) === stuId).sort((a, c) => (a.dateBS < c.dateBS ? -1 : a.dateBS > c.dateBS ? 1 : 0));
const ADM_FIELDS = [
  ['Form', [['formNo', 'Form no.'], ['applicationDate', 'Date on form']]],
  ['Student', [['name', 'Full name'], ['nameNepali', 'Name (Nepali)'], ['dob', 'Date of birth'], ['bloodGroup', 'Blood group'], ['whatsapp', 'WhatsApp / phone'], ['email', 'Email'], ['citizenship', 'Citizenship no.'], ['health', 'Health notes'], ['foodPreference', 'Food']]],
  ['Address', [['district', 'District'], ['municipality', 'Municipality'], ['ward', 'Ward'], ['street', 'Street / tole']]],
  ['Study', [['institute', 'College / institute'], ['level', 'Level'], ['shift', 'Shift']]],
  ['Family & guardian', [['fatherName', 'Father'], ['fatherPhone', 'Father phone'], ['fatherOccupation', 'Father occupation'], ['motherName', 'Mother'], ['motherPhone', 'Mother phone'], ['motherOccupation', 'Mother occupation'], ['spouseName', 'Spouse'], ['spousePhone', 'Spouse phone'], ['spouseOccupation', 'Spouse occupation'], ['guardianName', 'Local guardian'], ['relation', 'Relation'], ['emergencyPhone', 'Guardian contact no.'], ['occupation', 'Guardian occupation'], ['guardianAddress', 'Guardian address']]],
  ['Hostel', [['bookingDate', 'Booking date'], ['admissionDate', 'Admission date'], ['roomLabel', 'Room'], ['roomNo', 'Bed'], ['stayDuration', 'Planned stay'], ['approvedBy', 'Approved by']]],
];
function studentProfile(brId, stuId, startTab) {
  const b = S.branches[brId]; const s = b.students.find((x) => x.id === stuId); if (!s) { toast('This student is no longer in the list.', true); return; }
  const rec = s.recordId ? b.records.find((r) => r.id === s.recordId) : null;
  const rows = entriesOf(b, s.id);
  const bal = balanceRows(brId); const dep = bal.dep.filter((x) => x.s && x.s.id === s.id); const fee = bal.fee.find((x) => x.s.id === s.id);
  const paidNonDep = sumOf(rows.filter((r) => !isRef(r)));
  const depState = dep.length ? dep[0].state : 'none';
  const feeState = !fee || !fee.total ? 'fee-ok' : fee.months.every((x) => x.part) ? 'fee-part' : 'fee-due';
  const kv = (k, v) => `<div><div class="text-[11px] mono text-slate-500">${esc(k)}</div><div class="text-sm font-medium">${esc(v)}</div></div>`;
  const billKv = (k, final, std) => (num(std) > num(final) ? `<div><div class="text-[11px] mono text-slate-500">${esc(k)}</div><div class="text-sm font-medium">${esc(money(final))} <span class="text-xs text-slate-400 line-through">${esc(money(std))}</span> <span class="tag tag-discount">−${esc(money(num(std) - num(final)))}</span></div></div>` : kv(k, money(final)));
  const details = rec ? ADM_FIELDS.map(([h, fs]) => { const got = fs.filter(([k]) => String(rec[k] || '').trim()); return got.length ? `<div class="font-bold text-sm mt-4 mb-2">${h}</div><div class="grid grid-cols-2 md:grid-cols-3 gap-3">${got.map(([k, l]) => kv(l, rec[k])).join('')}</div>` : ''; }).join('') +
    `<div class="font-bold text-sm mt-4 mb-2">Joining bill</div><div class="grid grid-cols-2 md:grid-cols-4 gap-3">${billKv('Admission fee', rec.admissionFee, rec.std && rec.std.admissionFee)}${billKv('Form fee', rec.formFee, rec.std && rec.std.formFee)}${billKv('Deposit', rec.deposit, rec.std && rec.std.deposit)}${billKv('First month fee', rec.bedFee, rec.std ? rec.std.bedFee : rec.monthlyRent)}${kv('Monthly fee (every month)', money(s.fee))}${num(rec.discount) ? kv('Total discount', money(rec.discount) + (rec.discountNote ? ' — ' + rec.discountNote : '')) : ''}</div>
     <div class="mt-4"><span class="link" data-act="prof-pdf" data-br="${brId}" data-id="${esc(rec.id)}">📄 Open admission form (PDF)</span></div>`
    : `<div class="text-sm text-slate-500 mt-3">No admission form — this student was added by hand in Students.</div><div class="grid grid-cols-2 md:grid-cols-3 gap-3 mt-3">${kv('Name', s.name)}${kv('Phone', s.phone || '—')}${kv('Room', s.room)}</div>`;
  const pays = `<div class="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3 mb-3">
      <div class="card p-3"><div class="text-[11px] mono text-slate-500">TOTAL PAID (NOT COUNTING DEPOSIT)</div><div class="stat-num text-lg font-bold text-emerald-600">${money(paidNonDep)}</div></div>
      <div class="card p-3"><div class="text-[11px] mono text-slate-500">DEPOSIT</div><div class="mt-1">${badge(depState)}</div><div class="text-xs text-slate-500 mt-1">${dep.length && depState !== 'not-taken' ? money(dep[0].amount) : ''}</div></div>
      <div class="card p-3"><div class="text-[11px] mono text-slate-500">MONTHLY FEE</div><div class="mt-1">${badge(feeState)}</div><div class="text-xs text-slate-500 mt-1">${fee && fee.total ? `${money(fee.total)} due · ${fee.months.map((m) => monthName(m.m)).join(', ')}` : 'Nothing due'}</div></div></div>
    <div class="scroll"><table class="sheet"><thead><tr><th>#</th><th>Date (B.S.)</th><th>What</th><th>Details</th><th class="r">Amount</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.dateBS)}</td><td>${esc(r.category)}${isRef(r) ? ` <span class="bal-badge ${r.refundedOn ? 'bal-green' : 'bal-blue'}">${r.refundedOn ? 'returned ' + esc(r.refundedOn) : 'refundable'}</span>` : ''}</td><td>${esc(r.description)}</td><td class="r">${money(r.amount)}</td></tr>`).join('') || '<tr><td colspan="5" class="text-slate-500">No payments recorded yet.</td></tr>'}
    </tbody></table></div>`;
  const head = `<div class="flex items-center gap-4 mb-2">${rec && rec.photo ? `<img src="${esc(rec.photo)}" alt="" style="width:64px;height:64px;object-fit:cover;border-radius:10px">` : ''}<div><div class="text-lg font-bold">${esc(s.name)}</div><div class="text-xs text-slate-500">${esc(BR[brId].name)} · Room ${esc(s.room)} · ${s.bed} Bed · ${money(s.fee)}/month · ${s.active === '1' ? 'Staying since ' + esc(s.since) : 'Left ' + esc(s.until)}</div></div></div>
    <div class="flex gap-2 border-b mb-1"><button class="prof-tab px-3 py-2 text-sm font-semibold" data-pt="det">Admission details</button><button class="prof-tab px-3 py-2 text-sm font-semibold" data-pt="pay">Payments</button></div>`;
  modal({ title: 'Student profile', wide: 900, cancel: '', ok: 'Close', body: head + `<div id="ptDet">${details}</div><div id="ptPay" class="hidden">${pays}</div>` });
  const show = (k) => { $('ptDet').classList.toggle('hidden', k !== 'det'); $('ptPay').classList.toggle('hidden', k !== 'pay'); document.querySelectorAll('.prof-tab').forEach((x) => x.classList.toggle('prof-tab-on', x.dataset.pt === k)); };
  document.querySelectorAll('.prof-tab').forEach((x) => { x.onclick = () => show(x.dataset.pt); });
  show(startTab || 'det');
}
const stuLink = (br, id, name, tabName) => (id ? `<span class="link" data-act="stu-view" data-br="${br}" data-id="${esc(id)}"${tabName ? ` data-pt="${tabName}"` : ''}>${esc(name)}</span>` : esc(name));

// ---------- BALANCE SHEET ----------
// Who you owe (deposits to give back) and who owes you (deposits not taken, unpaid monthly fees), by student.
const depositsOf = (b, s) => b.income.filter((r) => isRef(r) && (r.studentId === s.id || (s.recordId && r.ref === 'adm:' + s.recordId)));
function balanceRows(brId) {
  const b = S.branches[brId]; const t = nowBs().bs; const curYm = t.year + '-' + pad(t.month);
  const linked = new Set();
  const dep = []; const fee = new Map();
  for (const s of b.students) {
    const ds = depositsOf(b, s); ds.forEach((r) => linked.add(r.id));
    const rec = s.recordId ? b.records.find((r) => r.id === s.recordId) : null;
    const left = s.active !== '1';
    const reason = s.depNote || '';
    if (ds.length) {
      for (const r of ds) {
        const state = r.refundedOn ? 'returned' : left ? 'return-now' : 'held';
        dep.push({ br: brId, s, r, name: s.name, room: s.room, phone: s.phone, amount: num(r.amount), date: r.dateBS, returned: r.refundedOn || '', left, until: s.until, state, reason });
      }
    } else if (!left) {
      const expect = s.depMode === 'discount' ? 0 : s.depMode === 'due' ? (num(s.depDue) || num(S.settings.admission.deposit)) : rec ? num(rec.deposit) : num(S.settings.admission.deposit);
      dep.push({ br: brId, s, r: null, name: s.name, room: s.room, phone: s.phone, amount: expect, date: '', returned: '', left, until: s.until, state: expect > 0 ? 'not-taken' : 'none', reason });
    }
  }
  // deposits typed straight into the Income ledger and not linked to a student
  b.income.filter((r) => isRef(r) && !linked.has(r.id)).forEach((r) => dep.push({ br: brId, s: null, r, name: String(r.description || r.category).split(' — ')[0], room: '', phone: '', amount: num(r.amount), date: r.dateBS, returned: r.refundedOn || '', left: false, until: '', state: r.refundedOn ? 'returned' : 'held' }));
  // unpaid monthly fees, month by month
  const since = b.students.map((x) => String(x.since || '')).filter((x) => /^\d{4}-\d{2}$/.test(x)).sort()[0];
  if (since) {
    let [y, m] = since.split('-').map(Number); let guard = 0;
    while (`${y}-${pad(m)}` <= curYm && guard++ < 120) {
      const key = `${y}-${pad(m)}`;
      feeRows(b, key).forEach((r) => {
        const d = r.status === 'unpaid' ? r.expected : r.due;
        if (!fee.has(r.s.id)) fee.set(r.s.id, { br: brId, s: r.s, months: [], total: 0, paidMonths: 0 });
        const f = fee.get(r.s.id);
        if (d > 0) { f.months.push({ key, y, m, due: d, part: r.status === 'part' }); f.total += d; } else f.paidMonths += 1;
      });
      m += 1; if (m > 12) { m = 1; y += 1; }
    }
  }
  return { dep, fee: [...fee.values()] };
}
const BADGE = {
  returned: ['bal-blue', '🔵 Paid'],
  held: ['bal-blue', '🔵 Paid'],
  'return-now': ['bal-blue', '🔵 Paid'],
  'not-taken': ['bal-red', '🔴 Not paid'],
  none: ['bal-grey', '⚪ Discount'],
  'fee-ok': ['bal-teal', '🟩 All paid'],
  'fee-part': ['bal-amber', '🟨 Part paid'],
  'fee-due': ['bal-purple', '🟪 Fee due'],
};
const badge = (k) => `<span class="bal-badge ${BADGE[k][0]}">${BADGE[k][1]}</span>`;
function balanceData() {
  const ids = view.bal.scope === 'both' ? Object.keys(BR) : [branch];
  const q = view.bal.q.toLowerCase();
  const hit = (x) => !q || `${x.name} ${x.room} ${x.phone}`.toLowerCase().includes(q);
  let dep = [], fee = [];
  ids.forEach((id) => { const r = balanceRows(id); dep = dep.concat(r.dep); fee = fee.concat(r.fee); });
  fee = fee.map((f) => ({ ...f, name: f.s.name, room: f.s.room, phone: f.s.phone || '', state: !f.total ? 'fee-ok' : f.months.every((x) => x.part) ? 'fee-part' : 'fee-due' }));
  const payable = sumOf(dep.filter((d) => d.state === 'held' || d.state === 'return-now'));
  const returnNow = sumOf(dep.filter((d) => d.state === 'return-now'));
  const depDue = sumOf(dep.filter((d) => d.state === 'not-taken'));
  const feeDue = fee.reduce((a, f) => a + f.total, 0);
  const order = { 'return-now': 0, 'not-taken': 1, held: 2, returned: 3, none: 4, 'fee-due': 0, 'fee-part': 1, 'fee-ok': 2 };
  const sorter = (a, c) => order[a.state] - order[c.state] || String(a.name).localeCompare(String(c.name));
  return { ids, payable, returnNow, depDue, feeDue, dep: dep.filter(hit).sort(sorter), fee: fee.filter(hit).sort(sorter), allDep: dep, allFee: fee };
}
function renderBalance() {
  const v = view.bal; const d = balanceData(); const both = v.scope === 'both';
  const t = nowBs().bs;
  const receivable = d.depDue + d.feeDue; const net = receivable - d.payable;
  const show = v.show;
  const depRows = d.dep.filter((x) => show === 'all' || (show === 'open' && x.state !== 'returned' && x.state !== 'none'));
  const feeRowsF = d.fee.filter((x) => show === 'all' || (show === 'open' && x.total > 0));
  const hcol = both ? '<th>Hostel</th>' : '';
  const hcell = (br) => (both ? `<td>${esc(BR[br].name.replace('Padma ', ''))}</td>` : '');
  const stuCell = (x) => `<td><b>${x.s ? stuLink(x.br, x.s.id, x.name, 'pay') : esc(x.name)}</b>${x.phone ? `<div class="text-xs text-slate-500">${esc(x.phone)}</div>` : ''}</td>`;
  const depAct = (x) => {
    const edit = x.s ? `<span class="link" data-act="bal-dep-take" data-br="${x.br}" data-id="${esc(x.s.id)}">Edit</span>` : '';
    if (x.state === 'not-taken' || x.state === 'none') return edit;
    if (x.state === 'returned') return `${edit} &nbsp; <span class="link" data-act="bal-dep-ret" data-br="${x.br}" data-id="${esc(x.r.id)}">Undo return</span>`;
    return `${edit} &nbsp; <span class="link" data-act="bal-dep-ret" data-br="${x.br}" data-id="${esc(x.r.id)}">Give back</span>`;
  };
  const stayCell = (x) => (x.s ? (x.left ? (x.state === 'return-now' ? `<b class="text-rose-600">Left — give deposit back</b>` : `Left ${esc(x.until)}`) : 'Staying') : '—');
  const card = (label, val, cls, sub) => `<div class="card p-5"><div class="text-[11px] mono text-slate-500">${label}</div><div class="stat-num text-2xl font-bold mt-1 ${cls}">${money(val)}</div><div class="text-xs text-slate-500 mt-1">${sub}</div></div>`;
  $('tab-balance').innerHTML = `
  <div class="flex items-center justify-between mb-4 flex-wrap gap-3"><div><div class="text-lg font-bold">Balance Sheet — ${both ? 'Both hostels' : esc(BR[branch].name)}</div><div class="text-xs text-slate-500 mono">Payable and receivable by student, as of today (${esc(t.str)}).</div></div>
    <div class="flex gap-2 flex-wrap items-center">
      <select class="field-input" style="width:auto" data-chg="bal" data-f="scope"><option value="one" ${!both ? 'selected' : ''}>This hostel</option><option value="both" ${both ? 'selected' : ''}>Both hostels</option></select>
      <select class="field-input" style="width:auto" data-chg="bal" data-f="show"><option value="all" ${show === 'all' ? 'selected' : ''}>Show everyone</option><option value="open" ${show === 'open' ? 'selected' : ''}>Only money pending</option></select>
      <input class="field-input" style="width:200px" placeholder="Search name / room / phone" value="${esc(v.q)}" data-chg="balq">
      <button class="btn text-sm px-4 py-2 rounded-md border font-semibold" data-act="bal-print">🖨 Print / PDF</button></div></div>
  <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
    ${card('PAYABLE — WE MUST GIVE BACK', d.payable, 'text-amber-700', `Deposits we are holding. ${d.returnNow ? `<b class="text-rose-600">${money(d.returnNow)} for students who already left.</b>` : 'Nobody who left is waiting.'}`)}
    ${card('RECEIVABLE — STUDENTS MUST PAY US', receivable, 'text-rose-600', `Monthly fees ${money(d.feeDue)} + deposits not taken ${money(d.depDue)}`)}
    ${card('NET (RECEIVABLE − PAYABLE)', net, netCls(net), !net ? 'Nothing pending either way.' : net > 0 ? 'More is owed to us than we owe.' : 'We owe more than is owed to us.')}
  </div>
  <div class="card p-3 mb-5 text-xs flex flex-wrap gap-3 items-center"><b>Signs:</b> ${badge('held')} ${badge('not-taken')} ${badge('none')} <span class="text-slate-400">|</span> ${badge('fee-ok')} ${badge('fee-part')} ${badge('fee-due')}</div>
  <div class="card p-2 mb-5"><div class="font-bold px-3 pt-3 pb-1">1. Security deposits <span class="text-xs font-normal text-slate-500">— who gave a deposit, who has not, and who must get it back</span></div><div class="scroll"><table class="sheet" id="balDep"><thead><tr><th>#</th>${hcol}<th>Student</th><th>Room</th><th>Stay</th><th>Sign</th><th class="r">Deposit</th><th>Taken on</th><th>Returned on</th><th></th></tr></thead><tbody>
  ${depRows.map((x, i) => `<tr><td>${i + 1}</td>${hcell(x.br)}${stuCell(x)}<td>${esc(x.room)}</td><td>${stayCell(x)}</td><td>${badge(x.state)}${x.reason ? `<div class="text-xs text-slate-500 mt-1">${esc(x.reason)}</div>` : ''}</td><td class="r">${x.state === 'none' ? '—' : money(x.amount)}</td><td>${esc(x.date) || '—'}</td><td>${esc(x.returned) || '—'}</td><td class="r noprint">${depAct(x)}</td></tr>`).join('') || `<tr><td colspan="${both ? 10 : 9}" class="text-slate-500">Nothing to show.</td></tr>`}
  </tbody></table></div></div>
  <div class="card p-2"><div class="font-bold px-3 pt-3 pb-1">2. Monthly fees <span class="text-xs font-normal text-slate-500">— who has paid and who still owes, up to ${monthName(t.month)} ${t.year}</span></div><div class="scroll"><table class="sheet" id="balFee"><thead><tr><th>#</th>${hcol}<th>Student</th><th>Room</th><th>Sign</th><th>Unpaid months</th><th class="r">Amount due</th><th></th></tr></thead><tbody>
  ${feeRowsF.map((x, i) => `<tr><td>${i + 1}</td>${hcell(x.br)}${stuCell(x)}<td>${esc(x.room)}</td><td>${badge(x.state)}</td><td>${x.months.length ? x.months.map((mm) => `${monthName(mm.m)}${mm.y !== t.year ? ' ' + mm.y : ''}${mm.part ? ' (part)' : ''}`).join(', ') : '—'}</td><td class="r">${x.total ? `<b class="text-rose-600">${money(x.total)}</b>` : money(0)}</td><td class="r noprint">${x.total ? `<span class="link" data-act="bal-fee" data-br="${x.br}" data-k="${x.months[0].key}">Collect</span>` : ''}</td></tr>`).join('') || `<tr><td colspan="${both ? 8 : 7}" class="text-slate-500">Nothing to show.</td></tr>`}
  </tbody></table></div></div>`;
}
function balancePrint() {
  const w = window.open('', '_blank'); if (!w) throw new Error('Allow pop-ups to print.');
  const t = nowBs().bs; const both = view.bal.scope === 'both';
  const cards = [...document.querySelectorAll('#tab-balance .grid .card')].map((c) => c.outerHTML).join('');
  const tables = ['balDep', 'balFee'].map((id) => { const el = $(id).closest('.card').cloneNode(true); el.querySelectorAll('.noprint, th:last-child').forEach((n) => { n.textContent = ''; }); return el.outerHTML; }).join('');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Balance Sheet ${esc(t.str)}</title><style>
  body{font:12px/1.4 system-ui,Segoe UI,Arial;color:#0f172a;margin:24px}h1{font-size:18px;margin:0 0 4px}.card{border:1px solid #e2e8f0;border-radius:8px;padding:10px;margin-bottom:12px}
  table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #e2e8f0;padding:5px 6px;text-align:left;vertical-align:top}.r{text-align:right}.text-xs{font-size:11px;color:#64748b}
  .stat-num{font-size:18px;font-weight:700}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.bal-badge{padding:1px 6px;border-radius:9px;font-size:11px;white-space:nowrap}
  .bal-green{background:#dcfce7;color:#166534}.bal-blue{background:#dbeafe;color:#1e40af}.bal-orange{background:#ffedd5;color:#9a3412}.bal-red{background:#fee2e2;color:#991b1b}.bal-grey{background:#f1f5f9;color:#475569}.bal-teal{background:#ccfbf1;color:#115e59}.bal-amber{background:#fef9c3;color:#854d0e}.bal-purple{background:#f3e8ff;color:#6b21a8}.text-rose-600{color:#e11d48}.text-amber-700{color:#b45309}.text-emerald-600{color:#059669}
  </style></head><body><h1>Padma Hostel — Balance Sheet</h1><div class="text-xs">${both ? 'Both hostels' : esc(BR[branch].name)} · as of ${esc(t.str)} B.S.</div><div class="grid" style="margin:12px 0">${cards}</div>${tables}<script>onload=()=>print()<\/script></body></html>`);
  w.document.close();
}
function depositModal(brId, stuId) {
  const b = S.branches[brId]; const s = b.students.find((x) => x.id === stuId); if (!s) return;
  const rec = s.recordId ? b.records.find((r) => r.id === s.recordId) : null;
  const ds = depositsOf(b, s); const cur = ds.find((r) => !r.refundedOn) || ds[0];
  const std = rec && num(rec.deposit) ? num(rec.deposit) : num(S.settings.admission.deposit);
  const now = cur ? 'paid' : (s.depMode === 'discount' || (!s.depMode && rec && !num(rec.deposit))) ? 'discount' : 'unpaid';
  const opt = (v, label) => `<label class="flex items-center gap-2 p-2 rounded-md border cursor-pointer"><input type="radio" name="depMode" value="${v}" ${now === v ? 'checked' : ''}> ${label}</label>`;
  modal({ title: `Deposit — ${s.name}`, body: `<div class="text-xs text-slate-500 mb-3">${esc(BR[brId].name)} · Room ${esc(s.room)}</div>
    <div class="grid grid-cols-3 gap-2 mb-3 text-sm">${opt('paid', '🔵 Paid')}${opt('unpaid', '🔴 Not paid')}${opt('discount', '⚪ Discount')}</div>
    <div id="depAmtBox">${field('Deposit amount (Rs.)', inp('amount', cur ? num(cur.amount) : (num(s.depDue) || std), 'type="number"'))}</div>
    <div id="depDateBox">${field('Date paid (B.S.)', '<div id="depDate" class="bs-date-group"></div>')}</div>
    ${field('Reason / note (optional)', inp('note', s.depNote || '', 'placeholder="e.g. discount given by warden"'))}`,
    onOk: async (val) => {
      const mode = (document.querySelector('input[name=depMode]:checked') || {}).value || now;
      const amount = num(val.amount);
      if (mode !== 'discount' && amount <= 0) return 'Enter the deposit amount.';
      const dropOpen = () => { const keep = new Set(ds.filter((r) => r.refundedOn).map((r) => r.id)); b.income = b.income.filter((r) => !ds.includes(r) || keep.has(r.id)); };
      if (mode === 'paid') {
        const dt = pickers.depDate.get();
        if (cur && !cur.refundedOn) { cur.amount = amount; cur.dateBS = dt; cur.dateAD = adOf(dt); }
        else { const id = uid('INC'); b.income.push({ id, dateBS: dt, dateAD: adOf(dt), category: DEP, description: `${s.name} — Room ${s.room} (deposit)`, amount, ref: 'dep:' + id, refundable: true, studentId: s.id }); }
        s.depMode = ''; s.depDue = 0;
      } else if (mode === 'unpaid') { dropOpen(); s.depMode = 'due'; s.depDue = amount; }
      else { dropOpen(); s.depMode = 'discount'; s.depDue = 0; }
      s.depNote = String(val.note || '').trim();
      await persist(); renderBalance(); toast(mode === 'paid' ? 'Deposit saved as paid. It shows in Income as refundable.' : mode === 'unpaid' ? 'Saved as not paid.' : 'Saved as discount.');
    } });
  makePicker('depDate', cur && cur.dateBS ? cur.dateBS : nowBs().bs.str);
  const sync = () => { const m = (document.querySelector('input[name=depMode]:checked') || {}).value; $('depAmtBox').classList.toggle('hidden', m === 'discount'); $('depDateBox').classList.toggle('hidden', m !== 'paid'); };
  document.querySelectorAll('input[name=depMode]').forEach((x) => { x.onchange = sync; }); sync();
}

// ---------- ROOMS ----------
function renderRooms() {
  const b = B();
  const beds = b.rooms.reduce((a, r) => a + r.beds.length, 0), occ = b.rooms.reduce((a, r) => a + r.beds.filter((x) => x.name).length, 0);
  $('tab-rooms').innerHTML = `<div class="flex items-center justify-between mb-4 flex-wrap gap-2"><div><div class="text-lg font-bold">Room Watching — ${esc(BR[branch].name)}</div><div class="text-xs text-slate-500 mono">${occ} of ${beds} beds occupied · ${beds - occ} free · click a bed to manage it</div></div><div class="flex gap-2"><button class="btn text-sm px-4 py-2 rounded-md border border-slate-300 bg-white font-semibold" data-act="rooms-manage">🗂 Manage rooms</button><button class="btn text-white text-sm px-4 py-2 rounded-md dynamic-bg font-semibold" data-act="room-add">＋ Add room</button></div></div>
  <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">${b.rooms.map((r) => {
    const free = r.beds.filter((x) => !x.name).length;
    return `<div class="card p-4"><div class="flex justify-between items-start mb-2"><div><div class="font-bold">${esc(r.label)}</div><div class="text-[11px] mono text-slate-500">${r.beds.length} Bed room · ${money(roomPrice(r))}/month</div></div><div class="flex gap-2 items-center"><span class="chip" style="background:${free ? '#d1fae5' : '#ffe4e6'};color:${free ? '#065f46' : '#9f1239'}">${free ? free + ' free' : 'Full'}</span><span class="link" data-act="room-edit" data-id="${esc(r.id)}">Edit</span></div></div>
    <div class="grid grid-cols-2 gap-2">${r.beds.map((x, i) => x.name ? `<div class="bed-card bed-taken cursor-pointer" data-act="bed" data-id="${esc(r.id)}" data-i="${i}"><div class="text-[10px] mono text-slate-500">BED ${i + 1}</div><div class="font-semibold">${esc(x.name)}</div>${x.phone ? `<div class="text-[11px] text-slate-500">${esc(x.phone)}</div>` : ''}</div>` : `<div class="bed-card bed-free" data-act="bed" data-id="${esc(r.id)}" data-i="${i}"><div class="text-[10px] mono">BED ${i + 1}</div><div>Vacant</div></div>`).join('')}</div></div>`;
  }).join('')}</div>`;
}
const findRoom = (id) => B().rooms.find((r) => r.id === id);
function bedModal(roomId, i) {
  const room = findRoom(roomId); const bed = room.beds[i];
  if (!bed.name) {
    modal({ title: `${room.label} — Bed ${i + 1} (vacant)`, body: `<p class="text-sm text-slate-600 mb-3">Best way to fill it: a full admission (keeps the form, bill and fee records).</p>${field('Or just note an occupant name', inp('name', ''))}`, ok: 'Note name only', cancel: 'Close', onOk: async (v) => { if (!v.name.trim()) { goAdmit(room, i); return; } bed.name = v.name.trim(); await persist(); renderRooms(); } });
    const extra = document.createElement('button'); extra.className = 'btn px-4 py-2 rounded-md text-white text-sm font-semibold dynamic-bg'; extra.textContent = 'Admit student here →';
    extra.onclick = () => { $('modalRoot').innerHTML = ''; goAdmit(room, i); };
    $('mOk').parentNode.insertBefore(extra, $('mOk'));
    return;
  }
  const linked = bed.studentId && B().students.find((s) => s.id === bed.studentId);
  modal({ title: `${room.label} — Bed ${i + 1}`, body: `<div class="text-sm mb-3"><b>${esc(bed.name)}</b>${bed.phone ? ' · ' + esc(bed.phone) : ''}</div><p class="text-xs text-slate-500">${linked ? 'Registered in the Students list (included in Monthly Fee).' : 'Not in the Students list yet, so no monthly fee is tracked for this person.'}</p>
  <div class="flex flex-wrap gap-2 mt-4">${linked ? '' : '<button class="btn px-3 py-2 text-sm rounded-md border border-slate-300" id="bReg">＋ Add to Students list</button>'}<button class="btn px-3 py-2 text-sm rounded-md border border-rose-300 text-rose-700" id="bVac">Vacate bed</button></div>`, ok: 'Close', cancel: null, onOk: () => true });
  if ($('bReg')) $('bReg').onclick = () => { $('modalRoot').innerHTML = ''; studentModal(null, { name: bed.name, phone: bed.phone || '', room: room.number, bed: P.logic.bedTypeOf(room.beds.length), _bed: [roomId, i] }); };
  $('bVac').onclick = async () => {
    $('modalRoot').innerHTML = '';
    if (!(await confirmBox('Vacate bed?', `${bed.name} leaves ${room.label}, Bed ${i + 1}. Their payment history stays.`, 'Vacate'))) return;
    if (linked) { linked.active = '0'; linked.until = ym(nowBs().bs.str); linked.lastBed = { roomId, i }; }
    room.beds[i] = { studentId: null, name: null, phone: null };
    await persist(); renderRooms(); toast('Bed vacated.');
  };
}
function goAdmit(room, i) { setTab('admission'); $('admRoom').value = room.id; onRoomChange(); $('admBed').value = String(i); }
function roomModal(id) {
  const r = id ? findRoom(id) : null;
  const staying = r ? B().students.filter((s) => s.active === '1' && s.roomId === r.id) : [];
  modal({ title: r ? 'Edit room' : 'Add room', body: field('Room number / code', inp('number', r ? r.number : '')) + field('Display name', inp('label', r ? r.label : '')) + field('Number of beds', inp('beds', r ? r.beds.length : 2, 'type="number" min="1" max="12"')) +
      field('Monthly price per student (Rs.)', inp('price', r ? roomPrice(r) : bedPrice(2), 'type="number" min="0"')) +
      (staying.length ? `<label class="flex items-center gap-2 text-sm mb-2"><input type="checkbox" id="rApply" checked> Also change the monthly fee of the ${staying.length} student(s) in this room${staying.some((s) => s.discNote) ? ' (students with a discount keep their fee)' : ''}</label><p class="text-[11px] text-slate-500 mb-2">Fees already received stay as they are; the new price counts for months not yet paid.</p>` : '') +
      (r ? '<div class="mt-3"><button class="link link-red" id="rDel">Delete this room</button></div>' : ''),
    onOk: async (v) => {
      const n = Math.max(1, Math.min(12, num(v.beds))); const number = v.number.trim(); if (!number) return 'Enter a room number.';
      if (B().rooms.some((x) => x.number === number && (!r || x.id !== r.id))) return 'That room number already exists.';
      const price = num(v.price); if (price <= 0) return 'Enter the monthly price.';
      if (r) {
        if (n < r.beds.length && r.beds.slice(n).some((x) => x.name)) return 'Vacate the beds you are removing first.';
        r.number = number; r.label = v.label.trim() || 'Room ' + number; r.beds = r.beds.slice(0, n); while (r.beds.length < n) r.beds.push({ studentId: null, name: null, phone: null });
        r.price = price;
        if (staying.length && $('rApply') && $('rApply').checked) staying.forEach((s) => { if (!s.discNote) s.fee = price; s.room = number; }); // students with their own discount keep it
        else staying.forEach((s) => { s.room = number; });
      } else B().rooms.push({ id: uid('ROOM'), number, label: v.label.trim() || 'Room ' + number, desc: '', price, beds: Array.from({ length: n }, () => ({ studentId: null, name: null, phone: null })) });
      await persist(); renderRooms(); fillRoomSelect(); toast(r ? `${r.label} saved — ${money(price)}/month.` : 'Room added.');
    } });
  if (r) $('rDel').onclick = async () => {
    if (r.beds.some((x) => x.name)) { toast('Vacate all beds first.', true); return; }
    B().rooms = B().rooms.filter((x) => x.id !== r.id); await persist(); $('modalRoot').innerHTML = ''; renderRooms(); fillRoomSelect();
  };
}

// Keep or remove many rooms at once — only in the hostel that is open now.
function roomsManage() {
  const rooms = B().rooms; const name = BR[branch].name; const other = Object.keys(BR).filter((x) => x !== branch).map((x) => BR[x].name).join(', ');
  const rowsHtml = rooms.map((r) => { const used = r.beds.filter((x) => x.name).length; return `<div class="rm-row flex items-center gap-3 py-1.5 border-b border-slate-100 text-sm bg-white" draggable="true" data-id="${esc(r.id)}"><span class="rm-grip cursor-grab text-slate-400 select-none" title="Drag to move">☰</span><input type="checkbox" class="rm-keep" data-id="${esc(r.id)}" checked ${used ? 'disabled' : ''}><span class="rm-no w-6 text-slate-400"></span><b class="flex-1">${esc(r.label)}</b><span class="text-xs text-slate-500">${r.beds.length} beds</span><span class="text-xs ${used ? 'text-rose-600' : 'text-emerald-600'}" style="width:110px;text-align:right">${used ? used + ' occupied — keep' : 'empty'}</span><span class="flex gap-1"><button type="button" class="rm-up px-1.5 rounded border border-slate-200 text-xs" title="Move up">▲</button><button type="button" class="rm-down px-1.5 rounded border border-slate-200 text-xs" title="Move down">▼</button></span></div>`; }).join('');
  modal({ title: `Manage rooms — ${name}`, wide: 660, ok: 'Save', body: `<p class="text-xs text-slate-500 mb-2"><b>Order:</b> drag a room by ☰ (or use ▲ ▼) to put it where you want — Rooms and every room list follow this order.</p><p class="text-xs text-slate-500 mb-3">Untick the rooms you don't have in <b>${esc(name)}</b>. Only this hostel changes — ${esc(other)} stays the same. Rooms with students in them can't be removed.</p>
    <div class="flex items-center gap-2 mb-3 text-sm flex-wrap"><span>Quick:</span> keep only the first <input id="rmN" type="number" min="0" max="${rooms.length}" value="${rooms.length}" class="field-input" style="width:80px"> rooms <button type="button" class="btn px-3 py-1.5 rounded-md border border-slate-300 text-sm" id="rmApply">Apply</button> <span class="link" id="rmAll">tick all</span> <span class="link" id="rmSort">sort by number</span></div>
    <div id="rmList" style="max-height:50vh;overflow:auto">${rowsHtml || '<p class="text-sm text-slate-500">No rooms yet.</p>'}</div><p id="rmCount" class="text-sm font-semibold mt-3"></p>`,
    onOk: async () => {
      const order = [...document.querySelectorAll('#rmList .rm-row')].map((d) => d.dataset.id);
      const drop = [...document.querySelectorAll('.rm-keep')].filter((c) => !c.checked && !c.disabled).map((c) => c.dataset.id);
      const byId = new Map(rooms.map((r) => [r.id, r]));
      const reordered = order.map((id) => byId.get(id)).filter(Boolean);
      const moved = reordered.some((r, i) => r !== rooms[i]);
      if (drop.length) {
        const keep = rooms.length - drop.length;
        $('modalRoot').innerHTML = '';
        if (!(await confirmBox('Remove rooms?', `${drop.length} empty room(s) will be removed from ${name}. ${keep} room(s) will stay. ${other} is not changed.`, 'Remove'))) { if (moved) { B().rooms = reordered; await persist(); renderRooms(); fillRoomSelect(); toast('Room order saved.'); } return true; }
      }
      if (!drop.length && !moved) return true;
      B().rooms = reordered.filter((r) => !drop.includes(r.id)); await persist(); renderRooms(); fillRoomSelect();
      toast(drop.length ? `${name}: ${B().rooms.length} rooms now.` : 'Room order saved.');
      return true;
    } });
  const list = $('rmList');
  const renumber = () => { list.querySelectorAll('.rm-row').forEach((d, i) => { d.querySelector('.rm-no').textContent = i + 1; }); };
  const count = () => { const k = [...document.querySelectorAll('.rm-keep')].filter((c) => c.checked).length; $('rmCount').textContent = `${name} will have ${k} room(s).`; };
  document.querySelectorAll('.rm-keep').forEach((c) => { c.onchange = count; });
  $('rmApply').onclick = () => { const n = num($('rmN').value); document.querySelectorAll('.rm-keep').forEach((c, i) => { if (!c.disabled) c.checked = i < n; }); count(); };
  $('rmAll').onclick = () => { document.querySelectorAll('.rm-keep').forEach((c) => { c.checked = true; }); count(); };
  $('rmSort').onclick = () => { const rowsEl = [...list.querySelectorAll('.rm-row')]; const lab = (d) => (rooms.find((r) => r.id === d.dataset.id) || {}).number || ''; rowsEl.sort((a, b) => String(lab(a)).localeCompare(String(lab(b)), undefined, { numeric: true })).forEach((d) => list.appendChild(d)); renumber(); };
  // ▲ ▼ buttons (work on phones too)
  list.addEventListener('click', (e) => {
    const row = e.target.closest('.rm-row'); if (!row) return;
    if (e.target.classList.contains('rm-up') && row.previousElementSibling) list.insertBefore(row, row.previousElementSibling);
    else if (e.target.classList.contains('rm-down') && row.nextElementSibling) list.insertBefore(row.nextElementSibling, row);
    else return;
    renumber(); row.classList.add('bg-amber-50'); setTimeout(() => row.classList.remove('bg-amber-50'), 400);
  });
  // drag and drop
  let dragged = null;
  list.addEventListener('dragstart', (e) => { dragged = e.target.closest('.rm-row'); if (!dragged) return; dragged.style.opacity = '.4'; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', dragged.dataset.id); } catch { /* old browsers */ } });
  list.addEventListener('dragend', () => { if (dragged) dragged.style.opacity = ''; dragged = null; list.querySelectorAll('.rm-row').forEach((d) => { d.style.borderTop = ''; }); renumber(); });
  list.addEventListener('dragover', (e) => {
    if (!dragged) return; e.preventDefault();
    const over = e.target.closest('.rm-row'); if (!over || over === dragged) return;
    const r = over.getBoundingClientRect(); const after = e.clientY > r.top + r.height / 2;
    list.insertBefore(dragged, after ? over.nextElementSibling : over);
  });
  list.addEventListener('drop', (e) => { e.preventDefault(); renumber(); });
  renumber(); count();
}

// ---------- ADMISSION ----------
function fillRoomSelect() {
  const sel = $('admRoom'); if (!sel) return; const cur = sel.value;
  sel.innerHTML = '<option value="">Select room</option>' + B().rooms.map((r) => { const f = r.beds.filter((x) => !x.name).length; return `<option value="${esc(r.id)}" ${f ? '' : 'disabled'}>${esc(r.label)} — ${f} free</option>`; }).join('');
  if (B().rooms.some((r) => r.id === cur)) sel.value = cur;
  onRoomChange();
}
function onRoomChange() {
  const room = findRoom($('admRoom').value); const bs = $('admBed');
  if (!room) { bs.innerHTML = '<option value="">—</option>'; calcBill(); return; }
  bs.innerHTML = room.beds.map((x, i) => (x.name ? '' : `<option value="${i}">Bed ${i + 1}</option>`)).join('');
  $('admMonthlyRent').value = roomPrice(room); calcBill();
}
// Joining bill: standard rates from Settings, but every amount can be changed here (discount).
// Joining bill: admission fee, deposit and form fee are typed for each student (nothing filled in by itself);
// only the bed fee comes from the room's price, and a lower bed fee is a discount.
function calcBill() {
  const rent = num($('admMonthlyRent').value);
  // charge by days: the first month's bed fee for only part of the month (rent × days ÷ days in that month)
  const ad = D.parse(pickers.admAdmissionPicker ? pickers.admAdmissionPicker.get() : '') || nowBs().bs;
  const dim = FEE_MONTH_DAYS; $('billDim').textContent = dim;
  const daysOn = $('billDaysOn').checked;
  if (daysOn && $('billDays').dataset.touched !== '1') $('billDays').value = Math.min(dim, D.daysInMonth(ad.year, ad.month) - ad.day + 1); // days left in the month
  const days = Math.max(1, Math.min(dim, num($('billDays').value) || dim));
  const part = daysOn ? Math.round((rent * days) / dim) : rent;
  $('billDays').disabled = !daysOn;
  $('billDaysTxt').classList.toggle('hidden', !daysOn);
  if (daysOn) $('billDaysTxt').textContent = `${money(rent)} × ${days} ÷ ${dim} days = ${money(part)} for ${monthName(ad.month)}`;
  if ($('billBed').dataset.touched !== '1') $('billBed').value = part || '';
  const v = { billAdm: num($('billAdm').value), billForm: num($('billForm').value), billDep: num($('billDep').value), billBed: num($('billBed').value) };
  const std = { billAdm: v.billAdm, billForm: v.billForm, billDep: v.billDep, billBed: part };
  const total = v.billAdm + v.billForm + v.billDep + v.billBed;
  const disc = Math.max(0, part - v.billBed);
  $('billBed').classList.toggle('bill-changed', v.billBed !== part);
  ['billAdm', 'billForm', 'billDep'].forEach((k) => $(k).classList.remove('bill-changed'));
  $('billDiscRow').classList.toggle('hidden', !disc); $('billDisc').textContent = '− ' + money(disc);
  $('billReset').classList.toggle('hidden', v.billBed === part && !daysOn);
  $('calcTotal').textContent = money(total);
  const lower = !daysOn && v.billBed > 0 && rent > 0 && v.billBed < rent;
  $('billEveryRow').classList.toggle('hidden', !lower);
  if (lower) $('billEveryTxt').textContent = `Monthly fee ${money(v.billBed)} every month (not ${money(rent)}) — untick if only the first month is cheaper`;
  // a lower first-month amount: fully paid at that amount, or part paid with the rest still due
  const reduced = v.billBed > 0 && part > 0 && v.billBed < part;
  const showPart = reduced && !(lower && $('billEvery').checked);
  $('billPartRow').classList.toggle('hidden', !showPart);
  if (showPart) { $('billFullTxt').textContent = `${monthName(ad.month)} fully paid at ${money(v.billBed)} (Paid)`; $('billPartTxt').textContent = `Part paid — ${money(part - v.billBed)} still due for ${monthName(ad.month)}`; }
  const partMode = showPart && (document.querySelector('input[name=billPart]:checked') || {}).value === 'part';
  $('billDiscLbl').textContent = partMode ? 'Still due (part paid)' : 'Discount given';
  return { ...v, disc, std, days: daysOn ? days : 0, dim, partMode };
}
function lockBill(lock) { // only the bed fee is locked (it comes from the room); the other amounts are always typed
  $('billBed').readOnly = lock;
  $('billEdit').textContent = lock ? '✏ Edit bed fee' : '✔ Done'; $('billEdit').classList.toggle('on', !lock);
  if (!lock) $('billBed').focus();
}
function resetBill() { lockBill(true); ['billAdm', 'billForm', 'billBed', 'billDep', 'admDeposit'].forEach((k) => { $(k).dataset.touched = ''; $(k).value = ''; }); $('billDiscNote').value = ''; $('billEvery').checked = true; $('billDaysOn').checked = false; $('billDays').dataset.touched = ''; $('billDays').value = ''; const fr = document.querySelector('input[name=billPart][value=full]'); if (fr) fr.checked = true; calcBill(); }
function clearAdmission() {
  document.querySelectorAll('#tab-admission input[type=text], #tab-admission input:not([type]), #tab-admission input[type=number]').forEach((i) => { if (!['admMonthlyRent', 'admDeposit'].includes(i.id)) i.value = ''; });
  $('admBloodGroup').value = ''; photoData = ''; resetScan(); $('photoPreview').classList.add('hidden'); $('photoPlaceholder').classList.remove('hidden');
  const t = nowBs().bs.str; pickers.admBookingPicker.set(t); pickers.admAdmissionPicker.set(t); pickers.admAppDatePicker.set(t); $('admPaid').checked = true; $('admPaidHint').classList.add('hidden'); resetBill();
  $('admBookingAD').textContent = adOf(t); $('admAdmissionAD').textContent = adOf(t); fillRoomSelect();
}
function readPhoto(file) {
  if (!file) return; const fr = new FileReader();
  fr.onload = () => { const img = new Image(); img.onload = () => { const s = Math.min(1, 420 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); photoData = c.toDataURL('image/jpeg', 0.82); $('photoPreview').src = photoData; $('photoPreview').classList.remove('hidden'); $('photoPlaceholder').classList.add('hidden'); }; img.src = fr.result; };
  fr.readAsDataURL(file);
}
// ---------- SCAN OLD PAPER FORM ----------
let scanState = null;
function resetScan() {
  scanState = null;
  document.querySelectorAll('#tab-admission .scan-filled, #tab-admission .scan-check').forEach((e) => e.classList.remove('scan-filled', 'scan-check'));
  const st = $('scanStatus'), im = $('scanImg'); if (st) { st.classList.add('hidden'); st.innerHTML = ''; } if (im) { im.classList.add('hidden'); im.removeAttribute('src'); }
}
// "02/01/2004", "2004-01-02", "2080/05/12" … → B.S. "YYYY-MM-DD" (converting from A.D. when needed)
function writtenToBs(raw, cal) {
  const n = String(raw || '').match(/\d+/g); if (!n || n.length < 3) return null;
  let y, m, d, guess = false;
  if (n[0].length === 4) { y = +n[0]; m = +n[1]; d = +n[2]; } else if (n[2].length === 4) { y = +n[2]; m = +n[1]; d = +n[0]; guess = true; } else return null;
  if (m > 12 && d <= 12) { [m, d] = [d, m]; }
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 32)) return null;
  const isBs = y >= 2060 || (y >= 2040 && cal === 'BS');
  try {
    if (isBs) return { bs: `${y}-${pad(m)}-${pad(Math.min(d, D.daysInMonth(y, m)))}`, guess, from: 'B.S.' };
    const b = D.adToBs(y, m, d); return { bs: `${b.year}-${pad(b.month)}-${pad(b.day)}`, guess, from: `A.D. ${d}/${m}/${y}` };
  } catch { return null; }
}
function fillFromScan(f) {
  const unsure = new Set((f.unsure || []).map(String));
  const filled = [], check = [];
  const put = (id, val, key) => {
    const v = String(val || '').trim(); if (!v) return;
    const el = $(id); if (!el) return;
    el.value = v; el.classList.add(unsure.has(key) ? 'scan-check' : 'scan-filled'); (unsure.has(key) ? check : filled).push(key);
  };
  // names written one letter per box: "A R U N  P O U D E L" → "ARUN POUDEL" (a wider gap = new word)
  let nm = String(f.name || '').toUpperCase().trim();
  if (nm && nm.split(/\s+/).every((w) => w.length === 1)) {
    const words = nm.split(/\s{2,}/).map((w) => w.replace(/\s+/g, ''));
    if (words.length === 1) unsure.add('name');
    nm = words.join(' ');
  }
  put('admName', nm.replace(/\s+/g, ' '), 'name');
  put('admNameNp', f.nameNepali, 'nameNepali'); put('admFormNo', f.formNo, 'formNo');
  put('admWhatsapp', f.phone, 'phone'); put('admEmail', f.email, 'email');
  put('admDistrict', f.district, 'district'); put('admMunicipality', f.municipality, 'municipality'); put('admWard', f.ward, 'ward'); put('admStreet', f.street, 'street');
  put('admCitizenship', f.citizenship, 'citizenship'); put('admInstitute', f.institute, 'institute'); put('admShift', f.classTime, 'classTime'); put('admLevel', f.level, 'level');
  put('admHealth', /^(none|no|nil|n\/a)$/i.test(String(f.health || '').trim()) ? 'None' : f.health, 'health'); put('admStay', f.stayDuration, 'stayDuration');
  put('admFather', f.fatherName, 'fatherName'); put('admFatherPhone', f.fatherPhone, 'fatherPhone'); put('admFatherOccupation', f.fatherOccupation, 'fatherOccupation');
  put('admMother', f.motherName, 'motherName'); put('admMotherPhone', f.motherPhone, 'motherPhone'); put('admMotherOccupation', f.motherOccupation, 'motherOccupation');
  put('admGuardian', f.guardianName, 'guardianName'); put('admSpouse', f.spouseName, 'spouseName'); put('admSpousePhone', f.spousePhone, 'spousePhone'); put('admSpouseOccupation', f.spouseOccupation, 'spouseOccupation'); put('admRelation', f.relation, 'relation');
  put('admEmergencyPhone', f.guardianPhone, 'guardianPhone'); put('admOccupation', f.guardianOccupation, 'guardianOccupation'); put('admGuardianAddress', f.guardianAddress, 'guardianAddress');
  put('admApprovedBy', f.approvedBy, 'approvedBy');
  const bg = String(f.bloodGroup || '').toUpperCase().replace(/\s/g, '').replace('VE', '').replace('POSITIVE', '+').replace('NEGATIVE', '-');
  if ([...$('admBloodGroup').options].some((o) => o.value === bg)) { $('admBloodGroup').value = bg; $('admBloodGroup').classList.add(unsure.has('bloodGroup') ? 'scan-check' : 'scan-filled'); }
  const food = { vegetarian: 'Vegetarian', 'only egg': 'Only Egg', 'non-vegetarian': 'Non-Vegetarian', 'non vegetarian': 'Non-Vegetarian' }[String(f.food || '').toLowerCase().trim()];
  if (food) { const r = document.querySelector(`input[name=admFood][value="${food}"]`); if (r) r.checked = true; }
  // dates
  const notes = [];
  const setDate = (pickerId, adSpan, raw, label) => {
    const r = writtenToBs(raw, f.dateCalendar); if (!r) return false;
    pickers[pickerId].set(r.bs); const box = $(pickerId); box.classList.add('scan-check');
    if (adSpan) $(adSpan).textContent = adOf(r.bs);
    notes.push(`${label}: written as “${esc(raw)}” → ${esc(D.formatLong(r.bs))} B.S.${r.guess ? ' (day/month order guessed — please check)' : ''}`);
    return true;
  };
  setDate('admDobPicker', null, f.dob, 'Date of birth'); setDate('admAppDatePicker', null, f.applicationDate, 'Form date');
  if (!setDate('admBookingPicker', 'admBookingAD', f.bookingDate, 'Booking date')) setDate('admBookingPicker', 'admBookingAD', f.applicationDate, 'Booking date (from form date)');
  if (!setDate('admAdmissionPicker', 'admAdmissionAD', f.admissionDate, 'Admission date')) setDate('admAdmissionPicker', 'admAdmissionAD', f.applicationDate, 'Admission date (from form date)');
  // room from the official box, if written and free
  const rn = String(f.roomNo || '').replace(/[^0-9A-Za-z-]/g, '');
  if (rn) {
    const room = B().rooms.find((r) => String(r.number).toLowerCase() === rn.toLowerCase());
    if (room && room.beds.some((x) => !x.name)) { $('admRoom').value = room.id; onRoomChange(); $('admRoom').classList.add('scan-check'); notes.push(`Room ${esc(rn)} selected from the form — choose the bed.`); }
    else notes.push(`The form says room <b>${esc(rn)}</b>, but ${room ? 'it has no free bed' : 'that room is not in this branch'} — choose the room yourself.`);
  }
  const fee = Number(String(f.monthlyFee || '').replace(/[^0-9.]/g, ''));
  if (fee > 0) { $('admMonthlyRent').value = fee; $('admMonthlyRent').classList.add('scan-check'); calcBill(); }
  // hostel on the form vs. branch selected now
  const hn = String(f.hostelName || '').toUpperCase();
  const wantGirls = /GIRL/.test(hn), wantBoys = /BOY/.test(hn);
  const isGirls = /GIRL/i.test(BR[branch].name);
  const branchWarn = (wantGirls && !isGirls) || (wantBoys && isGirls) ? `<div class="mt-2 p-2 rounded bg-rose-50 text-rose-700"><b>Careful:</b> this form is for <b>${esc(f.hostelName)}</b>, but <b>${esc(BR[branch].name)}</b> is selected at the top. Switch branch before saving.</div>` : '';
  // a scanned form can be an old student (paid long ago) or a new one: leave the choice to the person, with a hint
  $('admPaidHint').classList.remove('hidden'); calcBill();
  return { filled: filled.length, check, notes, branchWarn };
}
async function scanForm(file) {
  if (!file) return;
  const st = $('scanStatus'), btn = $('scanBtn');
  st.classList.remove('hidden'); st.className = 'text-xs mt-3 text-slate-600'; st.textContent = 'Reading the form… (5–20 seconds)';
  btn.disabled = true;
  try {
    const out = await P.scan.read(token, file);
    clearAdmission();
    scanState = { at: new Date().toISOString() };
    const im = $('scanImg'); im.src = out.image; im.classList.remove('hidden');
    const r = fillFromScan(out.fields);
    st.className = 'text-xs mt-3 text-slate-700';
    st.innerHTML = `<div class="p-2 rounded bg-emerald-50 text-emerald-800"><b>✔ Filled ${r.filled + r.check.length} boxes.</b> Compare with the photo below, then choose the room and bed and press 💾 Save Admission.</div>`
      + `<div class="mt-2"><span class="px-1 rounded" style="background:#fefce8">yellow</span> = read from the form · <span class="px-1 rounded" style="background:#fff7ed;outline:2px solid #f59e0b">orange</span> = hard to read or a date — please check.</div>`
      + (r.notes.length ? '<ul class="mt-2 list-disc pl-4 space-y-1">' + r.notes.map((n) => `<li>${n}</li>`).join('') + '</ul>' : '')
      + '<div class="mt-2 p-2 rounded bg-amber-50 text-amber-800">“Payment received” has been <b>unticked</b>: an old student paid the joining bill long ago, so it should not be added to today\'s income. Tick it only if they are paying now. Monthly fees will be tracked from this month.</div>'
      + r.branchWarn;
    toast('Form read. Please check the highlighted boxes.');
  } catch (e) {
    st.className = 'text-xs mt-3 p-2 rounded bg-rose-50 text-rose-700'; st.textContent = e.message || String(e);
  } finally { btn.disabled = false; }
}
// Old students entered from a scanned form (joining bill not paid now): monthly fees are tracked from the
// current month, so months before this app was used don't show up as unpaid.
function feeSince(adm) {
  const a = ym(adm), now = ym(nowBs().bs.str);
  return scanState && !$('admPaid').checked && a < now ? now : a;
}
async function saveAdmission() {
  const name = $('admName').value.trim().toUpperCase(); const room = findRoom($('admRoom').value); const bedIdx = $('admBed').value;
  document.querySelectorAll('.field-err').forEach((e) => e.classList.remove('field-err'));
  if (!name) { $('admName').classList.add('field-err'); toast('Enter the student\'s full name.', true); return; }
  if (!room || bedIdx === '' || room.beds[+bedIdx].name) { $('admRoom').classList.add('field-err'); toast('Choose a room with a free bed.', true); return; }
  const adm = pickers.admAdmissionPicker.get(); const b = B(); const id = uid('REC'); const stuId = uid('STU');
  // an admission date far in the past is usually a mis-read year (e.g. 2080 instead of 2083): ask before saving
  const nowYm = ym(nowBs().bs.str); const ago = (+nowYm.slice(0, 4) - +adm.slice(0, 4)) * 12 + (+nowYm.slice(5, 7) - +adm.slice(5, 7));
  if (ago > 2 && $('admPaid').checked) {
    if (!(await confirmBox('Check the admission date', `The admission date is ${D.formatLong(adm)} B.S. — ${ago} months ago. With "Payment received" ticked, the money goes into that old month, and every month since then shows as fee due. Is this date right?`, 'Yes, save'))) return;
  }
  const bill = calcBill(); const rent = num($('admMonthlyRent').value);
  const fees = { admissionFee: bill.billAdm, formFee: bill.billForm, deposit: bill.billDep, bedFee: bill.billBed, monthlyRent: rent, discount: bill.partMode ? 0 : bill.disc, discountNote: bill.disc ? $('billDiscNote').value.trim() : '',
    std: { admissionFee: bill.std.billAdm, formFee: bill.std.billForm, deposit: bill.std.billDep, bedFee: bill.std.billBed }, days: bill.days, daysInMonth: bill.days ? bill.dim : 0, partMode: !!bill.partMode };
  // first month: what the student owes for it (part paid → the full amount, otherwise the amount on the bill) and why
  const firstFee = fees.partMode ? fees.std.bedFee : fees.bedFee;
  const firstNote = [fees.days ? `${fees.days} of ${fees.daysInMonth} days` : '', fees.bedFee < fees.std.bedFee ? `reduced from ${money(fees.std.bedFee)}${fees.partMode ? ' (rest due)' : ''}${fees.discountNote ? ' — ' + fees.discountNote : ''}` : ''].filter(Boolean).join(' · ');
  const food = (document.querySelector('input[name=admFood]:checked') || {}).value || '';
  const g = (x) => $(x).value.trim();
  const rec = { id, studentId: stuId, roomId: room.id, bedIndex: +bedIdx, name, dob: pickers.admDobPicker.get(), whatsapp: g('admWhatsapp'), email: g('admEmail'), bloodGroup: $('admBloodGroup').value, district: g('admDistrict'), municipality: g('admMunicipality'), ward: g('admWard'), street: g('admStreet'), citizenship: g('admCitizenship'), institute: g('admInstitute'), shift: g('admShift'), level: g('admLevel'), foodPreference: food, health: g('admHealth'), fatherName: g('admFather'), motherName: g('admMother'), guardianName: g('admGuardian'), spouseName: g('admSpouse'), spousePhone: g('admSpousePhone'), spouseOccupation: g('admSpouseOccupation'), applicationDate: pickers.admAppDatePicker.get(), relation: g('admRelation'), emergencyPhone: g('admEmergencyPhone'), occupation: g('admOccupation'), guardianAddress: g('admGuardianAddress'), nameNepali: g('admNameNp'), formNo: g('admFormNo'), fatherPhone: g('admFatherPhone'), fatherOccupation: g('admFatherOccupation'), motherPhone: g('admMotherPhone'), motherOccupation: g('admMotherOccupation'), stayDuration: g('admStay'), scanned: !!scanState, bookingDate: pickers.admBookingPicker.get(), admissionDate: adm, admissionDateBS: adm, roomLabel: room.label, roomNo: 'Bed ' + (+bedIdx + 1), approvedBy: g('admApprovedBy'), photo: photoData, paid: $('admPaid').checked, createdAt: new Date().toISOString(), ...fees };
  b.records.push(rec);
  const every = !$('billEveryRow').classList.contains('hidden') && $('billEvery').checked; // cheaper price for every month, not only the first
  rec.everyMonth = every;
  b.students.push({ id: stuId, name, phone: rec.whatsapp, room: room.number, bed: P.logic.bedTypeOf(room.beds.length), fee: every ? fees.bedFee : (rent || fees.bedFee), discNote: every ? `${money(fees.bedFee)}/month instead of ${money(rent)}${fees.discountNote ? ' — ' + fees.discountNote : ''}` : '', active: '1', since: feeSince(adm), until: '', recordId: id, roomId: room.id });
  room.beds[+bedIdx] = { studentId: stuId, name, phone: rec.whatsapp };
  // not paid now, but the first month is for some days only (or cheaper): keep that amount as the month's fee
  if (!$('admPaid').checked && firstFee > 0 && firstFee !== rent && feeSince(adm) === ym(adm)) {
    b.fees.push({ id: uid('FEE'), studentId: stuId, studentName: name, room: room.number, bed: P.logic.bedTypeOf(room.beds.length), forMonth: ym(adm), expected: firstFee, amount: 0, discount: 0, days: fees.days || 0, dim: fees.daysInMonth || 0, full: fees.days ? rent : 0, note: firstNote, dateBS: adm, dateAD: adOf(adm), ref: 'plan:' + id });
  }
  if ($('admPaid').checked) {
    const ref = 'adm:' + id; const ad = adOf(adm);
    // only money actually taken goes to Income; a reduced amount says so
    const inc = (category, amount, stdAmt, refundable) => { if (amount > 0) b.income.push({ id: uid('INC'), dateBS: adm, dateAD: ad, category, description: `${name} — ${room.label} (admission)${stdAmt > amount ? ` · discount ${money(stdAmt - amount)} (standard ${money(stdAmt)})` : ''}`, amount, ref, refundable: !!refundable }); };
    inc('Admission Fee', fees.admissionFee, fees.std.admissionFee); inc('Form Fee', fees.formFee, fees.std.formFee); inc(DEP, fees.deposit, fees.std.deposit, true);
    if (fees.bedFee > 0) {
      const fid = uid('FEE');
      b.fees.push({ id: fid, studentId: stuId, studentName: name, room: room.number, bed: P.logic.bedTypeOf(room.beds.length), forMonth: ym(adm), expected: firstFee, amount: fees.bedFee, discount: 0, days: fees.days || 0, dim: fees.daysInMonth || 0, full: fees.days ? rent : 0, note: firstNote, dateBS: adm, dateAD: ad, ref });
      b.income.push({ id: uid('INC'), dateBS: adm, dateAD: ad, category: 'Monthly Fee', description: `${name} — ${room.label} — ${monthName(+adm.slice(5, 7))} fee (first month)${firstNote ? ' · ' + firstNote : ''}`, amount: fees.bedFee, ref, refundable: false });
    }
  }
  await persist(); lastAdm = id;
  $('admDoneText').textContent = `✔ ${name} admitted to ${room.label}, Bed ${+bedIdx + 1}.`; $('admDone').classList.remove('hidden');
  clearAdmission(); renderAdmList(); toast('Admission saved.');
}
function renderAdmList() {
  let box = $('admList'); if (!box) { box = document.createElement('div'); box.id = 'admList'; box.className = 'card p-5 mt-6'; $('tab-admission').appendChild(box); }
  const recs = [...B().records].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  box.innerHTML = `<div class="font-bold mb-3">Admissions — ${esc(BR[branch].name)} (${recs.length})</div>` + (recs.length ? `<div class="scroll"><table class="sheet"><thead><tr><th>Date (BS)</th><th>Student</th><th>Room</th><th class="r">Joining bill</th><th></th></tr></thead><tbody>${recs.map((r) => `<tr><td>${esc(r.admissionDate)}</td><td>${esc(r.name)}</td><td>${esc(r.roomLabel)} · ${esc(r.roomNo)}</td><td class="r">${money(num(r.admissionFee) + num(r.deposit) + num(r.formFee) + num(r.bedFee))}</td><td class="r"><span class="link" data-act="adm-pdf" data-id="${esc(r.id)}">Open PDF</span> &nbsp; <span class="link link-red" data-act="adm-del" data-id="${esc(r.id)}">Delete</span></td></tr>`).join('')}</tbody></table></div>` : '<div class="text-sm text-slate-500">No admissions yet.</div>');
}
async function deleteAdmission(id) {
  const b = B(); const rec = b.records.find((r) => r.id === id); if (!rec) return;
  if (!(await confirmBox('Delete admission?', `This removes ${rec.name}'s admission form, the income entries and fee records created by it, and frees the bed.`, 'Delete'))) return;
  const ref = 'adm:' + id;
  b.income = b.income.filter((r) => r.ref !== ref); b.fees = b.fees.filter((f) => f.ref !== ref && f.ref !== 'plan:' + id);
  b.students = b.students.filter((s) => s.id !== rec.studentId); b.records = b.records.filter((r) => r.id !== id);
  b.rooms.forEach((r) => r.beds.forEach((x, i) => { if (x.studentId === rec.studentId) r.beds[i] = { studentId: null, name: null, phone: null }; }));
  await persist(); renderAdmList(); fillRoomSelect(); toast('Admission deleted.');
}

// Delete a student completely (a mistake or a test entry): admission form, every fee payment, every income entry
// (deposit too) and the bed. A student who really left should be marked "left" instead — that keeps the records.
async function deleteStudentAll(id) {
  const b = B(); const s = b.students.find((x) => x.id === id); if (!s) return;
  const recs = b.records.filter((r) => r.studentId === id);
  const inc = b.income.filter((r) => studentOfEntry(b, r) === id);
  const fees = b.fees.filter((f) => f.studentId === id);
  const total = inc.reduce((t, r) => t + num(r.amount), 0);
  const what = [recs.length ? `${recs.length} admission form` : '', fees.length ? `${fees.length} monthly fee record(s)` : '', inc.length ? `${inc.length} income entr${inc.length === 1 ? 'y' : 'ies'} (${money(total)}, deposit included)` : ''].filter(Boolean);
  if (!(await confirmBox(`Delete ${s.name} completely?`, `Everything of ${s.name} will be removed for good: ${what.length ? what.join(', ') : 'only the name (no records)'}, and the bed becomes free. Use this for mistakes or test entries. If the student has really left, press Cancel and use "Mark left" — that keeps his records.`, 'Delete everything'))) return;
  const recIds = new Set(recs.map((r) => r.id)); const incIds = new Set(inc.map((r) => r.id));
  b.income = b.income.filter((r) => !incIds.has(r.id));
  b.fees = b.fees.filter((f) => f.studentId !== id);
  b.records = b.records.filter((r) => !recIds.has(r.id));
  b.students = b.students.filter((x) => x.id !== id);
  b.rooms.forEach((r) => r.beds.forEach((x, i) => { if (x.studentId === id) r.beds[i] = { studentId: null, name: null, phone: null }; }));
  if (view.incStu === id) view.incStu = ''; if (view.feeStu === id) view.feeStu = '';
  await persist(); renderTab(); fillRoomSelect(); toast(`${s.name} and all his records were deleted.`);
}

// ---------- STUDENTS ----------
function renderStudents() {
  const b = B(); const q = view.stuQ.toLowerCase();
  const sh = view.stuShow; const nLeft = b.students.filter((s) => s.active !== '1').length;
  const list = b.students.filter((s) => (sh === 'all' || (sh === 'left' ? s.active !== '1' : s.active === '1')) && (!q || (s.name + ' ' + s.phone + ' ' + s.room).toLowerCase().includes(q))).sort((a, c) => (c.active === '1') - (a.active === '1') || a.name.localeCompare(c.name));
  $('tab-students').innerHTML = `<div class="flex items-center justify-between mb-4 flex-wrap gap-2"><div><div class="text-lg font-bold">Students — ${esc(BR[branch].name)}</div><div class="text-xs text-slate-500 mono">${b.students.filter((s) => s.active === '1').length} active · ${b.students.length} total</div></div><div class="flex gap-2"><select class="field-input" style="width:auto" data-chg="stushow"><option value="staying" ${sh === 'staying' ? 'selected' : ''}>Staying now</option><option value="left" ${sh === 'left' ? 'selected' : ''}>Left (${nLeft})</option><option value="all" ${sh === 'all' ? 'selected' : ''}>Everyone</option></select><input class="field-input" style="width:220px" placeholder="Search name / phone / room" value="${esc(view.stuQ)}" data-chg="stuq"><button class="btn text-white text-sm px-4 py-2 rounded-md dynamic-bg font-semibold" data-act="stu-add">＋ Add student</button></div></div>
  <div class="card p-2"><div class="scroll"><table class="sheet"><thead><tr><th>#</th><th>Name</th><th>Phone</th><th>Room</th><th>Bed type</th><th class="r">Monthly fee</th><th>Since</th><th>Status</th><th></th></tr></thead><tbody>
  ${list.map((s, i) => `<tr${s.active === '1' ? '' : ' style="opacity:.6"'}><td>${i + 1}</td><td>${stuLink(branch, s.id, s.name)}${s.discNote ? ` <span class="tag tag-discount" title="${esc('Discount: ' + s.discNote)}" style="cursor:help">Discount</span>` : ''}</td><td>${esc(s.phone)}</td><td>${esc(s.room)}</td><td>${s.bed} Bed</td><td class="r">${money(s.fee)}</td><td>${esc(s.since)}</td><td>${s.active === '1' ? '<span class="tag tag-paid">Active</span>' : '<span class="tag tag-unpaid">Left ' + esc(s.until) + '</span>'}</td><td class="r"><span class="link" data-act="stu-edit" data-id="${esc(s.id)}">Edit</span> &nbsp; <span class="link" data-act="stu-toggle" data-id="${esc(s.id)}">${s.active === '1' ? 'Mark left' : 'Re-activate'}</span> &nbsp; <span class="link link-red" data-act="stu-del" data-id="${esc(s.id)}">Delete</span></td></tr>`).join('') || '<tr><td colspan="9" class="text-slate-500">No students. Admit one from the Admissions tab, or add manually.</td></tr>'}
  </tbody></table></div></div>`;
}
// ---- keeping Rooms in step with Students: a student's name and phone sit in their bed ----
const EMPTY_BED = () => ({ studentId: null, name: null, phone: null });
function bedOf(stuId, b = B()) { for (const r of b.rooms) { const i = r.beds.findIndex((x) => x.studentId === stuId); if (i >= 0) return { room: r, i }; } return null; }
function vacateStudent(stuId, b = B()) {
  const at = bedOf(stuId, b); if (!at) return null;
  at.room.beds[at.i] = EMPTY_BED(); return { roomId: at.room.id, i: at.i };
}
function placeStudent(stu, roomId, i, b = B()) {
  const r = b.rooms.find((x) => x.id === roomId); if (!r || !r.beds[i]) return false;
  const cur = r.beds[i]; if (cur.name && cur.studentId !== stu.id) return false; // someone else is there
  vacateStudent(stu.id, b);
  r.beds[i] = { studentId: stu.id, name: stu.name, phone: stu.phone || '' };
  stu.roomId = r.id; stu.room = r.number; stu.bedIndex = i;
  return true;
}
function syncBed(stu, b = B()) { const at = bedOf(stu.id, b); if (at) at.room.beds[at.i] = { studentId: stu.id, name: stu.name, phone: stu.phone || '' }; }
const freeBeds = (r, stuId) => r.beds.map((x, i) => ({ i, free: !x.name || x.studentId === stuId })).filter((x) => x.free).map((x) => x.i);

function studentModal(id, pre) {
  const s = id ? B().students.find((x) => x.id === id) : (pre || {});
  const at = id ? bedOf(id) : (pre && pre._bed ? { room: findRoom(pre._bed[0]), i: pre._bed[1] } : null);
  const bedOpts = (cur) => [1, 2, 3, 4].map((n) => `<option value="${n}" ${+cur === n ? 'selected' : ''}>${n} Bed — ${money(S.settings.bedPrices[n])}</option>`).join('');
  const roomOpts = `<option value="">— Not in a room —</option>` + B().rooms.map((r) => { const f = freeBeds(r, id).length; return `<option value="${esc(r.id)}" ${at && at.room.id === r.id ? 'selected' : ''} ${f ? '' : 'disabled'}>${esc(r.label)} — ${f ? f + ' free' : 'full'}</option>`; }).join('');
  modal({ title: id ? 'Edit student' : 'Add student', body: field('Student name', inp('name', s.name || '')) + field('Phone number', inp('phone', s.phone || '')) +
      `<div class="grid grid-cols-2 gap-3">${field('Room', `<select name="roomId" id="smRoom" class="field-input">${roomOpts}</select>`)}${field('Bed', `<select name="bedIdx" id="smBed" class="field-input"></select>`)}</div>` +
      `<p class="text-[11px] text-slate-500 -mt-1 mb-3">The name and phone will show on this bed in Rooms.</p>` +
      field('Bed type (sets the fee)', `<select name="bed" id="smBedType" class="field-input">${bedOpts(s.bed || 2)}</select>`) + field('Monthly fee (Rs.) — leave blank to use the room price', inp('fee', s.fee || '', 'type="number"')),
    onOk: async (v) => {
      if (!v.name.trim()) return 'Enter the student name.';
      const bed = +v.bed; const room = v.roomId ? findRoom(v.roomId) : null;
      const fee = num(v.fee) || (room ? roomPrice(room) : S.settings.bedPrices[bed]);
      if (room && v.bedIdx === '') return 'Choose a bed in that room.';
      let stu;
      if (id) { stu = s; Object.assign(stu, { name: v.name.trim(), phone: v.phone.trim(), bed, fee }); if (stu.discNote && room && fee >= roomPrice(room)) stu.discNote = ''; }
      else { stu = { id: uid('STU'), name: v.name.trim(), phone: v.phone.trim(), room: '', bed, fee, active: '1', since: ym(nowBs().bs.str), until: '' }; B().students.push(stu); }
      if (room) { if (!placeStudent(stu, room.id, +v.bedIdx)) return 'That bed is taken. Choose another bed.'; }
      else { vacateStudent(stu.id); stu.roomId = ''; stu.bedIndex = null; if (!id) stu.room = ''; }
      syncBed(stu);
      await persist(); renderTab(); fillRoomSelect();
    } });
  const fillBeds = () => {
    const r = findRoom($('smRoom').value); const sel = $('smBed');
    if (!r) { sel.innerHTML = '<option value="">—</option>'; sel.disabled = true; return; }
    sel.disabled = false;
    sel.innerHTML = freeBeds(r, id).map((i) => `<option value="${i}" ${at && at.room.id === r.id && at.i === i ? 'selected' : ''}>Bed ${i + 1}${r.beds[i].name && r.beds[i].studentId === id ? ' (current)' : ''}</option>`).join('');
    $('smBedType').value = String(Math.min(4, Math.max(1, P.logic.bedTypeOf(r.beds.length))));
  };
  $('smRoom').onchange = fillBeds; fillBeds();
  if (at) $('smBedType').value = String(s.bed || P.logic.bedTypeOf(at.room.beds.length));
}

// Marking a student active again puts them back in their old bed (or asks for one).
async function reactivateStudent(stu) {
  stu.active = '1'; stu.until = '';
  const last = stu.lastBed; const r = last && findRoom(last.roomId);
  if (r && r.beds[last.i] && !r.beds[last.i].name && placeStudent(stu, r.id, last.i)) { await persist(); renderStudents(); toast(`${stu.name} is back in ${r.label}, Bed ${last.i + 1}.`); return; }
  await persist(); renderStudents();
  toast(last ? 'Their old bed is taken now — choose a room and bed.' : 'Choose a room and bed for this student.');
  studentModal(stu.id);
}

// ---------- MONTHLY FEE ----------
// One student's fee, month by month, from the month he joined until now (or until he left)
function renderFeeStudent(b, s) {
  const now = ym(nowBs().bs.str); const end = s.until && s.until < now ? s.until : now;
  const months = []; let [y, m] = String(s.since || now).split('-').map(Number); let g = 0;
  while (`${y}-${pad(m)}` <= end && g++ < 240) { months.push(`${y}-${pad(m)}`); m += 1; if (m > 12) { m = 1; y += 1; } }
  const rows = months.map((k) => ({ k, r: feeRows(b, k).find((x) => x.s.id === s.id) })).filter((x) => x.r).reverse();
  const paid = rows.reduce((a, x) => a + x.r.paid, 0), due = rows.reduce((a, x) => a + (x.r.status === 'unpaid' ? x.r.expected : x.r.due), 0), disc = rows.reduce((a, x) => a + x.r.discount, 0);
  const sel = feeStuSelect();
  $('tab-monthly').innerHTML = `<div class="flex items-center justify-between mb-4 flex-wrap gap-2"><div><div class="text-lg font-bold">Monthly Fee — ${esc(s.name)}</div><div class="text-xs text-slate-500 mono">Room ${esc(s.room)} · fee ${money(s.fee)}/month · ${s.active === '1' ? 'staying since ' + esc(s.since) : 'left ' + esc(s.until)}</div></div><div class="flex gap-2 flex-wrap">${sel}</div></div>
  <div class="card p-3 mb-4 text-sm flex flex-wrap gap-3 items-center"><b>Every month of ${esc(s.name)}</b> — paid ${money(paid)}${disc ? ` · discount ${money(disc)}` : ''} · <span class="${due ? 'text-rose-600 font-semibold' : 'text-emerald-700'}">still due ${money(due)}</span>. ${stuLink(branch, s.id, 'Open full profile →', 'pay')} <span class="link" data-act="feestu-clear">Show all students</span></div>
  <div class="card p-2"><div class="scroll"><table class="sheet"><thead><tr><th>Month</th><th>Room</th><th class="r">Fee</th><th class="r">Paid</th><th class="r">Due</th><th>Status</th><th>Paid on</th><th></th></tr></thead><tbody>
  ${rows.map(({ k, r }) => `<tr${r.days ? ' style="background:#f0f9ff"' : ''}><td><b>${monthName(+k.slice(5))} ${k.slice(0, 4)}</b></td><td>${esc(r.s.room)}</td><td class="r">${money(r.expected)}${r.days ? `<div class="text-[11px] text-sky-700">${r.days} days</div>` : ''}</td><td class="r">${money(r.paid)}</td><td class="r">${money(r.status === 'unpaid' ? r.expected : r.due)}</td><td><span class="tag tag-${r.status}"${feeTip(r)}>${{ paid: 'Paid', part: 'Part paid', unpaid: 'Not paid', discount: 'Discount' }[r.status]}</span>${feeWhy(r) ? `<div class="text-[11px] text-slate-500 mt-0.5" style="max-width:220px">${esc(feeWhy(r))}</div>` : ''}</td><td>${esc(r.dates.join(', '))}</td><td class="r">${r.status === 'paid' || r.status === 'discount' ? '' : `<span class="link" data-act="feestu-pay" data-id="${esc(k)}">Receive payment</span>`}</td></tr>`).join('') || '<tr><td colspan="8" class="text-slate-500">No months yet.</td></tr>'}
  </tbody></table></div></div>`;
}
new MutationObserver(() => { if (document.querySelector('.stu-pick:not([data-ready])')) mountStuPicks(); }).observe(document.body, { childList: true, subtree: true });
function feeStuSelect() { return stuPickHtml('feestu', view.feeStu); }
// Student chooser: click in the box and type to search by name, phone or room; click ▾ for the whole list.
function stuPickHtml(kind, cur) { return `<div class="combo stu-pick" data-kind="${kind}" data-cur="${esc(cur || '')}" style="width:260px"></div>`; }
function mountStuPicks() {
  document.querySelectorAll('.stu-pick:not([data-ready])').forEach((wrap) => {
    wrap.dataset.ready = '1';
    const kind = wrap.dataset.kind; const cur = wrap.dataset.cur; const b = B();
    const opts = [{ v: '', label: 'All students', find: 'all students' }].concat([...b.students].sort((a, c) => a.name.localeCompare(c.name)).map((x) => ({ v: x.id, label: `${x.name} · ${x.room || '—'}${x.active === '1' ? '' : ' (left)'}`, find: `${x.name} ${x.room} ${x.phone}`.toLowerCase() })));
    wrap.innerHTML = `<input type="text" autocomplete="off" placeholder="Search student…"><button type="button" tabindex="-1" aria-label="Open list">▾</button><div class="combo-list hidden"></div>`;
    const input = wrap.querySelector('input'); const btn = wrap.querySelector('button'); const list = wrap.querySelector('.combo-list');
    const label = () => (opts.find((o) => o.v === cur) || opts[0]).label;
    input.value = cur ? label() : '';
    const show = (q) => {
      q = String(q || '').trim().toLowerCase();
      const hits = q ? opts.filter((o) => o.v && o.find.includes(q)) : opts;
      list.innerHTML = hits.length ? hits.slice(0, 200).map((o, i) => `<div data-v="${esc(o.v)}" class="${i === 0 && q ? 'on' : o.v === cur ? 'on' : ''}">${esc(o.label)}</div>`).join('') : '<div class="text-slate-400" style="cursor:default">No student found</div>';
      const r = wrap.getBoundingClientRect(); const h = Math.min(260, Math.max(1, hits.length) * 32 + 4); const below = window.innerHeight - r.bottom > h + 8;
      Object.assign(list.style, { position: 'fixed', left: r.left + 'px', width: Math.max(r.width, 260) + 'px', top: (below ? r.bottom + 2 : Math.max(4, r.top - h - 2)) + 'px', right: 'auto', maxHeight: '260px' });
      list.classList.remove('hidden');
    };
    const close = () => list.classList.add('hidden');
    const pick = (v) => { close(); input.blur(); if (kind === 'feestu') { view.feeStu = v; renderMonthly(); } else { view.incStu = v; renderLedger('income'); } };
    btn.addEventListener('mousedown', (e) => { e.preventDefault(); if (list.classList.contains('hidden')) { show(''); input.focus(); } else close(); });
    input.addEventListener('focus', () => input.select());
    input.addEventListener('input', () => show(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); const first = list.querySelector('.on[data-v]') || list.querySelector('[data-v]'); if (first) pick(first.dataset.v); }
      else if (e.key === 'Escape') { close(); input.value = cur ? label() : ''; input.blur(); }
      else if (e.key === 'ArrowDown' && list.classList.contains('hidden')) { e.preventDefault(); show(''); }
    });
    input.addEventListener('blur', () => setTimeout(() => { close(); input.value = cur ? label() : ''; }, 150));
    list.addEventListener('mousedown', (e) => { const d = e.target.closest('[data-v]'); if (!d) return; e.preventDefault(); pick(d.dataset.v); });
    window.addEventListener('scroll', (e) => { if (e.target !== list) close(); }, true);
  });
}
function renderMonthly() {
  const b = B(); const v = view.fee; const t = nowBs().bs; if (!v.y) { v.y = t.year; v.m = t.month; }
  if (view.feeStu) { const fs = b.students.find((x) => x.id === view.feeStu); if (fs) return renderFeeStudent(b, fs); view.feeStu = ''; }
  const key = v.y + '-' + pad(v.m); const rows = feeRows(b, key);
  const exp = rows.reduce((a, r) => a + r.expected, 0), got = rows.reduce((a, r) => a + r.paid, 0);
  const allPaid = rows.length && rows.every((r) => r.status === 'paid' || r.status === 'discount');
  const pays = b.fees.filter((f) => f.forMonth === key && (num(f.amount) > 0 || num(f.discount) > 0)).sort((a, c) => (a.dateBS < c.dateBS ? -1 : 1));
  $('tab-monthly').innerHTML = `<div class="flex items-center justify-between mb-4 flex-wrap gap-2"><div><div class="text-lg font-bold">Monthly Fee — ${esc(BR[branch].name)}</div><div class="text-xs text-slate-500 mono">${allPaid ? 'Everyone has paid — the PDF is marked final.' : 'The PDF stays marked (INCOMPLETE) until everyone has paid.'}</div></div><div class="flex gap-2 flex-wrap">${feeStuSelect()}${monthPicker('fee', false, 'fee')}</div></div>
  <div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">${[['EXPECTED', exp, ''], ['COLLECTED', got, 'text-emerald-600'], ['DUE', rows.reduce((a, r) => a + (r.status === 'unpaid' ? r.expected : r.due), 0), 'text-rose-600'], ['STUDENTS', rows.length, '']].map(([l, n, c]) => `<div class="card p-4"><div class="text-[11px] mono text-slate-500">${l}</div><div class="stat-num text-xl font-bold ${c}">${l === 'STUDENTS' ? n : money(n)}</div></div>`).join('')}</div>
  <div class="card p-2 mb-5"><div class="scroll"><table class="sheet"><thead><tr><th>#</th><th>Student</th><th>Phone</th><th>Room</th><th>Bed</th><th class="r">Fee</th><th class="r">Paid</th><th class="r">Due</th><th>Status</th><th>Paid on</th><th></th></tr></thead><tbody>
  ${rows.map((r, i) => `<tr${r.days ? ' style="background:#f0f9ff"' : ''}><td>${i + 1}</td><td>${esc(r.s.name)}${r.s.discNote ? ` <span class="tag tag-discount" title="${esc('Discount: ' + r.s.discNote)}" style="cursor:help">Discount</span>` : ''}${r.s.active !== '1' ? ` <span class="tag tag-unpaid">Left${r.s.until === key ? ' this month' : ' ' + esc(r.s.until)}</span>` : ''}</td><td>${esc(r.s.phone)}</td><td>${esc(r.s.room)}</td><td>${r.s.bed} Bed</td><td class="r">${money(r.expected)}${r.days ? `<div class="text-[11px] text-sky-700">${r.days} days</div>` : ''}</td><td class="r">${money(r.paid)}</td><td class="r">${money(r.status === 'unpaid' ? r.expected : r.due)}</td><td><span class="tag tag-${r.status}"${feeTip(r)}>${{ paid: 'Paid', part: 'Part paid', unpaid: 'Not paid', discount: 'Discount' }[r.status]}</span>${feeWhy(r) ? `<div class="text-[11px] text-slate-500 mt-0.5" style="max-width:220px">${esc(feeWhy(r))}</div>` : ''}</td><td>${esc(r.dates.map((d) => d.slice(5)).join(', '))}</td><td class="r">${r.status === 'paid' || r.status === 'discount' ? '' : `<span class="link" data-act="fee-pay" data-id="${esc(r.s.id)}">Receive payment</span>`}</td></tr>`).join('') || '<tr><td colspan="11" class="text-slate-500">No students expected to pay in this month.</td></tr>'}
  </tbody></table></div></div>
  <div class="card p-5"><div class="font-bold text-sm mb-3">Payments received for ${monthName(v.m)} ${v.y}</div>${pays.length ? `<table class="sheet"><thead><tr><th>Date (BS)</th><th>Student</th><th class="r">Amount</th><th></th></tr></thead><tbody>${pays.map((f) => `<tr><td>${esc(f.dateBS)}</td><td>${esc(f.studentName)}</td><td class="r">${money(f.amount)}${f.discount ? ` <span class="text-xs text-yellow-800">+ ${money(f.discount)} discount</span>` : ''}${f.note ? `<div class="text-xs text-slate-500">${esc(f.note)}</div>` : ''}</td><td class="r">${f.ref && f.ref.startsWith('adm:') ? '<span class="text-xs text-slate-400">via admission</span>' : `<span class="link link-red" data-act="fee-undo" data-id="${esc(f.id)}">Undo</span>`}</td></tr>`).join('')}</tbody></table>` : '<div class="text-sm text-slate-500">No payments yet.</div>'}</div>`;
}
// The room's full fee for the month (before days or discount) and the reason it is lower, shown in the row itself
function feeShown(r) { return r.days && r.full ? r.full : Math.max(r.expected, r.paid + r.discount); }
function feeWhy(r) {
  const t = [];
  if (r.days) t.push(`${r.days} of ${r.dim} days`);
  if (r.discount) t.push(`discount ${money(r.discount)}`);
  (r.notes || []).forEach((n) => { if (!/^\d+ of \d+ days$/.test(n.split(' · ')[0]) || n.includes(' · ')) n.split(' · ').forEach((x) => { if (!/^\d+ of \d+ days$/.test(x) && !t.includes(x)) t.push(x); }); });
  return t.join(' · ');
}
// Hover text on the fee status: discount and reason
function feeTip(r) {
  const t = [];
  if (r.paid) t.push(`Paid ${money(r.paid)}`);
  if (r.discount) t.push(`Discount ${money(r.discount)}`);
  if (r.notes && r.notes.length) t.push('Reason: ' + r.notes.join('; '));
  return t.length ? ` title="${esc(t.join(' · '))}" style="cursor:help"` : '';
}
function payModal(stuId) {
  const v = view.fee; const key = v.y + '-' + pad(v.m); const row = feeRows(B(), key).find((r) => r.s.id === stuId); if (!row) return;
  const due = row.status === 'unpaid' ? row.expected : row.due;
  modal({ title: `Receive fee — ${row.s.name}`, body: `<div class="text-xs text-slate-500 mb-3">${monthName(v.m)} ${v.y} · Room ${esc(row.s.room)} · ${row.s.bed} Bed · fee ${money(row.expected)}${row.paid || row.discount ? ` · still due ${money(due)}` : ''}</div>
    ${field('Amount received (Rs.)', inp('amount', due, 'type="number"'))}
    <label class="flex items-center gap-2 text-sm mb-1 cursor-pointer"><input type="checkbox" id="payDays"> Charge by days: <input id="payDaysN" type="number" min="1" class="field-input" style="width:70px;padding:4px 6px" disabled> of ${FEE_MONTH_DAYS} days</label>
    <div id="payDaysTxt" class="text-xs text-sky-700 mb-2 hidden"></div>
    <label class="flex items-center gap-2 text-sm mb-3 cursor-pointer"><input type="checkbox" id="payDisc"> Give discount</label>
    <div id="payDiscBox" class="hidden">${field('Discount (Rs.)', inp('discount', 0, 'type="number"'))}</div>
    ${field('Date received (B.S.)', '<div id="payDate" class="bs-date-group"></div>')}
    ${field('Reason / note (optional)', inp('note', '', 'placeholder="e.g. old price Rs. 14,500, festival discount"'))}`,
    onOk: async (val) => {
      const amount = num(val.amount); const disc = $('payDisc').checked ? num(val.discount) : 0;
      const pd = partDays(); const fee = pd ? pd.part : row.expected; const dueNow = Math.max(0, fee - row.paid - row.discount);
      if (amount < 0 || disc < 0) return 'Amounts cannot be negative.';
      if (amount <= 0 && disc <= 0) return 'Enter the amount received or a discount.';
      if (amount + disc > dueNow) return `Amount + discount is more than the fee due (${money(dueNow)}).`;
      const note = [pd ? `${pd.days} of ${pd.dim} days` : '', String(val.note || '').trim()].filter(Boolean).join(' · ');
      const dt = pickers.payDate.get(); const fid = uid('FEE'); const b = B();
      if (pd) b.fees.filter((f) => f.studentId === row.s.id && f.forMonth === key).forEach((f) => { f.expected = fee; f.days = pd.days; f.dim = pd.dim; f.full = row.expected; }); // the month's fee is now the part for these days
      b.fees.push({ id: fid, studentId: row.s.id, studentName: row.s.name, room: row.s.room, bed: row.s.bed, forMonth: key, expected: fee, amount, discount: disc, note, days: pd ? pd.days : 0, dim: pd ? pd.dim : 0, full: pd ? row.expected : 0, dateBS: dt, dateAD: adOf(dt), ref: 'fee:' + fid });
      if (amount > 0) b.income.push({ id: uid('INC'), dateBS: dt, dateAD: adOf(dt), category: 'Monthly Fee', description: `${row.s.name} — Room ${row.s.room} — ${monthName(v.m)} fee${pd ? ` (${pd.days} of ${pd.dim} days)` : ''}${disc ? ` (discount ${money(disc)})` : ''}`, amount, ref: 'fee:' + fid, refundable: false });
      await persist(); renderMonthly(); toast(disc ? `Saved: ${money(amount)} received + ${money(disc)} discount.` : 'Payment recorded in Income.');
    } });
  makePicker('payDate', nowBs().bs.str);
  // charge by days: this month's fee only for part of the month (fee × days ÷ days in the month)
  const dim = FEE_MONTH_DAYS;
  function partDays() { if (!$('payDays').checked) return null; const days = Math.max(1, Math.min(dim, num($('payDaysN').value) || dim)); return { days, dim, part: Math.round((row.expected * days) / dim) }; }
  const curDue = () => { const pd = partDays(); return Math.max(0, (pd ? pd.part : row.expected) - row.paid - row.discount); };
  const showDays = () => { const pd = partDays(); $('payDaysN').disabled = !pd; $('payDaysTxt').classList.toggle('hidden', !pd); if (pd) $('payDaysTxt').textContent = `${money(row.expected)} × ${pd.days} ÷ ${dim} days = ${money(pd.part)}`; document.querySelector('[name=amount]').value = curDue(); fill(); };
  $('payDays').onchange = () => { if ($('payDays').checked && !$('payDaysN').value) $('payDaysN').value = dim; showDays(); };
  $('payDaysN').addEventListener('input', showDays);
  // ticking "Give discount" fills the gap between the fee due and the amount typed
  let touched = false;
  const fill = () => { if (!$('payDisc').checked || touched) return; const a = num(document.querySelector('[name=amount]').value); document.querySelector('[name=discount]').value = Math.max(0, curDue() - a); };
  $('payDisc').onchange = () => { $('payDiscBox').classList.toggle('hidden', !$('payDisc').checked); touched = false; fill(); };
  document.querySelector('[name=amount]').addEventListener('input', fill);
  document.querySelector('[name=discount]').addEventListener('input', () => { touched = true; });
}

// ---------- INCOME / EXPENDITURE ----------
function catsOf(type) { return S.categories.filter((c) => c.type === type).map((c) => c.name); }
function renderLedger(type) {
  const inc = type === 'income'; const b = B(); const key = inc ? 'inc' : 'exp'; const v = view[key]; const t = nowBs().bs; if (!v.y) { v.y = t.year; v.m = t.month; }
  if (inc && view.incStu && !b.students.some((x) => x.id === view.incStu)) view.incStu = '';
  const pick = inc ? view.incStu : '';
  const rows = b[type].filter((r) => { if (pick) return studentOfEntry(b, r) === pick; const p = D.parse(r.dateBS); return p && p.year === v.y && (!v.m || p.month === v.m); }).sort((a, c) => (a.dateBS === c.dateBS ? 0 : a.dateBS < c.dateBS ? -1 : 1));
  const pickStu = pick ? b.students.find((x) => x.id === pick) : null;
  const stuSel = inc ? stuPickHtml('incstu', pick) : '';
  const total = sumOf(inc ? rows.filter((r) => !isRef(r)) : rows); const dep = inc ? sumOf(rows.filter(isRef)) : 0;
  const cats = catsOf(type); const el = $('tab-' + type);
  el.innerHTML = `<div class="flex items-center justify-between mb-4 flex-wrap gap-2"><div><div class="text-lg font-bold">${inc ? 'Income' : 'Expenditure'} Ledger — ${esc(BR[branch].name)}</div><div class="text-xs text-slate-500 mono">${inc ? 'Refundable deposits are listed but not counted as revenue.' : 'Choose the particulars from the list or add a new one.'}</div></div><div class="flex gap-2 flex-wrap">${stuSel}${pick ? '' : monthPicker(key, true, 'led')}</div></div>
  ${pickStu ? `<div class="card p-3 mb-4 text-sm flex flex-wrap gap-3 items-center"><b>Showing every payment of ${esc(pickStu.name)}</b> (all dates) — total ${money(sumOf(rows.filter((r) => !isRef(r))))}${sumOf(rows.filter(isRef)) ? ` + deposit ${money(sumOf(rows.filter(isRef)))}` : ''}. ${stuLink(branch, pickStu.id, 'Open full profile →', 'pay')} <span class="link" data-act="incstu-clear">Show all entries</span></div>` : ''}
  <div class="card p-4 mb-4"><div class="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
    <div class="md:col-span-3"><label class="field-label">DATE (B.S.)</label><div id="${type}Date" class="bs-date-group"></div></div>
    <div class="md:col-span-3"><label class="field-label">${inc ? 'CATEGORY' : 'PARTICULARS'}</label><div class="flex gap-1"><select id="${type}Cat" class="field-input">${cats.map((c) => `<option>${esc(c)}</option>`).join('')}</select><button class="btn px-2 rounded-md border border-slate-300 bg-white" data-act="cat-add" data-type="${type}" title="Add a new one">＋</button></div></div>
    <div class="md:col-span-3"><label class="field-label">DETAILS</label><input id="${type}Desc" class="field-input" placeholder="optional note"></div>
    <div class="md:col-span-2"><label class="field-label">AMOUNT (Rs.)</label><input id="${type}Amt" type="number" min="0" class="field-input"></div>
    <div class="md:col-span-1"><button class="btn w-full text-white py-2 rounded-md dynamic-bg font-semibold" data-act="led-add" data-type="${type}">Add</button></div></div></div>
  <div class="card p-2"><div class="scroll"><table class="sheet"><thead><tr><th>#</th><th>Date (B.S.)</th><th>Date (A.D.)</th><th>${inc ? 'Category' : 'Particulars'}</th><th>Details</th><th class="r">Amount</th><th></th></tr></thead><tbody>
  ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.dateBS)}</td><td>${esc(r.dateAD)}</td><td>${esc(r.category)}${inc && isRef(r) ? ` <span class="tag tag-part">refundable${r.refundedOn ? ' · returned ' + esc(r.refundedOn) : ''}</span>` : ''}</td><td>${inc && studentOfEntry(b, r) ? `<span class="link" data-act="incstu-pick" data-id="${esc(studentOfEntry(b, r))}" title="Show all payments of this student">${esc(r.description)}</span>` : esc(r.description)}</td><td class="r">${money(r.amount)}</td><td class="r">${r.ref ? '<span class="text-xs text-slate-400" title="Created by Monthly Fee / Admission">auto</span> &nbsp; ' : ''}${inc && isRef(r) ? `<span class="link" data-act="dep-ret" data-id="${esc(r.id)}">${r.refundedOn ? 'Un-mark' : 'Mark returned'}</span> &nbsp; ` : ''}${r.ref ? '' : `<span class="link" data-act="led-edit" data-type="${type}" data-id="${esc(r.id)}">Edit</span> &nbsp; `}<span class="link link-red" data-act="led-del" data-type="${type}" data-id="${esc(r.id)}">Delete</span></td></tr>`).join('') || '<tr><td colspan="7" class="text-slate-500">No entries for this period.</td></tr>'}
  </tbody><tfoot><tr><td colspan="5">Total${inc ? ' revenue' : ''} — ${pickStu ? esc(pickStu.name) : (v.m ? monthName(v.m) + ' ' : '') + v.y}${dep ? ` &nbsp;<span class="text-xs font-normal">(+ ${money(dep)} refundable deposits not counted)</span>` : ''}</td><td class="r">${money(total)}</td><td></td></tr></tfoot></table></div></div>`;
  const keep = pickers[type + 'Date'] ? pickers[type + 'Date'].get() : null;
  makePicker(type + 'Date', keep || t.year + '-' + pad(t.month) + '-' + pad(t.day));
}
function ledgerAdd(type) {
  const amount = num($(type + 'Amt').value); if (amount <= 0) { toast('Enter an amount.', true); return; }
  const dt = pickers[type + 'Date'].get(); const cat = $(type + 'Cat').value;
  B()[type].push({ id: uid(type === 'income' ? 'INC' : 'EXP'), dateBS: dt, dateAD: adOf(dt), category: cat, description: $(type + 'Desc').value.trim(), amount, ref: '', refundable: cat === DEP });
  persist().then(() => { view[type === 'income' ? 'inc' : 'exp'].y = +dt.slice(0, 4); view[type === 'income' ? 'inc' : 'exp'].m = +dt.slice(5, 7); renderLedger(type); toast('Entry added.'); });
}
function ledgerEdit(type, id) {
  const r = B()[type].find((x) => x.id === id); if (!r) return;
  modal({ title: 'Edit entry', body: field('Date (B.S.)', '<div id="edDate" class="bs-date-group"></div>') + field(type === 'income' ? 'Category' : 'Particulars', `<select name="cat" class="field-input">${catsOf(type).map((c) => `<option ${c === r.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`) + field('Details', inp('desc', r.description)) + field('Amount', inp('amount', r.amount, 'type="number"')),
    onOk: async (v) => { if (num(v.amount) <= 0) return 'Enter an amount.'; const dt = pickers.edDate.get(); Object.assign(r, { dateBS: dt, dateAD: adOf(dt), category: v.cat, description: v.desc.trim(), amount: num(v.amount), refundable: v.cat === DEP }); await persist(); renderLedger(type); } });
  makePicker('edDate', r.dateBS);
}
function catModal(type) {
  modal({ title: type === 'income' ? 'New income category' : 'New expenditure particular', body: field('Name', inp('name', '')), onOk: async (v) => {
    const n = v.name.trim(); if (!n) return 'Enter a name.'; if (catsOf(type).some((c) => c.toLowerCase() === n.toLowerCase())) return 'It already exists.';
    S.categories.push({ type, name: n }); await persist(); if (tab === 'settings') renderSettings(); else { const k = pickers[type + 'Date'].get(); renderLedger(type); pickers[type + 'Date'].set(k); $(type + 'Cat').value = n; }
  } });
}

// ---------- SETTINGS ----------
function renderSettings() {
  const s = S.settings; const protectedCats = new Set([DEP, 'Monthly Fee', 'Admission Fee', 'Form Fee']);
  const catList = (type) => `<div class="flex flex-wrap gap-2">${S.categories.filter((c) => c.type === type).map((c) => `<span class="chip" style="background:#f1f5f9">${esc(c.name)}${protectedCats.has(c.name) && type === 'income' ? '' : ` <span class="link link-red" data-act="cat-del" data-type="${type}" data-name="${esc(c.name)}">✕</span>`}</span>`).join('')}</div><button class="link mt-3" data-act="cat-add" data-type="${type}">＋ Add ${type === 'income' ? 'income category' : 'expenditure particular'}</button>`;
  const last = STATUS.lastSaveAt ? new Date(STATUS.lastSaveAt).toLocaleString() : 'never';
  $('tab-settings').innerHTML = `<div class="text-lg font-bold mb-4">Settings</div><div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
  <div class="card p-5"><div class="font-bold mb-1">Default bed rates (per month)</div><p class="text-xs text-slate-500 mb-3">Used only for rooms that have no price of their own. To set a room's price: Rooms → Edit.</p><div class="grid grid-cols-2 gap-3">${[1, 2, 3, 4].map((n) => `<div><label class="field-label">${n} BED ROOM</label><input type="number" class="field-input" id="bp${n}" value="${s.bedPrices[n]}"></div>`).join('')}</div>
    <div class="font-bold mt-5 mb-1">Usual admission charges</div><p class="text-xs text-slate-500 mb-3">For reference only — the admission form does not fill these in; type the amounts for each student. (The deposit is also what the Balance Sheet expects from students added without an admission form.)</p><div class="grid grid-cols-3 gap-3"><div><label class="field-label">ADMISSION FEE</label><input type="number" class="field-input" id="sAdm" value="${s.admission.admissionFee}"></div><div><label class="field-label">DEPOSIT</label><input type="number" class="field-input" id="sDep" value="${s.admission.deposit}"></div><div><label class="field-label">FORM FEE</label><input type="number" class="field-input" id="sForm" value="${s.admission.formFee}"></div></div>
    <button class="btn text-white text-sm px-4 py-2 rounded-md dynamic-bg font-semibold mt-4" data-act="set-save">Save settings</button><div class="text-xs text-slate-500 mt-2">New rates apply to new admissions and new students. Existing students keep their fee (edit it in Students).</div></div>
  <div class="card p-5"><div class="font-bold mb-3">Income categories</div>${catList('income')}<div class="font-bold mt-6 mb-3">Expenditure particulars</div>${catList('expenditure')}</div>
  <div class="card p-5"><div class="font-bold mb-3">Saving, folder &amp; backup</div><div class="text-sm space-y-1"><div>Data is stored inside the app on this computer the moment you type it — closing the app loses nothing.</div><div>Press <b>💾 Save</b> to write the PDF reports and a data backup into your save folder. Choose a folder inside <b>Google Drive</b> (Google Drive for Desktop) and Google uploads everything automatically. Last saved: <b>${esc(last)}</b>${STATUS.dirty ? ' · <span class="text-amber-600">unsaved changes</span>' : ''}</div></div>
    <div class="text-xs mono text-slate-600 mt-3 break-all" id="driveInfo">Save folder: checking…</div>
    <div class="flex flex-wrap gap-2 mt-3"><button class="btn text-sm px-3 py-2 rounded-md border border-slate-300 bg-white" data-act="open-folder">📂 Choose save folder</button><button class="btn text-sm px-3 py-2 rounded-md border border-slate-300 bg-white" data-act="regen">Rebuild all PDFs</button></div>
    <div class="font-bold mt-5 mb-2">Google Drive backup</div>
    <div class="text-xs text-slate-500">Every 💾 Save also uploads the data backup and PDF reports to your own folder in Padma Hostel's Google Drive, and the data backup is uploaded automatically about 20 seconds after each change (needs internet).</div>
    <div class="text-xs mono text-slate-600 mt-2 break-all" id="gdInfo">Google Drive: checking…</div>
    <div class="flex flex-wrap gap-2 mt-3" id="gdBtns"><button class="btn text-sm px-3 py-2 rounded-md border border-slate-300 bg-white" data-act="cl-check">↻ Check now</button></div>
    <div class="font-bold mt-5 mb-2">Backup file</div>
    <div class="text-xs text-slate-500">Download one file with all data, or restore from a backup. You can also restore a backup file from Padma Hostel Finance or the old desktop app.</div>
    <div class="flex flex-wrap gap-2 mt-3"><button class="btn text-sm px-3 py-2 rounded-md border border-slate-300 bg-white" data-act="bk-download">⬇ Save backup file</button><button class="btn text-sm px-3 py-2 rounded-md border border-slate-300 bg-white" data-act="bk-restore">⬆ Restore from backup…</button><input type="file" id="bkFile" accept=".json,application/json" class="hidden"></div>
    <div class="text-xs text-slate-400 mt-4">App version ${esc(P.version)}</div></div>
  <div class="card p-5"><div class="font-bold mb-3">My account</div>
    <div class="text-sm mb-1">Name: <b>${esc(ACC.profile)}</b></div><div class="text-sm mb-3">Username: <b>${esc(ACC.username)}</b></div>
    <div class="text-xs text-slate-500 mb-4">Your name and username are set by the admin. Your data and backups are kept in your own folder.</div>
    <button class="btn text-sm px-3 py-2 rounded-md border border-slate-300 bg-white" data-act="restore-drive">⤓ Bring my data from my online backup</button>
    <div class="border-t border-slate-200 mt-5 pt-4"><div class="font-bold text-sm text-rose-700 mb-1">Start fresh</div><div class="text-xs text-slate-500 mb-3">Deletes all students, admissions, fees, income and expenses of both hostels (for example after a trial). Rooms and settings stay. The admin's copy is cleared too.</div>
    <button class="btn text-sm px-3 py-2 rounded-md border border-rose-300 bg-white text-rose-700" data-act="reset-all">🗑 Delete all records</button></div></div>
  <div class="card p-5"><div class="font-bold mb-3">Change my password</div>${field('Current password', '<input type="password" class="field-input" id="acOld">')}${field('New password (min 6 characters)', '<input type="password" class="field-input" id="acNew">')}<button class="btn text-white text-sm px-4 py-2 rounded-md dynamic-bg font-semibold" data-act="acc-save">Change password</button><div class="text-xs text-slate-500 mt-2">Needs internet. If you forget your password, the admin can set a new one.</div></div></div>`;
  const gdRender = (g) => {
    const e = $('gdInfo'); if (!e) return;
    const when = (t) => (t ? new Date(t).toLocaleString() : 'not yet');
    e.innerHTML = 'Logged in as <b>' + esc(g.username) + '</b><br>' + (g.driveReady ? 'Google Drive backup: <b>ready</b>' + (g.folderName ? ' · folder <b>' + esc(g.folderName) + '</b>' : '') + ' · last full upload: ' + esc(when(g.lastSync)) + (g.lastBackup ? ' · last automatic data backup: ' + esc(when(g.lastBackup)) : '') : (g.driveOff ? '<span class="text-slate-600">Google Drive backup is turned off for your account by the admin. Your data is safe on this computer and the admin still receives your records.</span>' : '<span class="text-amber-700">Google Drive backup: not connected yet (the admin connects it in the admin panel). Your data is safe on this computer.</span>'));
  };
  P.account.info().then((g) => { gdRender(g); if (navigator.onLine) P.account.ping().then(gdRender).catch(() => {}); }).catch(() => {});
  P.backup.folderInfo(token).then((f) => {
    const e = $('driveInfo'); if (!e) return;
    if (!f.supported) { e.innerHTML = '<span class="text-rose-600">Saving into a folder needs Microsoft Edge or Google Chrome. Use “Download backup file” instead.</span>'; return; }
    if (!f.name) { e.innerHTML = '<span class="text-amber-700">Save folder: not chosen yet — press “Choose save folder”.</span>'; return; }
    const auto = f.lastAutoBackup ? ' · automatic data backup: ' + new Date(f.lastAutoBackup).toLocaleString() : '';
    e.innerHTML = 'Save folder: <b>' + esc(f.name) + '</b>' + (f.permission === 'granted' ? ' · ✔ allowed' + esc(auto) : ' · <span class="text-amber-700">permission needed — it will be asked when you press Save</span>');
  }).catch(() => {});
}

async function restoreFrom(file) {
  if (!file) return;
  try {
    const { data, summary: m } = await P.backup.read(token, file);
    const ok = await confirmBox('Restore this backup?', `The file "${file.name}" has ${m.students} students, ${m.admissions} admissions, ${m.fees} fee payments, ${m.income} income and ${m.expenditure} expenditure entries. ALL data now in the app will be replaced by it. (Tip: press “Download backup file” first if you want to keep the current data.)`, 'Replace & restore');
    if (!ok) return;
    S = await P.backup.restore(token, data);
    STATUS = await P.reports.status(token);
    applyBranding(); setBranch(branch); updateSaveUi();
    toast('Backup restored.');
  } catch (e) { toast(e.message || String(e), true); }
}

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]'); if (!el) return; const a = el.dataset.act; const id = el.dataset.id; const type = el.dataset.type;
  try {
    if (a === 'room-add') roomModal(null);
    else if (a === 'rooms-manage') roomsManage();
    else if (a === 'room-edit') roomModal(id);
    else if (a === 'bed') bedModal(id, +el.dataset.i);
    else if (a === 'adm-pdf') await P.openAdmission(token, branch, id);
    else if (a === 'adm-del') await deleteAdmission(id);
    else if (a === 'stu-add') studentModal(null);
    else if (a === 'stu-edit') studentModal(id);
    else if (a === 'stu-toggle') { const s = B().students.find((x) => x.id === id); if (s.active === '1') { s.active = '0'; s.until = ym(nowBs().bs.str); const was = vacateStudent(id); if (was) s.lastBed = was; await persist(); renderStudents(); } else await reactivateStudent(s); }
    else if (a === 'stu-del') await deleteStudentAll(id);
    else if (a === 'fee-pay') payModal(id);
    else if (a === 'fee-undo') { if (await confirmBox('Undo payment?', 'The payment and its income entry will be removed.', 'Undo')) { const f = B().fees.find((x) => x.id === id); B().fees = B().fees.filter((x) => x.id !== id); B().income = B().income.filter((r) => r.ref !== (f && f.ref)); await persist(); renderMonthly(); } }
    else if (a === 'led-add') ledgerAdd(type);
    else if (a === 'led-edit') ledgerEdit(type, id);
    else if (a === 'led-del') {
      const r = B()[type].find((x) => x.id === id); if (!r) return;
      const isFee = r.ref && (r.ref.startsWith('fee:') || (r.ref.startsWith('adm:') && r.category === 'Monthly Fee'));
      const msg = isFee ? 'This removes the entry from Income and the matching fee payment, so the student shows as not paid again for that month.'
        : r.ref ? 'This entry was made by an admission. It is removed from the ledger only (the admission form stays; delete it under Admissions if it was a trial).'
        : 'This entry will be removed from the ledger.';
      if (!(await confirmBox('Delete entry?', `${r.category} · ${money(r.amount)} · ${r.dateBS}. ${msg}`, 'Delete'))) return;
      B()[type] = B()[type].filter((x) => x.id !== id);
      if (isFee) B().fees = B().fees.filter((f) => f.ref !== r.ref);
      await persist(); renderLedger(type); toast('Entry deleted.');
    }
    else if (a === 'go-balance') setTab('balance');
    else if (a === 'stu-view') studentProfile(el.dataset.br || branch, id, el.dataset.pt);
    else if (a === 'prof-pdf') { $('modalRoot').innerHTML = ''; await P.openAdmission(token, el.dataset.br, id); }
    else if (a === 'incstu-pick') { view.incStu = id; renderLedger('income'); }
    else if (a === 'incstu-clear') { view.incStu = ''; renderLedger('income'); }
    else if (a === 'feestu-clear') { view.feeStu = ''; renderMonthly(); }
    else if (a === 'feestu-pay') { const [yy, mm] = id.split('-').map(Number); view.fee.y = yy; view.fee.m = mm; payModal(view.feeStu); }
    else if (a === 'bal-print') balancePrint();
    else if (a === 'bal-dep-take') depositModal(el.dataset.br, id);
    else if (a === 'bal-dep-ret') {
      const r = S.branches[el.dataset.br].income.find((x) => x.id === id); if (!r) return;
      if (!r.refundedOn && !(await confirmBox('Deposit returned?', `Mark ${money(r.amount)} (${esc(r.description || '')}) as given back today?`, 'Yes, returned'))) return;
      r.refundedOn = r.refundedOn ? '' : nowBs().bs.str; await persist(); renderBalance(); toast(r.refundedOn ? 'Marked as returned.' : 'Back to holding.');
    }
    else if (a === 'bal-fee') { const [y, m] = el.dataset.k.split('-').map(Number); view.fee.y = y; view.fee.m = m; if (el.dataset.br !== branch) setBranch(el.dataset.br); setTab('monthly'); }
    else if (a === 'dep-ret') { const r = B().income.find((x) => x.id === id); r.refundedOn = r.refundedOn ? '' : nowBs().bs.str; await persist(); renderLedger('income'); }
    else if (a === 'cat-add') catModal(type);
    else if (a === 'cat-del') { S.categories = S.categories.filter((c) => !(c.type === type && c.name === el.dataset.name)); await persist(); renderSettings(); }
    else if (a === 'set-save') { [1, 2, 3, 4].forEach((n) => { S.settings.bedPrices[n] = num($('bp' + n).value); }); S.settings.admission = { admissionFee: num($('sAdm').value), deposit: num($('sDep').value), formFee: num($('sForm').value) }; await persist(); toast('Settings saved.'); }
    else if (a === 'open-folder') { const name = await P.backup.chooseFolder(token); toast('Save folder set: ' + name + '. Press 💾 Save to write the reports there.'); renderSettings(); }
    else if (a === 'cl-check') { if (!navigator.onLine) throw new Error('No internet right now.'); const g = await P.account.ping(); toast(g.driveReady ? 'Connected. Google Drive backup is ready.' : 'Connected. Google Drive backup is not ready yet.'); renderSettings(); }
    else if (a === 'bk-download') { const r = await P.backup.download(token); toast(r && r.where === 'folder' ? `Backup saved in your folder: ${r.path}` : 'Backup file downloaded (no save folder chosen — it went to Downloads).'); }
    else if (a === 'bk-restore') { const fi = $('bkFile'); fi.value = ''; fi.onchange = () => restoreFrom(fi.files[0]); fi.click(); }
    else if (a === 'regen') { toast('Rebuilding all PDFs…'); STATUS = await P.reports.regenerate(token); updateSaveUi(); toast(STATUS.errors ? STATUS.message : 'All PDFs rebuilt.', !!STATUS.errors); }
    else if (a === 'acc-save') { await P.account.changePassword(token, $('acOld').value, $('acNew').value); $('acOld').value = ''; $('acNew').value = ''; toast('Password changed.'); }
    else if (a === 'reset-all') {
      modal({ title: 'Delete all records?', ok: 'Delete everything', body: '<p class="text-sm text-slate-600 mb-3">All students, admissions, fees, income and expenses of <b>both hostels</b> are deleted. Rooms and settings stay. A safety copy is kept on this computer.</p>' + field('Type DELETE to confirm', '<input name="c" class="field-input" autocomplete="off">'),
        onOk: async (v) => {
          if (String(v.c).trim().toUpperCase() !== 'DELETE') return 'Type DELETE in capital letters to confirm.';
          S = await P.resetAll(token); STATUS = await P.reports.status(token);
          applyBranding(); setBranch(branch); setTab('dashboard'); toast('All records deleted. You can start fresh.');
          return true;
        } });
    }
    else if (a === 'restore-drive') {
      if (!navigator.onLine) throw new Error('This needs internet.');
      if (!(await confirmBox('Bring my data from the online backup?', 'Replace the data on this computer with your latest online backup (for example on a new laptop)? Changes made here after that backup will be lost.', 'Replace'))) return;
      const r = await P.restoreFromDrive(token); const d = await P.load(token); S = d.state; STATUS = await P.reports.status(token);
      applyBranding(); setBranch(branch); setTab('settings'); toast(`Done: ${r.students} students, ${r.records} records.`);
    }
  } catch (err) { toast(err.message || String(err), true); }
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-chg]'); if (!el) return; const k = el.dataset.chg;
  if (k === 'incstu') { view.incStu = el.value; renderLedger('income'); return; }
  if (k === 'feestu') { view.feeStu = el.value; renderMonthly(); return; }
  if (k === 'balq') { view.bal.q = el.value; renderBalance(); return; }
  if (k === 'bal') { view.bal[el.dataset.f] = el.value; renderBalance(); return; }
  if (k === 'stushow') { view.stuShow = el.value; renderStudents(); return; }
  if (k === 'stuq') { view.stuQ = el.value; renderStudents(); const i = document.querySelector('[data-chg=stuq]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); return; }
  const v = view[el.dataset.k]; v[el.dataset.f] = +el.value;
  if (k === 'dash') renderDashboard(); else if (k === 'fee') renderMonthly(); else if (k === 'led') renderLedger(tab);
});

// One-time: Padma Hostel's room price list (paper of Mangsir 2083). Every room gets its own price and the students
// staying in it are billed that price from now on. Fees already received are not touched (each payment keeps its
// own amount). Runs once on the hostel's own computer, real app only.
const PRICE_LIST_2083 = { '11': 13500, '12': 15000, '14': 15000, '16': 17000, '17': 16500, '18': 13500, '19': 13500, '20': 14500, '21': 15000, '22': 14500, '23': 13500, '24': 13500, '25': 13500, '26': 15000, '27': 17000, '28A': 12500, '28B': 13000, '29A': 15000, '29B': 15000, '30': 13500, '31': 17000, '32': 13500 };
async function applyPriceListOnce() {
  try {
    const key = 'padma-pricelist-2083-v2:' + (ACC.username || '');
    if (ACC.username !== 'admin-padma' || ACC.env === 'test' || localStorage.getItem(key)) return;
    const b = S.branches['PHB-01']; if (!b || !b.students.length) return; // only where the hostel's data is
    let rooms = 0, studs = 0;
    for (const r of b.rooms) {
      const p = PRICE_LIST_2083[r.number]; if (p == null) continue;
      if (num(r.price) !== p) { r.price = p; rooms++; }
      for (const s of b.students) if (s.active === '1' && s.roomId === r.id && num(s.fee) !== p) { s.fee = p; studs++; }
    }
    localStorage.setItem(key, new Date().toISOString());
    if (rooms || studs) { await persist(); renderTab(); toast(`New room prices: ${rooms} rooms, ${studs} students' monthly fee updated. Payments already entered are unchanged.`); }
  } catch (e) { console.warn('price list not applied', e); }
}
function initApp() {
  document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
  document.querySelectorAll('.branch-btn').forEach((b) => b.addEventListener('click', () => setBranch(b.dataset.branch)));
  $('saveBtn').onclick = () => doSave(false); $('webBtn').onclick = () => doSave(true); $('saveBannerBtn').onclick = () => doSave(false);
  $('logoutBtn').onclick = async () => { await P.auth.logout(token); location.reload(); };
  const t = nowBs().bs.str;
  makePicker('admDobPicker', '2060-01-01', 1990, nowBs().bs.year); makePicker('admAppDatePicker', t); makePicker('admBookingPicker', t); makePicker('admAdmissionPicker', t);
  pickers.admBookingPicker.onChange = (s) => { $('admBookingAD').textContent = adOf(s); };
  pickers.admAdmissionPicker.onChange = (s) => { $('admAdmissionAD').textContent = adOf(s); calcBill(); };
  $('billEvery').onchange = calcBill; document.querySelectorAll('input[name=billPart]').forEach((x) => { x.onchange = calcBill; });
  $('billDaysOn').onchange = () => { $('billDays').dataset.touched = ''; $('billBed').dataset.touched = ''; calcBill(); };
  $('billDays').oninput = () => { $('billDays').dataset.touched = '1'; $('billBed').dataset.touched = ''; calcBill(); };
  $('admBookingAD').textContent = adOf(t); $('admAdmissionAD').textContent = adOf(t);
  $('admRoom').onchange = onRoomChange; $('admMonthlyRent').oninput = calcBill; $('admDeposit').oninput = () => { $('billDep').value = $('admDeposit').value; calcBill(); };
  ['billAdm', 'billForm', 'billBed'].forEach((k) => { $(k).oninput = () => { $(k).dataset.touched = '1'; calcBill(); }; });
  $('billDep').oninput = () => { $('admDeposit').value = $('billDep').value; calcBill(); };
  $('billReset').onclick = resetBill;
  $('billEdit').onclick = () => lockBill(!$('billBed').readOnly);
  $('photoBox').onclick = () => $('admPhotoInput').click(); $('admPhotoInput').onchange = (e) => readPhoto(e.target.files[0]);
  $('admClearBtn').onclick = clearAdmission; $('admSaveBtn').onclick = saveAdmission;
$('scanBtn').onclick = () => { const fi = $('scanInput'); fi.value = ''; fi.click(); };
$('scanInput').onchange = () => scanForm($('scanInput').files[0]);
$('scanImg').onclick = () => { const z = document.createElement('div'); z.className = 'scan-zoom'; z.innerHTML = `<img src="${$('scanImg').src}" alt="">`; z.onclick = () => z.remove(); document.body.appendChild(z); };
  $('admDonePdf').onclick = () => lastAdm && P.openAdmission(token, branch, lastAdm).catch((e) => toast(e.message, true));
  P.onReports((s) => { STATUS = s; updateSaveUi(); });
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); doSave(false); } });
  tickClock(); setInterval(tickClock, 1000); checkOnline(); setInterval(checkOnline, 5000);
  window.addEventListener('online', checkOnline); window.addEventListener('offline', checkOnline);
  setInterval(updateSaveUi, 600000);
  applyBranding(); setBranch(branch); setTab('dashboard'); updateSaveUi();
  if (ACC.env === 'test') { const t = document.createElement('div'); t.className = 'text-center text-xs font-bold text-white bg-orange-600 py-1'; t.textContent = 'TEST COPY — separate test data'; document.body.prepend(t); }
  applyPriceListOnce();
}

$('loginBtn').onclick = login;
prepareLogin();
// ---------- frozen account lock ----------
function frozenLock(on) {
  let el = document.getElementById('frozenLock');
  if (!on) { if (el) el.remove(); return; }
  if (el) return;
  el = document.createElement('div'); el.id = 'frozenLock';
  el.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.92);display:flex;align-items:center;justify-content:center;padding:20px';
  el.innerHTML = '<div style="background:#fff;border-radius:16px;padding:32px;max-width:440px;text-align:center"><div style="font-size:44px">❄</div><h2 style="font-size:22px;font-weight:700;margin:8px 0">Account frozen</h2><p style="color:#475569">This account has been frozen by the admin. Please contact the admin. Your data is safe on this computer.</p><button id="frozenCheck" class="btn mt-4 text-white px-4 py-2 rounded-md font-semibold dynamic-bg">Check again</button><div id="frozenMsg" style="font-size:12px;color:#64748b;margin-top:10px"></div></div>';
  document.body.appendChild(el);
  document.getElementById('frozenCheck').onclick = async () => {
    const m = document.getElementById('frozenMsg'); m.textContent = navigator.onLine ? 'Checking…' : 'No internet: connect and try again.';
    if (!navigator.onLine) return;
    await P.account.ping(); if (await P.account.isFrozen()) m.textContent = 'Still frozen. Please contact the admin.';
  };
}
P.account.onFrozen(frozenLock);
P.account.isFrozen().then((f) => { frozenLock(f); }).catch(() => {});
P.account.ping().catch(() => {});
// removed by the admin or password reset: back to the login screen (the data stays on this computer)
P.account.onRemoved((msg) => { alertRemoved(msg); });
// the admin reset this account's records (e.g. after a trial)
P.account.onReset(async () => {
  if ($('app').classList.contains('hidden') || !token) return;
  const d = await P.load(token); S = d.state; STATUS = d.status;
  applyBranding(); setBranch(branch); setTab('dashboard'); toast('The admin reset your records. You can start fresh.');
});
function alertRemoved(msg) {
  if (!$('app').classList.contains('hidden')) { toast(msg || 'This account was removed by the admin.', true); setTimeout(() => location.reload(), 4000); }
  else prepareLogin().then(() => showErr(msg || ''));
}
['loginUser', 'loginPass'].forEach((i) => $(i).addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); }));
$('loginUser').focus();
