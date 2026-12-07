/* Staff page: log in, then view the roster (read-only).
   Most outlets: one department at a time, with that department's password.
   "Combined" outlets (the Hotel): staff pick only the outlet, use one password, and see every department on one page. */
const S = { meta: null, session: null, week: mondayOf(todayStr()), data: null, multi: null, me: '' };
const SESSION_KEY = 'roster.session';
const ALL = '*';

const outletMeta = (id) => S.meta.outlets.find((o) => o.id === id);

function fillSelect(sel, items, selected) {
  sel.innerHTML = items.map((i) => `<option value="${esc(i.id)}"${i.id === selected ? ' selected' : ''}>${esc(i.name)}</option>`).join('');
}

function showLogin(message) {
  $('#rosterView').hidden = true;
  $('#loginView').hidden = false;
  $('#logout').hidden = true;
  $('#adminlink').hidden = false;
  $('#subtitle').textContent = 'Staff schedule';
  $('#loginErr').textContent = message || '';
}

// Hotel: hide the department picker. Others: show it, filled with that outlet's departments.
function updateLoginForm() {
  const outlet = outletMeta($('#outlet').value) || S.meta.outlets[0];
  $('#deptField').hidden = !!outlet.combined;
  $('#pwLabel').textContent = outlet.combined ? `${outlet.name} password` : 'Department password';
  if (!outlet.combined) fillSelect($('#dept'), outlet.departments);
}

async function init() {
  try {
    S.meta = await api('meta');
  } catch (e) {
    $('#loginErr').textContent = 'Could not load. Check your internet connection and refresh.';
    return;
  }
  fillSelect($('#outlet'), S.meta.outlets);
  $('#outletField').hidden = S.meta.outlets.length < 2;
  const wanted = new URLSearchParams(location.search).get('outlet');
  if (wanted && S.meta.outlets.some((o) => o.id === wanted)) $('#outlet').value = wanted;
  updateLoginForm();
  $('#outlet').addEventListener('change', updateLoginForm);

  const saved = store.get(SESSION_KEY);
  if (saved) {
    try { S.session = JSON.parse(saved); } catch { S.session = null; }
    // A saved login is only reused if it matches how that outlet works now (otherwise log in again).
    const o = S.session && S.session.token && outletMeta(S.session.outlet);
    if (o && !!o.combined === (S.session.dept === ALL)) {
      try { await loadRoster(); return; } catch { /* fall through to login */ }
    }
    store.del(SESSION_KEY);
    S.session = null;
  }
  showLogin();
}

$('#loginForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const btn = $('#loginBtn');
  btn.disabled = true;
  $('#loginErr').textContent = '';
  try {
    const outlet = outletMeta($('#outlet').value);
    const body = { role: 'staff', outlet: outlet.id, password: $('#password').value };
    if (!outlet.combined) body.dept = $('#dept').value;
    const r = await api('login', { method: 'POST', body });
    S.session = { token: r.token, outlet: r.outlet, dept: r.dept };
    store.set(SESSION_KEY, JSON.stringify(S.session));
    $('#password').value = '';
    S.week = mondayOf(todayStr());
    await loadRoster();
  } catch (e) {
    $('#loginErr').textContent = e.message;
  } finally {
    btn.disabled = false;
  }
});

const meKey = () => `roster.me.${S.session.outlet}.${S.session.dept === ALL ? 'all' : S.session.dept}`;

// Who is picked in "I am"? Returns { dept, roster, person } or null.
// In the all-departments view the picker value is "deptId:staffId".
function currentPerson() {
  if (!S.me) return null;
  if (S.multi) {
    const [did, sid] = S.me.split(':');
    const dept = S.multi.departments.find((d) => d.id === did);
    const person = dept && dept.staff.find((s) => s.id === sid);
    return person ? { dept, roster: dept.roster, person } : null;
  }
  const dept = S.data.dept;
  const person = dept.staff.find((s) => s.id === S.me);
  return person ? { dept, roster: S.data.roster, person } : null;
}

async function loadRoster() {
  const { token, outlet, dept } = S.session;
  try {
    if (dept === ALL) {
      S.multi = await api('outletRoster', { token, query: { outlet, week: S.week } });
      S.data = null;
    } else {
      S.data = await api('roster', { token, query: { outlet, dept, week: S.week } });
      S.multi = null;
    }
  } catch (e) {
    if (e.status === 401 || e.status === 403) { store.del(SESSION_KEY); S.session = null; showLogin('Please log in again.'); }
    throw e;
  }
  S.me = store.get(meKey()) || '';
  if (!currentPerson()) S.me = '';
  render();
}

function render() {
  const multi = !!S.multi;
  const outletName = multi ? S.multi.outlet : S.data.outlet;
  $('#loginView').hidden = true;
  $('#rosterView').hidden = false;
  $('#logout').hidden = false;
  $('#adminlink').hidden = true;
  $('#subtitle').textContent = outletName;
  $('#weekLabel').textContent = weekLabel(S.week);
  $('#jumpNav').hidden = !multi;

  const me = $('#me');
  if (multi) {
    const depts = S.multi.departments;
    const notes = [...new Set(depts.map((d) => d.note).filter(Boolean))];
    const stamps = depts.map((d) => d.roster && (d.roster.publishedAt || d.roster.updatedAt)).filter(Boolean);
    $('#deptName').textContent = `${outletName} · all departments`;
    $('#printTitle').textContent = `${outletName} · ${weekLabel(S.week)}`;
    $('#deptNote').textContent = notes.join(' ');
    $('#updated').textContent = stamps.length ? `Updated ${stamp(Math.max(...stamps))}` : '';
    $('#jumpNav').innerHTML = depts.map((d) => `<a class="btn secondary small" href="#sec-${esc(d.id)}">${esc(d.name)}</a>`).join('');
    me.innerHTML = '<option value="">– pick your name –</option>' +
      depts.filter((d) => d.staff.length).map((d) =>
        `<optgroup label="${esc(d.name)}">` +
        d.staff.map((s) => { const v = `${d.id}:${s.id}`; return `<option value="${esc(v)}"${v === S.me ? ' selected' : ''}>${esc(s.name)}</option>`; }).join('') +
        '</optgroup>').join('');
  } else {
    const { dept, roster } = S.data;
    $('#deptName').textContent = `${outletName} · ${dept.name}`;
    $('#printTitle').textContent = `${outletName} · ${dept.name} · ${weekLabel(S.week)}`;
    $('#deptNote').textContent = dept.note || '';
    $('#updated').textContent = roster ? `Updated ${stamp(roster.publishedAt || roster.updatedAt)}` : '';
    me.innerHTML = '<option value="">– pick your name –</option>' +
      dept.staff.map((s) => `<option value="${esc(s.id)}"${s.id === S.me ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
  }
  renderMyWeek();
  renderTables();
}

function renderMyWeek() {
  const box = $('#myweek');
  const cur = currentPerson();
  if (!cur || !cur.roster) { box.hidden = true; return; }
  box.hidden = false;
  $('#myweekTitle').textContent = S.multi ? `${cur.person.name}'s week · ${cur.dept.name}` : `${cur.person.name}'s week`;
  const row = cur.roster.rows[cur.person.id] || [];
  const today = todayStr();
  $('#myDays').innerHTML = DAYS.map((d, i) => {
    const date = addDays(S.week, i);
    return `<div class="day${date === today ? ' today' : ''}"><div class="d">${d} ${dayNum(date)}</div>${chipHtml(row[i], cur.dept.posts, cur.dept.covers)}</div>`;
  }).join('');
}

function tableHtml(dept, roster, highlightId) {
  const today = todayStr();
  const head = DAYS.map((d, i) => {
    const date = addDays(S.week, i);
    return `<th class="${date === today ? 'today' : ''}">${d}<small>${dayNum(date)}</small></th>`;
  }).join('');
  const rows = dept.staff.map((s) => {
    const r = roster.rows[s.id] || [];
    const cells = DAYS.map((_, i) => `<td class="${addDays(S.week, i) === today ? 'today' : ''}">${chipHtml(r[i], dept.posts, dept.covers)}</td>`).join('');
    return `<tr class="${s.id === highlightId ? 'me' : ''}"><td class="name">${esc(s.name)}</td>${cells}</tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="roster"><thead><tr><th class="name">Name</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderTables() {
  const area = $('#tableArea');
  const cur = currentPerson();
  if (S.multi) {
    area.innerHTML = S.multi.departments.map((d) => {
      const body = d.roster && d.staff.length
        ? tableHtml(d, d.roster, cur && cur.dept.id === d.id ? cur.person.id : '')
        : `<div class="card empty-state" style="padding:22px 16px">Not published yet for this week.</div>`;
      return `<section class="dept-block" id="sec-${esc(d.id)}"><h2 class="dept-title">${esc(d.name)}</h2>${body}</section>`;
    }).join('');
    return;
  }
  const { dept, roster } = S.data;
  if (!roster) {
    area.innerHTML = `<div class="card empty-state"><b>No roster yet for this week</b>Your supervisor has not published it. Check back later, or look at another week.</div>`;
    return;
  }
  area.innerHTML = tableHtml(dept, roster, cur ? cur.person.id : '');
}

async function go(weeks) {
  S.week = weeks === 0 ? mondayOf(todayStr()) : addDays(S.week, weeks * 7);
  try { await loadRoster(); } catch (e) { toast(e.message, true); }
}
$('#prev').addEventListener('click', () => go(-1));
$('#next').addEventListener('click', () => go(1));
$('#thisWeek').addEventListener('click', () => go(0));
$('#print').addEventListener('click', () => window.print());
$('#me').addEventListener('change', (ev) => {
  S.me = ev.target.value;
  store.set(meKey(), S.me);
  renderMyWeek();
  renderTables();
});
$('#logout').addEventListener('click', () => {
  store.del(SESSION_KEY);
  S.session = null;
  showLogin();
});

init();
